import { useState } from 'react';
import {
  Search, Zap, BarChart2, BookOpen, Star, Settings,
  TrendingUp, Clock, ChevronRight, Database, AlertCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ALL_BRAND_NAMES } from '../services/brandDatabase';

// ─────────────────────────────────────────────────────────────────────────────
//  Analysis Center — logged-in home screen (ChatGPT-style)
//  Shows: greeting, quick search, action cards, recent scans
// ─────────────────────────────────────────────────────────────────────────────
export function AnalysisCenterPage() {
  const { lang, theme, user, setCurrentPage } = useApp();
  const [quickQuery, setQuickQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);

  const isLight = theme === 'light';

  // Color tokens
  const bg       = isLight ? '#ffffff' : '#000000';
  const surface  = isLight ? '#f8f9fa' : '#0a0a0a';
  const card     = isLight ? '#ffffff' : '#111111';
  const border   = isLight ? '#e5e7eb' : '#1e1e1e';
  const txt      = isLight ? '#000000' : '#ffffff';
  const txtSub   = isLight ? '#374151' : '#d1d5db';
  const txtMuted = isLight ? '#6b7280' : '#9ca3af';
  const accent   = '#00d980';

  // First name only
  const firstName = user?.name?.split(' ')[0] ?? 'there';

  // Recent scans (last 3 unique brands)
  const recentScans = user
    ? [...new Set(user.scanHistory.map(s => s.brand))].slice(0, 3)
    : [];

  // Suggestions: filter ALL_BRAND_NAMES by quickQuery
  const suggestions = quickQuery.length >= 2
    ? ALL_BRAND_NAMES.filter(b =>
        b.toLowerCase().includes(quickQuery.toLowerCase())
      ).slice(0, 5)
    : [];

  const handleQuickSearch = (query: string) => {
    if (!query.trim()) return;
    setShowSuggestions(false);
    setCurrentPage('scanner');
    // Store in sessionStorage so ScannerPage can pick it up
    sessionStorage.setItem('ozscan_autosearch', query.trim());
  };

  // Action cards
  const actions = [
    {
      icon: Search,
      label: lang === 'tr' ? 'Canlı Tarayıcı' : 'Live Scanner',
      desc:  lang === 'tr' ? 'Herhangi bir markayı ESG skorla' : 'ESG-score any brand instantly',
      color: '#00d980',
      bgColor: 'rgba(0,217,128,0.08)',
      page: 'scanner',
    },
    {
      icon: BarChart2,
      label: lang === 'tr' ? 'Karşılaştırma' : 'Battle Mode',
      desc:  lang === 'tr' ? 'İki markayı kafa kafaya karşılaştır' : 'Compare two brands head-to-head',
      color: '#3b82f6',
      bgColor: 'rgba(59,130,246,0.08)',
      page: 'battle',
    },
    {
      icon: Star,
      label: lang === 'tr' ? 'Takip Listesi' : 'Watchlist',
      desc:  lang === 'tr' ? 'Takip ettiğin markaları izle' : 'Monitor brands you follow',
      color: '#eab308',
      bgColor: 'rgba(234,179,8,0.08)',
      page: 'watchlist',
    },
    {
      icon: BookOpen,
      label: lang === 'tr' ? 'Raporlar' : 'Reports',
      desc:  lang === 'tr' ? 'Geçmiş analizlerini görüntüle' : 'View your analysis history',
      color: '#a855f7',
      bgColor: 'rgba(168,85,247,0.08)',
      page: 'dashboard',
    },
  ];

  // Score color helper
  const scoreColor = (s: number) =>
    s >= 80 ? '#00d980' : s >= 60 ? '#3b82f6' : s >= 40 ? '#eab308' : '#ef4444';

  return (
    <div style={{ minHeight: '100vh', backgroundColor: bg, paddingTop: 80 }}>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">

        {/* ── Greeting ── */}
        <div className="text-center mb-10">
          <div
            className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1.5 rounded-full mb-5"
            style={{ backgroundColor: 'rgba(0,217,128,0.1)', border: '1px solid rgba(0,217,128,0.25)', color: accent }}
          >
            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: accent }} />
            {lang === 'tr' ? 'OzScan AI — Global Marka İstihbarat Ağı' : 'OzScan AI — Global Brand Intelligence Network'}
          </div>

          <h1
            className="text-3xl sm:text-4xl font-bold leading-tight mb-3"
            style={{ color: txt }}
          >
            {lang === 'tr'
              ? `Merhaba ${firstName} 👋`
              : `Hello ${firstName} 👋`}
          </h1>
          <p className="text-lg" style={{ color: txtSub }}>
            {lang === 'tr'
              ? 'Bugün hangi markanın etik izini sürelim?'
              : "Which brand's ethical footprint shall we trace today?"}
          </p>
        </div>

        {/* ── Central Search ── */}
        <div className="relative mb-10">
          <div
            className="flex items-center gap-3 rounded-2xl px-5 py-4 transition-all"
            style={{
              backgroundColor: card,
              border: `2px solid ${border}`,
              boxShadow: isLight ? '0 4px 24px rgba(0,0,0,0.06)' : '0 4px 24px rgba(0,0,0,0.4)',
            }}
            onFocus={() => setShowSuggestions(true)}
          >
            <Search size={20} style={{ color: txtMuted, flexShrink: 0 }} />
            <input
              value={quickQuery}
              onChange={e => { setQuickQuery(e.target.value); setShowSuggestions(true); }}
              onKeyDown={e => { if (e.key === 'Enter') handleQuickSearch(quickQuery); }}
              onFocus={() => setShowSuggestions(true)}
              placeholder={lang === 'tr' ? 'Marka adı veya URL girin (ör. nike, zara.com)…' : 'Enter brand name or URL (e.g. nike, zara.com)…'}
              className="flex-1 text-base outline-none placeholder:opacity-50"
              style={{ backgroundColor: 'transparent', color: txt }}
            />
            <button
              onClick={() => handleQuickSearch(quickQuery)}
              disabled={!quickQuery.trim()}
              className="flex items-center gap-2 font-semibold px-4 py-2 rounded-xl text-sm transition-all hover:opacity-90 active:scale-95 disabled:opacity-30"
              style={{ backgroundColor: accent, color: '#000' }}
            >
              <Zap size={15} />
              {lang === 'tr' ? 'Tara' : 'Scan'}
            </button>
          </div>

          {/* Autocomplete suggestions */}
          {showSuggestions && suggestions.length > 0 && (
            <>
              <div
                className="fixed inset-0 z-10"
                onClick={() => setShowSuggestions(false)}
              />
              <div
                className="absolute top-full left-0 right-0 mt-2 rounded-xl overflow-hidden z-20 shadow-2xl"
                style={{ backgroundColor: card, border: `1px solid ${border}` }}
              >
                {suggestions.map(brand => (
                  <button
                    key={brand}
                    className="w-full flex items-center gap-3 px-5 py-3 text-left transition-all text-sm"
                    style={{ color: txtSub }}
                    onMouseEnter={e => (e.currentTarget.style.backgroundColor = isLight ? '#f9fafb' : '#1a1a1a')}
                    onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
                    onClick={() => {
                      setQuickQuery(brand);
                      handleQuickSearch(brand);
                    }}
                  >
                    <Database size={14} style={{ color: accent, flexShrink: 0 }} />
                    <span style={{ color: txt, fontWeight: 500 }}>{brand}</span>
                    <span className="ml-auto text-xs" style={{ color: txtMuted }}>
                      {lang === 'tr' ? 'Veritabanında' : 'In database'} ✓
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          {/* Search hint */}
          <p className="text-center text-xs mt-3" style={{ color: txtMuted }}>
            <Database size={11} className="inline mr-1" />
            {lang === 'tr'
              ? 'Binlerce marka veritabanımızda hazır. Bilinmeyen markalar için araştırma ekibimize bildirim gönderilir.'
              : 'Thousands of brands are ready in our database. Unknown brands are flagged to our research team.'}
          </p>
        </div>

        {/* ── Action Cards ── */}
        <div className="grid grid-cols-2 gap-4 mb-10">
          {actions.map(a => (
            <button
              key={a.page}
              onClick={() => setCurrentPage(a.page)}
              className="rounded-2xl p-5 text-left transition-all duration-200 group"
              style={{
                backgroundColor: card,
                border: `1px solid ${border}`,
                boxShadow: isLight ? '0 2px 12px rgba(0,0,0,0.04)' : 'none',
              }}
              onMouseEnter={e => {
                (e.currentTarget as HTMLElement).style.borderColor = `${a.color}55`;
                (e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)';
                (e.currentTarget as HTMLElement).style.boxShadow = isLight
                  ? `0 8px 24px rgba(0,0,0,0.08)` : `0 8px 24px ${a.color}18`;
              }}
              onMouseLeave={e => {
                (e.currentTarget as HTMLElement).style.borderColor = border;
                (e.currentTarget as HTMLElement).style.transform = 'none';
                (e.currentTarget as HTMLElement).style.boxShadow = isLight ? '0 2px 12px rgba(0,0,0,0.04)' : 'none';
              }}
            >
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center mb-3"
                style={{ backgroundColor: a.bgColor }}
              >
                <a.icon size={20} style={{ color: a.color }} />
              </div>
              <div className="font-semibold text-sm mb-1" style={{ color: txt }}>{a.label}</div>
              <div className="text-xs leading-relaxed" style={{ color: txtMuted }}>{a.desc}</div>
              <ChevronRight size={14} className="mt-3 opacity-40 group-hover:opacity-100 transition-opacity"
                style={{ color: a.color }} />
            </button>
          ))}
        </div>

        {/* ── Recent Scans ── */}
        {recentScans.length > 0 && (
          <div
            className="rounded-2xl overflow-hidden"
            style={{ backgroundColor: card, border: `1px solid ${border}` }}
          >
            <div
              className="flex items-center justify-between px-5 py-4"
              style={{ borderBottom: `1px solid ${border}` }}
            >
              <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: txt }}>
                <Clock size={15} style={{ color: accent }} />
                {lang === 'tr' ? 'Son Aramalarınız' : 'Recent Searches'}
              </div>
              <button
                onClick={() => setCurrentPage('dashboard')}
                className="text-xs transition-all hover:opacity-80"
                style={{ color: accent }}
              >
                {lang === 'tr' ? 'Tümünü gör →' : 'View all →'}
              </button>
            </div>

            {recentScans.map((brand, i) => {
              const lastScan = user?.scanHistory.find(s => s.brand === brand);
              return (
                <button
                  key={brand}
                  className="w-full flex items-center justify-between px-5 py-4 text-left transition-all"
                  style={{ borderBottom: i < recentScans.length - 1 ? `1px solid ${border}` : 'none' }}
                  onMouseEnter={e => (e.currentTarget.style.backgroundColor = isLight ? '#f9fafb' : '#1a1a1a')}
                  onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
                  onClick={() => {
                    sessionStorage.setItem('ozscan_autosearch', brand);
                    setCurrentPage('scanner');
                  }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-sm font-bold"
                      style={{ backgroundColor: isLight ? '#f3f4f6' : '#1e1e1e', color: txt }}
                    >
                      {brand.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-sm font-medium" style={{ color: txt }}>{brand}</div>
                      {lastScan && (
                        <div className="text-xs" style={{ color: txtMuted }}>
                          {new Date(lastScan.date).toLocaleDateString()}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {lastScan && (
                      <div className="text-right">
                        <div
                          className="text-lg font-black"
                          style={{ color: scoreColor(lastScan.overallScore) }}
                        >
                          {lastScan.overallScore}
                        </div>
                        <div className="text-[10px] uppercase tracking-wide" style={{ color: txtMuted }}>
                          {lang === 'tr' ? 'puan' : 'score'}
                        </div>
                      </div>
                    )}
                    <TrendingUp size={14} style={{ color: txtMuted }} />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* ── Empty State (no scans yet) ── */}
        {recentScans.length === 0 && (
          <div
            className="rounded-2xl p-8 text-center"
            style={{ backgroundColor: surface, border: `1px dashed ${border}` }}
          >
            <AlertCircle size={28} className="mx-auto mb-3 opacity-30" style={{ color: txt }} />
            <p className="text-sm" style={{ color: txtMuted }}>
              {lang === 'tr'
                ? 'Henüz analiz yapmadınız. Yukarıdan bir marka arayın!'
                : 'No analyses yet. Search for a brand above!'}
            </p>
          </div>
        )}

        {/* ── Settings shortcut ── */}
        <div className="flex justify-center mt-10">
          <button
            onClick={() => setCurrentPage('settings')}
            className="flex items-center gap-2 text-xs transition-all hover:opacity-80"
            style={{ color: txtMuted }}
          >
            <Settings size={13} />
            {lang === 'tr' ? 'Hesap Ayarları' : 'Account Settings'}
          </button>
        </div>

      </div>
    </div>
  );
}
