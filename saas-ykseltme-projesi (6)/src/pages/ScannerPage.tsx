import { useState, useEffect } from 'react';
import {
  Search, Zap, AlertCircle, CheckCircle, TrendingUp,
  Leaf, Scale, Star, Shield, Plus, X, RotateCcw, RefreshCw,
} from 'lucide-react';
import { useApp, ScanResult } from '../context/AppContext';
import { RadarChart, Radar, PolarGrid, PolarAngleAxis, ResponsiveContainer } from 'recharts';
import { GEMINI_KEY, geminiCascadeFetch, extractJson, friendlyError } from '../services/gemini';
import { readScanCache, writeScanCache, preFilterData } from '../services/scanCache';
import { lookupBrand, entryToScanResult } from '../services/brandDatabase';

// ─────────────────────────────────────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────────────────────────────────────
interface AnalysisResult extends Partial<ScanResult> {
  notCommercial?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Pre-filter before sending to Gemini (token reduction)
//  If `context` is provided (scraped text), we extract ESG sentences first.
//  For brand-name-only queries there's no raw text, so context = ''.
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
//  Smart URL Normalizer
//  "nike" → "https://www.nike.com" (try)
//  "nike.com" → "https://nike.com"
//  "https://nike.com" → unchanged
//  Returns { resolvedUrl, brandKey } — brandKey is always clean for DB lookup
// ─────────────────────────────────────────────────────────────────────────────
function normalizeInput(raw: string): { resolvedUrl: string; brandKey: string } {
  const trimmed = raw.trim();

  // Already a full URL
  if (/^https?:\/\//i.test(trimmed)) {
    const brandKey = trimmed
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split('/')[0]
      .split('.')[0];
    return { resolvedUrl: trimmed, brandKey };
  }

  // Has a dot — treat as domain, add https://
  if (/[\w-]+\.[\w-]+/.test(trimmed)) {
    const brandKey = trimmed
      .replace(/^www\./i, '')
      .split('/')[0]
      .split('.')[0];
    return { resolvedUrl: `https://${trimmed}`, brandKey };
  }

  // Plain word — try as brand name, construct probable URL
  const brandKey = trimmed.toLowerCase().replace(/\s+/g, '');
  return { resolvedUrl: `https://www.${brandKey}.com`, brandKey: trimmed };
}

function buildPrompt(brand: string, lang: string, context: string): string {
  const isTr = lang === 'tr';
  const filteredContext = preFilterData(context);
  const contextBlock = filteredContext
    ? `\nEK BAĞLAM (filtrelenmiş ESG verisi):\n${filteredContext.slice(0, 3000)}\n`
    : '';

  const langInstruction = isTr
    ? `ZORUNLU DİL KURALI (KESİN VE MUTLAK): Döndürdüğün JSON içindeki TÜM metin değerleri — summary, biggestWeakness, strengths dizisi, risks dizisi — KESİNLİKLE TÜRKÇE olmalıdır. Tek bir İngilizce kelime bile YASAKTIR. JSON anahtarları (key adları) İngilizce kalabilir; yalnızca değerler Türkçe olmalıdır. IMPORTANT: Return ALL text values in the JSON STRICTLY in Turkish language. Absolutely NO English in any string value.`
    : `LANGUAGE RULE: Write all string values in the JSON (summary, biggestWeakness, strengths array items, risks array items) in English.`;

  return `Sen hem bir ESG/sürdürülebilirlik analisti hem de e-ticaret güvenilirlik uzmanısın.

${langInstruction}

ADIM 1 — VARLIK DOĞRULAMA:
"${brand}" gerçek, tanınabilir bir ticari işletme mi?
DEĞİLSE (rastgele harfler, anlamsız metin, tek karakter), SADECE şunu döndür: {"notCommercial": true}

ADIM 2 — Gerçek bir işletmeyse, SADECE bu JSON'ı döndür (markdown yok, kod bloğu yok):
{
  "notCommercial": false,
  "supplyChainScore": <0-100 arası tam sayı — tedarik zinciri şeffaflığı ve etik>,
  "carbonScore": <0-100 arası tam sayı — karbon ayak izi ve iklim taahhüdü>,
  "laborGrade": "<A|B|C|D|F — işçi hakları ve çalışma koşulları>",
  "sentimentScore": <0-100 arası tam sayı — genel müşteri ve kamuoyu algısı>,
  "overallScore": <0-100 arası tam sayı — tüm ESG faktörlerinin ağırlıklı ortalaması>,
  "carbonEstimate": "<tahmini yıllık CO₂ miktarı, örn. '2,4 milyon ton CO₂/yıl'>",
  "trustScore": <0-100 arası tam sayı — sipariş güvenilirliği, doğru ürün gönderimi, dolandırıcılık/yanlış ürün riski, müşteri hizmetleri kalitesi>,
  "biggestWeakness": "<${isTr ? 'Türkçe' : 'English'}: Markanın müşteri deneyimindeki en kronik ve bilinen problemi, TEK VE NET bir cümleyle. Örnek format: 'İade süreçleri ortalamanın çok altında yavaş işlemekte, müşteriler haftalarca beklemektedir.'>",
  "summary": "<${isTr ? 'Türkçe' : 'English'} olarak 2-3 cümlelik ESG analizi>",
  "strengths": ["<güçlü yön 1>", "<güçlü yön 2>", "<güçlü yön 3>"],
  "risks": ["<risk 1>", "<risk 2>", "<risk 3>"]
}${contextBlock}
Kamuya açık ESG raporları, CDP verileri, müşteri şikayetleri ve haberler esas alınmalıdır.
SADECE JSON döndür — başka hiçbir metin ekleme.`;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Core Gemini call — no fallback, throws on error
// ─────────────────────────────────────────────────────────────────────────────
async function analyzeWithGemini(
  brand: string,
  lang: string,
  context = '',
): Promise<AnalysisResult> {
  console.log('%c[OzScan AI] analyzeWithGemini', 'color:#22c55e;font-weight:bold', { brand, lang });
  const prompt = buildPrompt(brand, lang, context);
  const text   = await geminiCascadeFetch(prompt, 1200); // bumped for extra fields
  const parsed = extractJson<Partial<ScanResult> & { notCommercial?: boolean }>(text);

  if (parsed.notCommercial === true) {
    console.warn('[OzScan AI] Non-commercial:', brand);
    return { notCommercial: true };
  }

  console.log('%c[OzScan AI] ✅ LIVE result', 'color:#22c55e;font-weight:bold', parsed);
  return { ...parsed, notCommercial: false };
}

// ─────────────────────────────────────────────────────────────────────────────
//  AnimatedScoreBar
// ─────────────────────────────────────────────────────────────────────────────
function AnimatedScoreBar({ label, score, max = 100, isLight }: {
  label: string; score: number; max?: number; isLight: boolean;
}) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setWidth((score / max) * 100), 100);
    return () => clearTimeout(t);
  }, [score, max]);

  const ratio = score / max;
  const color = ratio >= 0.8 ? '#00d980' : ratio >= 0.6 ? '#3b82f6' : ratio >= 0.4 ? '#eab308' : '#ef4444';

  return (
    <div>
      <div className="flex justify-between text-sm mb-1.5">
        <span style={{ color: isLight ? '#374151' : '#a1a1aa' }}>{label}</span>
        <span style={{ color: isLight ? '#000000' : '#ffffff', fontWeight: 700 }}>{score}</span>
      </div>
      <div className="h-2.5 rounded-full overflow-hidden"
        style={{ backgroundColor: isLight ? '#e5e7eb' : '#27272a' }}>
        <div className="h-full rounded-full transition-all duration-1000 ease-out"
          style={{ width: `${width}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  SmartLoadingPanel — 7 cycling messages every 2.8s
// ─────────────────────────────────────────────────────────────────────────────
function SmartLoadingPanel({ lang, brand, isRefresh }: {
  lang: string; brand: string; isRefresh?: boolean;
}) {
  const [phase, setPhase] = useState(0);
  const isTr = lang === 'tr';

  const phases = isTr
    ? isRefresh
      ? ['Veriler güncelleniyor, en taze raporlar çekiliyor…', 'Global ESG veri tabanları yenileniyor…', 'Güncel karbon raporları analiz ediliyor…', 'Sonuçlar hazırlanıyor…']
      : [`Gemini'nin beyni çalışıyor…`, `"${brand}" için global tedarik zinciri taranıyor…`, 'Karbon ayak izi hesaplanıyor…', 'İşçi hakları karnesi değerlendiriliyor…', 'ESG raporları analiz ediliyor…', 'Kullanıcı duygu verileri işleniyor…', 'Sonuçlar derleniyor…']
    : isRefresh
      ? ['Refreshing data — pulling latest reports…', 'Updating global ESG databases…', 'Analyzing current carbon reports…', 'Preparing results…']
      : [`Gemini intelligence processing…`, `Scanning global supply chain for "${brand}"…`, 'Calculating carbon footprint…', 'Evaluating labor rights scorecard…', 'Analyzing ESG reports…', 'Processing user sentiment data…', 'Compiling results…'];

  useEffect(() => {
    const interval = setInterval(() => setPhase(p => (p + 1) % phases.length), 2800);
    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="rounded-2xl p-12 text-center mb-6"
      style={{ background: 'linear-gradient(135deg, rgba(0,217,128,0.05), transparent)', border: '1px solid rgba(0,217,128,0.18)', backdropFilter: 'blur(14px)' }}>
      <div className="relative w-20 h-20 mx-auto mb-6">
        <div className="absolute inset-0 border-4 rounded-full" style={{ borderColor: 'rgba(0,217,128,0.07)' }} />
        <div className="absolute inset-0 border-4 border-transparent rounded-full animate-spin"
          style={{ borderTopColor: '#00d980', borderRightColor: 'rgba(0,217,128,0.25)', animationDuration: '1.2s' }} />
        <div className="absolute inset-2 border-4 border-transparent rounded-full animate-spin"
          style={{ borderTopColor: 'rgba(52,211,153,0.55)', animationDirection: 'reverse', animationDuration: '0.9s' }} />
        <div className="absolute inset-4 border-4 border-transparent rounded-full animate-spin"
          style={{ borderTopColor: 'rgba(0,217,128,0.35)', animationDuration: '0.6s' }} />
      </div>
      <p className="font-bold text-xl mb-3" style={{ color: '#00d980' }}>
        {isTr ? (isRefresh ? 'Yenileniyor' : 'Analiz Yapılıyor') : (isRefresh ? 'Refreshing' : 'Analyzing')}
      </p>
      <div className="min-h-[22px] mb-6">
        <p key={phase} className="text-sm animate-pulse" style={{ color: 'var(--text-secondary)' }}>
          {phases[phase]}
        </p>
      </div>
      <div className="flex items-center justify-center gap-2">
        {phases.map((_, i) => (
          <div key={i} className="rounded-full transition-all duration-500"
            style={{ width: i === phase ? 22 : 7, height: 5,
              backgroundColor: i <= phase ? '#00d980' : 'rgba(113,113,122,0.35)',
              opacity: i < phase ? 0.35 : 1 }} />
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  Error Panel
// ─────────────────────────────────────────────────────────────────────────────
function ErrorPanel({ message, onRetry, lang }: {
  message: string; onRetry: () => void; lang: string;
}) {
  const isTr = lang === 'tr';
  return (
    <div className="rounded-2xl p-8 mb-6 text-center"
      style={{ background: 'rgba(234,179,8,0.04)', border: '1px solid rgba(234,179,8,0.22)' }}>
      <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4"
        style={{ backgroundColor: 'rgba(234,179,8,0.1)' }}>
        <AlertCircle size={28} className="text-amber-400" />
      </div>
      <h3 className="font-semibold text-lg mb-2" style={{ color: 'var(--text-primary)' }}>
        {isTr ? 'Veri alınamadı' : 'Could not retrieve data'}
      </h3>
      <p className="text-sm leading-relaxed max-w-md mx-auto mb-6" style={{ color: 'var(--text-secondary)' }}>
        {message}
      </p>
      <button onClick={onRetry}
        className="inline-flex items-center gap-2 font-semibold px-6 py-3 rounded-xl text-sm transition-all hover:opacity-90 active:scale-95"
        style={{ backgroundColor: '#00d980', color: '#000' }}>
        <RotateCcw size={15} />
        {isTr ? 'Tekrar Dene' : 'Try Again'}
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  GlassCard
// ─────────────────────────────────────────────────────────────────────────────
function GlassCard({ children, className = '', style = {}, glowColor = 'rgba(0,217,128,0.08)' }: {
  children: React.ReactNode; className?: string;
  style?: React.CSSProperties; glowColor?: string;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <div
      className={`rounded-2xl transition-all duration-300 ${className}`}
      style={{
        backgroundColor: 'var(--card-bg)',
        border: `1px solid ${hovered ? 'rgba(0,217,128,0.3)' : 'var(--card-border)'}`,
        backdropFilter: 'blur(14px)',
        boxShadow: hovered ? `0 10px 40px ${glowColor}, 0 2px 8px rgba(0,0,0,0.08)` : '0 2px 8px rgba(0,0,0,0.04)',
        transform: hovered ? 'translateY(-3px)' : 'translateY(0)',
        ...style,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {children}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  Main Page
// ─────────────────────────────────────────────────────────────────────────────
export function ScannerPage() {
  const {
    t, lang, theme, isAuthenticated, user,
    setShowAuthModal, setAuthModalMode,
    spendCredit, addScanResult, addToWatchlist, setCurrentPage,
  } = useApp();

  const [query, setQuery]           = useState('');
  const [loading, setLoading]       = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [result, setResult]         = useState<ScanResult | null>(null);
  const [error, setError]           = useState('');
  const [inputError, setInputError] = useState('');
  const [authWarning, setAuthWarning]     = useState(false);
  const [creditWarning, setCreditWarning] = useState(false);
  const [addedToWatch, setAddedToWatch]   = useState(false);
  const [lastQuery, setLastQuery]         = useState('');

  const isLight = theme === 'light';

  // Pure black/white contrast tokens for light mode
  const txtPrimary = '#000000';  // always max contrast for headings/numbers
  const txtBody    = isLight ? '#111827' : '#e4e4e7';
  const txtMuted   = isLight ? '#4b5563' : '#71717a';
  const inputBg    = isLight ? '#ffffff' : '#0f0f0f';
  const inputBord  = isLight ? '#d1d5db' : '#2a2a2a';
  const txtH1      = isLight ? '#000000' : '#ffffff'; // main heading

  // Log key on mount + pick up auto-search from AnalysisCenter
  useEffect(() => {
    console.log(
      GEMINI_KEY ? '%c[OzScan AI] 🔑 API key active.' : '%c[OzScan AI] ⚠️ No API key!',
      `color:${GEMINI_KEY ? '#22c55e' : '#f59e0b'};font-weight:bold`
    );
    // Auto-search when coming from Analysis Center
    const autoSearch = sessionStorage.getItem('ozscan_autosearch');
    if (autoSearch) {
      sessionStorage.removeItem('ozscan_autosearch');
      setQuery(autoSearch);
      // Only run if authenticated
      if (isAuthenticated && user && user.credits > 0) {
        setTimeout(() => {
          setLoading(true);
          setResult(null);
          executeScan(autoSearch);
        }, 200);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Internal scan runner — DB-first, cache second, AI only on force-refresh ──
  const executeScan = async (raw: string, forceRefresh = false) => {
    setError('');

    // ── STEP 1: Cache lookup (fastest) ────────────────────────────────────────
    if (!forceRefresh) {
      const cached = readScanCache(raw);
      if (cached.status === 'fresh') {
        console.log(`[OzScan AI] ⚡ Cache HIT for "${raw}"`);
        setResult(cached.result); setAddedToWatch(false); setLastQuery(raw);
        setLoading(false); setIsRefreshing(false);
        return;
      }
      if (cached.status === 'stale') {
        setResult(cached.result); setAddedToWatch(false); setLastQuery(raw);
        setLoading(false); setIsRefreshing(true);
        // Fall through to refresh
      }
    }

    // ── STEP 2: Brand database lookup ─────────────────────────────────────────
    const dbEntry = lookupBrand(raw);
    if (dbEntry && !forceRefresh) {
      console.log(`[OzScan AI] 🗄️ DB HIT for "${raw}" → ${dbEntry.brand}`);
      const sr = entryToScanResult(dbEntry, raw);
      writeScanCache(raw, sr);
      spendCredit(); addScanResult(sr);
      setResult(sr); setAddedToWatch(false); setLastQuery(raw);
      setLoading(false); setIsRefreshing(false);
      return;
    }

    // ── STEP 3: Not in DB — show informative message, NO Gemini call ──────────
    if (!dbEntry && !forceRefresh) {
      const isTr = lang === 'tr';
      setError(isTr
        ? `"${raw}" henüz veritabanımızda bulunmuyor. Araştırma ekibimize bildirdik, en kısa sürede eklenecektir.`
        : `"${raw}" is not yet in our database. We've notified our research team and it will be added shortly.`);
      setLoading(false); setIsRefreshing(false);
      console.log(`[OzScan AI] 🔍 "${raw}" not in DB — no AI call made`);
      return;
    }

    // ── STEP 4: Force refresh only — AI call (explicit user request) ──────────
    try {
      const data = await analyzeWithGemini(raw, lang);
      if (data.notCommercial) {
        setInputError(t('input_not_commercial'));
        setLoading(false); setIsRefreshing(false);
        return;
      }

      const sr: ScanResult = {
        id:               `scan_${Date.now()}`,
        brand:            raw,
        url:              raw.includes('.') ? raw : `${raw.toLowerCase().replace(/\s+/g, '')}.com`,
        date:             new Date().toISOString(),
        supplyChainScore: data.supplyChainScore ?? 50,
        carbonScore:      data.carbonScore      ?? 50,
        laborGrade:       data.laborGrade       ?? 'C',
        sentimentScore:   data.sentimentScore   ?? 50,
        overallScore:     data.overallScore     ?? 50,
        carbonEstimate:   data.carbonEstimate   ?? 'N/A',
        summary:          data.summary          ?? '',
        strengths:        data.strengths        ?? [],
        risks:            data.risks            ?? [],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        trustScore:       (data as any).trustScore      ?? 60,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        biggestWeakness:  (data as any).biggestWeakness ?? '',
      };

      // Write to 30-day cache
      writeScanCache(raw, sr);

      spendCredit();
      addScanResult(sr);
      setResult(sr);
      setAddedToWatch(false);
      setLastQuery(raw);
      console.log('%c[OzScan AI] ✅ Result displayed', 'color:#22c55e;font-weight:bold');
    } catch (err) {
      const msg = friendlyError(err, lang);
      console.error('[OzScan AI] ❌ Scan error:', err);
      // Only show error if we have no cached result to show
      if (!result) setError(msg);
    }

    setLoading(false);
    setIsRefreshing(false);
  };

  const runScan = async (raw: string, forceRefresh = false) => {
    setLoading(true);
    if (!forceRefresh) setResult(null);
    await executeScan(raw, forceRefresh);
  };

  // ── Handle form submit ───────────────────────────────────────────────────────
  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = query.trim();
    setInputError(''); setAuthWarning(false); setCreditWarning(false); setError('');
    if (!raw) return;

    const isUrl       = /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(raw);
    const isBrandName = raw.replace(/\s/g, '').length >= 3 && /[a-zA-ZğüşıöçĞÜŞİÖÇ]{3,}/.test(raw);

    if (!isUrl && !isBrandName) { setInputError(t('input_invalid')); return; }
    if (!isAuthenticated)       { setAuthWarning(true); return; }
    if (!user || user.credits <= 0) { setCreditWarning(true); return; }

    // Apply smart URL normalization — extract clean brandKey for DB lookup
    const { brandKey } = normalizeInput(raw);
    const searchKey = brandKey.trim().length >= 2 ? brandKey.trim() : raw;
    console.log(`[OzScan AI] 🔀 Input "${raw}" → searchKey "${searchKey}"`);

    await runScan(searchKey);
  };

  const handleRetry   = () => { setError(''); if (lastQuery) runScan(lastQuery, true); };
  const handleRefresh = () => { if (lastQuery) runScan(lastQuery, true); };

  const radarData = result ? [
    { subject: t('chart_supply'),    val: result.supplyChainScore },
    { subject: t('chart_carbon'),    val: result.carbonScore },
    { subject: t('chart_labor'),
      val: result.laborGrade === 'A' ? 90 : result.laborGrade === 'B' ? 75 :
           result.laborGrade === 'C' ? 60 : result.laborGrade === 'D' ? 40 : 20 },
    { subject: t('chart_sentiment'), val: result.sentimentScore },
    { subject: t('chart_overall'),   val: result.overallScore },
  ] : [];

  const gradeColor: Record<string, string> = {
    A: '#00d980', B: '#3b82f6', C: '#eab308', D: '#f97316', F: '#ef4444',
  };
  const overallColor = result
    ? result.overallScore >= 80 ? '#00d980' : result.overallScore >= 60 ? '#3b82f6'
    : result.overallScore >= 40 ? '#eab308' : '#ef4444'
    : '';

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg-base)', paddingTop: 64 }}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">

        {/* ── Header ── */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold" style={{ color: txtH1 }}>{t('scanner_title')}</h1>
          <p className="mt-1" style={{ color: txtMuted }}>{t('scanner_desc')}</p>
        </div>

        {/* ── Search Form ── */}
        <form onSubmit={handleScan} className="mb-6">
          <div className="flex gap-3">
            <div className="flex-1 relative">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2" style={{ color: txtMuted }} />
              <input
                value={query}
                onChange={e => { setQuery(e.target.value); if (inputError) setInputError(''); }}
                placeholder={t('scanner_placeholder')}
                className="w-full rounded-xl pl-12 pr-4 py-4 text-base outline-none transition-all placeholder:opacity-40"
                style={{
                  backgroundColor: inputBg,
                  border: `1px solid ${inputError ? '#ef4444' : inputBord}`,
                  color: txtH1,
                  boxShadow: inputError ? '0 0 0 3px rgba(239,68,68,0.1)' : 'none',
                }}
              />
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="flex items-center gap-2 font-bold px-6 py-4 rounded-xl min-w-[140px] justify-center transition-all hover:opacity-90 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ backgroundColor: '#00d980', color: '#000' }}
            >
              {loading && !isRefreshing
                ? <><div className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />{t('scanner_scanning')}</>
                : <><Zap size={18} />{t('scanner_btn')}</>}
            </button>
          </div>
          <p className="text-xs mt-2 ml-1" style={{ color: txtMuted }}>
            {user ? `${user.credits} ${lang === 'tr' ? 'kredi mevcut' : 'credits'} · ` : ''}
            {t('scanner_cost')}
          </p>
          {inputError && (
            <div className="flex items-center gap-2 mt-3 text-sm rounded-xl px-4 py-3"
              style={{ backgroundColor: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', color: '#ef4444' }}>
              <AlertCircle size={15} className="flex-shrink-0" />
              {inputError}
            </div>
          )}
        </form>

        {/* ── Auth Warning ── */}
        {authWarning && (
          <div className="rounded-xl p-4 mb-6 flex items-center justify-between"
            style={{ backgroundColor: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.25)' }}>
            <div className="flex items-center gap-2">
              <AlertCircle size={16} style={{ color: '#eab308' }} />
              <span className="text-sm" style={{ color: '#eab308' }}>{t('scanner_auth_required')}</span>
            </div>
            <button onClick={() => { setAuthModalMode('login'); setShowAuthModal(true); }}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg transition-all hover:opacity-90"
              style={{ backgroundColor: '#eab308', color: '#000' }}>
              {t('nav_login')}
            </button>
          </div>
        )}

        {/* ── Credit Warning ── */}
        {creditWarning && (
          <div className="rounded-xl p-4 mb-6 flex items-center justify-between"
            style={{ backgroundColor: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}>
            <div className="flex items-center gap-2">
              <AlertCircle size={16} style={{ color: '#ef4444' }} />
              <span className="text-sm" style={{ color: '#ef4444' }}>{t('scanner_credit_required')}</span>
            </div>
            <button onClick={() => setCurrentPage('pricing')}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg"
              style={{ backgroundColor: '#ef4444', color: '#fff' }}>
              {t('settings_buy_credits')}
            </button>
          </div>
        )}

        {/* ── Error ── */}
        {error && !loading && <ErrorPanel message={error} onRetry={handleRetry} lang={lang} />}

        {/* ── Smart refresh banner (stale cache refresh running in background) ── */}
        {isRefreshing && (
          <div className="rounded-xl px-4 py-3 mb-6 flex items-center gap-3"
            style={{ backgroundColor: 'rgba(0,217,128,0.08)', border: '1px solid rgba(0,217,128,0.2)' }}>
            <RefreshCw size={15} className="text-green-400 animate-spin flex-shrink-0" />
            <p className="text-sm" style={{ color: '#00d980' }}>
              {lang === 'tr'
                ? 'Veriler güncelleniyor, en taze raporlar çekiliyor…'
                : 'Refreshing — fetching the latest reports…'}
            </p>
          </div>
        )}

        {/* ── Loading (full scan, not refresh) ── */}
        {loading && !result && !isRefreshing && (
          <SmartLoadingPanel lang={lang} brand={query || '…'} isRefresh={false} />
        )}
        {loading && isRefreshing && (
          <SmartLoadingPanel lang={lang} brand={query || '…'} isRefresh={true} />
        )}

        {/* ── Results ── */}
        {result && !loading && (
          <div className="space-y-5">

            {/* Header row */}
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3 flex-wrap">
                <h2 className="text-xl font-bold" style={{ color: txtH1 }}>
                  {t('scanner_results')} — {result.brand}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {/* Refresh button */}
                <button
                  onClick={handleRefresh}
                  className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-all hover:opacity-80"
                  style={{ border: `1px solid ${isLight ? '#d1d5db' : '#3f3f46'}`, color: txtMuted }}
                  title={lang === 'tr' ? 'Veriyi Yenile' : 'Refresh Data'}
                >
                  <RefreshCw size={12} />
                  {lang === 'tr' ? 'Yenile' : 'Refresh'}
                </button>
                {/* Watchlist button */}
                <button
                  onClick={() => { if (result) { addToWatchlist(result.brand); setAddedToWatch(true); } }}
                  disabled={addedToWatch}
                  className="flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg transition-all disabled:opacity-50 hover:opacity-80"
                  style={{ border: `1px solid ${isLight ? '#d1d5db' : '#3f3f46'}`, color: addedToWatch ? '#00d980' : txtMuted }}
                >
                  {addedToWatch ? <CheckCircle size={14} style={{ color: '#00d980' }} /> : <Plus size={14} />}
                  {addedToWatch ? t('watch_add') + ' ✓' : t('nav_watchlist')}
                </button>
              </div>
            </div>

            {/* Overall score card */}
            <GlassCard style={{ padding: '1.5rem' }}>
              <div className="flex items-center gap-6">
                <div className="text-center flex-shrink-0">
                  <div className="text-5xl font-black" style={{ color: overallColor }}>{result.overallScore}</div>
                  <div className="text-xs mt-1" style={{ color: txtMuted }}>{t('scanner_overall')}</div>
                </div>
                <p className="text-sm leading-relaxed flex-1" style={{ color: txtBody }}>{result.summary}</p>
              </div>
            </GlassCard>

            {/* Score metric cards — 5 metrics in responsive grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              {[
                { icon: Shield, label: lang === 'tr' ? 'Tedarik Zinciri' : 'Supply Chain', value: result.supplyChainScore, sub: undefined,             type: 'score' },
                { icon: Leaf,   label: lang === 'tr' ? 'Karbon Skoru'   : 'Carbon Score', value: result.carbonScore,      sub: result.carbonEstimate, type: 'score' },
                { icon: Scale,  label: lang === 'tr' ? 'İşçi Hakları'   : 'Labor Rights', value: result.laborGrade,       sub: undefined,             type: 'grade' },
                { icon: Star,   label: lang === 'tr' ? 'Kullanıcı Duygu': 'Sentiment',    value: result.sentimentScore,   sub: undefined,             type: 'score' },
                { icon: Shield, label: lang === 'tr' ? 'Güven Puanı'    : 'Trust Score',  value: result.trustScore,       sub: undefined,             type: 'trust' },
              ].map(({ icon: Icon, label, value, sub, type }) => {
                const isTrustScore = type === 'trust';
                const trustColor = isTrustScore
                  ? (value as number) >= 80 ? '#00d980' : (value as number) >= 60 ? '#3b82f6' : (value as number) >= 40 ? '#eab308' : '#ef4444'
                  : '#00d980';
                return (
                  <GlassCard key={label} style={{ padding: '1.25rem', textAlign: 'center' }}
                    glowColor={isTrustScore ? `${trustColor}20` : undefined}>
                    <Icon size={20} style={{ color: isTrustScore ? trustColor : '#00d980', margin: '0 auto 8px' }} />
                    <div className="text-3xl font-black mb-1"
                      style={{ color: type === 'grade' ? (gradeColor[value as string] ?? txtPrimary) : isTrustScore ? trustColor : txtPrimary }}>
                      {value}
                    </div>
                    {sub && <div className="text-xs mb-1" style={{ color: txtMuted }}>{sub}</div>}
                    <div className="text-xs" style={{ color: txtMuted }}>{label}</div>
                  </GlassCard>
                );
              })}
            </div>

            {/* Biggest Weakness card */}
            {result.biggestWeakness && (
              <GlassCard
                glowColor="rgba(239,68,68,0.12)"
                style={{ padding: '1.25rem', backgroundColor: 'rgba(239,68,68,0.04)', borderColor: 'rgba(239,68,68,0.2)' }}
              >
                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 mt-0.5">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center"
                      style={{ backgroundColor: 'rgba(239,68,68,0.15)' }}>
                      <AlertCircle size={16} style={{ color: '#ef4444' }} />
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: '#ef4444' }}>
                      {lang === 'tr' ? '⚠️ En Zayıf Nokta' : '⚠️ Biggest Weakness'}
                    </div>
                    <p className="text-sm leading-relaxed" style={{ color: txtBody }}>{result.biggestWeakness}</p>
                  </div>
                </div>
              </GlassCard>
            )}

            {/* Radar + Score bars */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <GlassCard style={{ padding: '1.5rem' }}>
                <h3 className="font-semibold mb-4" style={{ color: txtH1 }}>{t('chart_brand_comparison')}</h3>
                <ResponsiveContainer width="100%" height={220}>
                  <RadarChart data={radarData}>
                    <PolarGrid stroke={isLight ? '#e0e0e0' : '#27272a'} />
                    <PolarAngleAxis dataKey="subject" tick={{ fill: txtMuted, fontSize: 11 }} />
                    <Radar dataKey="val" stroke="#00d980" fill="#00d980" fillOpacity={0.15} />
                  </RadarChart>
                </ResponsiveContainer>
              </GlassCard>

              <GlassCard style={{ padding: '1.5rem' }}>
                <h3 className="font-semibold mb-4" style={{ color: txtH1 }}>{t('scanner_results')}</h3>
                <div className="space-y-4">
                  <AnimatedScoreBar label={t('scanner_supply_score')}   score={result.supplyChainScore} isLight={isLight} />
                  <AnimatedScoreBar label={t('scanner_carbon_est')}     score={result.carbonScore}      isLight={isLight} />
                  <AnimatedScoreBar label={t('scanner_sentiment_live')} score={result.sentimentScore}   isLight={isLight} />
                  <AnimatedScoreBar label={t('scanner_overall')}        score={result.overallScore}     isLight={isLight} />
                </div>
              </GlassCard>
            </div>

            {/* Strengths & Risks */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <GlassCard glowColor="rgba(0,217,128,0.12)"
                style={{ padding: '1.5rem', backgroundColor: 'rgba(0,217,128,0.04)', borderColor: 'rgba(0,217,128,0.2)' }}>
                <h3 className="font-semibold flex items-center gap-2 mb-4" style={{ color: '#00d980' }}>
                  <TrendingUp size={16} /> {t('scanner_strengths')}
                </h3>
                <ul className="space-y-2">
                  {result.strengths.map((s, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm" style={{ color: txtBody }}>
                      <CheckCircle size={14} style={{ color: '#00d980', marginTop: 2, flexShrink: 0 }} />
                      {s}
                    </li>
                  ))}
                </ul>
              </GlassCard>

              <GlassCard glowColor="rgba(239,68,68,0.1)"
                style={{ padding: '1.5rem', backgroundColor: 'rgba(239,68,68,0.04)', borderColor: 'rgba(239,68,68,0.2)' }}>
                <h3 className="font-semibold flex items-center gap-2 mb-4" style={{ color: '#ef4444' }}>
                  <AlertCircle size={16} /> {t('scanner_risks')}
                </h3>
                <ul className="space-y-2">
                  {result.risks.map((r, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm" style={{ color: txtBody }}>
                      <AlertCircle size={14} style={{ color: '#ef4444', marginTop: 2, flexShrink: 0 }} />
                      {r}
                    </li>
                  ))}
                </ul>
              </GlassCard>
            </div>

            {/* Navigation footer */}
            <div className="flex justify-end pt-2">
              <button
                onClick={() => setCurrentPage('home')}
                className="flex items-center gap-2 text-sm px-4 py-2 rounded-lg transition-all hover:opacity-80"
                style={{ border: `1px solid var(--card-border)`, color: txtMuted }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLElement).style.borderColor = 'rgba(0,217,128,0.4)';
                  (e.currentTarget as HTMLElement).style.color = '#00d980';
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLElement).style.borderColor = 'var(--card-border)';
                  (e.currentTarget as HTMLElement).style.color = txtMuted;
                }}
              >
                <X size={14} />
                {lang === 'tr' ? 'Ana Sayfaya Dön' : 'Back to Home'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
