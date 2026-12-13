import Razorpay from 'razorpay';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    return res.status(401).json({
      error: 'Razorpay API keys are not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
    });
  }

  try {
    const { amount, currency = 'INR', receipt, plan, name, email } = req.body || {};
    const amountPaise = Math.round(Number(amount));
    if (!Number.isFinite(amountPaise) || amountPaise < 100) {
      return res.status(400).json({ error: 'Amount must be at least 100 paise (₹1.00)' });
    }

    const razorpay = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    });

    const order = await razorpay.orders.create({
      amount: amountPaise,
      currency: String(currency || 'INR'),
      receipt: String(receipt || `rcpt_${Date.now()}`),
      payment_capture: 1,
      notes: {
        plan: String(plan || ''),
        name: String(name || ''),
        email: String(email || ''),
      },
    });

    return res.status(200).json({
      order_id: order.id,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
    });
  } catch (err) {
    const statusCode = err?.statusCode === 401 ? 401 : 500;
    return res.status(statusCode).json({
      error: err?.error?.description || err?.message || 'Failed to create order',
    });
  }
}
