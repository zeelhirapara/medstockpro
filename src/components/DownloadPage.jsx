import { useState } from 'react';
import { ArrowLeft, Check, Download, Laptop, Monitor, Smartphone } from 'lucide-react';
import TermsModal from './TermsModal';

// Add release URLs here when installers are built
const DOWNLOAD_LINKS = {
  ios: '#/app',
  windows: '',
  android: '',
  mac: '',
};

const PLATFORMS = [
  {
    id: 'ios',
    name: 'iPhone / iOS',
    ext: 'PWA + Push',
    subtitle: 'iOS 16.4+ (Pro & Enterprise · Push Alerts)',
    buttonLabel: 'Install on iPhone (Safari)',
    icon: Smartphone,
    isPwa: true,
  },
  {
    id: 'windows',
    name: 'Windows',
    ext: '.exe',
    subtitle: 'Windows 10 / 11 (64-bit)',
    buttonLabel: 'Download for Windows (.exe)',
    icon: Monitor,
  },
  {
    id: 'android',
    name: 'Android',
    ext: '.apk',
    subtitle: 'Android 8.0+ (Pro & Enterprise)',
    buttonLabel: 'Download for Android (.apk)',
    icon: Smartphone,
  },
  {
    id: 'mac',
    name: 'macOS',
    ext: '.dmg',
    subtitle: 'Apple Silicon & Intel Mac',
    buttonLabel: 'Download for macOS (.dmg)',
    icon: Laptop,
  },
];

export default function DownloadPage({ onBackToSite, onOpenApp }) {
  const [agreed, setAgreed] = useState(true);
  const [termsOpen, setTermsOpen] = useState(false);
  const [notice, setNotice] = useState('');

  const handleDownloadClick = (platform) => {
    setNotice('');
    if (!agreed) {
      setTermsOpen(true);
      return;
    }
    if (platform.isPwa) {
      setNotice(
        'On iPhone: open https://medical-app-lake-seven.vercel.app/#/app in Safari → tap Share (square with arrow) → Add to Home Screen. Then open the Home Screen app and enable App Push Notifications in Settings.'
      );
      return;
    }
    const url = DOWNLOAD_LINKS[platform.id];
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    setNotice(`${platform.name} (${platform.ext}) installer build will be available here once published.`);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <button
            type="button"
            onClick={onBackToSite}
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 transition hover:text-teal-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to MedStore
          </button>
          <button
            type="button"
            onClick={onOpenApp}
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700"
          >
            Open Web App
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-16 sm:py-20">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Download MedStore
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
            Install MedStore on your Windows PC, Android phone, or Mac.
          </p>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
            />
            <span>
              I agree to the{' '}
              <button
                type="button"
                onClick={() => setTermsOpen(true)}
                className="font-semibold text-teal-700 underline underline-offset-2 hover:text-teal-900"
              >
                Terms &amp; Conditions
              </button>{' '}
              (including the No-Return / No-Refund Policy).
            </span>
          </label>
          {agreed && (
            <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">
              <Check className="h-3 w-3" />
              Agreed
            </span>
          )}
        </div>

        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {PLATFORMS.map((p) => {
            const Icon = p.icon;
            return (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-teal-200 hover:shadow-md"
              >
                <div>
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 text-lg font-semibold text-slate-900">{p.name}</h2>
                  <p className="mt-1 text-xs text-slate-500">{p.subtitle}</p>
                </div>

                <button
                  type="button"
                  onClick={() => handleDownloadClick(p)}
                  className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  {p.buttonLabel}
                </button>
              </div>
            );
          })}
        </div>

        {notice && (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
            {notice}
          </div>
        )}
      </main>

      <TermsModal
        open={termsOpen}
        onClose={() => setTermsOpen(false)}
        requireAgreement={!agreed}
        confirmLabel="Agree & Enable Downloads"
        onAgree={() => {
          setAgreed(true);
          setTermsOpen(false);
        }}
      />
    </div>
  );
}
