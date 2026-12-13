import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarClock,
  Check,
  Download,
  HardDriveDownload,
  Package,
  Receipt,
  ShieldCheck,
} from 'lucide-react';
import { activateSubscription, getPlansConfig, getPurchaseCountLocal, getSessionEmail } from '../trial';
import TermsModal from './TermsModal';

const FEATURES = [
  {
    icon: Receipt,
    title: 'GST billing',
    desc: 'Search medicines, build a cart, apply GST rates, and print thermal bills in seconds.',
  },
  {
    icon: Package,
    title: 'Stock management',
    desc: 'Add, edit, search and delete medicines with batch, expiry, price, quantity and GST.',
  },
  {
    icon: AlertTriangle,
    title: 'Low stock alerts',
    desc: 'See medicines with quantity 10 or below so you never run out at the counter.',
  },
  {
    icon: CalendarClock,
    title: 'Expiry tracking',
    desc: 'Track medicines expiring within 90 days and avoid selling expired stock.',
  },
  {
    icon: BarChart3,
    title: 'Sales reports',
    desc: "View today's sales totals, top sellers, and recent bills at a glance.",
  },
  {
    icon: HardDriveDownload,
    title: 'Backup & restore',
    desc: 'Export your store data as JSON anytime and restore with one click.',
  },
];

export default function LandingPage({ onOpenApp, onOpenDownload }) {
  const [plans, setPlans] = useState(() => getPlansConfig());
  const [selectedPlan, setSelectedPlan] = useState('Professional');
  const [name, setName] = useState('');
  const [email, setEmail] = useState(() => getSessionEmail());
  const [status, setStatus] = useState({ text: '', tone: 'neutral' });
  const [submitting, setSubmitting] = useState(false);
  const [activeNav, setActiveNav] = useState('');
  const [focusedSection, setFocusedSection] = useState('');
  const [exiting, setExiting] = useState(false);
  const [purchaseCount, setPurchaseCount] = useState(() => getPurchaseCountLocal());
  const [termsOpen, setTermsOpen] = useState(false);
  const [downloadAgreeOpen, setDownloadAgreeOpen] = useState(false);

  useEffect(() => {
    const apiBase = import.meta.env.VITE_API_URL || '';
    fetch(`${apiBase}/api/stats`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.count === 'number') {
          setPurchaseCount((prev) => Math.max(prev, data.count));
        }
      })
      .catch(() => {});
    fetch(`${apiBase}/api/admin`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.pricingConfig) {
          localStorage.setItem('medstore-pricing-config', JSON.stringify(data.pricingConfig));
          setPlans(getPlansConfig());
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const els = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const scrollToSection = (e, id) => {
    e?.preventDefault();
    setActiveNav(id);
    setFocusedSection(id);
    const target = document.getElementById(id);
    if (target) {
      target.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'));
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setTimeout(() => setFocusedSection((cur) => (cur === id ? '' : cur)), 900);
  };

  const handleOpenApp = () => {
    setExiting(true);
    setTimeout(() => {
      onOpenApp();
    }, 240);
  };

  const selectPlanAndScroll = (planId) => {
    setSelectedPlan(planId);
    scrollToSection(null, 'payment');
  };

  const handlePay = async (e) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName || !trimmedEmail) {
      setStatus({ text: 'Please enter your name and email.', tone: 'error' });
      return;
    }

    const planObj = plans.find((p) => p.id === selectedPlan) || plans[1];
    setStatus({ text: 'Creating order...', tone: 'neutral' });
    setSubmitting(true);

    try {
      const apiBase = import.meta.env.VITE_API_URL || '';
      const res = await fetch(`${apiBase}/api/create-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: planObj.price * 100,
          currency: 'INR',
          receipt: `rcpt_${Date.now()}`,
          plan: planObj.id.toLowerCase(),
          name: trimmedName,
          email: trimmedEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setStatus({ text: `Error: ${data.error || 'Unable to create order'}`, tone: 'error' });
        setSubmitting(false);
        return;
      }

      if (typeof window.Razorpay === 'undefined') {
        await new Promise((resolve) => {
          const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
          if (existing) {
            existing.addEventListener('load', resolve, { once: true });
            existing.addEventListener('error', resolve, { once: true });
            return;
          }
          const s = document.createElement('script');
          s.src = 'https://checkout.razorpay.com/v1/checkout.js';
          s.async = true;
          s.onload = resolve;
          s.onerror = resolve;
          document.head.appendChild(s);
        });
      }

      if (typeof window.Razorpay === 'undefined') {
        setStatus({ text: 'Razorpay SDK failed to load. Please check your connection.', tone: 'error' });
        setSubmitting(false);
        return;
      }

      setStatus({ text: 'Opening payment...', tone: 'neutral' });
      const rzp = new window.Razorpay({
        key: import.meta.env.VITE_RAZORPAY_KEY_ID || data.keyId,
        amount: data.amount,
        currency: data.currency,
        name: 'MedStore',
        description: `${planObj.id} Plan — Monthly`,
        order_id: data.order_id || data.orderId,
        prefill: { name: trimmedName, email: trimmedEmail },
        theme: { color: '#0d9488' },
        handler: async (response) => {
          setStatus({ text: 'Verifying payment...', tone: 'neutral' });
          try {
            const verifyRes = await fetch(`${apiBase}/api/verify-payment`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                plan: planObj.id,
                customerEmail: trimmedEmail,
                customerName: trimmedName,
              }),
            });
            const v = await verifyRes.json();
            if (verifyRes.ok && v.verified) {
              activateSubscription({
                plan: planObj.id,
                paymentId: response.razorpay_payment_id,
                orderId: response.razorpay_order_id,
                customerName: trimmedName,
                customerEmail: trimmedEmail,
                activatedAt: v.activatedAt,
              });
              setPurchaseCount(getPurchaseCountLocal());
              setStatus({
                text: `${planObj.id} plan activated! All trial data has been transferred. Payment ID: ${response.razorpay_payment_id}`,
                tone: 'success',
              });
            } else {
              setStatus({ text: v.error || 'Payment verification failed.', tone: 'error' });
            }
          } catch (err) {
            setStatus({ text: `Verification error: ${err.message}`, tone: 'error' });
          } finally {
            setSubmitting(false);
          }
        },
        modal: {
          ondismiss: () => {
            setStatus({ text: 'Payment cancelled.', tone: 'neutral' });
            setSubmitting(false);
          },
        },
      });

      rzp.on('payment.failed', (resp) => {
        setStatus({ text: `Payment failed: ${resp.error.description}`, tone: 'error' });
        setSubmitting(false);
      });
      rzp.open();
    } catch (err) {
      setStatus({ text: `Network error: ${err.message}`, tone: 'error' });
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`min-h-screen bg-slate-50 text-slate-900 transition-all duration-250 ease-out ${
        exiting ? 'scale-[0.985] opacity-0' : 'opacity-100'
      }`}
    >
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setActiveNav('');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900"
          >
            <img
              src="/favicon.svg"
              alt="MedStore logo"
              className="h-8 w-8 rounded-lg shadow-sm transition-transform duration-200 hover:scale-105"
            />
            <span>MedStore</span>
          </a>
          <nav className="flex items-center gap-6">
            {[
              { id: 'features', label: 'Features' },
              { id: 'pricing', label: 'Pricing' },
              { id: 'payment', label: 'Subscribe' },
            ].map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => scrollToSection(e, item.id)}
                className={`relative hidden text-sm font-medium transition-colors duration-200 sm:inline ${
                  activeNav === item.id ? 'text-teal-700' : 'text-slate-600 hover:text-teal-700'
                }`}
              >
                {item.label}
                <span
                  className={`absolute -bottom-1 left-0 h-0.5 w-full rounded-full bg-teal-600 transition-transform duration-200 origin-left ${
                    activeNav === item.id ? 'scale-x-100' : 'scale-x-0'
                  }`}
                />
              </a>
            ))}
            <button
              type="button"
              onClick={() => setDownloadAgreeOpen(true)}
              className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-700 sm:inline-flex"
            >
              <Download className="h-4 w-4" />
              Download
            </button>
            <button
              type="button"
              onClick={handleOpenApp}
              className="group inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-teal-700 hover:shadow-md active:scale-[0.97]"
            >
              Open App
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </button>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-slate-200 bg-gradient-to-b from-teal-50/70 via-white to-white py-20 sm:py-24">
        <div className="mx-auto max-w-5xl px-6">
          <h1
            className="animate-fade-up max-w-2xl text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.1]"
            style={{ animationDelay: '60ms' }}
          >
            Pharmacy stock and billing, simplified
          </h1>
          <p
            className="animate-fade-up mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg"
            style={{ animationDelay: '150ms' }}
          >
            MedStore manages your medicine inventory, creates GST-compliant bills, and alerts for low stock and
            expiring medicines — all in one fast, modern workspace.
          </p>
          <div
            className="animate-fade-up mt-8 flex flex-wrap items-center gap-4"
            style={{ animationDelay: '270ms' }}
          >
            <button
              type="button"
              onClick={handleOpenApp}
              className="group inline-flex items-center gap-2 rounded-xl bg-teal-600 px-6 py-3 text-sm font-semibold text-white shadow-md shadow-teal-600/20 transition-all duration-200 hover:-translate-y-0.5 hover:bg-teal-700 hover:shadow-lg active:scale-[0.98]"
            >
              Launch MedStore App
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </button>
            <a
              href="#pricing"
              onClick={(e) => scrollToSection(e, 'pricing')}
              className="inline-flex items-center rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-400 hover:bg-slate-50"
            >
              Start free trial
            </a>
          </div>
        </div>
      </section>

      {/* Features */}
      <section
        id="features"
        className={`scroll-mt-16 border-b border-slate-200 bg-white py-16 transition-colors duration-500 sm:py-20 ${
          focusedSection === 'features' ? 'bg-teal-50/30' : ''
        }`}
      >
        <div className="mx-auto max-w-5xl px-6">
          <div className="reveal">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Features</h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">Everything your pharmacy counter needs.</p>
          </div>
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f, idx) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  style={{ transitionDelay: `${idx * 60}ms` }}
                  className="reveal group rounded-2xl border border-slate-200 bg-slate-50/50 p-6 transition-all duration-300 hover:-translate-y-1 hover:border-teal-200 hover:bg-white hover:shadow-md"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-100 text-teal-700 transition-colors duration-200 group-hover:bg-teal-600 group-hover:text-white">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-slate-900">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section
        id="pricing"
        className={`scroll-mt-16 bg-slate-50 pt-16 pb-10 transition-colors duration-500 sm:pt-20 sm:pb-12 ${
          focusedSection === 'pricing' ? 'bg-teal-50/40' : ''
        }`}
      >
        <div className="mx-auto max-w-5xl px-6">
          <div className="reveal">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Pricing</h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              Choose the plan that fits your store. Cancel anytime.
            </p>
          </div>
          <div className="mt-10 grid gap-6 lg:grid-cols-3">
            {plans.map((plan, idx) => (
              <div
                key={plan.id}
                style={{ transitionDelay: `${idx * 80}ms` }}
                className={`reveal relative flex flex-col justify-between rounded-2xl border bg-white p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-lg ${
                  plan.featured ? 'border-teal-600 ring-2 ring-teal-600/15 shadow-md' : 'border-slate-200 shadow-sm'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold text-slate-900">{plan.id}</h3>
                    <div className="flex items-center gap-1.5">
                      {plan.discountPct > 0 && (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                          {Math.round(plan.discountPct)}% OFF
                        </span>
                      )}
                      {plan.featured && (
                        <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                          Popular
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-4 flex items-baseline gap-2">
                    <span className="text-3xl font-bold tracking-tight text-slate-900">₹{plan.price}</span>
                    {plan.discountPct > 0 && (
                      <span className="text-sm text-slate-400 line-through">₹{plan.basePrice}</span>
                    )}
                    <span className="text-sm text-slate-500">/mo</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{plan.desc}</p>
                  <ul className="mt-6 space-y-2.5 border-t border-slate-100 pt-5">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-center gap-2.5 text-sm text-slate-700">
                        <Check className="h-4 w-4 shrink-0 text-teal-600" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => selectPlanAndScroll(plan.id)}
                  className={`mt-6 w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                    plan.featured
                      ? 'bg-teal-600 text-white hover:bg-teal-700'
                      : 'bg-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  {plan.cta}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Subscription Counter Section */}
      <section className="bg-slate-50 pb-16 sm:pb-20">
        <div className="mx-auto max-w-5xl px-6">
          <div
            className="reveal flex flex-col justify-between gap-4 rounded-2xl border-2 border-slate-700 bg-white p-6 text-slate-950 shadow-[6px_6px_0_#e2e8f0] sm:flex-row sm:items-center sm:p-8"
            aria-label="Subscription plans purchased"
          >
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-black sm:text-2xl">
                Subscription plans purchased
              </h2>
              <p className="mt-1 text-sm text-slate-700">
                Verified active pharmacies
              </p>
            </div>
            <div className="text-4xl font-black tracking-tight text-black tabular-nums sm:text-5xl">
              {purchaseCount}
            </div>
          </div>
        </div>
      </section>

      {/* Contact CTA */}
      <section id="contact" className="border-b border-slate-200 bg-white py-16 text-center">
        <div className="mx-auto max-w-3xl px-6">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Ready to digitize your pharmacy?
          </h2>
          <p className="mt-2 text-sm text-slate-600 sm:text-base">
            Start your 7-day free trial. Upgrade anytime and keep all your data.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <a
              href="mailto:hello@medstore.in?subject=MedStore%20Subscription"
              className="inline-flex items-center rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              Get Started
            </a>
            <button
              type="button"
              onClick={handleOpenApp}
              className="group inline-flex items-center gap-2 rounded-xl border border-teal-600 px-6 py-3 text-sm font-semibold text-teal-700 transition hover:bg-teal-50"
            >
              Try Demo App
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Razorpay Subscribe Form */}
      <section id="payment" className="scroll-mt-16 bg-slate-50 py-16 sm:py-20">
        <div className="mx-auto max-w-5xl px-6">
          <div
            className={`mx-auto max-w-md rounded-2xl border bg-white p-6 shadow-sm transition-all duration-500 sm:p-8 ${
              focusedSection === 'payment'
                ? 'border-teal-500 ring-4 ring-teal-500/15 shadow-lg'
                : 'border-slate-200'
            }`}
          >
            <div className="flex items-center gap-2 text-teal-700">
              <ShieldCheck className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase tracking-wider">Secure Checkout</span>
            </div>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">Subscribe now</h2>
            <p className="mt-1 text-sm text-slate-600">
              Choose a plan and pay securely with Razorpay. UPI, cards, net banking, wallets supported.
            </p>

            <form onSubmit={handlePay} className="mt-6 space-y-4">
              <div>
                <label htmlFor="pay-plan" className="block text-sm font-medium text-slate-700">
                  Select plan
                </label>
                <select
                  id="pay-plan"
                  value={selectedPlan}
                  onChange={(e) => setSelectedPlan(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id} — ₹{p.price}/mo{p.discountPct > 0 ? ` (${Math.round(p.discountPct)}% OFF)` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="pay-name" className="block text-sm font-medium text-slate-700">
                  Your name
                </label>
                <input
                  id="pay-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>

              <div>
                <label htmlFor="pay-email" className="block text-sm font-medium text-slate-700">
                  Email
                </label>
                <input
                  id="pay-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-teal-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? 'Processing...' : 'Pay & Subscribe'}
              </button>

              <p className="text-center text-[11px] text-slate-500">
                By subscribing, you agree to our{' '}
                <button
                  type="button"
                  onClick={() => setTermsOpen(true)}
                  className="font-medium text-teal-700 underline underline-offset-2 hover:text-teal-900"
                >
                  Terms &amp; Conditions
                </button>{' '}
                (no-return / no-refund policy).
              </p>

              {status.text && (
                <p
                  className={`text-center text-xs font-medium ${
                    status.tone === 'success'
                      ? 'text-emerald-700'
                      : status.tone === 'error'
                        ? 'text-rose-600'
                        : 'text-slate-600'
                  }`}
                >
                  {status.text}
                </p>
              )}
            </form>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white py-8 text-sm text-slate-500">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-4 px-6 sm:flex-row">
          <span>© 2026 MedStore</span>
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={handleOpenApp} className="font-medium text-teal-700 hover:underline">
              Open App
            </button>
            <span>·</span>
            <button type="button" onClick={() => setDownloadAgreeOpen(true)} className="hover:text-slate-800">
              Download
            </button>
            <span>·</span>
            <button type="button" onClick={() => setTermsOpen(true)} className="hover:text-slate-800">
              Terms &amp; Conditions
            </button>
            <span>·</span>
            <a href="mailto:hello@medstore.in" className="hover:text-slate-800">
              Contact
            </a>
          </div>
        </div>
      </footer>

      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} />
      <TermsModal
        open={downloadAgreeOpen}
        onClose={() => setDownloadAgreeOpen(false)}
        requireAgreement
        confirmLabel="Agree & Go to Downloads"
        onAgree={() => {
          setDownloadAgreeOpen(false);
          onOpenDownload?.();
        }}
      />
    </div>
  );
}
