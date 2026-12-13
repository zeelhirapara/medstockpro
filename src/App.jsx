import { useEffect, useRef, useState } from 'react';
import AdminPanel from './components/AdminPanel';
import DownloadPage from './components/DownloadPage';
import LandingPage from './components/LandingPage';
import MedStoreApp from './components/MedStoreApp';

function getInitialView() {
  const h = window.location.hash;
  if (h === '#/app' || h === '#app') return 'app';
  if (h === '#/admin' || h === '#admin') return 'admin';
  if (h === '#/download' || h === '#download') return 'download';
  return 'landing';
}

function PageLogoLoader() {
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white/95 backdrop-blur-sm dark:bg-zinc-950/95"
      role="status"
      aria-label="Loading page"
    >
      <div className="relative flex h-20 w-20 items-center justify-center">
        <div className="animate-ring-spin absolute inset-0 rounded-2xl border-2 border-teal-200 border-t-teal-600" />
        <img
          src="/favicon.svg"
          alt="MedStore logo"
          className="animate-logo-pulse h-12 w-12 rounded-xl shadow-md"
        />
      </div>
      <span className="mt-3 text-xs font-semibold tracking-wider text-teal-700 uppercase">MedStore</span>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState(getInitialView);
  const [loadingPage, setLoadingPage] = useState(false);
  const timerRef = useRef(null);

  const transitionTo = (nextView, hash) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setLoadingPage(true);
    if (window.location.hash !== hash) {
      window.location.hash = hash;
    }
    timerRef.current = setTimeout(() => {
      setView(nextView);
      setLoadingPage(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 380);
  };

  useEffect(() => {
    const savedAccent = localStorage.getItem('medstore-accent-theme') || 'teal';
    if (savedAccent && savedAccent !== 'teal') {
      document.documentElement.setAttribute('data-accent', savedAccent);
    } else {
      document.documentElement.removeAttribute('data-accent');
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const next = getInitialView();
      setView((cur) => {
        if (cur === next) return cur;
        if (timerRef.current) clearTimeout(timerRef.current);
        setLoadingPage(true);
        timerRef.current = setTimeout(() => {
          setView(next);
          setLoadingPage(false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }, 380);
        return cur;
      });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const openApp = () => transitionTo('app', '#/app');
  const openDownload = () => transitionTo('download', '#/download');
  const openLanding = () => transitionTo('landing', '');

  let content = <LandingPage onOpenApp={openApp} onOpenDownload={openDownload} />;

  if (view === 'app') {
    content = (
      <div className="animate-page-enter">
        <MedStoreApp />
      </div>
    );
  } else if (view === 'admin') {
    content = (
      <div className="animate-page-enter">
        <AdminPanel onBackToSite={openLanding} />
      </div>
    );
  } else if (view === 'download') {
    content = (
      <div className="animate-page-enter">
        <DownloadPage onBackToSite={openLanding} onOpenApp={openApp} />
      </div>
    );
  }

  return (
    <>
      {loadingPage && <PageLogoLoader />}
      {content}
    </>
  );
}
