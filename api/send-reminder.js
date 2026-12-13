import { getBrandConfig, getSql, hasDatabase } from './_db.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const email = String(req.body?.email || '').trim().toLowerCase();
  const type = String(req.body?.type || '');
  const daysLeft = Number(req.body?.daysLeft ?? 0);
  const retentionDaysLeft = Number(req.body?.retentionDaysLeft ?? 60);
  const planName = String(req.body?.planName || '');
  const expired = Boolean(req.body?.expired);

  if (!email) {
    return res.status(400).json({ sent: false, error: 'Email is required' });
  }

  const brand = hasDatabase()
    ? await getBrandConfig(getSql())
    : {
        brandName: process.env.BRAND_NAME || 'MedStore',
        websiteUrl: process.env.WEBSITE_URL || 'https://medical-app-lake-seven.vercel.app',
      };

  const brandName = brand.brandName || 'MedStore';
  const websiteUrl = (brand.websiteUrl || 'https://medical-app-lake-seven.vercel.app').replace(/\/$/, '');
  const paymentUrl = `${websiteUrl}/#payment`;

  const resendKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.REMINDER_FROM_EMAIL || `${brandName} <onboarding@resend.dev>`;

  if (!resendKey) {
    return res.status(200).json({
      sent: false,
      reason: 'RESEND_API_KEY is not configured in environment variables.',
    });
  }

  let subject = '';
  let html = '';

  if (type === 'plan_expired') {
    const label = planName ? `${brandName} ${planName}` : brandName;
    subject = `Action Required: Renew Your ${label} Plan (Data Saved for ${retentionDaysLeft} Days)`;
    html = `<p>Hello,</p><p>Your 30-day <strong>${label}</strong> subscription for <strong>${email}</strong> has ended.</p><p>Your pharmacy inventory, bills, and settings are <strong>safely stored for 2 months (${retentionDaysLeft} day${retentionDaysLeft === 1 ? '' : 's'} remaining)</strong>. Renew your plan using this same email address to restore immediate access without losing any data:</p><p><a href="${paymentUrl}">Renew ${brandName} Subscription</a></p><p>— ${brandName} Team</p>`;
  } else if (expired) {
    subject = `Your ${brandName} 7-Day Free Trial Has Ended — Subscribe to Continue`;
    html = `<p>Hello,</p><p>Your 7-day free trial for <strong>${brandName}</strong> (${email}) has ended. To continue using ${brandName} for billing and stock management, please purchase a subscription plan at <a href="${paymentUrl}">${websiteUrl.replace(/^https?:\/\//, '')}</a> using this same email address.</p><p>— ${brandName} Team</p>`;
  } else {
    subject = `Your ${brandName} 7-Day Trial Ends in ${daysLeft} Day${daysLeft === 1 ? '' : 's'}`;
    html = `<p>Hello,</p><p>Your 7-day free trial for <strong>${brandName}</strong> (${email}) has <strong>${daysLeft} day${daysLeft === 1 ? '' : 's'}</strong> remaining. Upgrade to Starter, Professional, or Enterprise before your trial ends to keep all your data: <a href="${paymentUrl}">Subscribe Now</a>.</p><p>— ${brandName} Team</p>`;
  }

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject,
        html,
      }),
    });

    if (!r.ok) {
      const errText = await r.text();
      return res.status(200).json({ sent: false, error: errText });
    }

    const data = await r.json();
    return res.status(200).json({ sent: true, id: data.id || null });
  } catch (err) {
    return res.status(200).json({ sent: false, error: err.message });
  }
}
