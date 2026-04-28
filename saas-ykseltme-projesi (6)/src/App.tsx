import { AppProvider, useApp } from './context/AppContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { AuthModal } from './components/AuthModal';
import { HomePage } from './pages/HomePage';
import { AnalysisCenterPage } from './pages/AnalysisCenterPage';
import { DashboardPage } from './pages/DashboardPage';
import { ScannerPage } from './pages/ScannerPage';
import { BattlePage } from './pages/BattlePage';
import { WatchlistPage } from './pages/WatchlistPage';
import { PricingPage } from './pages/PricingPage';
import { SettingsPage } from './pages/SettingsPage';

function AppContent() {
  const {
    currentPage, theme, isAuthenticated,
    setShowAuthModal, setAuthModalMode,
  } = useApp();

  const requireAuth = () => {
    if (!isAuthenticated) {
      setAuthModalMode('login');
      setShowAuthModal(true);
      return false;
    }
    return true;
  };

  const renderPage = () => {
    switch (currentPage) {
      case 'home':
        // Authenticated users → Analysis Center; guests → Landing Page
        return isAuthenticated ? <AnalysisCenterPage /> : <HomePage />;

      case 'dashboard':
        if (!requireAuth()) return <HomePage />;
        return <DashboardPage />;

      case 'scanner':
        return <ScannerPage />;

      case 'battle':
        return <BattlePage />;

      case 'watchlist':
        return <WatchlistPage />;

      case 'pricing':
        return <PricingPage />;

      case 'settings':
        if (!requireAuth()) return <HomePage />;
        return <SettingsPage />;

      default:
        return isAuthenticated ? <AnalysisCenterPage /> : <HomePage />;
    }
  };

  const rootBg = theme === 'light'
    ? 'min-h-screen flex flex-col'
    : 'min-h-screen flex flex-col';

  return (
    <div className={rootBg} style={{ backgroundColor: 'var(--bg-base)' }}>
      <Navbar />
      <main className="flex-1">
        {renderPage()}
      </main>
      {/* Footer only on public pages for non-authenticated users */}
      {!isAuthenticated && !['dashboard', 'settings'].includes(currentPage) && <Footer />}
      <AuthModal />
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  );
}
