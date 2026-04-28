// ─────────────────────────────────────────────────────────────────────────────
//  OzScan AI — Gemini Service  (Single source of truth)
//  Key, model, and all fetch logic live here — nowhere else.
// ─────────────────────────────────────────────────────────────────────────────

// ─── API Key (env-only, secure) ───────────────────────────────────────────────
//
// TODO: Vercel'e yüklerken VITE_GEMINI_API_KEY ortam değişkenini tanımlamayı unutmayın!
//       Environment Variables → Add: VITE_GEMINI_API_KEY = <your key>
//
// YEREL GELİŞTİRME: Proje kök dizinindeki .env dosyasına şunu ekleyin:
//   VITE_GEMINI_API_KEY=AIzaSy...
//
// ⚠️  API ANAHTARINI ASLA KOD İÇİNE (HARDCODED) YAZMAYIN!
//     Güvenlik açığı oluşturur — her zaman ortam değişkeni kullanın.
//
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const GEMINI_KEY: string = (import.meta as any).env?.VITE_GEMINI_API_KEY ?? '';

// ─── Model cascade ────────────────────────────────────────────────────────────
//  gemini-1.5-flash ilk denenir (GA, stabil, hızlı).
//  Cascade FIRST HTTP 200'de durur.
const MODEL_CANDIDATES = [
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent',
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash-latest:generateContent',
  'https://generativelanguage.googleapis.com/v1/models/gemini-1.5-flash:generateContent',
  'https://generativelanguage.googleapis.com/v1/models/gemini-1.5-flash-latest:generateContent',
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro:generateContent',
  'https://generativelanguage.googleapis.com/v1/models/gemini-1.5-pro:generateContent',
];

// ─── Request body ─────────────────────────────────────────────────────────────
function buildBody(prompt: string, maxTokens = 1024) {
  return JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.3, maxOutputTokens: maxTokens },
  });
}

// ─── Core fetch — cascade across MODEL_CANDIDATES ────────────────────────────
//  Başarılı metin döndürür. Her hata durumunda THROWS — çağıran friendly mesaj gösterir.
export async function geminiCascadeFetch(
  prompt: string,
  maxTokens = 1024,
): Promise<string> {
  if (!GEMINI_KEY || !GEMINI_KEY.trim()) {
    throw new Error('NO_KEY');
  }

  let lastErr = 'Bilinmeyen hata';

  for (const url of MODEL_CANDIDATES) {
    const modelLabel = url.split('/models/')[1]?.split(':')[0] ?? url;
    console.log(`[OzScan AI] 🔄 Deneniyor: ${modelLabel}…`);

    try {
      const res = await fetch(`${url}?key=${GEMINI_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: buildBody(prompt, maxTokens),
      });

      const rawBody = await res.text();

      if (res.ok) {
        let envelope: unknown;
        try {
          envelope = JSON.parse(rawBody);
        } catch {
          console.error(`[OzScan AI] ❌ ${modelLabel} — JSON değil:`, rawBody.slice(0, 300));
          lastErr = 'Yanıt geçerli JSON değil';
          continue;
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const text: string = (envelope as any)?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        if (!text) {
          console.error(`[OzScan AI] ❌ ${modelLabel} — boş metin:`, envelope);
          lastErr = 'Gemini boş içerik döndürdü';
          continue;
        }

        console.log(`%c[OzScan AI] ✅ ${modelLabel} BAŞARILI`, 'color:#22c55e;font-weight:bold');
        return text;
      }

      let apiMsg = `HTTP ${res.status}`;
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const errJson = JSON.parse(rawBody) as any;
        apiMsg = errJson?.error?.message ?? apiMsg;
      } catch { /* ham tutulur */ }

      console.warn(`[OzScan AI] ⚠️ ${modelLabel} → ${apiMsg}`);
      lastErr = apiMsg;

    } catch (netErr) {
      const msg = netErr instanceof Error ? netErr.message : String(netErr);
      console.warn(`[OzScan AI] ⚠️ ${modelLabel} — Ağ hatası:`, msg);
      lastErr = msg;
    }
  }

  console.error(`[OzScan AI] ❌ Tüm modeller başarısız. Son hata: ${lastErr}`);
  throw new Error(`GEMINI_ALL_FAILED::${lastErr}`);
}

// ─── JSON extractor ───────────────────────────────────────────────────────────
export function extractJson<T>(text: string): T {
  // ``` işaretlerini sil
  let cleaned = text
    .replace(/^```(?:json)?\s*/im, '')
    .replace(/\s*```$/im, '')
    .trim();

  // İlk { veya [ bul
  const fb = cleaned.indexOf('{');
  const fl = cleaned.indexOf('[');
  const start = fb === -1 ? fl : fl === -1 ? fb : Math.min(fb, fl);
  if (start > 0) cleaned = cleaned.slice(start);

  // Son } veya ] sonrası kes
  const lb = cleaned.lastIndexOf('}');
  const ll = cleaned.lastIndexOf(']');
  const end = Math.max(lb, ll);
  if (end !== -1 && end < cleaned.length - 1) cleaned = cleaned.slice(0, end + 1);

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    console.error('[OzScan AI] ❌ extractJson başarısız. Metin:', cleaned.slice(0, 500));
    throw new Error('INVALID_JSON');
  }
}

// ─── Kullanıcıya gösterilecek hata mesajları ──────────────────────────────────
export function friendlyError(err: unknown, lang: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  const tr = lang === 'tr';

  if (raw === 'NO_KEY') {
    return tr
      ? 'API bağlantısı kurulamadı. Lütfen sistem yöneticinizle iletişime geçin.'
      : 'API connection failed. Please contact your administrator.';
  }
  if (raw.startsWith('GEMINI_ALL_FAILED::')) {
    const detail = raw.replace('GEMINI_ALL_FAILED::', '');
    if (/quota|rate.?limit|429/i.test(detail))
      return tr
        ? 'Şu an yoğunluk var. Birkaç saniye bekleyip tekrar deneyin.'
        : 'High traffic — please wait a moment and try again.';
    if (/api.?key|invalid|401|403/i.test(detail))
      return tr
        ? 'API kimlik doğrulaması başarısız. Lütfen tekrar deneyin.'
        : 'API authentication failed. Please try again.';
    if (/not.?found|404/i.test(detail))
      return tr
        ? 'Analiz servisi geçici olarak erişilemiyor. Lütfen birazdan tekrar deneyin.'
        : 'Analysis service temporarily unavailable. Please try again shortly.';
    return tr
      ? 'Veri alınamadı. Lütfen birkaç saniye bekleyip tekrar deneyin.'
      : 'Could not retrieve data. Please wait a moment and try again.';
  }
  if (raw === 'INVALID_JSON')
    return tr
      ? 'Beklenmedik yanıt alındı. Lütfen tekrar deneyin.'
      : 'Unexpected response. Please try again.';

  return tr
    ? 'Beklenmedik bir hata oluştu. Lütfen tekrar deneyin.'
    : 'An unexpected error occurred. Please try again.';
}
