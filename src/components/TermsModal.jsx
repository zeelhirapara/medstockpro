import { useState } from 'react';
import { Check, FileText, ShieldCheck, X } from 'lucide-react';

export const TERMS_SECTIONS = [
  {
    title: '1. Subscription, Payments & Strict No-Return / No-Refund Policy',
    body: 'All paid plans (Starter, Professional, and Enterprise) are billed for a 30-day cycle at the rate displayed at checkout. Strict No-Return & No-Refund Policy: Once a subscription is purchased or activated, all sales are final. No returns, cancellations for refund, or partial/prorated refunds will be issued under any circumstances.',
  },
  {
    title: '2. 7-Day Free Trial & Monthly Renewal Policy',
    body: 'Each email address is eligible for only one 7-day free trial (re-trialing with the same email is not permitted), and backup/CSV exports are disabled during the trial. If a trial expires without upgrading, temporary trial data is cleared. For paid monthly plans, if a subscription is not renewed after 30 days, workspace access is locked while your store data is safely retained for 2 months (60 days) with daily renewal reminders; data not renewed within 60 days may be permanently deleted.',
  },
  {
    title: '3. Data Storage & Backup Responsibility',
    body: 'On the Starter plan, all inventory, billing, and store settings are stored strictly locally on the specific PC/browser in use and are not synced to the cloud or accessible from other devices with the same email. You are solely responsible for maintaining backups and safeguarding your local device data.',
  },
  {
    title: '4. Medical, Pharmacy & GST Compliance',
    body: 'MedStore is a billing and inventory management software tool only. The pharmacy owner/operator is solely responsible for verifying medicine batches, expiry dates, prescriptions, drug licenses, and accurate GST/tax filings in compliance with applicable laws.',
  },
  {
    title: '5. Account, Device & Plan Limits',
    body: 'Each subscription is bound to the registered email address. Plan limits—including maximum medicines (Starter: 250, Professional: 500, Enterprise: Unlimited, unless customized by Admin), store locations, and device access (Starter: Desktop only; Professional & Enterprise: Desktop + Mobile)—apply strictly per plan.',
  },
];

export default function TermsModal({
  open,
  onClose,
  requireAgreement = false,
  confirmLabel = 'Agree & Continue',
  onAgree,
}) {
  const [checked, setChecked] = useState(false);

  if (!open) return null;

  const handleClose = () => {
    setChecked(false);
    onClose?.();
  };

  const handleConfirm = () => {
    if (requireAgreement && !checked) return;
    setChecked(false);
    onAgree?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-400">
              <FileText className="h-4 w-4" />
            </div>
            <div>
              <h2 id="terms-modal-title" className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-100">
                Terms &amp; Conditions
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                MedStore Software Usage &amp; Subscription Policy
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close terms"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 max-h-72 space-y-3 overflow-y-auto pr-1 text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
          {TERMS_SECTIONS.map((sec) => (
            <div
              key={sec.title}
              className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60"
            >
              <h3 className="font-semibold text-slate-900 dark:text-zinc-100">{sec.title}</h3>
              <p className="mt-1">{sec.body}</p>
            </div>
          ))}
        </div>

        {requireAgreement ? (
          <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 dark:border-zinc-800">
            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
              />
              <span>
                I have read and agree to the <strong>Terms &amp; Conditions</strong>, including the{' '}
                <strong>No-Return / No-Refund Policy</strong>.
              </span>
            </label>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!checked}
                onClick={handleConfirm}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {confirmLabel}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 flex justify-end border-t border-slate-100 pt-4 dark:border-zinc-800">
            <button
              type="button"
              onClick={handleClose}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              <Check className="h-3.5 w-3.5" />
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
