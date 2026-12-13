import crypto from 'node:crypto';
import {
  getBrandConfig,
  getSql,
  hashPassword,
  hasDatabase,
  isValidEmail,
  makeSalt,
  normalizeEmail,
} from './_db.js';

async function getSubscription(sql, email) {
  const rows = await sql`
    SELECT email, plan, payment_id, order_id, customer_name, activated_at, custom_med_limit
    FROM subscriptions
    WHERE email = ${email}
    LIMIT 1
  `;
  if (!rows.length) return null;
  const s = rows[0];
  return {
    plan: s.plan,
    paymentId: s.payment_id,
    orderId: s.order_id,
    customerName: s.customer_name,
    customerEmail: s.email,
    activatedAt: new Date(s.activated_at).toISOString(),
    customMaxMedicines: s.custom_med_limit,
  };
}

async function ensureTrial(sql, email) {
  await sql`
    INSERT INTO trials (email)
    VALUES (${email})
    ON CONFLICT (email) DO NOTHING
  `;
  const rows = await sql`SELECT started_at FROM trials WHERE email = ${email} LIMIT 1`;
  return rows[0]?.started_at ? new Date(rows[0].started_at).toISOString() : new Date().toISOString();
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!hasDatabase()) {
    return res.status(503).json({ error: 'Database is not configured (missing DATABASE_URL).' });
  }

  try {
    const sql = getSql();
    const { action } = req.body || {};
    const email = normalizeEmail(req.body?.email);

    if (action === 'login_trial') {
      const password = String(req.body?.password || '');
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
      if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

      const existing = await sql`SELECT email, provider, salt, password_hash FROM accounts WHERE email = ${email} LIMIT 1`;
      if (existing.length) {
        const acc = existing[0];
        if (acc.provider === 'google' && !acc.password_hash) {
          return res.status(400).json({ error: 'This email uses Google Sign-In. Please continue with Google.' });
        }
        if (hashPassword(password, acc.salt) !== acc.password_hash) {
          return res.status(401).json({ error: 'Incorrect password for this email.' });
        }
      } else {
        const salt = makeSalt();
        const passwordHash = hashPassword(password, salt);
        await sql`
          INSERT INTO accounts (email, provider, salt, password_hash)
          VALUES (${email}, 'password', ${salt}, ${passwordHash})
        `;
      }

      const subscription = await getSubscription(sql, email);
      const trialStartedAt = subscription ? null : await ensureTrial(sql, email);
      return res.status(200).json({ email, subscription, trialStartedAt });
    }

    if (action === 'login_google') {
      const name = String(req.body?.name || '').trim();
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid Google email is required.' });

      await sql`
        INSERT INTO accounts (email, provider, name)
        VALUES (${email}, 'google', ${name})
        ON CONFLICT (email) DO NOTHING
      `;

      const subscription = await getSubscription(sql, email);
      const trialStartedAt = subscription ? null : await ensureTrial(sql, email);
      return res.status(200).json({ email, subscription, trialStartedAt });
    }

    if (action === 'verify_password') {
      const password = String(req.body?.password || '');
      const rows = await sql`SELECT salt, password_hash FROM accounts WHERE email = ${email} LIMIT 1`;
      const acc = rows[0];
      if (!acc?.password_hash) {
        return res.status(400).json({ error: 'No password set for this account. Please set a password in Settings first.' });
      }
      if (hashPassword(password, acc.salt) !== acc.password_hash) {
        return res.status(401).json({ error: 'Incorrect password.' });
      }
      return res.status(200).json({ ok: true });
    }

    if (action === 'change_password') {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Invalid account email.' });
      if (newPassword.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });

      const rows = await sql`SELECT salt, password_hash FROM accounts WHERE email = ${email} LIMIT 1`;
      const acc = rows[0];
      if (acc?.password_hash && hashPassword(currentPassword, acc.salt) !== acc.password_hash) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }

      const salt = makeSalt();
      const passwordHash = hashPassword(newPassword, salt);
      await sql`
        INSERT INTO accounts (email, provider, salt, password_hash, updated_at)
        VALUES (${email}, 'password', ${salt}, ${passwordHash}, NOW())
        ON CONFLICT (email) DO UPDATE SET
          salt = EXCLUDED.salt,
          password_hash = EXCLUDED.password_hash,
          updated_at = NOW()
      `;
      return res.status(200).json({ ok: true });
    }

    if (action === 'status') {
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid email is required.' });
      const subscription = await getSubscription(sql, email);
      const trialRows = await sql`SELECT started_at FROM trials WHERE email = ${email} LIMIT 1`;
      const accRows = await sql`SELECT password_hash FROM accounts WHERE email = ${email} LIMIT 1`;
      const brandConfig = await getBrandConfig(sql);
      return res.status(200).json({
        email,
        subscription,
        trialStartedAt: trialRows[0]?.started_at ? new Date(trialRows[0].started_at).toISOString() : null,
        hasPassword: Boolean(accRows[0]?.password_hash),
        brandConfig,
      });
    }

    if (action === 'request_password_reset') {
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
      const rows = await sql`SELECT email FROM accounts WHERE email = ${email} LIMIT 1`;
      if (!rows.length) {
        return res.status(404).json({ error: 'No account found with this email.' });
      }

      const resendKey = process.env.RESEND_API_KEY;
      if (!resendKey) {
        return res.status(503).json({
          error: 'Email service (RESEND_API_KEY) is not configured in Vercel environment variables.',
        });
      }

      const code = String(crypto.randomInt(100000, 999999));
      const codeHash = hashPassword(code, email);
      const expiresAt = Date.now() + 15 * 60 * 1000;
      const resetKey = `pwd_reset:${email}`;

      await sql`
        INSERT INTO admin_config (key, value, updated_at)
        VALUES (${resetKey}, ${JSON.stringify({ codeHash, expiresAt })}::jsonb, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      `;

      const brand = await getBrandConfig(sql);
      const brandName = brand.brandName || 'MedStore';
      const fromEmail = process.env.REMINDER_FROM_EMAIL || `${brandName} <onboarding@resend.dev>`;

      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [email],
          subject: `${brandName} Password Reset Code: ${code}`,
          html: `<p>Hello,</p><p>Your ${brandName} password reset code is:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${code}</p><p>This code expires in 15 minutes. If you did not request this, you can safely ignore this email.</p>`,
        }),
      });

      if (!r.ok) {
        const errText = await r.text();
        return res.status(500).json({ error: `Failed to send reset email: ${errText}` });
      }

      return res.status(200).json({ ok: true });
    }

    if (action === 'confirm_password_reset') {
      const code = String(req.body?.code || '').trim();
      const newPassword = String(req.body?.newPassword || '');
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid email is required.' });
      if (!code) return res.status(400).json({ error: 'Reset code is required.' });
      if (newPassword.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });

      const resetKey = `pwd_reset:${email}`;
      const rows = await sql`SELECT value FROM admin_config WHERE key = ${resetKey} LIMIT 1`;
      const record = rows[0]?.value;
      if (!record || !record.codeHash || Date.now() > Number(record.expiresAt || 0)) {
        return res.status(400).json({ error: 'Reset code is invalid or expired. Please request a new one.' });
      }

      if (hashPassword(code, email) !== record.codeHash) {
        return res.status(400).json({ error: 'Incorrect reset code.' });
      }

      const salt = makeSalt();
      const passwordHash = hashPassword(newPassword, salt);
      await sql`
        UPDATE accounts
        SET provider = 'password', salt = ${salt}, password_hash = ${passwordHash}, updated_at = NOW()
        WHERE email = ${email}
      `;
      await sql`DELETE FROM admin_config WHERE key = ${resetKey}`;
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'Unknown auth action.' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Auth request failed' });
  }
}
