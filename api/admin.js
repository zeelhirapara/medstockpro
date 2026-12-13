import { getBrandConfig, getSql, hashPassword, hasDatabase, isValidEmail, normalizeEmail } from './_db.js';

async function verifyAdminPass(sql, candidatePassword) {
  const rows = await sql`SELECT value FROM admin_config WHERE key = 'admin_pass_hash' LIMIT 1`;
  const candidateHash = hashPassword(String(candidatePassword || ''), 'medstore-admin');
  const storedHash = rows[0]?.value?.hash;
  if (!storedHash) {
    const defaultHash = hashPassword('admin123', 'medstore-admin');
    return candidateHash === defaultHash;
  }
  return candidateHash === storedHash;
}

async function listAllClients(sql) {
  const rows = await sql`
    SELECT
      a.email,
      a.provider,
      a.created_at,
      s.plan,
      s.payment_id,
      s.order_id,
      s.customer_name,
      s.activated_at,
      s.custom_med_limit,
      t.started_at AS trial_started_at
    FROM accounts a
    LEFT JOIN subscriptions s ON s.email = a.email
    LEFT JOIN trials t ON t.email = a.email
    ORDER BY a.email ASC
  `;

  return rows.map((r) => ({
    email: r.email,
    provider: r.provider || 'password',
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
    plan: r.plan ? r.plan : r.trial_started_at ? '7-Day Trial' : 'Free / None',
    subscription: r.plan
      ? {
          plan: r.plan,
          paymentId: r.payment_id,
          orderId: r.order_id,
          customerName: r.customer_name,
          customerEmail: r.email,
          activatedAt: r.activated_at ? new Date(r.activated_at).toISOString() : '',
        }
      : null,
    customMaxMedicines:
      r.custom_med_limit === null || r.custom_med_limit === undefined ? undefined : Number(r.custom_med_limit),
  }));
}

export default async function handler(req, res) {
  if (!hasDatabase()) {
    return res.status(503).json({ error: 'Database is not configured (missing DATABASE_URL).' });
  }

  try {
    const sql = getSql();

    if (req.method === 'GET') {
      const pricingRows = await sql`SELECT value FROM admin_config WHERE key = 'pricing_config' LIMIT 1`;
      const brandConfig = await getBrandConfig(sql);
      return res.status(200).json({
        pricingConfig: pricingRows[0]?.value || null,
        brandConfig,
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const { action, adminPassword } = req.body || {};
    const ok = await verifyAdminPass(sql, adminPassword);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid admin password.' });
    }

    if (action === 'verify') {
      const clients = await listAllClients(sql);
      return res.status(200).json({ ok: true, clients });
    }

    if (action === 'list_clients') {
      const clients = await listAllClients(sql);
      return res.status(200).json({ clients });
    }

    if (action === 'assign_plan') {
      const email = normalizeEmail(req.body?.email);
      const plan = String(req.body?.plan || '');
      const customerName = String(req.body?.customerName || '');
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid email is required.' });

      if (plan === 'None' || plan === 'Revoke') {
        await sql`DELETE FROM subscriptions WHERE email = ${email}`;
      } else {
        await sql`
          INSERT INTO accounts (email, provider, name)
          VALUES (${email}, 'password', ${customerName})
          ON CONFLICT (email) DO NOTHING
        `;
        await sql`
          INSERT INTO subscriptions (email, plan, payment_id, order_id, customer_name, activated_at)
          VALUES (${email}, ${plan}, ${`admin_assigned_${Date.now()}`}, 'admin_manual', ${customerName}, NOW())
          ON CONFLICT (email) DO UPDATE SET
            plan = EXCLUDED.plan,
            activated_at = NOW(),
            customer_name = CASE WHEN EXCLUDED.customer_name <> '' THEN EXCLUDED.customer_name ELSE subscriptions.customer_name END
        `;
      }
      const clients = await listAllClients(sql);
      return res.status(200).json({ ok: true, clients });
    }

    if (action === 'set_client_limit') {
      const email = normalizeEmail(req.body?.email);
      const limit = req.body?.limit;
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid email is required.' });

      const nextLimit =
        limit === '' || limit === null || limit === undefined || limit === 'default'
          ? null
          : Math.max(0, Math.round(Number(limit)));

      await sql`
        UPDATE subscriptions
        SET custom_med_limit = ${nextLimit}
        WHERE email = ${email}
      `;
      const clients = await listAllClients(sql);
      return res.status(200).json({ ok: true, clients });
    }

    if (action === 'delete_client') {
      const email = normalizeEmail(req.body?.email);
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid email is required.' });
      await sql`DELETE FROM accounts WHERE email = ${email}`;
      await sql`DELETE FROM admin_config WHERE key = ${`pwd_reset:${email}`}`;
      const clients = await listAllClients(sql);
      return res.status(200).json({ ok: true, clients });
    }

    if (action === 'storage_stats') {
      const sizeRows = await sql`SELECT pg_size_pretty(pg_database_size(current_database())) AS db_size`;
      return res.status(200).json({ ok: true, dbSize: sizeRows[0]?.db_size || '—' });
    }

    if (action === 'cleanup_storage') {
      const nowMs = Date.now();
      await sql`
        DELETE FROM admin_config
        WHERE key LIKE 'pwd_reset:%'
          AND COALESCE((value->>'expiresAt')::bigint, 0) < ${nowMs}
      `;
      const tables = ['medicines', 'bills', 'locations', 'store_settings', 'subscriptions', 'trials', 'accounts', 'admin_config'];
      for (const tbl of tables) {
        try {
          await sql([`VACUUM FULL ${tbl}`]);
        } catch {
          // Ignore if vacuum full cannot run in current context
        }
      }
      const sizeRows = await sql`SELECT pg_size_pretty(pg_database_size(current_database())) AS db_size`;
      return res.status(200).json({ ok: true, dbSize: sizeRows[0]?.db_size || '—' });
    }

    if (action === 'save_pricing') {
      const pricingConfig = req.body?.pricingConfig || {};
      await sql`
        INSERT INTO admin_config (key, value, updated_at)
        VALUES ('pricing_config', ${JSON.stringify(pricingConfig)}::jsonb, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      `;
      return res.status(200).json({ ok: true, pricingConfig });
    }

    if (action === 'save_brand') {
      const brandConfig = req.body?.brandConfig || {};
      await sql`
        INSERT INTO admin_config (key, value, updated_at)
        VALUES ('brand_config', ${JSON.stringify(brandConfig)}::jsonb, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      `;
      return res.status(200).json({ ok: true, brandConfig });
    }

    if (action === 'update_admin_password') {
      const newPassword = String(req.body?.newPassword || '');
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'Admin password must be at least 6 characters.' });
      }
      const nextHash = hashPassword(newPassword, 'medstore-admin');
      await sql`
        INSERT INTO admin_config (key, value, updated_at)
        VALUES ('admin_pass_hash', ${JSON.stringify({ hash: nextHash })}::jsonb, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      `;
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'Unknown admin action.' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Admin request failed' });
  }
}
