import { getSql, hasDatabase, normalizeEmail } from './_db.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const email = normalizeEmail(req.body?.email);
  if (!email) {
    return res.status(400).json({ found: false, error: 'Email is required' });
  }

  try {
    if (hasDatabase()) {
      const sql = getSql();
      const rows = await sql`
        SELECT email, plan, payment_id, order_id, customer_name, activated_at, custom_med_limit
        FROM subscriptions
        WHERE email = ${email}
        LIMIT 1
      `;
      if (rows.length) {
        const sub = rows[0];
        return res.status(200).json({
          found: true,
          subscription: {
            plan: sub.plan,
            paymentId: sub.payment_id,
            orderId: sub.order_id,
            customerName: sub.customer_name,
            customerEmail: sub.email,
            activatedAt: new Date(sub.activated_at).toISOString(),
            customMaxMedicines: sub.custom_med_limit,
          },
        });
      }
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {
      return res.status(404).json({ found: false, error: 'No matching subscription found' });
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/payments?count=100', {
      headers: { Authorization: `Basic ${auth}` },
    });

    if (!rzpRes.ok) {
      return res.status(404).json({ found: false, error: 'Unable to verify plan' });
    }

    const data = await rzpRes.json();
    const items = Array.isArray(data.items) ? data.items : [];
    const match = items.find((p) => {
      if (p.status !== 'captured') return false;
      const pEmail = normalizeEmail(p.email);
      const noteEmail = normalizeEmail(p.notes?.email);
      return pEmail === email || noteEmail === email;
    });

    if (!match) {
      return res.status(404).json({ found: false, error: 'No active plan found for this email' });
    }

    const subscription = {
      plan: String(match.notes?.plan || 'Professional'),
      paymentId: match.id,
      orderId: match.order_id || '',
      customerName: String(match.notes?.name || ''),
      customerEmail: email,
      activatedAt: new Date((match.created_at || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
    };

    if (hasDatabase()) {
      const sql = getSql();
      await sql`
        INSERT INTO accounts (email, provider, name)
        VALUES (${email}, 'password', ${subscription.customerName})
        ON CONFLICT (email) DO NOTHING
      `;
      await sql`
        INSERT INTO subscriptions (email, plan, payment_id, order_id, customer_name, activated_at)
        VALUES (${email}, ${subscription.plan}, ${subscription.paymentId}, ${subscription.orderId}, ${subscription.customerName}, ${subscription.activatedAt})
        ON CONFLICT (email) DO NOTHING
      `;
    }

    return res.status(200).json({ found: true, subscription });
  } catch (err) {
    return res.status(500).json({ found: false, error: err.message || 'Claim check failed' });
  }
}
