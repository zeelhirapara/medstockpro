import { getSql, hasDatabase } from './_db.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let dbCount = 0;
  let rzpCount = 0;

  try {
    if (hasDatabase()) {
      const sql = getSql();
      const rows = await sql`SELECT COUNT(*)::int AS count FROM subscriptions`;
      dbCount = rows[0]?.count || 0;
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (keyId && keySecret) {
      const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/payments?count=100', {
        headers: { Authorization: `Basic ${auth}` },
      });
      if (rzpRes.ok) {
        const data = await rzpRes.json();
        const items = Array.isArray(data.items) ? data.items : [];
        rzpCount = items.filter((p) => p.status === 'captured').length;
      }
    }

    return res.status(200).json({ count: Math.max(dbCount, rzpCount) });
  } catch {
    return res.status(200).json({ count: Math.max(dbCount, rzpCount) });
  }
}
