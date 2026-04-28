import { useState, useEffect } from 'react';
import { Zap, AlertCircle, Shield, Leaf, Scale, Star, Trophy, RotateCcw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { RadarChart, Radar, PolarGrid, PolarAngleAxis, ResponsiveContainer, Legend } from 'recharts';
import { geminiCascadeFetch, extractJson, friendlyError } from '../services/gemini';

// ─────────────────────────────────────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────────────────────────────────────
interface BattleResult {
  brand: string;
  supplyChainScore: number;
  carbonScore: number;
  laborGrade: string;
  sentimentScore: number;
  overallScore: number;
  notCommercial?: boolean;
}

interface BattlePair {
  a: BattleResult;
  b: BattleResult;
  winnerSummary: string[]; // 2-bullet AI explanation
}

// ─────────────────────────────────────────────────────────────────────────────
//  Input validation
// ─────────────────────────────────────────────────────────────────────────────
function isValidInput(val: string) {
  return /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(val) ||
    (val.replace(/\s/g, '').length >= 3 && /[a-zA-ZğüşıöçĞÜŞİÖÇ]{3,}/.test(val));
}

// ─────────────────────────────────────────────────────────────────────────────
//  Gemini comparison — scores + AI winner rationale in one call
// ─────────────────────────────────────────────────────────────────────────────
async function geminiCompareBrands(
  a: string, b: string, lang: string,
): Promise<BattlePair> {
  const isTr = lang === 'tr';

  const langInstruction = isTr
    ? `ZORUNLU DİL KURALI: winnerSummary alanındaki tüm metinler KESİNLİKLE TÜRKÇE olmalıdır. Hiçbir İngilizce kelime kullanma.`
    : `LANGUAGE RULE: Write winnerSummary text in English.`;

  const prompt = `Sen bir kurumsal sürdürülebilirlik ve ESG analiz uzmanısın.

${langInstruction}

"${a}" ve "${b}" markalarını karşılaştır.

Her ikisinin de gerçek ticari marka olduğunu doğrula. Gerçek değilse (anlamsız metin, tek karakter), notCommercial:true yap.

SADECE bu JSON'ı döndür (markdown yok, kod bloğu yok):
{
  "brandA": {
    "brand": "${a}",
    "notCommercial": false,
    "supplyChainScore": <0-100>,
    "carbonScore": <0-100>,
    "laborGrade": "<A|B|C|D|F>",
    "sentimentScore": <0-100>,
    "overallScore": <0-100>
  },
  "brandB": {
    "brand": "${b}",
    "notCommercial": false,
    "supplyChainScore": <0-100>,
    "carbonScore": <0-100>,
    "laborGrade": "<A|B|C|D|F>",
    "sentimentScore": <0-100>,
    "overallScore": <0-100>
  },
  "winnerSummary": [
    "<${isTr ? 'Türkçe' : 'English'}: Daha yüksek puanlı markanın etik/sürdürülebilirlik açısından neden öne çıktığının temel nedeni>",
    "<${isTr ? 'Türkçe' : 'English'}: Farkın en belirgin olduğu ESG metriği>"
  ]
}
Kamuya açık ESG verileri esas alınmalıdır. Puanlar 5 puan içindeyse berabere sayılır ve winnerSummary'de açıkla.
SADECE JSON döndür.`;

  const text = await geminiCascadeFetch(prompt, 1024);
  const parsed = extractJson<{
    brandA: Partial<BattleResult> & { notCommercial?: boolean };
    brandB: Partial<BattleResult> & { notCommercial?: boolean };
    winnerSummary?: string[];
  }>(text);

  const ra: BattleResult = {
    brand: a,
    supplyChainScore: parsed.brandA?.supplyChainScore ?? 50,
    carbonScore:      parsed.brandA?.carbonScore      ?? 50,
    laborGrade:       parsed.brandA?.laborGrade       ?? 'C',
    sentimentScore:   parsed.brandA?.sentimentScore   ?? 50,
    overallScore:     parsed.brandA?.overallScore     ?? 50,
    notCommercial:    parsed.brandA?.notCommercial    ?? false,
  };
  const rb: BattleResult = {
    brand: b,
    supplyChainScore: parsed.brandB?.supplyChainScore ?? 50,
    carbonScore:      parsed.brandB?.carbonScore      ?? 50,
    laborGrade:       parsed.brandB?.laborGrade       ?? 'C',
    sentimentScore:   parsed.brandB?.sentimentScore   ?? 50,
    overallScore:     parsed.brandB?.overallScore     ?? 50,
    notCommercial:    parsed.brandB?.notCommercial    ?? false,
  };

  return {
    a: ra,
    b: rb,
    winnerSummary: parsed.winnerSummary ?? [],
  };
}

function laborToNum(g: string) {
  return g === 'A' ? 90 : g === 'B' ? 75 : g === 'C' ? 60 : g === 'D' ? 40 : 20;
}

// ─────────────────────────────────────────────────────────────────────────────
//  AnimatedBar
// ─────────────────────────────────────────────────────────────────────────────
function AnimatedBar({ pct, color }: { pct: number; color: string }) {
  const [w, setW] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setW(pct), 100);
    return () => clearTimeout(t);
  }, [pct]);
  return (
    <div className="h-full rounded-full transition-all duration-700 ease-out"
      style={{ width: `${w}%`, backgroundColor: color }} />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  GlassCard
// ─────────────────────────────────────────────────────────────────────────────
function GlassCard({ children, style = {}, glowColor = 'rgba(0,217,128,0.08)' }: {
  children: React.ReactNode; style?: React.CSSProperties; glowColor?: string;
}) {
  const [hov, setHov] = useState(false);
  return (
    <div
      className="rounded-2xl transition-all duration-300"
      style={{
        backgroundColor: 'var(--card-bg)',
        border: `1px solid ${hov ? 'rgba(0,217,128,0.3)' : 'var(--card-border)'}`,
        backdropFilter: 'blur(14px)',
        boxShadow: hov ? `0 10px 40px ${glowColor}` : '0 2px 8px rgba(0,0,0,0.04)',
        transform: hov ? 'translateY(-2px)' : 'none',
        ...style,
      }}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
    >
      {children}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  Loading panel
// ─────────────────────────────────────────────────────────────────────────────
function BattleLoadingPanel({ a, b, lang }: { a: string; b: string; lang: string }) {
  const [phase, setPhase] = useState(0);
  const isTr = lang === 'tr';
  const phases = isTr
    ? ['İki marka eş zamanlı taranıyor…', 'Global ESG veritabanları inceleniyor…', 'Etik karşılaştırma yapılıyor…', 'AI özeti hazırlanıyor…']
    : ['Scanning both brands simultaneously…', 'Reviewing global ESG databases…', 'Running ethical comparison…', 'Generating AI summary…'];

  useEffect(() => {
    const i = setInterval(() => setPhase(p => (p + 1) % phases.length), 2500);
    return () => clearInterval(i);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="rounded-2xl p-10 text-center mb-6"
      style={{ background: 'linear-gradient(135deg, rgba(0,217,128,0.04), transparent)', border: '1px solid rgba(0,217,128,0.15)', backdropFilter: 'blur(14px)' }}>
      <div className="flex items-center justify-center gap-8 mb-6">
        {[{ label: a, color: '#00d980', dur: '1.1s' }, { label: b, color: '#3b82f6', dur: '0.9s' }].map((item, idx) => (
          <div key={idx} className="text-center">
            <div className="relative w-14 h-14 mx-auto mb-2">
              <div className="absolute inset-0 border-4 rounded-full" style={{ borderColor: `${item.color}18` }} />
              <div className="absolute inset-0 border-4 border-transparent rounded-full animate-spin"
                style={{ borderTopColor: item.color, animationDuration: item.dur }} />
            </div>
            <p className="text-xs font-semibold truncate max-w-[90px]" style={{ color: item.color }}>{item.label}</p>
          </div>
        ))}
      </div>
      <p className="font-semibold text-lg mb-2" style={{ color: 'var(--text-primary)' }}>
        {isTr ? 'Karşılaştırma Yapılıyor' : 'Running Comparison'}
      </p>
      <p key={phase} className="text-sm animate-pulse" style={{ color: 'var(--text-secondary)' }}>{phases[phase]}</p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  Error panel
// ─────────────────────────────────────────────────────────────────────────────
function BattleErrorPanel({ message, onRetry, lang }: { message: string; onRetry: () => void; lang: string }) {
  const isTr = lang === 'tr';
  return (
    <div className="rounded-2xl p-8 mb-6 text-center"
      style={{ background: 'rgba(234,179,8,0.04)', border: '1px solid rgba(234,179,8,0.22)' }}>
      <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4"
        style={{ backgroundColor: 'rgba(234,179,8,0.1)' }}>
        <AlertCircle size={24} className="text-amber-400" />
      </div>
      <h3 className="font-semibold text-lg mb-2" style={{ color: 'var(--text-primary)' }}>
        {isTr ? 'Veri alınamadı' : 'Could not retrieve data'}
      </h3>
      <p className="text-sm leading-relaxed max-w-sm mx-auto mb-5" style={{ color: 'var(--text-secondary)' }}>{message}</p>
      <button onClick={onRetry}
        className="inline-flex items-center gap-2 font-semibold px-5 py-2.5 rounded-xl text-sm transition-all hover:opacity-90 active:scale-95"
        style={{ backgroundColor: '#00d980', color: '#000' }}>
        <RotateCcw size={14} />
        {isTr ? 'Tekrar Dene' : 'Try Again'}
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  Page
// ─────────────────────────────────────────────────────────────────────────────
export function BattlePage() {
  const { t, lang, theme, isAuthenticated, user, setShowAuthModal, setAuthModalMode, spendCredit, setCurrentPage } = useApp();

  const [brandA, setBrandA]       = useState('');
  const [brandB, setBrandB]       = useState('');
  const [errA, setErrA]           = useState('');
  const [errB, setErrB]           = useState('');
  const [apiError, setApiError]   = useState('');
  const [loading, setLoading]     = useState(false);
  const [pair, setPair]           = useState<BattlePair | null>(null);
  const [authWarn, setAuthWarn]   = useState(false);
  const [creditWarn, setCreditWarn] = useState(false);

  const isLight     = theme === 'light';
  const txtPrimary  = isLight ? '#000000' : '#ffffff';
  const txtBody     = isLight ? '#111827' : '#e4e4e7';
  const txtMuted    = isLight ? '#555555' : '#71717a';
  const cardBorder  = isLight ? '#e5e7eb' : '#1c1c1c';
  const inputBg     = isLight ? '#ffffff' : '#0f0f0f';
  const inputBorder = isLight ? '#d1d5db' : '#2a2a2a';
  const gradeColor: Record<string, string> = { A: '#00d980', B: '#3b82f6', C: '#eab308', D: '#f97316', F: '#ef4444' };

  const runCompare = async (a: string, b: string) => {
    setLoading(true); setPair(null); setApiError('');
    try {
      const result = await geminiCompareBrands(a, b, lang);
      if (result.a.notCommercial) { setErrA(t('input_not_commercial')); }
      if (result.b.notCommercial) { setErrB(t('input_not_commercial')); }
      if (result.a.notCommercial || result.b.notCommercial) { setLoading(false); return; }
      spendCredit(); spendCredit();
      setPair(result);
    } catch (err) {
      setApiError(friendlyError(err, lang));
      console.error('[OzScan Battle] ❌', err);
    }
    setLoading(false);
  };

  const handleCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    let ok = true;
    if (!isValidInput(brandA.trim())) { setErrA(t('input_invalid')); ok = false; } else { setErrA(''); }
    if (!isValidInput(brandB.trim())) { setErrB(t('input_invalid')); ok = false; } else { setErrB(''); }
    if (!ok) return;
    setAuthWarn(false); setCreditWarn(false); setApiError('');
    if (!isAuthenticated) { setAuthWarn(true); return; }
    if (!user || user.credits < 2) { setCreditWarn(true); return; }
    await runCompare(brandA.trim(), brandB.trim());
  };

  const handleRetry = () => { setApiError(''); if (brandA && brandB) runCompare(brandA.trim(), brandB.trim()); };

  const GAP = 5;
  const winner = pair
    ? Math.abs(pair.a.overallScore - pair.b.overallScore) < GAP ? 'tie'
    : pair.a.overallScore > pair.b.overallScore ? pair.a.brand : pair.b.brand
    : null;

  const radarData = pair ? [
    { subject: t('chart_supply'),    A: pair.a.supplyChainScore, B: pair.b.supplyChainScore },
    { subject: t('chart_carbon'),    A: pair.a.carbonScore,      B: pair.b.carbonScore },
    { subject: t('chart_labor'),     A: laborToNum(pair.a.laborGrade), B: laborToNum(pair.b.laborGrade) },
    { subject: t('chart_sentiment'), A: pair.a.sentimentScore,   B: pair.b.sentimentScore },
    { subject: t('chart_overall'),   A: pair.a.overallScore,     B: pair.b.overallScore },
  ] : [];

  const metrics = pair ? [
    { label: t('scanner_supply_score'),   icon: Shield, a: pair.a.supplyChainScore, b: pair.b.supplyChainScore },
    { label: t('scanner_carbon_est'),     icon: Leaf,   a: pair.a.carbonScore,      b: pair.b.carbonScore },
    { label: t('scanner_sentiment_live'), icon: Star,   a: pair.a.sentimentScore,   b: pair.b.sentimentScore },
    { label: t('scanner_overall'),        icon: Zap,    a: pair.a.overallScore,     b: pair.b.overallScore },
  ] : [];

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg-base)', paddingTop: 64 }}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">

        {/* ── Header ── */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold" style={{ color: txtPrimary }}>{t('battle_title')}</h1>
          <p className="mt-1 text-base" style={{ color: txtMuted }}>{t('battle_desc')}</p>
        </div>

        {/* ── Form ── */}
        <GlassCard style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
          <form onSubmit={handleCompare}>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-4 items-start">

              {/* Brand A */}
              <div>
                <label className="block text-sm font-medium mb-2" style={{ color: txtMuted }}>{t('battle_brand_a')}</label>
                <input value={brandA}
                  onChange={e => { setBrandA(e.target.value); if (errA) setErrA(''); }}
                  placeholder="Nike, Tesla, H&M…"
                  className="w-full rounded-xl px-4 py-3 text-sm outline-none"
                  style={{ backgroundColor: inputBg, border: `1px solid ${errA ? '#ef4444' : inputBorder}`, color: txtPrimary }}
                />
                {errA && <p className="flex items-center gap-1 text-xs mt-1.5" style={{ color: '#ef4444' }}><AlertCircle size={11} />{errA}</p>}
              </div>

              <div className="flex items-center justify-center sm:pt-7">
                <div className="font-black text-xl w-12 h-12 flex items-center justify-center rounded-xl"
                  style={{ backgroundColor: isLight ? '#f3f4f6' : '#1a1a1a', border: `1px solid ${cardBorder}`, color: txtMuted }}>
                  VS
                </div>
              </div>

              {/* Brand B */}
              <div>
                <label className="block text-sm font-medium mb-2" style={{ color: txtMuted }}>{t('battle_brand_b')}</label>
                <input value={brandB}
                  onChange={e => { setBrandB(e.target.value); if (errB) setErrB(''); }}
                  placeholder="Adidas, Ford, Zara…"
                  className="w-full rounded-xl px-4 py-3 text-sm outline-none"
                  style={{ backgroundColor: inputBg, border: `1px solid ${errB ? '#ef4444' : inputBorder}`, color: txtPrimary }}
                />
                {errB && <p className="flex items-center gap-1 text-xs mt-1.5" style={{ color: '#ef4444' }}><AlertCircle size={11} />{errB}</p>}
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || !brandA.trim() || !brandB.trim()}
              className="mt-5 w-full flex items-center justify-center gap-2 font-bold py-4 rounded-xl transition-all disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90 active:scale-[0.99]"
              style={{ background: 'linear-gradient(135deg, #00d980, #00b86a)', color: '#000' }}
            >
              {loading
                ? <><div className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />{t('scanner_scanning')}</>
                : <><Zap size={18} />{t('battle_compare')}</>}
            </button>
            <p className="text-xs mt-2 text-center" style={{ color: txtMuted }}>
              {user ? `${user.credits} ${t('nav_credits')} · ` : ''}
              {lang === 'tr' ? '2 kredi harcar' : 'costs 2 credits'}
            </p>
          </form>
        </GlassCard>

        {/* Warnings */}
        {authWarn && (
          <div className="rounded-xl p-4 mb-6 flex items-center justify-between"
            style={{ backgroundColor: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.25)' }}>
            <div className="flex items-center gap-2">
              <AlertCircle size={16} style={{ color: '#eab308' }} />
              <span className="text-sm" style={{ color: '#eab308' }}>{t('scanner_auth_required')}</span>
            </div>
            <button onClick={() => { setAuthModalMode('login'); setShowAuthModal(true); }}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg"
              style={{ backgroundColor: '#eab308', color: '#000' }}>
              {t('nav_login')}
            </button>
          </div>
        )}

        {creditWarn && (
          <div className="rounded-xl p-4 mb-6 flex items-center justify-between"
            style={{ backgroundColor: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}>
            <div className="flex items-center gap-2">
              <AlertCircle size={16} style={{ color: '#ef4444' }} />
              <span className="text-sm" style={{ color: '#ef4444' }}>
                {t('scanner_credit_required')} {lang === 'tr' ? '(2 kredi gerekli)' : '(2 credits required)'}
              </span>
            </div>
            <button onClick={() => setCurrentPage('pricing')}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg"
              style={{ backgroundColor: '#ef4444', color: '#fff' }}>
              {t('settings_buy_credits')}
            </button>
          </div>
        )}

        {loading && <BattleLoadingPanel a={brandA} b={brandB} lang={lang} />}
        {apiError && !loading && <BattleErrorPanel message={apiError} onRetry={handleRetry} lang={lang} />}

        {/* ── Results ── */}
        {pair && !loading && (
          <div className="space-y-5">

            {/* Winner banner */}
            <GlassCard
              glowColor={winner !== 'tie' ? 'rgba(234,179,8,0.15)' : 'rgba(100,100,100,0.08)'}
              style={{ padding: '1.25rem' }}>
              <div className="flex items-center gap-4">
                <Trophy size={28} style={{ color: winner !== 'tie' ? '#eab308' : txtMuted, flexShrink: 0 }} />
                <div>
                  <div className="font-bold text-lg" style={{ color: txtPrimary }}>
                    {winner === 'tie'
                      ? t('battle_tie')
                      : `🏆 ${t('battle_winner')}: ${winner}`}
                  </div>
                  <div className="text-sm" style={{ color: txtMuted }}>
                    {pair.a.overallScore} vs {pair.b.overallScore} — {t('scanner_overall')}
                    {winner === 'tie' && (
                      <span className="ml-2 text-xs" style={{ color: txtMuted }}>
                        ({lang === 'tr' ? 'Fark < 5 puan' : 'Gap < 5 pts'})
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </GlassCard>

            {/* AI Winner Summary — 2-bullet explanation */}
            {pair.winnerSummary.length > 0 && (
              <GlassCard
                glowColor="rgba(59,130,246,0.1)"
                style={{ padding: '1.25rem', backgroundColor: 'rgba(59,130,246,0.04)', borderColor: 'rgba(59,130,246,0.2)' }}>
                <h3 className="font-semibold flex items-center gap-2 mb-3" style={{ color: '#3b82f6', fontSize: 14 }}>
                  🤖 {lang === 'tr' ? 'Gemini AI Analizi' : 'Gemini AI Analysis'}
                </h3>
                <ul className="space-y-2">
                  {pair.winnerSummary.map((bullet, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm" style={{ color: txtBody }}>
                      <span className="mt-0.5 flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold"
                        style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#3b82f6' }}>{i + 1}</span>
                      {bullet}
                    </li>
                  ))}
                </ul>
              </GlassCard>
            )}

            {/* Radar */}
            <GlassCard style={{ padding: '1.5rem' }}>
              <h3 className="font-semibold mb-4" style={{ color: txtPrimary }}>{t('chart_brand_comparison')}</h3>
              <ResponsiveContainer width="100%" height={280}>
                <RadarChart data={radarData}>
                  <PolarGrid stroke={isLight ? '#e0e0e0' : '#27272a'} />
                  <PolarAngleAxis dataKey="subject" tick={{ fill: txtMuted, fontSize: 11 }} />
                  <Radar name={pair.a.brand} dataKey="A" stroke="#00d980" fill="#00d980" fillOpacity={0.14} />
                  <Radar name={pair.b.brand} dataKey="B" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.14} />
                  <Legend wrapperStyle={{ color: txtMuted, fontSize: 12 }} />
                </RadarChart>
              </ResponsiveContainer>
            </GlassCard>

            {/* Metric bars */}
            <GlassCard style={{ padding: '1.5rem' }}>
              {metrics.map(({ label, icon: Icon, a, b }) => {
                const total = a + b || 1;
                const aW = a > b + 2, bW = b > a + 2;
                return (
                  <div key={label} className="mb-4 last:mb-0">
                    <div className="flex items-center gap-2 mb-1.5">
                      <Icon size={13} style={{ color: txtMuted }} />
                      <span className="text-sm" style={{ color: txtMuted }}>{label}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-bold w-8 text-right" style={{ color: aW ? '#00d980' : txtPrimary }}>{a}</span>
                      <div className="flex-1 flex gap-0.5 h-3 rounded-full overflow-hidden"
                        style={{ backgroundColor: isLight ? '#f3f4f6' : '#1a1a1a' }}>
                        <AnimatedBar pct={(a / total) * 100} color="#00d980" />
                        <AnimatedBar pct={(b / total) * 100} color="#3b82f6" />
                      </div>
                      <span className="text-sm font-bold w-8" style={{ color: bW ? '#3b82f6' : txtPrimary }}>{b}</span>
                    </div>
                    <div className="flex justify-between text-xs mt-0.5 px-11" style={{ color: txtMuted }}>
                      <span>{pair.a.brand}</span>
                      <span>{pair.b.brand}</span>
                    </div>
                  </div>
                );
              })}
            </GlassCard>

            {/* Labor grades */}
            <div className="grid grid-cols-2 gap-4">
              {[{ r: pair.a, accentColor: '#00d980' }, { r: pair.b, accentColor: '#3b82f6' }].map(({ r, accentColor }) => (
                <GlassCard key={r.brand}
                  style={{ padding: '1.25rem', textAlign: 'center', borderColor: `${accentColor}33` }}
                  glowColor={`${accentColor}18`}>
                  <Scale size={20} style={{ color: txtMuted, margin: '0 auto 8px' }} />
                  <div className="text-4xl font-black mb-1" style={{ color: gradeColor[r.laborGrade] ?? txtPrimary }}>
                    {r.laborGrade}
                  </div>
                  <div className="text-xs" style={{ color: txtMuted }}>{t('scanner_labor_grade')}</div>
                  <div className="text-sm font-semibold mt-1" style={{ color: txtBody }}>{r.brand}</div>
                </GlassCard>
              ))}
            </div>

          </div>
        )}
      </div>
    </div>
  );
}
