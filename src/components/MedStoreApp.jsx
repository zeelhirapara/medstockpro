import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  Download,
  Eye,
  EyeOff,
  FileText,
  Lock,
  LogOut,
  MapPin,
  Monitor,
  Moon,
  Package,
  Plus,
  Printer,
  Receipt,
  Search,
  Settings,
  Sun,
  Trash2,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { createStore } from '../logic';
import {
  changePassword,
  claimPlanWithEmail,
  confirmPasswordReset,
  getPlanLimits,
  getTrialStatus,
  hasPasswordForEmail,
  loginWithGoogleCredential,
  loginWithTrial,
  logoutSession,
  maybeSendPurchaseReminder,
  requestPasswordReset,
  verifyAccountPassword,
} from '../trial';
import { BarChart, fmtCompact, LineChart } from './Charts';
import TermsModal from './TermsModal';

const KEY = 'medstore-v1';
const LOCATIONS_KEY = 'medstore-locations';
const ACTIVE_LOC_KEY = 'medstore-active-location';
const SETTINGS_KEY = 'medstore-settings';

function storageKeyForLocation(locId) {
  return !locId || locId === 'main' ? KEY : `${KEY}-${locId}`;
}

function loadLocations(defaultName = 'Main Store') {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCATIONS_KEY));
    if (Array.isArray(parsed) && parsed.length) return parsed;
  } catch {
    // ignore
  }
  return [{ id: 'main', name: defaultName }];
}

function loadSnapshot(locId = 'main') {
  try {
    return JSON.parse(localStorage.getItem(storageKeyForLocation(locId))) || undefined;
  } catch {
    return undefined;
  }
}

function loadSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    return {
      storeName: parsed?.storeName || 'MedStore',
      gstNumber: typeof parsed?.gstNumber === 'string' ? parsed.gstNumber : '',
      upiId: typeof parsed?.upiId === 'string' ? parsed.upiId : '',
      lowStockThreshold: Number(parsed?.lowStockThreshold) > 0 ? Number(parsed.lowStockThreshold) : 10,
      customLogo: typeof parsed?.customLogo === 'string' ? parsed.customLogo : '',
      autoPrint: parsed?.autoPrint !== false,
      taxInclusive: Boolean(parsed?.taxInclusive),
      webhookUrl: typeof parsed?.webhookUrl === 'string' ? parsed.webhookUrl : '',
    };
  } catch {
    return { storeName: 'MedStore', gstNumber: '', upiId: '', lowStockThreshold: 10, customLogo: '', autoPrint: true, taxInclusive: false, webhookUrl: '' };
  }
}

function formatDateDMY(iso) {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

function money(n) {
  return '₹' + Number(n || 0).toFixed(2);
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function escHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

function StatCard({ label, value, alert, action }) {
  return (
    <div
      className={`rounded-2xl border p-5 transition ${
        alert
          ? 'border-amber-200/80 bg-amber-50/50 dark:border-amber-900/50 dark:bg-amber-950/20'
          : 'border-zinc-200/70 bg-white dark:border-zinc-800/80 dark:bg-zinc-900/60'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-400 dark:text-zinc-500">
          {label}
        </div>
        {action}
      </div>
      <div
        className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${
          alert ? 'text-amber-700 dark:text-amber-400' : 'text-zinc-900 dark:text-zinc-50'
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function BillingTab({ store, onMutate, settings, planLimits }) {
  const [cart, setCart] = useState([]);
  const [bSearch, setBSearch] = useState('');
  const [customer, setCustomer] = useState('');
  const [err, setErr] = useState('');

  const searchResults = useMemo(() => {
    if (!bSearch.trim()) return [];
    return store.search(bSearch).filter((m) => m.qty > 0).slice(0, 8);
  }, [bSearch, store]);

  const addToCart = (id) => {
    setErr('');
    const med = store.state.medicines.find((x) => x.id === id);
    if (!med) return;
    setCart((prev) => {
      const existing = prev.find((l) => l.id === id);
      if (existing) {
        if (existing.qty < med.qty) {
          return prev.map((l) => (l.id === id ? { ...l, qty: l.qty + 1 } : l));
        }
        setErr(`Only ${med.qty} in stock`);
        return prev;
      }
      return [...prev, { id, qty: 1 }];
    });
    setBSearch('');
  };

  const updateCartQty = (id, rawQty) => {
    const med = store.state.medicines.find((x) => x.id === id);
    const nextQty = Math.max(1, Math.min(med ? med.qty : 9999, Math.floor(Number(rawQty) || 1)));
    setCart((prev) => prev.map((l) => (l.id === id ? { ...l, qty: nextQty } : l)));
  };

  const removeFromCart = (id) => {
    setCart((prev) => prev.filter((l) => l.id !== id));
  };

  const cartLines = cart
    .map((line) => {
      const med = store.state.medicines.find((x) => x.id === line.id);
      if (!med) return null;
      const amt = settings.taxInclusive
        ? med.price * line.qty
        : med.price * line.qty * (1 + med.gst / 100);
      return { ...line, med, amt };
    })
    .filter(Boolean);

  const cartTotal = cartLines.reduce((sum, l) => sum + l.amt, 0);

  const printBill = (b) => {
    const w = window.open('', '_blank', 'width=380,height=600');
    if (!w) {
      setErr('Allow pop-ups to print the bill');
      return;
    }
    const logoSrc = settings.customLogo || `${window.location.origin}/favicon.svg`;
    const gstLine = settings.gstNumber ? `<div style="text-align:center;font-size:11px">GSTIN: ${escHtml(settings.gstNumber)}</div>` : '';
    const cgstVal = Math.round((Number(b.tax || 0) / 2) * 100) / 100;
    const sgstVal = Math.round((Number(b.tax || 0) - cgstVal) * 100) / 100;
    const cgstStr = cgstVal.toFixed(2);
    const sgstStr = sgstVal.toFixed(2);
    w.document.write(
      `<html><head><title>Bill #${b.no}</title><style>body{font:12px monospace;width:300px;margin:10px auto}table{width:100%;border-collapse:collapse}td,th{padding:2px 0;text-align:left}.r{text-align:right}hr{border:0;border-top:1px dashed #000}.brand{display:flex;align-items:center;justify-content:center;gap:8px;margin-bottom:4px}.brand img{width:28px;height:28px;object-fit:contain;border-radius:6px}</style></head><body><div class="brand"><img src="${escHtml(logoSrc)}" alt="Logo" /><h3 style="margin:0">${escHtml(settings.storeName)}</h3></div>${gstLine}<div style="text-align:center">Bill #${b.no} · ${formatDateDMY(b.date)}</div>${b.customer ? '<div>Customer: ' + escHtml(b.customer) + '</div>' : ''}<hr><table><tr><th>Item</th><th class="r">Qty</th><th class="r">GST</th><th class="r">Amt</th></tr>${b.items.map((i) => `<tr><td>${escHtml(i.name)}${i.hsn ? ' <span style="font-size:10px">(' + escHtml(i.hsn) + ')</span>' : ''}</td><td class="r">${i.qty}</td><td class="r">${i.gst}%</td><td class="r">${i.total.toFixed(2)}</td></tr>`).join('')}</table><hr><div>Subtotal <span style="float:right">${b.subtotal.toFixed(2)}</span></div><div>CGST <span style="float:right">${cgstStr}</span></div><div>SGST <span style="float:right">${sgstStr}</span></div><div>Total GST <span style="float:right">${b.tax.toFixed(2)}</span></div><div><b>Total <span style="float:right">${money(b.total)}</span></b></div><hr><div style="text-align:center">Thank you. Get well soon.</div><script>window.onload=function(){window.print();window.onafterprint=function(){window.close();}};</script></body></html>`
    );
    w.document.close();
  };

  const saveBill = () => {
    setErr('');
    try {
      const bill = store.createBill(cart, { customer, date: today(), taxInclusive: settings.taxInclusive });
      onMutate();
      setCart([]);
      setCustomer('');
      if (settings.autoPrint) {
        printBill(bill);
      }
      if (planLimits.customIntegrations && settings.webhookUrl) {
        fetch(settings.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'bill.created', store: settings.storeName, bill }),
        }).catch(() => {});
      }
    } catch (e) {
      setErr(e.message);
    }
  };

  const recentBills = store.state.bills.slice(-8).reverse();

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">New Bill</h2>
          {cartLines.length > 0 && (
            <span className="text-xs text-zinc-400 tabular-nums">{cartLines.length} items</span>
          )}
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="b-search" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Search Medicines
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                id="b-search"
                type="text"
                value={bSearch}
                onChange={(e) => setBSearch(e.target.value)}
                placeholder="Name or batch..."
                autoComplete="off"
                className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 py-2.5 pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
              />
            </div>
          </div>

          <div>
            <label htmlFor="b-customer" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Customer (optional)
            </label>
            <input
              id="b-customer"
              type="text"
              value={customer}
              onChange={(e) => setCustomer(e.target.value)}
              placeholder="Walk-in customer"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>
        </div>

        {searchResults.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2" role="listbox" aria-label="Search results">
            {searchResults.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => addToCart(m.id)}
                className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <span>
                  {m.name} {m.batch ? `· ${m.batch}` : ''}
                </span>
                <span
                  className={`text-[11px] tabular-nums ${
                    m.qty <= 10 ? 'text-amber-600 dark:text-amber-400' : 'text-zinc-400'
                  }`}
                >
                  {m.qty}
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-100 text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
              <tr>
                <th className="pb-3 pr-2 sm:pr-4">Medicine</th>
                <th className="px-2 pb-3 text-right sm:px-4">Price</th>
                <th className="px-2 pb-3 text-center sm:px-4">Qty</th>
                <th className="px-2 pb-3 text-right sm:px-4">GST</th>
                <th className="px-2 pb-3 text-right sm:px-4">Amount</th>
                <th className="w-8 pb-3 pl-1 sm:pl-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {cartLines.map((line) => (
                <tr key={line.id}>
                  <td className="py-3.5 pr-2 font-medium text-zinc-900 sm:pr-4 dark:text-zinc-100">{line.med.name}</td>
                  <td className="px-2 py-3.5 text-right tabular-nums text-zinc-500 sm:px-4 dark:text-zinc-400">
                    {money(line.med.price)}
                  </td>
                  <td className="px-2 py-3.5 text-center sm:px-4">
                    <input
                      type="number"
                      min="1"
                      max={line.med.qty}
                      value={line.qty}
                      onChange={(e) => updateCartQty(line.id, e.target.value)}
                      className="w-14 rounded-lg border border-zinc-200 bg-transparent px-1.5 py-1 text-center text-sm tabular-nums focus:border-zinc-400 focus:outline-none sm:w-16 sm:px-2 dark:border-zinc-700 dark:text-zinc-100"
                    />
                  </td>
                  <td className="px-2 py-3.5 text-right tabular-nums text-zinc-500 sm:px-4 dark:text-zinc-400">
                    {line.med.gst}%
                  </td>
                  <td className="px-2 py-3.5 text-right font-medium tabular-nums text-zinc-900 sm:px-4 dark:text-zinc-100">
                    {money(line.amt)}
                  </td>
                  <td className="py-3.5 pl-1 text-right sm:pl-2">
                    <button
                      type="button"
                      onClick={() => removeFromCart(line.id)}
                      aria-label={`Remove ${line.med.name}`}
                      className="rounded-lg p-1 text-zinc-400 transition hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {!cartLines.length && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-zinc-400 dark:text-zinc-500">
                    No items yet. Search above to add medicines.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {err && (
          <div role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
            {err}
          </div>
        )}

        <div className="mt-6 flex flex-col items-end justify-between gap-4 border-t border-zinc-100 pt-5 sm:flex-row sm:items-center dark:border-zinc-800/80">
          <div className="flex items-baseline gap-3">
            <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">Total</span>
            <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-50">
              {money(cartTotal)}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setCart([]);
                setErr('');
              }}
              className="rounded-xl px-4 py-2 text-sm font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={saveBill}
              className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              <Printer className="h-4 w-4" />
              {settings.autoPrint ? 'Save & Print' : 'Save Bill'}
            </button>
          </div>
        </div>
      </div>

      {/* Recent Bills */}
      <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        <h3 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">Recent Bills</h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-100 text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
              <tr>
                <th className="pb-3 pr-2 sm:pr-4">Bill</th>
                <th className="px-2 pb-3 sm:px-4">Date</th>
                <th className="px-2 pb-3 sm:px-4">Customer</th>
                <th className="px-2 pb-3 text-right sm:px-4">Total</th>
                <th className="w-14 pb-3 pl-1 sm:w-16 sm:pl-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {recentBills.map((b) => (
                <tr key={b.no}>
                  <td className="py-3 pr-2 font-medium tabular-nums text-zinc-900 sm:pr-4 dark:text-zinc-100">#{b.no}</td>
                  <td className="px-2 py-3 tabular-nums text-zinc-500 sm:px-4 dark:text-zinc-400">{b.date}</td>
                  <td className="px-2 py-3 text-zinc-700 sm:px-4 dark:text-zinc-300">{b.customer || '—'}</td>
                  <td className="px-2 py-3 text-right font-medium tabular-nums text-zinc-900 sm:px-4 dark:text-zinc-100">
                    {money(b.total)}
                  </td>
                  <td className="py-3 pl-1 text-right sm:pl-2">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Print bill #${b.no}`}
                        onClick={() => printBill(b)}
                        className="rounded-lg p-1 text-zinc-400 transition hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        <Printer className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete bill #${b.no}`}
                        onClick={() => {
                          if (window.confirm('Delete this bill?')) {
                            store.removeBill(b.no);
                            onMutate();
                          }
                        }}
                        className="rounded-lg p-1 text-zinc-400 transition hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!recentBills.length && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-sm text-zinc-400 dark:text-zinc-500">
                    No bills yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function StockTab({ store, onMutate, lowThreshold, maxMedicines = Infinity, planName = '' }) {
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [batch, setBatch] = useState('');
  const [hsn, setHsn] = useState('');
  const [expiry, setExpiry] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('');
  const [gst, setGst] = useState('12');
  const [err, setErr] = useState('');

  const list = store.search(q);
  const todayStr = today();
  const soon = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);

  const nameMatches = useMemo(() => {
    const trimmed = name.trim().toLowerCase();
    if (!trimmed) return [];
    return store.state.medicines
      .filter((m) => m.name.toLowerCase().includes(trimmed))
      .slice(0, 5);
  }, [name, store]);

  const addMed = (e) => {
    e.preventDefault();
    setErr('');
    if (!String(name).trim()) {
      setErr('Medicine name is required.');
      return;
    }
    if (price === '' || !(Number(price) > 0)) {
      setErr('Please enter a valid price greater than 0.');
      return;
    }
    if (qty === '' || !Number.isInteger(Number(qty)) || Number(qty) < 0) {
      setErr('Please enter a valid whole number quantity (0 or more).');
      return;
    }
    if (maxMedicines !== Infinity && store.state.medicines.length >= maxMedicines) {
      setErr(
        `Medicine limit reached (${maxMedicines} max on ${planName || 'current'} plan). Upgrade or contact admin to increase your limit.`
      );
      return;
    }
    try {
      store.addMedicine({ name, batch, hsn, expiry, price, qty, gst });
      onMutate();
      setName('');
      setBatch('');
      setHsn('');
      setExpiry('');
      setPrice('');
      setQty('');
      setGst('12');
    } catch (error) {
      setErr(error.message);
    }
  };

  return (
    <div className="space-y-8">
      <form
        onSubmit={addMed}
        className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">Add Medicine</h2>
          <span className="text-xs font-medium text-zinc-500 tabular-nums dark:text-zinc-400">
            {store.state.medicines.length} / {maxMedicines === Infinity ? '∞' : maxMedicines} medicines
          </span>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">Medicine Name *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Paracetamol 500mg"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
            {nameMatches.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {nameMatches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setName(m.name);
                      setBatch(m.batch || '');
                      setHsn(m.hsn || '');
                      setPrice(String(m.price));
                      setGst(String(m.gst));
                    }}
                    title="Click to fill existing batch, price & GST"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] text-zinc-600 transition hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <span className="font-medium">{m.name}</span>
                    <span className="text-zinc-400">·</span>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {m.batch || 'No batch'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">Batch</label>
            <input
              type="text"
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
              placeholder="BTH-2024-001"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">HSN Code</label>
            <input
              type="text"
              value={hsn}
              onChange={(e) => setHsn(e.target.value)}
              placeholder="3004"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">Expiry Date</label>
            <input
              type="date"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950 dark:[color-scheme:dark]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">Price (₹) *</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="15.50"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm tabular-nums text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">Quantity *</label>
            <input
              type="number"
              min="0"
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="100"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm tabular-nums text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">GST %</label>
            <input
              type="number"
              min="0"
              max="28"
              value={gst}
              onChange={(e) => setGst(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm tabular-nums text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>
        </div>

        {err && (
          <div role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
            {err}
          </div>
        )}

        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            <Plus className="h-4 w-4" />
            Add Medicine
          </button>
        </div>
      </form>

      <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">Stock List</h2>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter medicines..."
              className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 py-2 pl-9 pr-3 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-100 text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
              <tr>
                <th className="pb-3 pr-4">Medicine</th>
                <th className="px-4 pb-3">Batch</th>
                <th className="px-4 pb-3">Expiry</th>
                <th className="px-4 pb-3 text-right">Price</th>
                <th className="px-4 pb-3 text-center">Qty</th>
                <th className="px-4 pb-3 text-right">GST</th>
                <th className="w-8 pb-3 pl-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {list.map((m) => {
                const isLow = m.qty <= lowThreshold;
                const isExpired = m.expiry && m.expiry < todayStr;
                const isExpiring = m.expiry && m.expiry <= soon && !isExpired;
                return (
                  <tr key={m.id}>
                    <td className="py-3.5 pr-4">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">{m.name}</span>
                        {isLow && (
                          <span className="rounded-full bg-amber-100/80 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            Low
                          </span>
                        )}
                        {!isLow && isExpired && (
                          <span className="rounded-full bg-rose-100/80 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            Expired
                          </span>
                        )}
                        {!isLow && isExpiring && (
                          <span className="rounded-full bg-orange-100/80 px-2 py-0.5 text-[11px] font-medium text-orange-700 dark:bg-orange-950/60 dark:text-orange-300">
                            Expiring
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-zinc-500 dark:text-zinc-400">{m.batch || '—'}</td>
                    <td className="px-4 py-3.5 tabular-nums text-zinc-500 dark:text-zinc-400">{m.expiry || '—'}</td>
                    <td className="px-4 py-3.5 text-right">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={m.price}
                        onChange={(e) => {
                          store.updateMedicine(m.id, { price: e.target.value });
                          onMutate();
                        }}
                        className="w-24 rounded-lg border border-zinc-200 bg-transparent px-2 py-1 text-right text-sm tabular-nums focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:text-zinc-100"
                      />
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <input
                        type="number"
                        min="0"
                        value={m.qty}
                        onChange={(e) => {
                          store.updateMedicine(m.id, { qty: e.target.value });
                          onMutate();
                        }}
                        className="w-20 rounded-lg border border-zinc-200 bg-transparent px-2 py-1 text-center text-sm tabular-nums focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:text-zinc-100"
                      />
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-zinc-500 dark:text-zinc-400">{m.gst}%</td>
                    <td className="py-3.5 pl-2 text-right">
                      <button
                        type="button"
                        aria-label={`Delete ${m.name}`}
                        onClick={() => {
                          if (window.confirm('Delete this medicine?')) {
                            store.removeMedicine(m.id);
                            onMutate();
                          }
                        }}
                        className="rounded-lg p-1 text-zinc-400 transition hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!list.length && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-zinc-400 dark:text-zinc-500">
                    No medicines yet. Add your first medicine above.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function UpgradeNotice({ feature, requiredPlan }) {
  return (
    <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-dashed border-zinc-300 bg-zinc-50/70 p-6 sm:flex-row sm:items-center dark:border-zinc-700 dark:bg-zinc-900/40">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-zinc-200/70 p-2 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
          <Lock className="h-4 w-4" />
        </div>
        <div>
          <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{feature}</h4>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Included in the {requiredPlan} plan and above.
          </p>
        </div>
      </div>
      <a
        href="#payment"
        onClick={(e) => {
          e.preventDefault();
          window.location.hash = '';
          setTimeout(() => {
            document.getElementById('payment')?.scrollIntoView({ behavior: 'smooth' });
          }, 100);
        }}
        className="shrink-0 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
      >
        Upgrade Plan
      </a>
    </div>
  );
}

function ReportsTab({ store, lowThreshold, storeName, planLimits, storageKey, isTrial = false }) {
  const [restoreErr, setRestoreErr] = useState('');
  const t = today();
  const soon = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  const lowItems = store.lowStock(lowThreshold);
  const expiringItems = store.state.medicines.filter((m) => m.expiry && m.expiry <= soon);

  const downloadStockPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const meds = store.state.medicines;
    const totalUnits = meds.reduce((s, m) => s + Number(m.qty || 0), 0);
    const totalValue = store.inventoryValue();

    doc.setFontSize(16);
    doc.text(`${storeName || 'MedStore'} — Stock Report`, 40, 44);
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(
      `Generated: ${t}   |   Items: ${meds.length}   |   Units: ${totalUnits}   |   Low Stock: ${lowItems.length}   |   Value: Rs. ${totalValue.toFixed(2)}`,
      40,
      64
    );

    const rows = meds.map((m, idx) => {
      const isLow = m.qty <= lowThreshold;
      const isExpired = m.expiry && m.expiry < t;
      const isExpiring = m.expiry && m.expiry <= soon && !isExpired;
      const status = isExpired ? 'Expired' : isExpiring ? 'Expiring' : isLow ? 'Low Stock' : 'OK';
      return [
        String(idx + 1),
        m.name,
        m.batch || '—',
        m.expiry || '—',
        Number(m.price || 0).toFixed(2),
        String(m.qty),
        `${m.gst}%`,
        status,
      ];
    });

    autoTable(doc, {
      startY: 80,
      head: [['#', 'Medicine', 'Batch', 'Expiry', 'Price (Rs.)', 'Qty', 'GST', 'Status']],
      body: rows.length ? rows : [['—', 'No medicines in stock', '—', '—', '—', '—', '—', '—']],
      styles: { fontSize: 9, cellPadding: 6 },
      headStyles: { fillColor: [24, 24, 27], textColor: 255 },
      alternateRowStyles: { fillColor: [250, 250, 250] },
      columnStyles: {
        0: { halign: 'right', cellWidth: 28 },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
      },
    });

    doc.save(`medstore-stock-${t}.pdf`);
  };

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        <h3 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Low Stock (Qty ≤ {lowThreshold})
        </h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-100 text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
              <tr>
                <th className="pb-3 pr-4">Medicine</th>
                <th className="pb-3 text-right">Qty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {lowItems.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 pr-4 font-medium text-zinc-900 dark:text-zinc-100">{m.name}</td>
                  <td className="py-3 text-right">
                    <span className="rounded-full bg-amber-100/80 px-2.5 py-0.5 text-xs font-medium tabular-nums text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                      {m.qty}
                    </span>
                  </td>
                </tr>
              ))}
              {!lowItems.length && (
                <tr>
                  <td colSpan={2} className="py-6 text-center text-sm text-zinc-400 dark:text-zinc-500">
                    No low stock items ✓
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        <h3 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Expired or Expiring within 90 Days
        </h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-100 text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
              <tr>
                <th className="pb-3 pr-4">Medicine</th>
                <th className="px-4 pb-3">Batch</th>
                <th className="px-4 pb-3">Expiry</th>
                <th className="pb-3 pl-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {expiringItems.map((m) => {
                const expired = m.expiry < t;
                return (
                  <tr key={`${m.id}-${m.expiry}`}>
                    <td className="py-3 pr-4 font-medium text-zinc-900 dark:text-zinc-100">{m.name}</td>
                    <td className="px-4 py-3 text-zinc-500 dark:text-zinc-400">{m.batch || '—'}</td>
                    <td className={`px-4 py-3 tabular-nums ${expired ? 'font-medium text-rose-600 dark:text-rose-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
                      {m.expiry}
                    </td>
                    <td className="py-3 pl-4">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          expired
                            ? 'bg-rose-100/80 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-orange-100/80 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                        }`}
                      >
                        {expired ? 'Expired' : 'Expiring soon'}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {!expiringItems.length && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-sm text-zinc-400 dark:text-zinc-500">
                    No expiring medicines ✓
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              GST Slab Summary (GSTR-1)
            </h3>
            <p className="text-xs text-zinc-400">Taxable value, CGST, SGST, and total GST by rate</p>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-100 text-xs font-medium uppercase tracking-wider text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
              <tr>
                <th className="pb-2.5 pr-4">GST Slab</th>
                <th className="px-4 pb-2.5 text-right">Taxable</th>
                <th className="px-4 pb-2.5 text-right">CGST</th>
                <th className="px-4 pb-2.5 text-right">SGST</th>
                <th className="px-4 pb-2.5 text-right">Total GST</th>
                <th className="pb-2.5 pl-4 text-right">Total Sales</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {store.gstSummary().map((s) => (
                <tr key={s.rate}>
                  <td className="py-2.5 pr-4 font-medium tabular-nums">{s.rate}%</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{money(s.taxable)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{money(s.cgst)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{money(s.sgst)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{money(s.totalTax)}</td>
                  <td className="py-2.5 pl-4 text-right font-medium tabular-nums">{money(s.totalSales)}</td>
                </tr>
              ))}
              {!store.gstSummary().length && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-sm text-zinc-400 dark:text-zinc-500">
                    No GST bills recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        <h3 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">Exports &amp; Backup</h3>
        {!planLimits.reportsAndBackup ? (
          <div className="mt-4">
            <UpgradeNotice feature="Stock PDF Export & Data Backup" requiredPlan="Professional" />
          </div>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={downloadStockPdf}
                className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                <FileText className="h-4 w-4" />
                Download Stock PDF
              </button>
              <button
                type="button"
                disabled={isTrial}
                title={isTrial ? 'Upgrade to a paid plan to download backups' : 'Download JSON backup'}
                onClick={() => {
                  if (isTrial) return;
                  const blob = new Blob([JSON.stringify(store.snapshot(), null, 2)], { type: 'application/json' });
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(blob);
                  a.download = `medstore-backup-${today()}.json`;
                  a.click();
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Download className="h-4 w-4" />
                {isTrial ? 'Download Backup (Paid Only)' : 'Download Backup'}
              </button>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800">
                <Upload className="h-4 w-4" />
                Restore Backup
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    setRestoreErr('');
                    const f = e.target.files[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      try {
                        const data = JSON.parse(reader.result);
                        if (!Array.isArray(data.medicines) || !Array.isArray(data.bills)) {
                          throw new Error('Not a MedStore backup');
                        }
                        if (!window.confirm('Replace all current data with this backup?')) return;
                        localStorage.setItem(storageKey, JSON.stringify(data));
                        window.location.reload();
                      } catch (err) {
                        setRestoreErr(err.message);
                      }
                    };
                    reader.readAsText(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {restoreErr && (
              <div role="alert" className="mt-3 rounded-xl bg-rose-50 px-4 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                {restoreErr}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function DashboardTab({ store, planLimits, isTrial = false }) {
  const days = store.salesByDay(7);
  const week = days.reduce((s, d) => s + d.total, 0);
  const top = store.topItems(6);
  const meds = store.state.medicines.slice().sort((a, b) => b.qty - a.qty);
  const [tables, setTables] = useState({ sales: false, top: false, stock: false });

  if (!planLimits.reportsAndBackup) {
    return (
      <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        <h3 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Sales Dashboard
        </h3>
        <div className="mt-4">
          <UpgradeNotice feature="Sales Analytics & Revenue Charts" requiredPlan="Professional" />
        </div>
      </div>
    );
  }

  const allTimeRevenue = store.state.bills.reduce((s, b) => s + Number(b.total || 0), 0);
  const totalGst = store.state.bills.reduce((s, b) => s + Number(b.tax || 0), 0);
  const avgBill = store.state.bills.length ? allTimeRevenue / store.state.bills.length : 0;

  const exportBillsCsv = () => {
    const header = 'Bill No,Date,Customer,Subtotal,GST,Total\n';
    const body = store.state.bills
      .map((b) => `${b.no},${b.date},"${String(b.customer || '').replace(/"/g, '""')}",${b.subtotal},${b.tax},${b.total}`)
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `medstore-sales-${today()}.csv`;
    a.click();
  };

  return (
    <div className="space-y-8">
      {planLimits.advancedReports && (
        <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                Advanced Reports
              </h3>
              <p className="text-xs text-zinc-400">Enterprise financial &amp; tax summary</p>
            </div>
            <button
              type="button"
              disabled={isTrial}
              title={isTrial ? 'Upgrade to a paid plan to export Sales CSV' : 'Export Sales CSV'}
              onClick={() => {
                if (isTrial) return;
                exportBillsCsv();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5" />
              {isTrial ? 'Export Sales CSV (Paid Only)' : 'Export Sales CSV'}
            </button>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-zinc-50 p-3.5 dark:bg-zinc-800/60">
              <div className="text-[11px] text-zinc-400">Inventory Value</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{money(store.inventoryValue())}</div>
            </div>
            <div className="rounded-xl bg-zinc-50 p-3.5 dark:bg-zinc-800/60">
              <div className="text-[11px] text-zinc-400">All-Time Revenue</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{money(allTimeRevenue)}</div>
            </div>
            <div className="rounded-xl bg-zinc-50 p-3.5 dark:bg-zinc-800/60">
              <div className="text-[11px] text-zinc-400">GST Collected</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{money(totalGst)}</div>
            </div>
            <div className="rounded-xl bg-zinc-50 p-3.5 dark:bg-zinc-800/60">
              <div className="text-[11px] text-zinc-400">Avg. Bill Value</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{money(avgBill)}</div>
            </div>
          </div>
        </div>
      )}
      <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h3 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              Sales — Last 7 Days
            </h3>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium tabular-nums text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              ₹{fmtCompact(week)} this week
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTables((t) => ({ ...t, sales: !t.sales }))}
            className="rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            {tables.sales ? 'Chart view' : 'Table view'}
          </button>
        </div>

        <div className="mt-5">
          {!tables.sales ? (
            <LineChart
              data={days.map((d) => {
                const formatted = formatDateDMY(d.date);
                return {
                  value: d.total,
                  label: formatted,
                  tipLabel: formatted,
                };
              })}
              label="Sales over the last 7 days"
            />
          ) : (
            <table className="w-full text-left text-base">
              <thead className="border-b border-zinc-100 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <tr>
                  <th className="pb-3">Date</th>
                  <th className="pb-3 text-right">Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {days.map((d) => (
                  <tr key={d.date}>
                    <td className="py-3 tabular-nums">{formatDateDMY(d.date)}</td>
                    <td className="py-3 text-right font-medium tabular-nums">{money(d.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">Top Sellers</h3>
              <p className="text-sm text-zinc-500 dark:text-zinc-400">By revenue, all time</p>
            </div>
            <button
              type="button"
              onClick={() => setTables((t) => ({ ...t, top: !t.top }))}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              {tables.top ? 'Chart view' : 'Table view'}
            </button>
          </div>
          <div className="mt-5">
            {!tables.top ? (
              <BarChart
                data={top.map((t) => ({
                  label: t.name,
                  value: t.total,
                  tip: `${t.qty} units sold · ${money(t.total)}`,
                }))}
                label="Top selling medicines by revenue"
                fmt={money}
                empty="No sales yet — best sellers appear here after your first bill."
              />
            ) : (
              <table className="w-full text-left text-base">
                <thead className="border-b border-zinc-100 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <tr>
                    <th className="pb-3">Medicine</th>
                    <th className="pb-3 text-right">Qty</th>
                    <th className="pb-3 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                  {top.map((t) => (
                    <tr key={t.name}>
                      <td className="py-3 font-medium">{t.name}</td>
                      <td className="py-3 text-right tabular-nums">{t.qty}</td>
                      <td className="py-3 text-right font-medium tabular-nums">{money(t.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 sm:p-7 dark:border-zinc-800/80 dark:bg-zinc-900/60">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">Stock Levels</h3>
              <p className="text-sm text-zinc-500 dark:text-zinc-400">Units in hand per medicine</p>
            </div>
            <button
              type="button"
              onClick={() => setTables((t) => ({ ...t, stock: !t.stock }))}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              {tables.stock ? 'Chart view' : 'Table view'}
            </button>
          </div>
          <div className="mt-5">
            {!tables.stock ? (
              <BarChart
                data={meds.map((m) => ({
                  label: m.name,
                  value: m.qty,
                  tip: `${m.qty} units in stock${m.qty <= 10 ? ' · low stock' : ''}`,
                }))}
                label="Stock units per medicine"
                fmt={(n) => String(n)}
                empty="No medicines yet — add stock to see it charted."
                max={8}
                labelW={190}
              />
            ) : (
              <table className="w-full text-left text-base">
                <thead className="border-b border-zinc-100 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <tr>
                    <th className="pb-3">Medicine</th>
                    <th className="pb-3 text-right">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                  {meds.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5">{m.name}</td>
                      <td className="py-2.5 text-right tabular-nums">{m.qty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function BalanceDueTab({ store, storageKey, storeName, upiId }) {
  const dueKey = `${storageKey || 'medstore-v1'}-balance-due`;
  const [entries, setEntries] = useState(() => {
    try {
      const raw = localStorage.getItem(dueKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(dueKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setEntries(Array.isArray(parsed) ? parsed : []);
    } catch {
      setEntries([]);
    }
  }, [dueKey]);

  const saveEntries = (next) => {
    setEntries(next);
    try {
      localStorage.setItem(dueKey, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [items, setItems] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [showMedSuggestions, setShowMedSuggestions] = useState(false);
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedCustomer, setSelectedCustomer] = useState(null);

  const existingCustomers = useMemo(() => {
    const map = new Map();
    for (const entry of entries) {
      const key = `${entry.name.trim().toLowerCase()}|${entry.phone.trim()}`;
      const prev = map.get(key) || {
        name: entry.name,
        phone: entry.phone,
        pendingDue: 0,
      };
      if (!entry.paid) {
        prev.pendingDue += Number(entry.amount || 0);
      }
      map.set(key, prev);
    }
    return Array.from(map.values());
  }, [entries]);

  const matchedCustomer = useMemo(() => {
    const cleanName = name.trim().toLowerCase();
    const cleanPhone = phone.trim();
    if (!cleanName) return null;
    return (
      existingCustomers.find(
        (c) =>
          c.name.trim().toLowerCase() === cleanName &&
          (!cleanPhone || c.phone.trim() === cleanPhone),
      ) || null
    );
  }, [existingCustomers, name, phone]);

  const existingDue = matchedCustomer ? matchedCustomer.pendingDue : 0;
  const newDueNum = Number(amount) || 0;
  const totalWithNewDue = Math.round((existingDue + newDueNum) * 100) / 100;

  const customerSuggestions = showCustomerSuggestions
    ? existingCustomers
        .filter((c) => {
          const q = name.trim().toLowerCase();
          if (!q) return true;
          return c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q);
        })
        .slice(0, 6)
    : [];

  const pickCustomer = (c) => {
    setName(c.name);
    setPhone(c.phone);
    setShowCustomerSuggestions(false);
  };

  const stockMeds = store?.state?.medicines || [];
  const lastToken = items.split(',').pop().trim().toLowerCase();
  const medSuggestions = showMedSuggestions
    ? stockMeds
        .filter((m) =>
          !lastToken
            ? true
            : m.name.toLowerCase().includes(lastToken) ||
              (m.batch || '').toLowerCase().includes(lastToken),
        )
        .slice(0, 6)
    : [];

  const pickStockMed = (med) => {
    const parts = items.split(',');
    parts[parts.length - 1] = ` ${med.name}`;
    const nextItems = parts
      .map((p) => p.trim())
      .filter(Boolean)
      .join(', ');
    setItems(`${nextItems}, `);
    if (!amount && Number(med.price) > 0) {
      setAmount(String(med.price));
    }
    setShowMedSuggestions(false);
  };

  const selectedCustomerEntries = useMemo(() => {
    if (!selectedCustomer) return [];
    const targetName = selectedCustomer.name.trim().toLowerCase();
    const targetPhone = selectedCustomer.phone.trim();
    return entries.filter(
      (e) =>
        e.name.trim().toLowerCase() === targetName &&
        e.phone.trim() === targetPhone,
    );
  }, [entries, selectedCustomer]);

  const selectedRemaining = selectedCustomerEntries
    .filter((e) => !e.paid)
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const selectedPaidTotal = selectedCustomerEntries
    .filter((e) => e.paid)
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const buildCustomerStatementPdf = () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    doc.setFontSize(15);
    doc.text(`${storeName || 'MedStore'} — Customer Balance Statement`, 40, 44);
    doc.setFontSize(10);
    doc.setTextColor(90);
    doc.text(
      `Customer: ${selectedCustomer.name}   |   Contact: ${selectedCustomer.phone}`,
      40,
      64,
    );
    doc.text(
      `Remaining Due: Rs. ${selectedRemaining.toFixed(2)}   |   Paid: Rs. ${selectedPaidTotal.toFixed(2)}   |   Generated: ${formatDateDMY(new Date().toISOString().slice(0, 10))}`,
      40,
      80,
    );
    autoTable(doc, {
      startY: 96,
      head: [['Date', 'Items Bought', 'Notes', 'Amount (Rs.)', 'Status']],
      body: selectedCustomerEntries.map((e) => [
        formatDateDMY(e.date),
        e.items,
        e.notes || '—',
        Number(e.amount || 0).toFixed(2),
        e.paid ? `Paid${e.paidAt ? ` (${formatDateDMY(e.paidAt)})` : ''}` : 'Pending',
      ]),
      styles: { fontSize: 9, cellPadding: 5 },
      headStyles: { fillColor: [24, 24, 27] },
    });
    const safeName = selectedCustomer.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const fileName = `${safeName || 'customer'}-statement.pdf`;
    return { doc, fileName };
  };

  const downloadCustomerStatementPdf = () => {
    if (!selectedCustomer) return;
    const { doc, fileName } = buildCustomerStatementPdf();
    doc.save(fileName);
  };

  const shareStatementOnWhatsApp = async () => {
    if (!selectedCustomer) return;
    const { doc, fileName } = buildCustomerStatementPdf();
    const digits = selectedCustomer.phone.replace(/\D/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    const pendingLines = selectedCustomerEntries
      .filter((e) => !e.paid)
      .map((e) => `• ${formatDateDMY(e.date)}: ${e.items} — Rs. ${Number(e.amount || 0).toFixed(2)}`)
      .join('\n');
    const cleanUpi = (upiId || '').trim();
    const upiLink =
      cleanUpi && selectedRemaining > 0
        ? `upi://pay?pa=${cleanUpi}&pn=${encodeURIComponent(storeName || 'MedStore')}&am=${selectedRemaining.toFixed(2)}&cu=INR`
        : '';
    const msg = [
      `*${storeName || 'MedStore'} — Balance Due Statement*`,
      `Customer: ${selectedCustomer.name}`,
      `Remaining Balance Due: *Rs. ${selectedRemaining.toFixed(2)}*`,
      pendingLines ? `\nPending Items:\n${pendingLines}` : '',
      upiLink ? `\nUPI ID: ${cleanUpi}\nPay ₹${selectedRemaining.toFixed(2)}: ${upiLink}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const pdfBlob = doc.output('blob');
      const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        await navigator.share({
          files: [pdfFile],
          title: `${selectedCustomer.name} Balance Statement`,
          text: msg,
        });
        return;
      }
    } catch {
      // Fallback to download + wa.me if Web Share is cancelled or unavailable
    }

    doc.save(fileName);
    const url = `https://wa.me/${waPhone}?text=${encodeURIComponent(`${msg}\n\n(PDF statement downloaded — please attach ${fileName})`)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleAdd = (e) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    const cleanItems = items.trim();
    const numAmount = Number(amount);

    if (!cleanName) {
      setErr('Customer name is required.');
      return;
    }
    if (!cleanPhone) {
      setErr('Contact number is required.');
      return;
    }
    if (!cleanItems) {
      setErr('Please enter what the customer bought.');
      return;
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setErr('Please enter a valid balance due amount.');
      return;
    }

    if (editingId) {
      const next = entries.map((entry) =>
        entry.id === editingId
          ? {
              ...entry,
              name: cleanName,
              phone: cleanPhone,
              items: cleanItems,
              amount: Math.round(numAmount * 100) / 100,
              date: date || entry.date,
              notes: notes.trim(),
            }
          : entry,
      );
      saveEntries(next);
      setEditingId(null);
    } else {
      const next = [
        {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          name: cleanName,
          phone: cleanPhone,
          items: cleanItems,
          amount: Math.round(numAmount * 100) / 100,
          date: date || new Date().toISOString().slice(0, 10),
          notes: notes.trim(),
          paid: false,
          paidAt: '',
        },
        ...entries,
      ];
      saveEntries(next);
    }
    setName('');
    setPhone('');
    setItems('');
    setAmount('');
    setDate(new Date().toISOString().slice(0, 10));
    setNotes('');
    setErr('');
  };

  const startEdit = (entry) => {
    setEditingId(entry.id);
    setName(entry.name);
    setPhone(entry.phone);
    setItems(entry.items);
    setAmount(String(entry.amount));
    setDate(entry.date || new Date().toISOString().slice(0, 10));
    setNotes(entry.notes || '');
    setErr('');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setName('');
    setPhone('');
    setItems('');
    setAmount('');
    setDate(new Date().toISOString().slice(0, 10));
    setNotes('');
    setErr('');
  };

  const togglePaid = (id) => {
    const next = entries.map((entry) =>
      entry.id === id
        ? {
            ...entry,
            paid: !entry.paid,
            paidAt: !entry.paid ? new Date().toISOString().slice(0, 10) : '',
          }
        : entry,
    );
    saveEntries(next);
  };

  const removeEntry = (id) => {
    saveEntries(entries.filter((entry) => entry.id !== id));
  };

  const pendingEntries = entries.filter((e) => !e.paid);
  const totalPending = pendingEntries.reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const groupedCustomers = useMemo(() => {
    const map = new Map();
    for (const entry of entries) {
      const key = `${entry.name.trim().toLowerCase()}|${entry.phone.trim()}`;
      const prev = map.get(key) || {
        key,
        name: entry.name,
        phone: entry.phone,
        pendingDue: 0,
        paidTotal: 0,
        count: 0,
        lastDate: entry.date,
        itemsText: '',
      };
      prev.count += 1;
      if (entry.paid) {
        prev.paidTotal += Number(entry.amount || 0);
      } else {
        prev.pendingDue += Number(entry.amount || 0);
      }
      if (entry.date && (!prev.lastDate || entry.date > prev.lastDate)) {
        prev.lastDate = entry.date;
      }
      prev.itemsText += ` ${entry.items} ${entry.notes || ''}`;
      map.set(key, prev);
    }
    return Array.from(map.values());
  }, [entries]);

  const filteredCustomers = groupedCustomers.filter((c) => {
    if (filter === 'pending' && c.pendingDue <= 0) return false;
    if (filter === 'paid' && c.pendingDue > 0) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.itemsText.toLowerCase().includes(q)
    );
  });

  const markCustomerAllPaid = (c) => {
    const targetName = c.name.trim().toLowerCase();
    const targetPhone = c.phone.trim();
    const todayStr = new Date().toISOString().slice(0, 10);
    saveEntries(
      entries.map((entry) =>
        entry.name.trim().toLowerCase() === targetName &&
        entry.phone.trim() === targetPhone &&
        !entry.paid
          ? { ...entry, paid: true, paidAt: todayStr }
          : entry,
      ),
    );
  };

  const removeCustomerAll = (c) => {
    const targetName = c.name.trim().toLowerCase();
    const targetPhone = c.phone.trim();
    saveEntries(
      entries.filter(
        (entry) =>
          !(
            entry.name.trim().toLowerCase() === targetName &&
            entry.phone.trim() === targetPhone
          ),
      ),
    );
  };

  const downloadAllCustomersPdf = () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    doc.setFontSize(15);
    doc.text(`${storeName || 'MedStore'} — Balance Due Customers`, 40, 44);
    doc.setFontSize(10);
    doc.setTextColor(90);
    doc.text(
      `Generated: ${formatDateDMY(new Date().toISOString().slice(0, 10))}   |   Customers: ${filteredCustomers.length}   |   Total Pending: Rs. ${totalPending.toFixed(2)}`,
      40,
      64,
    );
    autoTable(doc, {
      startY: 82,
      head: [['Customer', 'Contact', 'Entries', 'Last Date', 'Balance Due (Rs.)', 'Status']],
      body: filteredCustomers.map((c) => [
        c.name,
        c.phone,
        String(c.count),
        formatDateDMY(c.lastDate),
        c.pendingDue.toFixed(2),
        c.pendingDue <= 0 ? 'Paid' : 'Pending',
      ]),
      styles: { fontSize: 9, cellPadding: 5 },
      headStyles: { fillColor: [24, 24, 27] },
    });
    doc.save('balance-due-customers.pdf');
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              Customer Balance Due Entry
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Record customers who purchased medicines on credit and track pending payments.
            </p>
          </div>
          <div className="rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
            Total Due: <span className="font-semibold tabular-nums">{money(totalPending)}</span> ({pendingEntries.length} pending)
          </div>
        </div>

        <form onSubmit={handleAdd} className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="relative">
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Customer Name *
            </label>
            <input
              type="text"
              value={name}
              onFocus={() => setShowCustomerSuggestions(true)}
              onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 150)}
              onChange={(e) => {
                setName(e.target.value);
                setShowCustomerSuggestions(true);
              }}
              placeholder="e.g. Ramesh Patel"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
            {customerSuggestions.length > 0 && (
              <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                {customerSuggestions.map((c) => (
                  <button
                    key={`${c.name}-${c.phone}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickCustomer(c);
                    }}
                    className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs transition hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">
                      {c.name}
                      <span className="ml-1.5 text-[11px] text-zinc-400">{c.phone}</span>
                    </span>
                    <span className="tabular-nums text-amber-600 dark:text-amber-400">
                      Due: {money(c.pendingDue)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Contact Number *
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 9876543210"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm tabular-nums text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              New Due of Today (₹) *
            </label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm tabular-nums text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
            {matchedCustomer && (
              <p className="mt-1 text-[11px] tabular-nums text-amber-700 dark:text-amber-400">
                Existing Due: {money(existingDue)} · New Total: {money(totalWithNewDue)}
              </p>
            )}
          </div>

          <div className="relative sm:col-span-2">
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Medicines / Items Bought *
            </label>
            <input
              type="text"
              value={items}
              onFocus={() => setShowMedSuggestions(true)}
              onBlur={() => setTimeout(() => setShowMedSuggestions(false), 150)}
              onChange={(e) => {
                setItems(e.target.value);
                setShowMedSuggestions(true);
              }}
              placeholder="Type to search from stock or enter items (e.g. Paracetamol 500mg)"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
            {medSuggestions.length > 0 && (
              <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                {medSuggestions.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickStockMed(m);
                    }}
                    className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs transition hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">
                      {m.name}
                      {m.batch ? (
                        <span className="ml-1.5 text-[11px] text-zinc-400">({m.batch})</span>
                      ) : null}
                    </span>
                    <span className="tabular-nums text-zinc-500 dark:text-zinc-400">
                      {money(m.price)} · Qty {m.qty}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm tabular-nums text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Promised to pay on Friday"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>

          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              <Plus className="h-4 w-4" />
              {editingId ? 'Update Entry' : 'Add Balance Due'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={cancelEdit}
                className="rounded-xl border border-zinc-200 px-3.5 py-2 text-sm font-medium text-zinc-600 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        {err && (
          <p className="mt-3 text-xs font-medium text-rose-600 dark:text-rose-400">{err}</p>
        )}
      </div>

      <div className="rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Balance Due Customers ({filteredCustomers.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, phone, items..."
                className="w-56 rounded-xl border border-zinc-200/80 bg-zinc-50/50 py-1.5 pl-8 pr-3 text-xs text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500"
              />
            </div>

            <div className="inline-flex rounded-xl border border-zinc-200/80 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
              {[
                { id: 'all', label: 'All' },
                { id: 'pending', label: 'Pending' },
                { id: 'paid', label: 'Paid' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    filter === f.id
                      ? 'bg-white text-zinc-900 shadow-2xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={downloadAllCustomersPdf}
              disabled={filteredCustomers.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200/80 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200/80 text-xs font-medium text-zinc-400 dark:border-zinc-800">
                <th className="pb-3 pr-4 font-medium">Customer</th>
                <th className="px-4 pb-3 font-medium">Contact</th>
                <th className="px-4 pb-3 font-medium">Last Date</th>
                <th className="px-4 pb-3 text-right font-medium">Balance Due</th>
                <th className="px-4 pb-3 font-medium">Status</th>
                <th className="pb-3 pl-4 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {filteredCustomers.map((c) => (
                <tr
                  key={c.key}
                  onClick={() => setSelectedCustomer({ name: c.name, phone: c.phone })}
                  className="cursor-pointer align-middle transition hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                >
                  <td className="py-3.5 pr-4">
                    <button
                      type="button"
                      onClick={() => setSelectedCustomer({ name: c.name, phone: c.phone })}
                      className="text-left font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-2 transition hover:text-zinc-600 dark:text-zinc-100 dark:decoration-zinc-700 dark:hover:text-zinc-300"
                    >
                      {c.name}
                    </button>
                    <div className="mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                      {c.count} {c.count === 1 ? 'entry' : 'entries'} · Click name to view items
                    </div>
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-zinc-600 dark:text-zinc-300">
                    {c.phone}
                  </td>
                  <td className="px-4 py-3.5 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                    {formatDateDMY(c.lastDate)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {money(c.pendingDue)}
                  </td>
                  <td className="px-4 py-3.5">
                    {c.pendingDue <= 0 ? (
                      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Paid
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                        Pending
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 pl-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {c.pendingDue > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            markCustomerAllPaid(c);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-emerald-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Mark Paid
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeCustomerAll(c);
                        }}
                        aria-label={`Delete ${c.name}`}
                        className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredCustomers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-zinc-400 dark:text-zinc-500">
                    No balance due customers found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setSelectedCustomer(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                  {selectedCustomer.name}
                </h3>
                <p className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                  Contact: {selectedCustomer.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                aria-label="Close statement"
                className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
                <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  Remaining Amount
                </div>
                <div className="mt-0.5 text-lg font-semibold tabular-nums text-amber-900 dark:text-amber-200">
                  {money(selectedRemaining)}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Paid Amount
                </div>
                <div className="mt-0.5 text-lg font-semibold tabular-nums text-emerald-900 dark:text-emerald-200">
                  {money(selectedPaidTotal)}
                </div>
              </div>
            </div>

            <div className="mt-4 max-h-72 overflow-y-auto rounded-xl border border-zinc-200/80 dark:border-zinc-800">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-zinc-50 text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Date</th>
                    <th className="px-3 py-2 font-medium">Items Purchased</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {selectedCustomerEntries.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2.5 tabular-nums text-zinc-500 dark:text-zinc-400">
                        {formatDateDMY(item.date)}
                      </td>
                      <td className="px-3 py-2.5 text-zinc-800 dark:text-zinc-200">
                        <div>{item.items}</div>
                        {item.notes && (
                          <div className="text-[11px] text-zinc-400">{item.notes}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                        {money(item.amount)}
                      </td>
                      <td className="px-3 py-2.5">
                        {item.paid ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Paid
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              startEdit(item);
                              setSelectedCustomer(null);
                            }}
                            className="rounded border border-zinc-200 px-2 py-0.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => togglePaid(item.id)}
                            className="rounded border border-zinc-200 px-2 py-0.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            {item.paid ? 'Reopen' : 'Paid'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeEntry(item.id)}
                            aria-label="Delete item"
                            className="rounded p-1 text-zinc-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={downloadCustomerStatementPdf}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download Statement (PDF)
              </button>
              <button
                type="button"
                onClick={shareStatementOnWhatsApp}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-emerald-700"
              >
                WhatsApp PDF Statement
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const TABS = [
  { id: 'bill', label: 'Billing', icon: Receipt },
  { id: 'stock', label: 'Stock', icon: Package },
  { id: 'due', label: 'Balance Due', icon: Wallet },
  { id: 'report', label: 'Reports', icon: FileText },
  { id: 'charts', label: 'Dashboard', icon: BarChart3 },
];

function LoginScreen({ onAuthenticated }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [checking, setChecking] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const googleBtnRef = useRef(null);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

  useEffect(() => {
    if (!googleClientId || resetMode) return;
    let rendered = false;
    const tryRender = () => {
      if (rendered || !window.google?.accounts?.id || !googleBtnRef.current) return false;
      rendered = true;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response) => {
          setErr('');
          setChecking(true);
          try {
            const next = await loginWithGoogleCredential(response.credential);
            onAuthenticated(next);
          } catch (error) {
            setErr(error.message);
          } finally {
            setChecking(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 320,
        text: 'continue_with',
        shape: 'pill',
      });
      return true;
    };

    if (!tryRender()) {
      const id = setInterval(() => {
        if (tryRender()) clearInterval(id);
      }, 250);
      return () => clearInterval(id);
    }
  }, [googleClientId, onAuthenticated, resetMode]);

  const handleTrialLogin = async (e) => {
    e.preventDefault();
    setErr('');
    setChecking(true);
    try {
      const next = await loginWithTrial(email, password);
      onAuthenticated(next);
    } catch (error) {
      setErr(error.message);
    } finally {
      setChecking(false);
    }
  };

  const handleClaimPlan = async () => {
    setErr('');
    setChecking(true);
    try {
      await claimPlanWithEmail(email, password);
      onAuthenticated(getTrialStatus(email));
    } catch (error) {
      setErr(error.message);
    } finally {
      setChecking(false);
    }
  };

  const handleGoogleFallbackClick = () => {
    setErr(
      'Google Sign-In requires VITE_GOOGLE_CLIENT_ID in your Vercel environment variables.'
    );
  };

  const handleSendResetCode = async (e) => {
    e.preventDefault();
    setErr('');
    setNotice('');
    setChecking(true);
    try {
      await requestPasswordReset(email);
      setCodeSent(true);
      setNotice('A 6-digit reset code has been sent to your email.');
    } catch (error) {
      setErr(error.message);
    } finally {
      setChecking(false);
    }
  };

  const handleConfirmReset = async (e) => {
    e.preventDefault();
    setErr('');
    setNotice('');
    setChecking(true);
    try {
      await confirmPasswordReset(email, resetCode, resetNewPwd);
      setResetMode(false);
      setCodeSent(false);
      setResetCode('');
      setResetNewPwd('');
      setPassword('');
      setNotice('Password reset successful! You can now sign in with your new password.');
    } catch (error) {
      setErr(error.message);
    } finally {
      setChecking(false);
    }
  };

  if (resetMode) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafafa] px-4 text-zinc-900 dark:bg-[#09090b] dark:text-zinc-100">
        <div className="w-full max-w-sm rounded-2xl border border-zinc-200/80 bg-white p-7 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <img src="/favicon.svg" alt="MedStore logo" className="h-8 w-8 rounded-lg" />
              <span className="text-base font-semibold tracking-tight">MedStore</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setResetMode(false);
                setCodeSent(false);
                setErr('');
                setNotice('');
              }}
              className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
            >
              ← Back to Sign In
            </button>
          </div>

          <h1 className="mt-5 text-xl font-semibold tracking-tight">Reset Password</h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Enter your account email to receive a 6-digit verification code.
          </p>

          <form onSubmit={codeSent ? handleConfirmReset : handleSendResetCode} className="mt-5 space-y-3.5">
            <div>
              <label htmlFor="reset-email" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Email ID *
              </label>
              <input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100"
              />
            </div>

            {codeSent && (
              <>
                <div>
                  <label htmlFor="reset-code" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    6-Digit Reset Code *
                  </label>
                  <input
                    id="reset-code"
                    type="text"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="123456"
                    className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2.5 text-sm tabular-nums text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label htmlFor="reset-new-pwd" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    New Password * (min 6 characters)
                  </label>
                  <input
                    id="reset-new-pwd"
                    type="password"
                    required
                    minLength={6}
                    value={resetNewPwd}
                    onChange={(e) => setResetNewPwd(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2.5 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100"
                  />
                </div>
              </>
            )}

            {err && (
              <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                {err}
              </div>
            )}
            {notice && (
              <div className="rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                {notice}
              </div>
            )}

            <button
              type="submit"
              disabled={checking}
              className="w-full rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              {checking ? 'Please wait...' : codeSent ? 'Reset Password' : 'Send Reset Code'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#fafafa] px-4 text-zinc-900 dark:bg-[#09090b] dark:text-zinc-100">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-200/80 bg-white p-7 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center gap-2.5">
          <img src="/favicon.svg" alt="MedStore logo" className="h-8 w-8 rounded-lg" />
          <span className="text-base font-semibold tracking-tight">MedStore</span>
        </div>

        <h1 className="mt-5 text-xl font-semibold tracking-tight">Sign in to continue</h1>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Use Google or email &amp; password to start a 7-day trial or claim your plan.
        </p>

        {/* Google Auth */}
        <div className="mt-5">
          {googleClientId ? (
            <div ref={googleBtnRef} className="flex justify-center" />
          ) : (
            <button
              type="button"
              onClick={handleGoogleFallbackClick}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              Continue with Google
            </button>
          )}
        </div>

        <div className="my-4 flex items-center gap-3">
          <div className="h-px flex-1 bg-zinc-200/80 dark:bg-zinc-800" />
          <span className="text-[11px] uppercase tracking-wider text-zinc-400">or</span>
          <div className="h-px flex-1 bg-zinc-200/80 dark:bg-zinc-800" />
        </div>

        <form onSubmit={handleTrialLogin} className="space-y-3.5">
          <div>
            <label htmlFor="login-email" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Email ID *
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Password * (min 6 characters)
              </label>
              <button
                type="button"
                onClick={() => {
                  setResetMode(true);
                  setErr('');
                  setNotice('');
                }}
                className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
              >
                Forgot password?
              </button>
            </div>
            <div className="relative mt-1.5">
              <input
                id="login-password"
                type={showPwd ? 'text' : 'password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2.5 pr-10 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {err && (
            <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
              {err}
            </div>
          )}
          {notice && (
            <div className="rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
              {notice}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={checking}
              onClick={handleClaimPlan}
              className="w-full rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              {checking ? 'Verifying...' : 'Claim Purchased Plan'}
            </button>
            <button
              type="submit"
              disabled={checking}
              className="w-full rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Start / Continue 7-Day Trial
            </button>
          </div>
        </form>

        <div className="mt-5 space-y-2 border-t border-zinc-100 pt-4 text-center dark:border-zinc-800">
          <a
            href="#payment"
            onClick={(e) => {
              e.preventDefault();
              window.location.hash = '';
              setTimeout(() => {
                document.getElementById('payment')?.scrollIntoView({ behavior: 'smooth' });
              }, 100);
            }}
            className="block text-xs font-medium text-zinc-500 transition hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            Don&apos;t have a plan? Subscribe on website →
          </a>
          <button
            type="button"
            onClick={() => setTermsOpen(true)}
            className="text-[11px] font-medium text-zinc-400 underline underline-offset-2 transition hover:text-zinc-700 dark:hover:text-zinc-200"
          >
            Terms &amp; Conditions
          </button>
        </div>
      </div>
      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} />
    </div>
  );
}

function isMobileDevice() {
  if (typeof window === 'undefined') return false;
  const uaMobile = /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  return uaMobile || window.innerWidth < 768;
}

export default function MedStoreApp() {
  const [trialStatus, setTrialStatus] = useState(() => getTrialStatus());
  const [isMobile, setIsMobile] = useState(isMobileDevice);
  const [settings, setSettings] = useState(loadSettings);
  const [locations, setLocations] = useState(() => loadLocations(settings.storeName));
  const [activeLocId, setActiveLocId] = useState(() => localStorage.getItem(ACTIVE_LOC_KEY) || 'main');
  const [store, setStore] = useState(() => createStore(loadSnapshot(localStorage.getItem(ACTIVE_LOC_KEY) || 'main')));
  const [, setVersion] = useState(0);
  const [tab, setTab] = useState('bill');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [showSales, setShowSales] = useState(false);
  const [logoErr, setLogoErr] = useState('');
  const [newLocName, setNewLocName] = useState('');
  const [locErr, setLocErr] = useState('');
  const [removeLocTarget, setRemoveLocTarget] = useState(null);
  const [removeLocPwd, setRemoveLocPwd] = useState('');
  const [removeLocErr, setRemoveLocErr] = useState('');
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdStatus, setPwdStatus] = useState({ text: '', tone: 'neutral' });
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState({ text: '', tone: 'neutral' });
  const [lowAlertToast, setLowAlertToast] = useState('');
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('medstore-theme');
    if (saved) return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  const planLimits = getPlanLimits(trialStatus);
  const activeStorageKey = storageKeyForLocation(activeLocId);
  const isCloudSync = Boolean(trialStatus.authenticated && !trialStatus.expired && !planLimits.localOnly);
  const skipNextSettingsSyncRef = useRef(true);
  const settingsDirtyRef = useRef(false);
  const settingsTimerRef = useRef(null);
  const cloudQueueRef = useRef(Promise.resolve());

  const cloudPost = (action, payload = {}) => {
    if (!isCloudSync || !trialStatus.email) return Promise.resolve(null);
    const apiBase = import.meta.env.VITE_API_URL || '';
    const run = () =>
      fetch(`${apiBase}/api/store`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          email: trialStatus.email,
          locationId: activeLocId,
          ...payload,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    const next = cloudQueueRef.current.then(run, run);
    cloudQueueRef.current = next;
    return next;
  };

  useEffect(() => {
    if (!isCloudSync || !trialStatus.email) return;
    let cancelled = false;
    const apiBase = import.meta.env.VITE_API_URL || '';
    fetch(
      `${apiBase}/api/store?email=${encodeURIComponent(trialStatus.email)}&locationId=${encodeURIComponent(activeLocId)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (Array.isArray(data.locations) && data.locations.length) {
          setLocations((prev) => {
            const byId = new Map(data.locations.map((l) => [l.id, l]));
            for (const l of prev) {
              if (l.id === activeLocId && !byId.has(l.id)) byId.set(l.id, l);
            }
            return [...byId.values()];
          });
        }
        if (data.settings && !settingsDirtyRef.current) {
          skipNextSettingsSyncRef.current = true;
          setSettings((prev) => ({ ...prev, ...data.settings }));
        }
        if (Array.isArray(data.medicines) && Array.isArray(data.bills)) {
          if (
            data.medicines.length === 0 &&
            data.bills.length === 0 &&
            (store.state.medicines.length > 0 || store.state.bills.length > 0)
          ) {
            cloudPost('sync_snapshot', { snapshot: store.snapshot() });
            cloudPost('save_settings', { settings });
          } else {
            const nextStore = createStore({
              medicines: data.medicines,
              bills: data.bills,
              nextBillNo: data.nextBillNo || 1,
            });
            localStorage.setItem(activeStorageKey, JSON.stringify(nextStore.snapshot()));
            setStore(nextStore);
            setVersion((v) => v + 1);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isCloudSync, trialStatus.email, activeLocId, activeStorageKey]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('medstore-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!trialStatus.authenticated || trialStatus.expired) return;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    if (skipNextSettingsSyncRef.current) {
      skipNextSettingsSyncRef.current = false;
      return;
    }
    if (!isCloudSync) return;
    settingsDirtyRef.current = true;
    if (settingsTimerRef.current) clearTimeout(settingsTimerRef.current);
    settingsTimerRef.current = setTimeout(() => {
      cloudPost('save_settings', { settings }).finally(() => {
        settingsDirtyRef.current = false;
      });
    }, 500);
    return () => {
      if (settingsTimerRef.current) clearTimeout(settingsTimerRef.current);
    };
  }, [settings, trialStatus.authenticated, trialStatus.expired, isCloudSync]);

  useEffect(() => {
    localStorage.setItem(LOCATIONS_KEY, JSON.stringify(locations));
  }, [locations]);

  useEffect(() => {
    localStorage.setItem(ACTIVE_LOC_KEY, activeLocId);
  }, [activeLocId]);

  useEffect(() => {
    const onResize = () => setIsMobile(isMobileDevice());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => reg.pushManager?.getSubscription?.())
      .then((sub) => {
        if (!sub) return;
        setPushEnabled(true);
        if (trialStatus.email) {
          const apiBase = import.meta.env.VITE_API_URL || '';
          fetch(`${apiBase}/api/push`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'subscribe', email: trialStatus.email, subscription: sub }),
          }).catch(() => {});
        }
      })
      .catch(() => {});
  }, [trialStatus.email]);

  useEffect(() => {
    maybeSendPurchaseReminder(trialStatus);
  }, [trialStatus]);

  useEffect(() => {
    const id = setInterval(() => {
      setTrialStatus(getTrialStatus());
    }, 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const notifyLowStock = (items) => {
    if (!items?.length) return;
    const lowList = items.filter((m) => Number(m.qty) <= settings.lowStockThreshold);
    if (!lowList.length) return;
    const title = `Low Stock Alert — ${settings.storeName || 'MedStore'}`;
    const body =
      lowList.length === 1
        ? `${lowList[0].name} is low (${lowList[0].qty} left)`
        : `${lowList.length} medicines low: ${lowList
            .slice(0, 3)
            .map((m) => `${m.name} (${m.qty})`)
            .join(', ')}`;

    setLowAlertToast(`${title}: ${body}`);
    setTimeout(() => setLowAlertToast((cur) => (cur === `${title}: ${body}` ? '' : cur)), 7000);

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            icon: '/favicon.svg',
            badge: '/favicon.svg',
            tag: 'medstore-low-stock',
            renotify: true,
          })
        )
        .catch(() => {});
    }

    if (trialStatus.email) {
      const apiBase = import.meta.env.VITE_API_URL || '';
      fetch(`${apiBase}/api/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_alert',
          email: trialStatus.email,
          title,
          body,
          tag: 'medstore-low-stock',
        }),
      }).catch(() => {});
    }
  };

  const syncedStore = useMemo(() => {
    if (!isCloudSync) return store;
    return {
      ...store,
      addMedicine(m) {
        const item = store.addMedicine(m);
        cloudPost('add_medicine', { medicine: item }).then((res) => {
          if (res?.medicine?.id && Number(res.medicine.id) !== item.id) {
            item.id = Number(res.medicine.id);
            localStorage.setItem(activeStorageKey, JSON.stringify(store.snapshot()));
          }
        });
        return item;
      },
      updateMedicine(id, changes) {
        const prevQty = store.state.medicines.find((x) => x.id === id)?.qty;
        const item = store.updateMedicine(id, changes);
        cloudPost('update_medicine', { id, changes });
        if (changes.qty !== undefined && item.qty <= settings.lowStockThreshold && prevQty !== item.qty) {
          notifyLowStock([item]);
        }
        return item;
      },
      removeMedicine(id) {
        store.removeMedicine(id);
        cloudPost('remove_medicine', { id });
      },
      createBill(cart, opts) {
        const bill = store.createBill(cart, opts);
        cloudPost('create_bill', { cart, billNo: bill.no, ...opts });
        const affectedIds = new Set(bill.items.map((i) => i.id));
        const lowAffected = store.state.medicines.filter(
          (m) => affectedIds.has(m.id) && Number(m.qty) <= settings.lowStockThreshold
        );
        if (lowAffected.length) {
          notifyLowStock(lowAffected);
        }
        return bill;
      },
      removeBill(no) {
        store.removeBill(no);
        cloudPost('remove_bill', { billNo: no });
      },
    };
  }, [store, isCloudSync, trialStatus.email, activeLocId]);

  const switchLocation = (locId) => {
    setActiveLocId(locId);
    setStore(createStore(loadSnapshot(locId)));
    setVersion((v) => v + 1);
  };

  const handleMutate = () => {
    const current = getTrialStatus();
    setTrialStatus(current);
    if (!current.authenticated || current.expired) return;
    localStorage.setItem(activeStorageKey, JSON.stringify(store.snapshot()));
    setVersion((v) => v + 1);
  };

  if (!trialStatus.authenticated) {
    return (
      <LoginScreen
        onAuthenticated={(next) => {
          setStore(createStore(loadSnapshot(activeLocId)));
          setTrialStatus(next);
        }}
      />
    );
  }

  if (trialStatus.expired) {
    const isPlanExpired = Boolean(trialStatus.planExpired);
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafafa] px-4 text-zinc-900 dark:bg-[#09090b] dark:text-zinc-100">
        <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <img src="/favicon.svg" alt="MedStore logo" className="mx-auto h-12 w-12 rounded-xl" />
          <h1 className="mt-4 text-xl font-semibold tracking-tight">
            {isPlanExpired ? 'Monthly Plan Expired' : '7-Day Trial Ended'}
          </h1>
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
            {isPlanExpired
              ? `Your 30-day ${planLimits.planName} plan has ended. Your store data is safely stored for ${trialStatus.retentionDaysLeft ?? 60} more day(s) (2-month retention). Renew with ${trialStatus.email} to continue.`
              : 'Your 7-day free trial has expired and temporary trial data has been cleared. Choose a plan to continue using MedStore.'}
          </p>
          <a
            href="#payment"
            onClick={(e) => {
              e.preventDefault();
              window.location.hash = '';
              setTimeout(() => {
                document.getElementById('payment')?.scrollIntoView({ behavior: 'smooth' });
              }, 100);
            }}
            className="mt-6 inline-flex w-full items-center justify-center rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            {isPlanExpired ? 'Renew Subscription' : 'Subscribe to a Plan'}
          </a>
        </div>
      </div>
    );
  }

  if (isMobile && !planLimits.mobileAccess) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafafa] px-4 text-zinc-900 dark:bg-[#09090b] dark:text-zinc-100">
        <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
            <Monitor className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight">Desktop Only ({planLimits.planName})</h1>
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
            Your current <strong>{planLimits.planName}</strong> plan is restricted to desktop browsers. Open MedStore on a desktop/laptop, or upgrade to <strong>Professional</strong> or <strong>Enterprise</strong> for mobile phone access.
          </p>
          <div className="mt-6 space-y-2">
            <a
              href="#payment"
              onClick={(e) => {
                e.preventDefault();
                window.location.hash = '';
                setTimeout(() => {
                  document.getElementById('payment')?.scrollIntoView({ behavior: 'smooth' });
                }, 100);
              }}
              className="inline-flex w-full items-center justify-center rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Upgrade Plan
            </a>
            <button
              type="button"
              onClick={() => {
                logoutSession();
                setTrialStatus(getTrialStatus());
              }}
              className="w-full rounded-xl border border-zinc-200 bg-white px-5 py-2.5 text-sm font-medium text-zinc-600 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Sign out ({trialStatus.email})
            </button>
          </div>
        </div>
      </div>
    );
  }

  const low = store.lowStock(settings.lowStockThreshold);

  return (
    <div className="min-h-screen bg-[#fafafa] text-zinc-900 transition-colors dark:bg-[#09090b] dark:text-zinc-100">
      {/* Minimal Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/70 bg-white/80 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#09090b]/85">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <img
              src={settings.customLogo || '/favicon.svg'}
              alt={`${settings.storeName} logo`}
              className="h-7 w-7 shrink-0 rounded-lg object-contain"
            />
            <span className="max-w-[110px] truncate text-sm font-semibold tracking-tight sm:max-w-none">{settings.storeName}</span>
            {planLimits.maxLocations > 1 && locations.length > 1 && (
              <select
                aria-label="Store location"
                value={activeLocId}
                onChange={(e) => switchLocation(e.target.value)}
                className="hidden rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-xs font-medium text-zinc-700 focus:outline-none sm:inline-block dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            )}
            {trialStatus.mode === 'trial' ? (
              <span className="hidden rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-500 sm:inline dark:bg-zinc-800 dark:text-zinc-400">
                Trial · {trialStatus.daysLeft}d left
              </span>
            ) : (
              <span className="hidden rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 sm:inline dark:bg-emerald-950/60 dark:text-emerald-300">
                {planLimits.planName}
              </span>
            )}
          </div>

          <nav className="flex items-center gap-1" role="tablist">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-label={t.label}
                  aria-selected={active}
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition sm:text-sm ${
                    active
                      ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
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
            onClick={() => setSettingsOpen(true)}
            aria-label="Open settings"
            className="rounded-lg p-2 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Settings Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-xs"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Settings"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">Settings</h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-5">
              <div className="rounded-xl border border-zinc-200/70 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/50">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {planLimits.planName} Plan
                  </span>
                  <span className="text-[11px] text-zinc-500 tabular-nums">
                    {locations.length} / {planLimits.maxLocations === Infinity ? '∞' : planLimits.maxLocations} stores ·{' '}
                    {store.state.medicines.length} / {planLimits.maxMedicines === Infinity ? '∞' : planLimits.maxMedicines} meds
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">{planLimits.supportLabel}</div>
                {planLimits.localOnly && (
                  <div className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    Local PC storage only — data stays on this device (no cloud sync).
                  </div>
                )}
              </div>

              <div>
                <span className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Store Locations
                </span>
                <div className="mt-2 space-y-1.5">
                  {locations.map((loc) => (
                    <div
                      key={loc.id}
                      className={`flex items-center justify-between rounded-xl border px-3 py-1.5 text-xs ${
                        activeLocId === loc.id
                          ? 'border-zinc-900 bg-zinc-900/5 font-medium dark:border-zinc-100 dark:bg-zinc-100/10'
                          : 'border-zinc-200/80 dark:border-zinc-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => switchLocation(loc.id)}
                        className="flex items-center gap-1.5 text-left"
                      >
                        <MapPin className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{loc.name}</span>
                      </button>
                      <div className="flex items-center gap-2">
                        {activeLocId === loc.id && (
                          <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">Active</span>
                        )}
                        {loc.id !== 'main' && locations.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Remove ${loc.name}`}
                            onClick={() => {
                              setRemoveLocTarget(loc);
                              setRemoveLocPwd('');
                              setRemoveLocErr('');
                            }}
                            className="rounded-md p-1 text-zinc-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {removeLocTarget && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setRemoveLocErr('');
                      try {
                        await verifyAccountPassword(trialStatus.email, removeLocPwd);
                        const nextLocs = locations.filter((l) => l.id !== removeLocTarget.id);
                        setLocations(nextLocs);
                        localStorage.removeItem(storageKeyForLocation(removeLocTarget.id));
                        await cloudPost('remove_location', { id: removeLocTarget.id });
                        if (activeLocId === removeLocTarget.id) {
                          switchLocation(nextLocs[0]?.id || 'main');
                        }
                        setRemoveLocTarget(null);
                        setRemoveLocPwd('');
                      } catch (err) {
                        setRemoveLocErr(err.message);
                      }
                    }}
                    className="mt-2.5 space-y-2 rounded-xl border border-rose-200 bg-rose-50/60 p-3 dark:border-rose-900/50 dark:bg-rose-950/20"
                  >
                    <p className="text-[11px] font-medium text-rose-800 dark:text-rose-300">
                      Enter your password to permanently remove <strong>{removeLocTarget.name}</strong> and its local data:
                    </p>
                    <input
                      type="password"
                      required
                      value={removeLocPwd}
                      onChange={(e) => setRemoveLocPwd(e.target.value)}
                      placeholder="Account password"
                      className="w-full rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-rose-400 focus:outline-none dark:border-rose-900 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    {removeLocErr && (
                      <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">{removeLocErr}</p>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setRemoveLocTarget(null);
                          setRemoveLocPwd('');
                          setRemoveLocErr('');
                        }}
                        className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                      >
                        Confirm Remove
                      </button>
                    </div>
                  </form>
                )}
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={newLocName}
                    onChange={(e) => setNewLocName(e.target.value)}
                    placeholder="New branch name..."
                    className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      setLocErr('');
                      const trimmed = newLocName.trim();
                      if (!trimmed) return;
                      if (locations.length >= planLimits.maxLocations) {
                        setLocErr(
                          `${planLimits.planName} allows up to ${planLimits.maxLocations} location(s). Upgrade to add more.`
                        );
                        return;
                      }
                      if (settingsDirtyRef.current) {
                        if (settingsTimerRef.current) clearTimeout(settingsTimerRef.current);
                        await cloudPost('save_settings', { settings });
                        settingsDirtyRef.current = false;
                      }
                      const id = `loc_${Date.now()}`;
                      setLocations((prev) => [...prev, { id, name: trimmed }]);
                      setNewLocName('');
                      await cloudPost('add_location', { id, name: trimmed });
                      switchLocation(id);
                    }}
                    className="shrink-0 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                  >
                    Add
                  </button>
                </div>
                {locErr && <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{locErr}</p>}
              </div>

              <div>
                <span className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">Appearance</span>
                <div className="mt-2 grid grid-cols-2 gap-2 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800/80">
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition ${
                      theme === 'light'
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    Light
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition ${
                      theme === 'dark'
                        ? 'bg-zinc-900 text-zinc-50 shadow-xs'
                        : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400'
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    Dark
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="s-store-name" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Store Name
                </label>
                <input
                  id="s-store-name"
                  type="text"
                  value={settings.storeName}
                  onChange={(e) => setSettings((s) => ({ ...s, storeName: e.target.value }))}
                  placeholder="MedStore"
                  className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
                />
              </div>

              <div>
                <label htmlFor="s-gst-number" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  GSTIN / GST Number (prints on receipts)
                </label>
                <input
                  id="s-gst-number"
                  type="text"
                  value={settings.gstNumber}
                  onChange={(e) => setSettings((s) => ({ ...s, gstNumber: e.target.value.toUpperCase() }))}
                  placeholder="e.g. 24ABCDE1234F1Z5"
                  className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm uppercase text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
                />
              </div>

              <div>
                <label htmlFor="s-upi-id" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  UPI ID (for Balance Due WhatsApp payment link)
                </label>
                <input
                  id="s-upi-id"
                  type="text"
                  value={settings.upiId}
                  onChange={(e) => setSettings((s) => ({ ...s, upiId: e.target.value.trim() }))}
                  placeholder="e.g. medstore@upi"
                  className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Custom Logo (appears in header &amp; receipts)
                </span>
                <div className="mt-2 flex items-center gap-3">
                  <img
                    src={settings.customLogo || '/favicon.svg'}
                    alt="Store logo preview"
                    className="h-10 w-10 rounded-xl border border-zinc-200 object-contain p-1 dark:border-zinc-700"
                  />
                  <label className="cursor-pointer rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700">
                    Upload Logo
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        setLogoErr('');
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 2 * 1024 * 1024) {
                          setLogoErr('Logo must be under 2 MB');
                          e.target.value = '';
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => {
                          const dataUrl = String(reader.result || '');
                          const img = new Image();
                          img.onload = () => {
                            const maxDim = 160;
                            const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
                            const w = Math.max(1, Math.round(img.width * scale));
                            const h = Math.max(1, Math.round(img.height * scale));
                            const canvas = document.createElement('canvas');
                            canvas.width = w;
                            canvas.height = h;
                            const ctx = canvas.getContext('2d');
                            if (ctx) {
                              ctx.drawImage(img, 0, 0, w, h);
                              const compressed = canvas.toDataURL('image/webp', 0.82);
                              setSettings((s) => ({ ...s, customLogo: compressed.length < dataUrl.length ? compressed : dataUrl }));
                            } else {
                              setSettings((s) => ({ ...s, customLogo: dataUrl }));
                            }
                          };
                          img.onerror = () => setSettings((s) => ({ ...s, customLogo: dataUrl }));
                          img.src = dataUrl;
                        };
                        reader.readAsDataURL(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {settings.customLogo && (
                    <button
                      type="button"
                      onClick={() => {
                        setLogoErr('');
                        setSettings((s) => ({ ...s, customLogo: '' }));
                      }}
                      className="text-xs font-medium text-zinc-400 transition hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      Remove
                    </button>
                  )}
                </div>
                {logoErr && <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{logoErr}</p>}
              </div>

              <div>
                <label htmlFor="s-low-threshold" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Low Stock Alert Threshold
                </label>
                <input
                  id="s-low-threshold"
                  type="number"
                  min="1"
                  max="1000"
                  value={settings.lowStockThreshold}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      lowStockThreshold: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                    }))
                  }
                  className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm tabular-nums text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200/70 px-3.5 py-2.5 dark:border-zinc-800">
                <div>
                  <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">Prices Include GST (MRP Mode)</div>
                  <div className="text-[11px] text-zinc-400">Back-calculate base price &amp; GST from MRP</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.taxInclusive}
                  onChange={(e) => setSettings((s) => ({ ...s, taxInclusive: e.target.checked }))}
                  className="h-4 w-4 accent-zinc-900 dark:accent-zinc-100"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200/70 px-3.5 py-2.5 dark:border-zinc-800">
                <div>
                  <div className="text-xs font-medium text-zinc-700 dark:text-zinc-200">Print Receipt on Save</div>
                  <div className="text-[11px] text-zinc-400 dark:text-zinc-500">
                    Turn off to save bills without printing
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoPrint}
                  aria-label="Print receipt on save"
                  onClick={() => setSettings((s) => ({ ...s, autoPrint: !s.autoPrint }))}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    settings.autoPrint ? 'bg-zinc-900 dark:bg-emerald-500' : 'bg-zinc-200 dark:bg-zinc-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      settings.autoPrint ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="rounded-xl border border-zinc-200/70 p-3.5 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">App Push Notifications</div>
                    <div className="text-[11px] text-zinc-400">
                      Low stock, expiry &amp; billing alerts (on iPhone, open from Home Screen first)
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!pushEnabled ? (
                      <button
                        type="button"
                        disabled={pushBusy}
                        onClick={async () => {
                          setPushMsg({ text: '', tone: 'neutral' });
                          const vapid = import.meta.env.VITE_VAPID_PUBLIC_KEY;
                          if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
                            setPushMsg({ text: 'On iPhone, tap Share → Add to Home Screen and open from Home Screen first.', tone: 'error' });
                            return;
                          }
                          if (!vapid) {
                            setPushMsg({ text: 'VAPID public key is not configured.', tone: 'error' });
                            return;
                          }
                          setPushBusy(true);
                          try {
                            const perm = await Notification.requestPermission();
                            if (perm !== 'granted') {
                              setPushMsg({ text: 'Notification permission was denied.', tone: 'error' });
                              return;
                            }
                            const reg = await navigator.serviceWorker.ready;
                            const sub = await reg.pushManager.subscribe({
                              userVisibleOnly: true,
                              applicationServerKey: urlBase64ToUint8Array(vapid),
                            });
                            const apiBase = import.meta.env.VITE_API_URL || '';
                            const res = await fetch(`${apiBase}/api/push`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ action: 'subscribe', email: trialStatus.email, subscription: sub }),
                            });
                            if (!res.ok) throw new Error('Failed to save notification subscription');
                            setPushEnabled(true);
                            setPushMsg({ text: 'Push notifications enabled on this device!', tone: 'success' });
                          } catch (err) {
                            setPushMsg({ text: err.message || 'Could not enable notifications.', tone: 'error' });
                          } finally {
                            setPushBusy(false);
                          }
                        }}
                        className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
                      >
                        {pushBusy ? 'Enabling...' : 'Enable'}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={pushBusy}
                          onClick={async () => {
                            setPushMsg({ text: '', tone: 'neutral' });
                            setPushBusy(true);
                            try {
                              const apiBase = import.meta.env.VITE_API_URL || '';
                              const res = await fetch(`${apiBase}/api/push`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  action: 'send_test',
                                  email: trialStatus.email,
                                  title: `${settings.storeName || 'MedStore'} Alert`,
                                  body: `${low.length} low stock item(s) · Notifications are working!`,
                                }),
                              });
                              const data = await res.json();
                              if (!res.ok) throw new Error(data.error || 'Failed to send test');
                              setPushMsg({ text: 'Test notification sent!', tone: 'success' });
                            } catch (err) {
                              setPushMsg({ text: err.message, tone: 'error' });
                            } finally {
                              setPushBusy(false);
                            }
                          }}
                          className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                        >
                          Send Test
                        </button>
                        <button
                          type="button"
                          disabled={pushBusy}
                          onClick={async () => {
                            setPushBusy(true);
                            try {
                              const reg = await navigator.serviceWorker.ready;
                              const sub = await reg.pushManager.getSubscription();
                              if (sub) {
                                const apiBase = import.meta.env.VITE_API_URL || '';
                                await fetch(`${apiBase}/api/push`, {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ action: 'unsubscribe', endpoint: sub.endpoint }),
                                });
                                await sub.unsubscribe();
                              }
                              setPushEnabled(false);
                              setPushMsg({ text: 'Notifications disabled for this device.', tone: 'neutral' });
                            } catch {
                              // ignore
                            } finally {
                              setPushBusy(false);
                            }
                          }}
                          className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                        >
                          Disable
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {pushMsg.text && (
                  <p
                    className={`mt-2 text-[11px] font-medium ${
                      pushMsg.tone === 'success'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : pushMsg.tone === 'error'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-zinc-500'
                    }`}
                  >
                    {pushMsg.text}
                  </p>
                )}
              </div>

              {planLimits.customIntegrations && (
                <div>
                  <label htmlFor="s-webhook" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    Custom Integration Webhook URL (Enterprise)
                  </label>
                  <input
                    id="s-webhook"
                    type="url"
                    value={settings.webhookUrl}
                    onChange={(e) => setSettings((s) => ({ ...s, webhookUrl: e.target.value }))}
                    placeholder="https://your-erp.example.com/webhook"
                    className="mt-1.5 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
                  />
                </div>
              )}

              <div className="border-t border-zinc-100 pt-4 dark:border-zinc-800">
                <span className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  {hasPasswordForEmail(trialStatus.email) ? 'Change Password' : 'Set Password'}
                </span>
                <div className="mt-2 space-y-2">
                  {hasPasswordForEmail(trialStatus.email) && (
                    <input
                      type="password"
                      value={curPwd}
                      onChange={(e) => setCurPwd(e.target.value)}
                      placeholder="Current password"
                      className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
                    />
                  )}
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      placeholder="New password (min 6 chars)"
                      className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/50 px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-600 dark:focus:bg-zinc-950"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        setPwdStatus({ text: '', tone: 'neutral' });
                        try {
                          await changePassword(trialStatus.email, curPwd, newPwd);
                          setCurPwd('');
                          setNewPwd('');
                          setPwdStatus({ text: 'Password updated.', tone: 'success' });
                        } catch (err) {
                          setPwdStatus({ text: err.message, tone: 'error' });
                        }
                      }}
                      className="shrink-0 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                    >
                      Update
                    </button>
                  </div>
                  {pwdStatus.text && (
                    <p
                      className={`text-xs font-medium ${
                        pwdStatus.tone === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {pwdStatus.text}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between gap-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-zinc-700 dark:text-zinc-200">{trialStatus.email}</div>
                <button
                  type="button"
                  onClick={() => {
                    logoutSession();
                    setSettingsOpen(false);
                    setTrialStatus(getTrialStatus());
                  }}
                  className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 transition hover:text-rose-600 dark:hover:text-rose-400"
                >
                  <LogOut className="h-3 w-3" />
                  Sign out
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main */}
      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
        {lowAlertToast && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 shadow-xs dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
          >
            <span>{lowAlertToast}</span>
            <button
              type="button"
              onClick={() => setLowAlertToast('')}
              className="rounded p-0.5 text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900"
              aria-label="Dismiss alert"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-3" role="region" aria-label="Key metrics">
          <StatCard
            label="Today's Sales"
            value={showSales ? money(store.todaySales(today())) : '₹••••••'}
            action={
              <button
                type="button"
                onClick={() => setShowSales((s) => !s)}
                aria-label={showSales ? "Hide today's sales" : "Show today's sales"}
                className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                {showSales ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            }
          />
          <StatCard label="Medicines" value={store.state.medicines.length} />
          <StatCard label="Low Stock" value={low.length} alert={low.length > 0} />
        </div>

        {tab === 'bill' && (
          <BillingTab store={syncedStore} onMutate={handleMutate} settings={settings} planLimits={planLimits} />
        )}
        {tab === 'stock' && (
          <StockTab
            store={syncedStore}
            onMutate={handleMutate}
            lowThreshold={settings.lowStockThreshold}
            maxMedicines={planLimits.maxMedicines}
            planName={planLimits.planName}
          />
        )}
        {tab === 'due' && (
          <BalanceDueTab store={syncedStore} storageKey={activeStorageKey} storeName={settings.storeName} upiId={settings.upiId} />
        )}
        {tab === 'report' && (
          <ReportsTab
            store={syncedStore}
            lowThreshold={settings.lowStockThreshold}
            storeName={settings.storeName}
            planLimits={planLimits}
            storageKey={activeStorageKey}
            isTrial={trialStatus.mode === 'trial'}
          />
        )}
        {tab === 'charts' && (
          <DashboardTab store={syncedStore} planLimits={planLimits} isTrial={trialStatus.mode === 'trial'} />
        )}
      </main>

      <footer className="border-t border-zinc-200/70 py-5 text-center text-xs text-zinc-400 dark:border-zinc-800/80">
        <button
          type="button"
          onClick={() => setTermsOpen(true)}
          className="font-medium text-zinc-500 underline underline-offset-2 transition hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
        >
          Terms &amp; Conditions
        </button>
      </footer>

      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} />
    </div>
  );
}
