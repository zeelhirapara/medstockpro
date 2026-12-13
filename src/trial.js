const DATA_KEY = 'medstore-v1';
const SETTINGS_KEY = 'medstore-settings';
const TRIAL_KEY = 'medstore-trial-start';
const TRIAL_EMAIL_KEY = 'medstore-trial-email';
const TRIALS_HISTORY_KEY = 'medstore-trials-history';
const REMINDERS_SENT_KEY = 'medstore-reminders-sent';
const SUBS_KEY = 'medstore-subscriptions';
const ACCOUNTS_KEY = 'medstore-accounts';
const SESSION_KEY = 'medstore-session-email';
const PRICING_KEY = 'medstore-pricing-config';
const CLIENT_LIMITS_KEY = 'medstore-client-med-limits';
const ADMIN_PASS_KEY = 'medstore-admin-pass-hash';
const ADMIN_SESSION_KEY = 'medstore-admin-auth';
const ADMIN_SESSION_PASS_KEY = 'medstore-admin-session-pass';
const TRIAL_DAYS = 7;
const TRIAL_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;
const PLAN_DAYS = 30;
const PLAN_MS = PLAN_DAYS * 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 60;
const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

export const DEFAULT_PLANS = [
  {
    id: 'Starter',
    basePrice: 999,
    discountPct: 0,
    maxMedicines: 250,
    desc: 'Single store · Desktop only · Local PC storage',
    desktopOnly: true,
    localOnly: true,
    features: [
      '1 store location',
      'Up to 250 medicines',
      'Local PC storage only (no cloud)',
      'GST billing & printing',
      'Low stock & expiry alerts',
      'Email support',
    ],
    cta: 'Choose Starter',
    featured: false,
  },
  {
    id: 'Professional',
    basePrice: 1999,
    discountPct: 0,
    maxMedicines: 500,
    desc: 'Growing pharmacies · Desktop + Mobile',
    desktopOnly: false,
    localOnly: false,
    features: [
      'Up to 3 locations',
      'Up to 500 medicines',
      'Desktop & mobile access',
      'GST billing & printing',
      'Low stock & expiry alerts',
      'Sales reports & backup',
      'Priority support',
    ],
    cta: 'Choose Professional',
    featured: true,
  },
  {
    id: 'Enterprise',
    basePrice: 4999,
    discountPct: 0,
    maxMedicines: Infinity,
    desc: 'Multi-store chains · Desktop + Mobile',
    desktopOnly: false,
    localOnly: false,
    features: [
      'Unlimited locations',
      'Unlimited medicines',
      'Desktop & mobile access',
      'GST billing & printing',
      'Advanced reports',
      'Custom integrations',
      'Dedicated support',
    ],
    cta: 'Choose Enterprise',
    featured: false,
  },
];

function normalizeMaxMedicines(val, fallback) {
  if (val === Infinity || val === null || val === 'unlimited' || val === '∞') {
    return Infinity;
  }
  if (val === '' || val === undefined) {
    return fallback;
  }
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.round(num);
}

function formatMedicineFeature(maxMedicines) {
  return maxMedicines === Infinity ? 'Unlimited medicines' : `Up to ${maxMedicines} medicines`;
}

export function getPlansConfig() {
  const saved = readJson(PRICING_KEY, {});
  return DEFAULT_PLANS.map((plan) => {
    const override = saved[plan.id] || {};
    const basePrice = Math.max(1, Math.round(Number(override.basePrice ?? plan.basePrice) || plan.basePrice));
    const discountPct = Math.min(90, Math.max(0, Number(override.discountPct ?? plan.discountPct) || 0));
    const finalPrice = Math.max(1, Math.round(basePrice * (1 - discountPct / 100)));
    const maxMedicines =
      override.maxMedicines !== undefined
        ? override.maxMedicines === null
          ? Infinity
          : normalizeMaxMedicines(override.maxMedicines, plan.maxMedicines)
        : plan.maxMedicines;
    const features = plan.features.map((f) =>
      /medicines/i.test(f) ? formatMedicineFeature(maxMedicines) : f
    );
    return {
      ...plan,
      basePrice,
      discountPct,
      maxMedicines,
      features,
      price: finalPrice,
    };
  });
}

export function savePlansConfig(nextPlans) {
  const map = {};
  for (const p of nextPlans) {
    const maxMed =
      p.maxMedicines === Infinity || p.maxMedicines === null || p.maxMedicines === ''
        ? null
        : Math.max(0, Math.round(Number(p.maxMedicines)));
    map[p.id] = {
      basePrice: Math.max(1, Math.round(Number(p.basePrice) || 1)),
      discountPct: Math.min(90, Math.max(0, Number(p.discountPct) || 0)),
      maxMedicines: maxMed,
    };
  }
  localStorage.setItem(PRICING_KEY, JSON.stringify(map));
  return getPlansConfig();
}

export function getClientMedicineLimits() {
  return readJson(CLIENT_LIMITS_KEY, {});
}

export function adminSetClientMedicineLimit(email, limit) {
  const norm = normalizeEmail(email);
  if (!isValidEmail(norm)) throw new Error('Valid email is required');
  const map = readJson(CLIENT_LIMITS_KEY, {});
  if (limit === '' || limit === null || limit === undefined || limit === 'default') {
    delete map[norm];
  } else if (limit === 'unlimited' || limit === Infinity) {
    map[norm] = null;
  } else {
    const n = Math.round(Number(limit));
    if (!Number.isFinite(n) || n < 0) throw new Error('Medicine limit must be 0 or greater');
    map[norm] = n;
  }
  localStorage.setItem(CLIENT_LIMITS_KEY, JSON.stringify(map));
  return map[norm];
}

export function getPurchaseCountLocal() {
  const subs = readJson(SUBS_KEY, {});
  return Object.keys(subs).length;
}

export function getAllClients() {
  const accounts = readJson(ACCOUNTS_KEY, {});
  const subs = readJson(SUBS_KEY, {});
  const customLimits = readJson(CLIENT_LIMITS_KEY, {});
  const trialEmail = normalizeEmail(localStorage.getItem(TRIAL_EMAIL_KEY));
  const emails = new Set([...Object.keys(accounts), ...Object.keys(subs), ...Object.keys(customLimits)]);
  if (trialEmail) emails.add(trialEmail);

  return [...emails]
    .filter(Boolean)
    .sort()
    .map((email) => {
      const acc = accounts[email] || {};
      const sub = subs[email] || null;
      const hasCustom = Object.prototype.hasOwnProperty.call(customLimits, email);
      return {
        email,
        provider: acc.provider || 'password',
        createdAt: acc.createdAt || sub?.activatedAt || '',
        plan: sub ? sub.plan : email === trialEmail ? '7-Day Trial' : 'Free / None',
        subscription: sub,
        customMaxMedicines: hasCustom ? (customLimits[email] === null ? Infinity : customLimits[email]) : undefined,
      };
    });
}

export function adminAssignPlan(email, planId, customerName = '') {
  const norm = normalizeEmail(email);
  if (!isValidEmail(norm)) throw new Error('Valid email is required');
  if (planId === 'None' || planId === 'Revoke') {
    const subs = readJson(SUBS_KEY, {});
    delete subs[norm];
    localStorage.setItem(SUBS_KEY, JSON.stringify(subs));
    return null;
  }
  const subs = readJson(SUBS_KEY, {});
  const subscription = {
    plan: String(planId),
    paymentId: subs[norm]?.paymentId || `admin_assigned_${Date.now()}`,
    orderId: subs[norm]?.orderId || 'admin_manual',
    customerName: customerName || subs[norm]?.customerName || '',
    customerEmail: norm,
    activatedAt: new Date().toISOString(),
  };
  subs[norm] = subscription;
  localStorage.setItem(SUBS_KEY, JSON.stringify(subs));
  return subscription;
}

export async function verifyAdminPassword(password) {
  const pwd = String(password || '');
  try {
    const apiBase = import.meta.env.VITE_API_URL || '';
    const res = await fetch(`${apiBase}/api/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify', adminPassword: pwd }),
    });
    if (res.ok) {
      sessionStorage.setItem(ADMIN_SESSION_KEY, '1');
      sessionStorage.setItem(ADMIN_SESSION_PASS_KEY, pwd);
      return true;
    }
    if (res.status === 401) return false;
  } catch {
    // Fallback to local check if offline
  }

  const stored = localStorage.getItem(ADMIN_PASS_KEY);
  const candidate = await hashPassword(pwd, 'medstore-admin');
  if (!stored) {
    const defaultHash = await hashPassword('admin123', 'medstore-admin');
    if (candidate === defaultHash) {
      sessionStorage.setItem(ADMIN_SESSION_KEY, '1');
      sessionStorage.setItem(ADMIN_SESSION_PASS_KEY, pwd);
      return true;
    }
    return false;
  }
  if (candidate === stored) {
    sessionStorage.setItem(ADMIN_SESSION_KEY, '1');
    sessionStorage.setItem(ADMIN_SESSION_PASS_KEY, pwd);
    return true;
  }
  return false;
}

export async function adminApiCall(action, payload = {}) {
  const apiBase = import.meta.env.VITE_API_URL || '';
  const adminPassword = payload.adminPassword ?? sessionStorage.getItem(ADMIN_SESSION_PASS_KEY) ?? '';
  const res = await fetch(`${apiBase}/api/admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, adminPassword, ...payload }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Admin request failed');
  }
  return data;
}

export function isAdminAuthenticated() {
  return sessionStorage.getItem(ADMIN_SESSION_KEY) === '1';
}

export function logoutAdmin() {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
  sessionStorage.removeItem(ADMIN_SESSION_PASS_KEY);
}

export async function updateAdminPassword(newPassword) {
  if (!newPassword || String(newPassword).length < 6) {
    throw new Error('Admin password must be at least 6 characters.');
  }
  const pwd = String(newPassword);
  try {
    await adminApiCall('update_admin_password', { newPassword: pwd });
  } catch (err) {
    if (err.message && !/fetch|network/i.test(err.message)) {
      throw err;
    }
  }
  const nextHash = await hashPassword(pwd, 'medstore-admin');
  localStorage.setItem(ADMIN_PASS_KEY, nextHash);
  sessionStorage.setItem(ADMIN_SESSION_PASS_KEY, pwd);
  return true;
}

export async function adminDeleteClient(email, adminPassword) {
  const ok = await verifyAdminPassword(adminPassword);
  if (!ok) {
    throw new Error('Incorrect admin password.');
  }
  const norm = normalizeEmail(email);
  if (!norm) throw new Error('Invalid client email.');

  const accounts = readJson(ACCOUNTS_KEY, {});
  delete accounts[norm];
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));

  const subs = readJson(SUBS_KEY, {});
  delete subs[norm];
  localStorage.setItem(SUBS_KEY, JSON.stringify(subs));

  const customLimits = readJson(CLIENT_LIMITS_KEY, {});
  if (Object.prototype.hasOwnProperty.call(customLimits, norm)) {
    delete customLimits[norm];
    localStorage.setItem(CLIENT_LIMITS_KEY, JSON.stringify(customLimits));
  }

  if (normalizeEmail(localStorage.getItem(TRIAL_EMAIL_KEY)) === norm) {
    localStorage.removeItem(TRIAL_EMAIL_KEY);
    localStorage.removeItem(TRIAL_KEY);
    localStorage.removeItem(DATA_KEY);
    localStorage.removeItem(SETTINGS_KEY);
  }
  if (normalizeEmail(localStorage.getItem(SESSION_KEY)) === norm) {
    localStorage.removeItem(SESSION_KEY);
  }
  return true;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

async function hashPassword(password, salt) {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function makeSalt() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function verifyOrCreatePasswordAccount(email, password) {
  const norm = normalizeEmail(email);
  if (!isValidEmail(norm)) {
    throw new Error('Please enter a valid email address.');
  }
  if (!password || String(password).length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const accounts = readJson(ACCOUNTS_KEY, {});
  const existing = accounts[norm];

  if (existing) {
    if (existing.provider === 'google' && !existing.passwordHash) {
      throw new Error('This email uses Google Sign-In. Please continue with Google.');
    }
    const candidateHash = await hashPassword(password, existing.salt);
    if (candidateHash !== existing.passwordHash) {
      throw new Error('Incorrect password for this email.');
    }
    return existing;
  }

  const salt = makeSalt();
  const passwordHash = await hashPassword(password, salt);
  const created = {
    email: norm,
    provider: 'password',
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };
  accounts[norm] = created;
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  return created;
}

export function decodeGoogleJwt(credential) {
  const parts = String(credential || '').split('.');
  if (parts.length < 2) throw new Error('Invalid Google credential');
  const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  const json = decodeURIComponent(
    atob(base64)
      .split('')
      .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
      .join('')
  );
  return JSON.parse(json);
}

export function getSubscriptionForEmail(email) {
  const norm = normalizeEmail(email);
  if (!norm) return null;
  const map = readJson(SUBS_KEY, {});
  const sub = map[norm];
  if (sub && sub.plan && sub.paymentId && sub.activatedAt) {
    return sub;
  }
  return null;
}

export function activateSubscription({ plan, paymentId, orderId, customerName, customerEmail, activatedAt }) {
  const normEmail = normalizeEmail(customerEmail);
  if (!normEmail) {
    throw new Error('Customer email is required to activate a plan.');
  }
  const subscription = {
    plan: String(plan || 'Professional'),
    paymentId: String(paymentId || ''),
    orderId: String(orderId || ''),
    customerName: String(customerName || ''),
    customerEmail: normEmail,
    activatedAt: activatedAt || new Date().toISOString(),
  };
  const map = readJson(SUBS_KEY, {});
  map[normEmail] = subscription;
  localStorage.setItem(SUBS_KEY, JSON.stringify(map));
  localStorage.setItem(SESSION_KEY, normEmail);
  return subscription;
}

export function getSessionEmail() {
  return normalizeEmail(localStorage.getItem(SESSION_KEY));
}

function startOrResumeTrialForEmail(norm) {
  const existingSub = getSubscriptionForEmail(norm);
  if (existingSub) {
    localStorage.setItem(SESSION_KEY, norm);
    return getTrialStatus(norm);
  }

  const history = readJson(TRIALS_HISTORY_KEY, {});
  const prevTrialEmail = normalizeEmail(localStorage.getItem(TRIAL_EMAIL_KEY));

  // Preserve original trial start timestamp per email so no one can re-trial with the same email
  let startMs = Number(history[norm]);
  if (!Number.isFinite(startMs) || startMs <= 0) {
    if (prevTrialEmail === norm && Number(localStorage.getItem(TRIAL_KEY)) > 0) {
      startMs = Number(localStorage.getItem(TRIAL_KEY));
    } else {
      startMs = Date.now();
    }
    history[norm] = startMs;
    localStorage.setItem(TRIALS_HISTORY_KEY, JSON.stringify(history));
  }

  if (prevTrialEmail && prevTrialEmail !== norm) {
    localStorage.removeItem(DATA_KEY);
    localStorage.removeItem(SETTINGS_KEY);
  }

  localStorage.setItem(TRIAL_KEY, String(startMs));
  localStorage.setItem(TRIAL_EMAIL_KEY, norm);
  localStorage.setItem(SESSION_KEY, norm);
  return getTrialStatus(norm);
}

export async function loginWithTrial(email, password) {
  const norm = normalizeEmail(email);
  try {
    const apiBase = import.meta.env.VITE_API_URL || '';
    const res = await fetch(`${apiBase}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login_trial', email: norm, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Login failed.');
    }
    if (data.subscription) {
      activateSubscription({ ...data.subscription, customerEmail: norm });
      return getTrialStatus(norm);
    }
    if (data.trialStartedAt) {
      const ms = Date.parse(data.trialStartedAt);
      if (Number.isFinite(ms) && ms > 0) {
        const history = readJson(TRIALS_HISTORY_KEY, {});
        history[norm] = ms;
        localStorage.setItem(TRIALS_HISTORY_KEY, JSON.stringify(history));
        localStorage.setItem(TRIAL_KEY, String(ms));
        localStorage.setItem(TRIAL_EMAIL_KEY, norm);
        localStorage.setItem(SESSION_KEY, norm);
        return getTrialStatus(norm);
      }
    }
  } catch (err) {
    if (err.message && !/fetch|network/i.test(err.message)) {
      throw err;
    }
  }
  await verifyOrCreatePasswordAccount(norm, password);
  return startOrResumeTrialForEmail(norm);
}

export async function claimPlanWithEmail(email, password) {
  const norm = normalizeEmail(email);
  await verifyOrCreatePasswordAccount(norm, password);

  const localSub = getSubscriptionForEmail(norm);
  if (localSub) {
    localStorage.setItem(SESSION_KEY, norm);
    return localSub;
  }

  try {
    const apiBase = import.meta.env.VITE_API_URL || '';
    const res = await fetch(`${apiBase}/api/claim-plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: norm }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.found && data.subscription) {
        return activateSubscription({
          ...data.subscription,
          customerEmail: norm,
        });
      }
    }
  } catch {
    // Fallback to local error below
  }

  throw new Error(`No active plan found for ${norm}. Please use the exact email you used to purchase.`);
}

export async function loginWithGoogleCredential(credential) {
  const payload = decodeGoogleJwt(credential);
  const norm = normalizeEmail(payload.email);
  if (!isValidEmail(norm) || payload.email_verified === false) {
    throw new Error('Google account email is not verified.');
  }

  const accounts = readJson(ACCOUNTS_KEY, {});
  if (!accounts[norm]) {
    accounts[norm] = {
      email: norm,
      provider: 'google',
      name: String(payload.name || ''),
      createdAt: new Date().toISOString(),
    };
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  }

  try {
    const apiBase = import.meta.env.VITE_API_URL || '';
    const authRes = await fetch(`${apiBase}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login_google', email: norm, name: String(payload.name || '') }),
    });
    if (authRes.ok) {
      const data = await authRes.json();
      if (data.subscription) {
        activateSubscription({ ...data.subscription, customerEmail: norm });
        return getTrialStatus(norm);
      }
      if (data.trialStartedAt) {
        const ms = Date.parse(data.trialStartedAt);
        if (Number.isFinite(ms) && ms > 0) {
          const history = readJson(TRIALS_HISTORY_KEY, {});
          history[norm] = ms;
          localStorage.setItem(TRIALS_HISTORY_KEY, JSON.stringify(history));
          localStorage.setItem(TRIAL_KEY, String(ms));
          localStorage.setItem(TRIAL_EMAIL_KEY, norm);
          localStorage.setItem(SESSION_KEY, norm);
          return getTrialStatus(norm);
        }
      }
    }
  } catch {
    // Fallback to local/claim-plan below
  }

  // Check if this Google email already has a paid plan (local or server)
  const localSub = getSubscriptionForEmail(norm);
  if (localSub) {
    localStorage.setItem(SESSION_KEY, norm);
    return getTrialStatus(norm);
  }

  try {
    const apiBase = import.meta.env.VITE_API_URL || '';
    const res = await fetch(`${apiBase}/api/claim-plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: norm }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.found && data.subscription) {
        activateSubscription({
          ...data.subscription,
          customerEmail: norm,
        });
        return getTrialStatus(norm);
      }
    }
  } catch {
    // Fall back to trial if no paid plan found
  }

  return startOrResumeTrialForEmail(norm);
}

export function logoutSession() {
  localStorage.removeItem(SESSION_KEY);
}

export function hasPasswordForEmail(email) {
  const norm = normalizeEmail(email);
  const accounts = readJson(ACCOUNTS_KEY, {});
  return Boolean(accounts[norm]?.passwordHash);
}

export async function verifyAccountPassword(email, password) {
  const norm = normalizeEmail(email);
  const accounts = readJson(ACCOUNTS_KEY, {});
  const existing = accounts[norm];
  if (!existing?.passwordHash) {
    throw new Error('No password set for this account. Please set a password in Settings first.');
  }
  const candidateHash = await hashPassword(String(password || ''), existing.salt);
  if (candidateHash !== existing.passwordHash) {
    throw new Error('Incorrect password.');
  }
  return true;
}

export async function changePassword(email, currentPassword, newPassword) {
  const norm = normalizeEmail(email);
  if (!isValidEmail(norm)) {
    throw new Error('Invalid account email.');
  }
  if (!newPassword || String(newPassword).length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }

  const accounts = readJson(ACCOUNTS_KEY, {});
  const existing = accounts[norm];

  if (existing?.passwordHash) {
    const curHash = await hashPassword(currentPassword || '', existing.salt);
    if (curHash !== existing.passwordHash) {
      throw new Error('Current password is incorrect.');
    }
  }

  const salt = makeSalt();
  const passwordHash = await hashPassword(newPassword, salt);
  accounts[norm] = {
    ...(existing || { email: norm, createdAt: new Date().toISOString() }),
    provider: existing?.provider || 'password',
    salt,
    passwordHash,
    updatedAt: new Date().toISOString(),
  };
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  return true;
}

export async function requestPasswordReset(email) {
  const norm = normalizeEmail(email);
  if (!isValidEmail(norm)) throw new Error('Please enter a valid email address.');
  const apiBase = import.meta.env.VITE_API_URL || '';
  const res = await fetch(`${apiBase}/api/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'request_password_reset', email: norm }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not send reset code.');
  return true;
}

export async function confirmPasswordReset(email, code, newPassword) {
  const norm = normalizeEmail(email);
  if (!isValidEmail(norm)) throw new Error('Please enter a valid email address.');
  if (!code || !String(code).trim()) throw new Error('Please enter the 6-digit reset code.');
  if (!newPassword || String(newPassword).length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  const apiBase = import.meta.env.VITE_API_URL || '';
  const res = await fetch(`${apiBase}/api/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'confirm_password_reset',
      email: norm,
      code: String(code).trim(),
      newPassword,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not reset password.');
  return true;
}

export function getPlanLimits(trialStatus) {
  const plans = getPlansConfig();
  const byId = Object.fromEntries(plans.map((p) => [p.id.toLowerCase(), p]));
  const email = normalizeEmail(trialStatus?.email);
  const customLimits = readJson(CLIENT_LIMITS_KEY, {});
  const hasCustom = email && Object.prototype.hasOwnProperty.call(customLimits, email);
  const customMax = hasCustom ? (customLimits[email] === null ? Infinity : Number(customLimits[email])) : null;

  if (!trialStatus || trialStatus.mode === 'trial') {
    return {
      planName: '7-Day Trial',
      maxLocations: 3,
      maxMedicines: customMax ?? 500,
      mobileAccess: true,
      localOnly: false,
      reportsAndBackup: true,
      advancedReports: true,
      customIntegrations: true,
      supportLabel: 'Trial Support (hello@medstore.in)',
    };
  }

  const p = String(trialStatus.subscription?.plan || 'starter').toLowerCase();
  if (p === 'enterprise') {
    const cfg = byId.enterprise;
    return {
      planName: 'Enterprise',
      maxLocations: Infinity,
      maxMedicines: customMax ?? (cfg?.maxMedicines ?? Infinity),
      mobileAccess: true,
      localOnly: false,
      reportsAndBackup: true,
      advancedReports: true,
      customIntegrations: true,
      supportLabel: 'Dedicated Support (hello@medstore.in)',
    };
  }
  if (p === 'professional') {
    const cfg = byId.professional;
    return {
      planName: 'Professional',
      maxLocations: 3,
      maxMedicines: customMax ?? (cfg?.maxMedicines ?? 500),
      mobileAccess: true,
      localOnly: false,
      reportsAndBackup: true,
      advancedReports: false,
      customIntegrations: false,
      supportLabel: 'Priority Support (hello@medstore.in)',
    };
  }
  const cfg = byId.starter;
  return {
    planName: 'Starter',
    maxLocations: 1,
    maxMedicines: customMax ?? (cfg?.maxMedicines ?? 250),
    mobileAccess: false,
    localOnly: true,
    reportsAndBackup: false,
    advancedReports: false,
    customIntegrations: false,
    supportLabel: 'Email Support (hello@medstore.in)',
  };
}

export function getTrialStatus(emailOverride) {
  const email = normalizeEmail(emailOverride || getSessionEmail());
  if (!email) {
    return {
      authenticated: false,
      email: '',
      mode: 'guest',
      expired: false,
      daysLeft: null,
      subscription: null,
    };
  }

  const sub = getSubscriptionForEmail(email);
  if (sub) {
    const activatedMs = Date.parse(sub.activatedAt);
    const now = Date.now();
    if (Number.isFinite(activatedMs) && activatedMs > 0) {
      const elapsed = now - activatedMs;
      if (elapsed > PLAN_MS) {
        const overMs = elapsed - PLAN_MS;
        const retentionRemaining = Math.max(0, RETENTION_MS - overMs);
        const retentionDaysLeft = Math.ceil(retentionRemaining / (24 * 60 * 60 * 1000));
        if (retentionRemaining <= 0) {
          localStorage.removeItem(DATA_KEY);
          localStorage.removeItem(SETTINGS_KEY);
        }
        return {
          authenticated: true,
          email,
          mode: 'paid',
          expired: true,
          planExpired: true,
          daysLeft: 0,
          retentionDaysLeft,
          subscription: sub,
        };
      }
      return {
        authenticated: true,
        email,
        mode: 'paid',
        expired: false,
        planExpired: false,
        daysLeft: Math.ceil((PLAN_MS - elapsed) / (24 * 60 * 60 * 1000)),
        retentionDaysLeft: RETENTION_DAYS,
        subscription: sub,
      };
    }
    return {
      authenticated: true,
      email,
      mode: 'paid',
      expired: false,
      planExpired: false,
      daysLeft: null,
      retentionDaysLeft: RETENTION_DAYS,
      subscription: sub,
    };
  }

  const history = readJson(TRIALS_HISTORY_KEY, {});
  let start = Number(history[email] || localStorage.getItem(TRIAL_KEY));
  const now = Date.now();
  if (!Number.isFinite(start) || start <= 0) {
    start = now;
    history[email] = start;
    localStorage.setItem(TRIALS_HISTORY_KEY, JSON.stringify(history));
    localStorage.setItem(TRIAL_KEY, String(start));
  } else if (!history[email]) {
    history[email] = start;
    localStorage.setItem(TRIALS_HISTORY_KEY, JSON.stringify(history));
  }

  const elapsed = now - start;
  const remaining = Math.max(0, TRIAL_MS - elapsed);
  const expired = remaining <= 0;

  if (expired) {
    localStorage.removeItem(DATA_KEY);
    localStorage.removeItem(SETTINGS_KEY);
  }

  return {
    authenticated: true,
    email,
    mode: 'trial',
    expired,
    daysLeft: Math.ceil(remaining / (24 * 60 * 60 * 1000)),
    remainingMs: remaining,
    subscription: null,
  };
}

export async function maybeSendPurchaseReminder(trialStatus) {
  if (!trialStatus || !trialStatus.email) return;

  const sentMap = readJson(REMINDERS_SENT_KEY, {});
  const apiBase = import.meta.env.VITE_API_URL || '';

  if (trialStatus.mode === 'paid' && trialStatus.planExpired) {
    if ((trialStatus.retentionDaysLeft ?? 0) <= 0) return;
    const todayStr = new Date().toISOString().slice(0, 10);
    const dailyKey = `${trialStatus.email}:plan_expired:${todayStr}`;
    if (sentMap[dailyKey]) return;

    sentMap[dailyKey] = new Date().toISOString();
    localStorage.setItem(REMINDERS_SENT_KEY, JSON.stringify(sentMap));

    try {
      await fetch(`${apiBase}/api/send-reminder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: trialStatus.email,
          type: 'plan_expired',
          planName: trialStatus.subscription?.plan || 'MedStore',
          retentionDaysLeft: trialStatus.retentionDaysLeft,
          expired: true,
        }),
      });
    } catch {
      // Ignore network errors for background reminder
    }
    return;
  }

  if (trialStatus.mode !== 'trial') return;
  const shouldRemind = trialStatus.expired || (trialStatus.daysLeft !== null && trialStatus.daysLeft <= 2);
  if (!shouldRemind) return;

  const stage = trialStatus.expired ? 'expired' : 'ending_soon';
  const key = `${trialStatus.email}:${stage}`;
  if (sentMap[key]) return;

  sentMap[key] = new Date().toISOString();
  localStorage.setItem(REMINDERS_SENT_KEY, JSON.stringify(sentMap));

  try {
    await fetch(`${apiBase}/api/send-reminder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: trialStatus.email,
        type: stage,
        daysLeft: trialStatus.daysLeft ?? 0,
        expired: Boolean(trialStatus.expired),
      }),
    });
  } catch {
    // Ignore network errors for background reminder
  }
}
