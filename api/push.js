import { getBrandConfig, getSql, hasDatabase, isValidEmail, normalizeEmail } from './_db.js';

async function ensurePushTable(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      owner_email TEXT NOT NULL,
      subscription JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!hasDatabase()) {
    return res.status(503).json({ error: 'Database is not configured.' });
  }

  const publicKey = process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;

  try {
    const sql = getSql();
    await ensurePushTable(sql);

    const { action } = req.body || {};
    const email = normalizeEmail(req.body?.email);

    if (action === 'subscribe') {
      const sub = req.body?.subscription;
      if (!isValidEmail(email) || !sub?.endpoint) {
        return res.status(400).json({ error: 'Valid email and push subscription are required.' });
      }
      await sql`
        INSERT INTO push_subscriptions (endpoint, owner_email, subscription)
        VALUES (${sub.endpoint}, ${email}, ${JSON.stringify(sub)}::jsonb)
        ON CONFLICT (endpoint) DO UPDATE SET
          owner_email = EXCLUDED.owner_email,
          subscription = EXCLUDED.subscription
      `;
      return res.status(200).json({ ok: true });
    }

    if (action === 'unsubscribe') {
      const endpoint = String(req.body?.endpoint || '');
      if (endpoint) {
        await sql`DELETE FROM push_subscriptions WHERE endpoint = ${endpoint}`;
      }
      return res.status(200).json({ ok: true });
    }

    if (action === 'send_test' || action === 'send_alert') {
      if (!publicKey || !privateKey) {
        return res.status(503).json({ error: 'VAPID keys are not configured.' });
      }
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Valid email is required.' });
      }

      const webpushMod = await import('web-push');
      const webpush = webpushMod.default?.setVapidDetails ? webpushMod.default : webpushMod;

      const brand = await getBrandConfig(sql);
      const brandName = brand.brandName || 'MedStore';
      webpush.setVapidDetails(
        `mailto:${brand.supportEmail || 'hello@medstore.in'}`,
        publicKey,
        privateKey
      );

      const rows = await sql`
        SELECT endpoint, subscription
        FROM push_subscriptions
        WHERE owner_email = ${email}
      `;

      if (!rows.length) {
        return res.status(404).json({ error: 'No enabled devices found for this account.' });
      }

      const payload = JSON.stringify({
        title: String(req.body?.title || `${brandName} Notification`),
        body: String(req.body?.body || 'Push notifications are active for your pharmacy!'),
        tag: String(req.body?.tag || 'medstore-alert'),
        url: String(req.body?.url || '/#/app'),
      });

      let sent = 0;
      for (const row of rows) {
        try {
          await webpush.sendNotification(row.subscription, payload);
          sent += 1;
        } catch (err) {
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            await sql`DELETE FROM push_subscriptions WHERE endpoint = ${row.endpoint}`;
          }
        }
      }

      return res.status(200).json({ ok: true, sent });
    }

    return res.status(400).json({ error: 'Unknown push action.' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Push request failed' });
  }
}
