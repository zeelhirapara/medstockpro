import crypto from 'node:crypto';
import { getSql, hasDatabase, normalizeEmail } from './_db.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    return res.status(401).json({
      verified: false,
      error: 'Razorpay secret is not configured. Set RAZORPAY_KEY_SECRET.',
    });
  }

  try {
    const body = req.body || {};
    const orderId = body.razorpay_order_id || body.orderId || body.order_id;
    const paymentId = body.razorpay_payment_id || body.paymentId || body.payment_id;
    const signature = body.razorpay_signature || body.signature;
    const plan = String(body.plan || 'Professional');
    const customerEmail = normalizeEmail(body.customerEmail || body.email);
    const customerName = String(body.customerName || body.name || '').trim();

    if (!orderId || !paymentId || !signature) {
      return res.status(400).json({ verified: false, error: 'Missing payment verification fields' });
    }

    const expected = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(String(signature), 'utf8');
    const verified =
      expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!verified) {
      return res.status(400).json({ verified: false, error: 'Invalid payment signature' });
    }

    const activatedAt = new Date().toISOString();

    if (hasDatabase() && customerEmail) {
      const sql = getSql();
      await sql`
        INSERT INTO accounts (email, provider, name)
        VALUES (${customerEmail}, 'password', ${customerName})
        ON CONFLICT (email) DO NOTHING
      `;
      await sql`
        INSERT INTO subscriptions (email, plan, payment_id, order_id, customer_name, activated_at)
        VALUES (${customerEmail}, ${plan}, ${paymentId}, ${orderId}, ${customerName}, ${activatedAt})
        ON CONFLICT (email) DO UPDATE SET
          plan = EXCLUDED.plan,
          payment_id = EXCLUDED.payment_id,
          order_id = EXCLUDED.order_id,
          customer_name = CASE WHEN EXCLUDED.customer_name <> '' THEN EXCLUDED.customer_name ELSE subscriptions.customer_name END,
          activated_at = EXCLUDED.activated_at
      `;
    }

    return res.status(200).json({
      verified: true,
      plan,
      paymentId,
      orderId,
      activatedAt,
    });
  } catch (err) {
    return res.status(500).json({ verified: false, error: err.message || 'Verification failed' });
  }
}
