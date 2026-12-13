import { useState } from 'react';
import {
  ArrowLeft,
  BadgePercent,
  Check,
  KeyRound,
  LogOut,
  Plus,
  RotateCcw,
  Shield,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  adminApiCall,
  adminAssignPlan,
  adminDeleteClient,
  adminSetClientMedicineLimit,
  DEFAULT_PLANS,
  getAllClients,
  getPlansConfig,
  isAdminAuthenticated,
  logoutAdmin,
  savePlansConfig,
  updateAdminPassword,
  verifyAdminPassword,
} from '../trial';

export default function AdminPanel({ onBackToSite }) {
  const [authed, setAuthed] = useState(isAdminAuthenticated);
  const [adminPwd, setAdminPwd] = useState('');
  const [authErr, setAuthErr] = useState('');

  const [tab, setTab] = useState('clients');
  const [clients, setClients] = useState(() => getAllClients());
  const [newEmail, setNewEmail] = useState('');
  const [newPlan, setNewPlan] = useState('Professional');
  const [clientMsg, setClientMsg] = useState('');

  const [plans, setPlans] = useState(() => getPlansConfig());
  const [pricingSaved, setPricingSaved] = useState(false);
  const [accentTheme, setAccentTheme] = useState(
    () => localStorage.getItem('medstore-accent-theme') || 'teal'
  );

  const ACCENT_THEMES = [
    { id: 'teal', label: 'Teal (Default)', swatch: '#0d9488' },
    { id: 'blue', label: 'Blue', swatch: '#2563eb' },
    { id: 'indigo', label: 'Indigo', swatch: '#4f46e5' },
    { id: 'emerald', label: 'Emerald', swatch: '#059669' },
    { id: 'rose', label: 'Rose', swatch: '#e11d48' },
    { id: 'amber', label: 'Amber', swatch: '#d97706' },
    { id: 'slate', label: 'Charcoal', swatch: '#1e293b' },
  ];

  const handleAccentChange = (id) => {
    setAccentTheme(id);
    localStorage.setItem('medstore-accent-theme', id);
    if (id === 'teal') {
      document.documentElement.removeAttribute('data-accent');
    } else {
      document.documentElement.setAttribute('data-accent', id);
    }
  };

  const [nextAdminPwd, setNextAdminPwd] = useState('');
  const [secMsg, setSecMsg] = useState({ text: '', tone: 'neutral' });

  const [deleteTarget, setDeleteTarget] = useState('');
  const [deletePwd, setDeletePwd] = useState('');
  const [deleteErr, setDeleteErr] = useState('');
  const [dbSize, setDbSize] = useState('');
  const [cleaningDb, setCleaningDb] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthErr('');
    const ok = await verifyAdminPassword(adminPwd);
    if (!ok) {
      setAuthErr('Invalid admin password.');
      return;
    }
    setAdminPwd('');
    setAuthed(true);
    refreshClients();
  };

  if (!authed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafafa] px-4 text-zinc-900">
        <div className="w-full max-w-sm rounded-2xl border border-zinc-200/80 bg-white p-7 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-900 text-white">
                <Shield className="h-4 w-4" />
              </div>
              <span className="text-base font-semibold tracking-tight">MedStore Admin</span>
            </div>
            <button
              type="button"
              onClick={onBackToSite}
              className="text-xs font-medium text-zinc-500 hover:text-zinc-900"
            >
              ← Site
            </button>
          </div>

          <h1 className="mt-5 text-xl font-semibold tracking-tight">Admin Sign In</h1>
          <p className="mt-1 text-xs text-zinc-500">
            Manage clients, plan pricing, medicine limits, and promotional discounts.
          </p>

          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label htmlFor="admin-pass" className="block text-xs font-medium text-zinc-500">
                Admin Password
              </label>
              <input
                id="admin-pass"
                type="password"
                required
                value={adminPwd}
                onChange={(e) => setAdminPwd(e.target.value)}
                placeholder="Enter admin password"
                className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2.5 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none"
              />
            </div>

            {authErr && (
              <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700">
                {authErr}
              </div>
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800"
            >
              Unlock Admin Panel
            </button>
          </form>
        </div>
      </div>
    );
  }

  const refreshClients = async () => {
    try {
      const data = await adminApiCall('list_clients');
      if (Array.isArray(data.clients)) {
        setClients(data.clients);
        return;
      }
    } catch {
      // Fallback to local
    }
    setClients(getAllClients());
  };

  const handleAssignClient = async (e) => {
    e.preventDefault();
    setClientMsg('');
    try {
      adminAssignPlan(newEmail, newPlan);
      try {
        const data = await adminApiCall('assign_plan', { email: newEmail, plan: newPlan });
        if (Array.isArray(data.clients)) setClients(data.clients);
      } catch {
        await refreshClients();
      }
      setNewEmail('');
      setClientMsg('Client plan updated.');
    } catch (err) {
      setClientMsg(err.message);
    }
  };

  const handlePlanField = (idx, field, val) => {
    setPricingSaved(false);
    setPlans((prev) =>
      prev.map((p, i) => {
        if (i !== idx) return p;
        if (field === 'maxMedicines') {
          const raw = String(val).trim();
          const maxMed = raw === '' ? Infinity : Math.max(0, Math.round(Number(raw)));
          return { ...p, maxMedicines: Number.isFinite(maxMed) ? maxMed : Infinity };
        }
        const updated = { ...p, [field]: Number(val) || 0 };
        const base = Math.max(1, Math.round(updated.basePrice));
        const disc = Math.min(90, Math.max(0, Number(updated.discountPct) || 0));
        return {
          ...updated,
          basePrice: base,
          discountPct: disc,
          price: Math.max(1, Math.round(base * (1 - disc / 100))),
        };
      })
    );
  };

  const handleSavePricing = async () => {
    const saved = savePlansConfig(plans);
    setPlans(saved);
    try {
      const pricingMap = {};
      for (const p of saved) {
        pricingMap[p.id] = {
          basePrice: p.basePrice,
          discountPct: p.discountPct,
          maxMedicines: p.maxMedicines === Infinity ? null : p.maxMedicines,
        };
      }
      await adminApiCall('save_pricing', { pricingConfig: pricingMap });
    } catch {
      // Ignore if offline
    }
    setPricingSaved(true);
  };

  const handleResetPricing = async () => {
    const reset = savePlansConfig(DEFAULT_PLANS);
    setPlans(reset);
    try {
      const pricingMap = {};
      for (const p of reset) {
        pricingMap[p.id] = {
          basePrice: p.basePrice,
          discountPct: p.discountPct,
          maxMedicines: p.maxMedicines === Infinity ? null : p.maxMedicines,
        };
      }
      await adminApiCall('save_pricing', { pricingConfig: pricingMap });
    } catch {
      // Ignore if offline
    }
    setPricingSaved(true);
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-zinc-900">
      <header className="sticky top-0 z-30 border-b border-zinc-200/70 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToSite}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Site
            </button>
            <span className="text-sm font-semibold tracking-tight">MedStore Admin</span>
          </div>

          <nav className="flex items-center gap-1">
            {[
              { id: 'clients', label: 'Clients', icon: Users },
              { id: 'pricing', label: 'Pricing & Limits', icon: Tag },
              { id: 'security', label: 'Security', icon: KeyRound },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    tab === t.id ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t.label}</span>
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => {
              logoutAdmin();
              setAuthed(false);
            }}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-500 hover:bg-zinc-100 hover:text-rose-600"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Lock</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        {tab === 'clients' && (
          <div className="space-y-6">
            <form
              onSubmit={handleAssignClient}
              className="rounded-2xl border border-zinc-200/70 bg-white p-6"
            >
              <h2 className="text-base font-semibold tracking-tight">Assign or Update Client Plan</h2>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="client@pharmacy.com"
                  className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm focus:border-zinc-400 focus:bg-white focus:outline-none"
                />
                <select
                  value={newPlan}
                  onChange={(e) => setNewPlan(e.target.value)}
                  className="rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm focus:border-zinc-400 focus:bg-white focus:outline-none"
                >
                  <option value="Starter">Starter (Desktop only)</option>
                  <option value="Professional">Professional (Desktop + Mobile)</option>
                  <option value="Enterprise">Enterprise (Desktop + Mobile)</option>
                </select>
                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
                >
                  <Plus className="h-4 w-4" />
                  Save Client
                </button>
              </div>
              {clientMsg && <p className="mt-2.5 text-xs font-medium text-emerald-700">{clientMsg}</p>}
            </form>

            <div className="rounded-2xl border border-zinc-200/70 bg-white p-6">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold tracking-tight">Registered Clients ({clients.length})</h3>
                <button
                  type="button"
                  onClick={refreshClients}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-900"
                >
                  Refresh
                </button>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-zinc-100 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    <tr>
                      <th className="pb-3 pr-4">Email</th>
                      <th className="px-4 pb-3">Auth</th>
                      <th className="px-4 pb-3">Current Plan</th>
                      <th className="px-4 pb-3">Med Limit</th>
                      <th className="pb-3 pl-4 text-right">Change Plan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {clients.map((c) => (
                      <tr key={c.email}>
                        <td className="py-3 pr-4 font-medium text-zinc-900">{c.email}</td>
                        <td className="px-4 py-3 text-xs text-zinc-500 capitalize">{c.provider}</td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700">
                            {c.plan}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="number"
                            min="0"
                            aria-label={`Medicine limit for ${c.email}`}
                            placeholder="Plan default"
                            defaultValue={
                              c.customMaxMedicines === undefined
                                ? ''
                                : c.customMaxMedicines === Infinity
                                  ? ''
                                  : c.customMaxMedicines
                            }
                            onBlur={async (e) => {
                              const raw = e.target.value.trim();
                              try {
                                const val = raw === '' ? 'default' : Number(raw);
                                adminSetClientMedicineLimit(c.email, val);
                                try {
                                  await adminApiCall('set_client_limit', { email: c.email, limit: val });
                                } catch {
                                  // Ignore if offline
                                }
                                refreshClients();
                                setClientMsg(`Updated medicine limit for ${c.email} (empty = Plan default, 0 = 0 meds).`);
                              } catch (err) {
                                setClientMsg(err.message);
                              }
                            }}
                            title="Leave empty for plan default, or enter 0 or more"
                            className="w-28 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs tabular-nums text-zinc-700 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
                          />
                        </td>
                        <td className="py-3 pl-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            <select
                              aria-label={`Change plan for ${c.email}`}
                              value={c.subscription?.plan || 'None'}
                              onChange={async (e) => {
                                const nextPlanVal = e.target.value;
                                adminAssignPlan(c.email, nextPlanVal);
                                try {
                                  await adminApiCall('assign_plan', { email: c.email, plan: nextPlanVal });
                                } catch {
                                  // Ignore if offline
                                }
                                refreshClients();
                              }}
                              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700"
                            >
                              <option value="None">Revoke / Trial</option>
                              <option value="Starter">Starter</option>
                              <option value="Professional">Professional</option>
                              <option value="Enterprise">Enterprise</option>
                            </select>
                            <button
                              type="button"
                              aria-label={`Remove client ${c.email}`}
                              onClick={() => {
                                setDeleteTarget(c.email);
                                setDeletePwd('');
                                setDeleteErr('');
                              }}
                              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {!clients.length && (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-xs text-zinc-400">
                          No registered clients yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'pricing' && (
          <div className="rounded-2xl border border-zinc-200/70 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold tracking-tight">Plan Pricing &amp; Discounts</h2>
                <p className="text-xs text-zinc-500">
                  Changes sync immediately to the landing page pricing cards and Razorpay checkout.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetPricing}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
                <button
                  type="button"
                  onClick={handleSavePricing}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
                >
                  <Check className="h-3.5 w-3.5" />
                  Save Pricing
                </button>
              </div>
            </div>

            {pricingSaved && (
              <div className="mt-4 rounded-xl bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-700">
                Pricing &amp; discounts saved!
              </div>
            )}

            <div className="mt-6 grid gap-4 md:grid-cols-3">
              {plans.map((p, idx) => (
                <div key={p.id} className="rounded-2xl border border-zinc-200/80 p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">{p.id}</span>
                    <span className="text-[11px] text-zinc-400">
                      {p.desktopOnly ? 'Desktop only' : 'Desktop + Mobile'}
                    </span>
                  </div>

                  <div className="mt-4 space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-500">Base Price (₹ / mo)</label>
                      <input
                        type="number"
                        min="1"
                        value={p.basePrice}
                        onChange={(e) => handlePlanField(idx, 'basePrice', e.target.value)}
                        className="mt-1 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3 py-2 text-sm tabular-nums focus:border-zinc-400 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-500">Discount (%)</label>
                      <div className="relative mt-1">
                        <BadgePercent className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="90"
                          value={p.discountPct}
                          onChange={(e) => handlePlanField(idx, 'discountPct', e.target.value)}
                          className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 py-2 pl-9 pr-3 text-sm tabular-nums focus:border-zinc-400 focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-500">
                        Max Medicines (blank = Unlimited)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="Unlimited"
                        value={p.maxMedicines === Infinity ? '' : p.maxMedicines}
                        onChange={(e) => handlePlanField(idx, 'maxMedicines', e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3 py-2 text-sm tabular-nums placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="mt-5 flex items-baseline justify-between border-t border-zinc-100 pt-4">
                    <span className="text-xs font-medium text-zinc-500">Final Price</span>
                    <span className="text-lg font-semibold tabular-nums text-emerald-700">₹{p.price}/mo</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-8 border-t border-zinc-100 pt-6">
              <h3 className="text-sm font-semibold tracking-tight text-zinc-900">Website Color Theme</h3>
              <p className="mt-1 text-xs text-zinc-500">
                Change the accent color used across the landing page, download page, and buttons.
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                {ACCENT_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleAccentChange(t.id)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                      accentTheme === t.id
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-white/40"
                      style={{ backgroundColor: t.swatch }}
                    />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'security' && (
          <div className="space-y-6">
            <div className="max-w-md rounded-2xl border border-zinc-200/70 bg-white p-6">
              <h2 className="text-base font-semibold tracking-tight">Change Admin Password</h2>
              <p className="mt-1 text-xs text-zinc-500">Update the password used to unlock `/#/admin`.</p>
              <div className="mt-4 flex gap-2">
                <input
                  type="password"
                  value={nextAdminPwd}
                  onChange={(e) => setNextAdminPwd(e.target.value)}
                  placeholder="New admin password (min 6 chars)"
                  className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm focus:border-zinc-400 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={async () => {
                    setSecMsg({ text: '', tone: 'neutral' });
                    try {
                      await updateAdminPassword(nextAdminPwd);
                      setNextAdminPwd('');
                      setSecMsg({ text: 'Admin password updated.', tone: 'success' });
                    } catch (err) {
                      setSecMsg({ text: err.message, tone: 'error' });
                    }
                  }}
                  className="shrink-0 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
                >
                  Update
                </button>
              </div>
              {secMsg.text && (
                <p
                  className={`mt-2.5 text-xs font-medium ${
                    secMsg.tone === 'success' ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {secMsg.text}
                </p>
              )}
            </div>

            <div className="max-w-md rounded-2xl border border-zinc-200/70 bg-white p-6">
              <h2 className="text-base font-semibold tracking-tight">Neon Database Storage</h2>
              <p className="mt-1 text-xs text-zinc-500">
                Free tier limit: 1 GB. Reclaim space immediately after deleting clients, bills, or expired reset codes.
              </p>
              <div className="mt-4 flex items-center justify-between gap-3">
                <span className="text-sm font-semibold tabular-nums text-zinc-900">
                  {dbSize ? `Used: ${dbSize} / 1 GB` : 'Click to check / optimize'}
                </span>
                <button
                  type="button"
                  disabled={cleaningDb}
                  onClick={async () => {
                    setCleaningDb(true);
                    try {
                      const data = await adminApiCall('cleanup_storage');
                      if (data?.dbSize) setDbSize(data.dbSize);
                    } catch {
                      // ignore
                    } finally {
                      setCleaningDb(false);
                    }
                  }}
                  className="shrink-0 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
                >
                  {cleaningDb ? 'Optimizing...' : 'Free Deleted Space'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-xs"
          onClick={() => setDeleteTarget('')}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Remove client"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-tight text-zinc-900">Remove Client</h2>
              <button
                type="button"
                onClick={() => setDeleteTarget('')}
                aria-label="Close"
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-zinc-500">
              Enter your admin password to permanently remove <strong>{deleteTarget}</strong> and their subscription.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setDeleteErr('');
                try {
                  try {
                    await adminApiCall('delete_client', { email: deleteTarget, adminPassword: deletePwd });
                  } catch {
                    // Fallback to local delete if offline
                  }
                  await adminDeleteClient(deleteTarget, deletePwd);
                  setDeleteTarget('');
                  setDeletePwd('');
                  refreshClients();
                } catch (err) {
                  setDeleteErr(err.message);
                }
              }}
              className="mt-4 space-y-3"
            >
              <input
                type="password"
                required
                value={deletePwd}
                onChange={(e) => setDeletePwd(e.target.value)}
                placeholder="Admin password"
                className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none"
              />
              {deleteErr && <p className="text-xs font-medium text-rose-600">{deleteErr}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDeleteTarget('')}
                  className="rounded-xl px-3.5 py-2 text-xs font-medium text-zinc-500 hover:bg-zinc-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-700"
                >
                  Delete Client
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
