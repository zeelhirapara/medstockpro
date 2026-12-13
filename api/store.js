import { getPool, getSql, hasDatabase, isValidEmail, normalizeEmail } from './_db.js';

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

async function ensureMainLocation(sql, email) {
  await sql`
    INSERT INTO accounts (email, provider)
    VALUES (${email}, 'password')
    ON CONFLICT (email) DO NOTHING
  `;
  await sql`
    INSERT INTO locations (id, owner_email, name, next_bill_no)
    VALUES ('main', ${email}, 'Main Store', 1)
    ON CONFLICT (owner_email, id) DO NOTHING
  `;
}

export default async function handler(req, res) {
  if (!hasDatabase()) {
    return res.status(503).json({ error: 'Database is not configured (missing DATABASE_URL).' });
  }

  try {
    const sql = getSql();

    if (req.method === 'GET') {
      const email = normalizeEmail(req.query?.email);
      const locationId = String(req.query?.locationId || 'main').trim() || 'main';
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid email is required.' });

      await ensureMainLocation(sql, email);

      const [locations, settingsRows, medicines, bills] = await Promise.all([
        sql`SELECT id, name, next_bill_no FROM locations WHERE owner_email = ${email} ORDER BY created_at ASC`,
        sql`SELECT * FROM store_settings WHERE owner_email = ${email} LIMIT 1`,
        sql`SELECT id::int AS id, name, batch, hsn, expiry, price::float8 AS price, qty, gst::float8 AS gst FROM medicines WHERE owner_email = ${email} AND location_id = ${locationId} ORDER BY id ASC`,
        sql`SELECT bill_no AS no, bill_date AS date, customer, items, subtotal::float8 AS subtotal, tax::float8 AS tax, total::float8 AS total FROM bills WHERE owner_email = ${email} AND location_id = ${locationId} ORDER BY bill_no ASC`,
      ]);

      const activeLoc = locations.find((l) => l.id === locationId) || locations[0];
      const s = settingsRows[0];
      const settings = s
        ? {
            storeName: s.store_name || '',
            gstNumber: s.gst_number || '',
            upiId: s.upi_id || '',
            lowStockThreshold: s.low_stock_threshold ?? 10,
            customLogo: s.custom_logo || '',
            autoPrint: s.auto_print !== false,
            taxInclusive: Boolean(s.tax_inclusive),
            webhookUrl: s.webhook_url || '',
          }
        : null;

      return res.status(200).json({
        locations: locations.map((l) => ({ id: l.id, name: l.name })),
        nextBillNo: activeLoc?.next_bill_no || 1,
        settings,
        medicines,
        bills,
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const { action } = req.body || {};
    const email = normalizeEmail(req.body?.email);
    const locationId = String(req.body?.locationId || 'main').trim() || 'main';
    if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid email is required.' });

    await ensureMainLocation(sql, email);

    if (action === 'save_settings') {
      const s = req.body?.settings || {};
      await sql`
        INSERT INTO store_settings (
          owner_email, store_name, gst_number, upi_id, low_stock_threshold,
          custom_logo, auto_print, tax_inclusive, webhook_url, updated_at
        ) VALUES (
          ${email},
          ${String(s.storeName || '')},
          ${String(s.gstNumber || '')},
          ${String(s.upiId || '')},
          ${Number(s.lowStockThreshold) > 0 ? Number(s.lowStockThreshold) : 10},
          ${String(s.customLogo || '')},
          ${s.autoPrint !== false},
          ${Boolean(s.taxInclusive)},
          ${String(s.webhookUrl || '')},
          NOW()
        )
        ON CONFLICT (owner_email) DO UPDATE SET
          store_name = EXCLUDED.store_name,
          gst_number = EXCLUDED.gst_number,
          upi_id = EXCLUDED.upi_id,
          low_stock_threshold = EXCLUDED.low_stock_threshold,
          custom_logo = EXCLUDED.custom_logo,
          auto_print = EXCLUDED.auto_print,
          tax_inclusive = EXCLUDED.tax_inclusive,
          webhook_url = EXCLUDED.webhook_url,
          updated_at = NOW()
      `;
      return res.status(200).json({ ok: true });
    }

    if (action === 'add_location') {
      const id = String(req.body?.id || '').trim();
      const name = String(req.body?.name || '').trim();
      if (!id || !name) return res.status(400).json({ error: 'Location id and name are required.' });
      await sql`
        INSERT INTO locations (id, owner_email, name, next_bill_no)
        VALUES (${id}, ${email}, ${name}, 1)
        ON CONFLICT (owner_email, id) DO UPDATE SET name = EXCLUDED.name
      `;
      return res.status(200).json({ ok: true });
    }

    if (action === 'remove_location') {
      const id = String(req.body?.id || '').trim();
      if (!id || id === 'main') return res.status(400).json({ error: 'Cannot remove main location.' });
      await sql`DELETE FROM locations WHERE owner_email = ${email} AND id = ${id}`;
      return res.status(200).json({ ok: true });
    }

    if (action === 'add_medicine') {
      const m = req.body?.medicine || {};
      const rows = await sql`
        INSERT INTO medicines (owner_email, location_id, name, batch, hsn, expiry, price, qty, gst)
        VALUES (
          ${email},
          ${locationId},
          ${String(m.name || '').trim()},
          ${String(m.batch || '').trim()},
          ${String(m.hsn || '').trim()},
          ${String(m.expiry || '')},
          ${round2(m.price)},
          ${Number(m.qty)},
          ${Number(m.gst || 0)}
        )
        RETURNING id::int AS id, name, batch, hsn, expiry, price::float8 AS price, qty, gst::float8 AS gst
      `;
      return res.status(200).json({ medicine: rows[0] });
    }

    if (action === 'update_medicine') {
      const id = Number(req.body?.id);
      const c = req.body?.changes || {};
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'Valid medicine id required.' });

      const existing = await sql`SELECT * FROM medicines WHERE id = ${id} AND owner_email = ${email} LIMIT 1`;
      if (!existing.length) return res.status(404).json({ error: 'Medicine not found.' });
      const cur = existing[0];

      const rows = await sql`
        UPDATE medicines SET
          name = ${c.name !== undefined ? String(c.name).trim() : cur.name},
          batch = ${c.batch !== undefined ? String(c.batch).trim() : cur.batch},
          hsn = ${c.hsn !== undefined ? String(c.hsn).trim() : cur.hsn},
          expiry = ${c.expiry !== undefined ? String(c.expiry) : cur.expiry},
          price = ${c.price !== undefined ? round2(c.price) : cur.price},
          qty = ${c.qty !== undefined ? Number(c.qty) : cur.qty},
          gst = ${c.gst !== undefined ? Number(c.gst || 0) : cur.gst},
          updated_at = NOW()
        WHERE id = ${id} AND owner_email = ${email}
        RETURNING id::int AS id, name, batch, hsn, expiry, price::float8 AS price, qty, gst::float8 AS gst
      `;
      return res.status(200).json({ medicine: rows[0] });
    }

    if (action === 'remove_medicine') {
      const id = Number(req.body?.id);
      await sql`DELETE FROM medicines WHERE id = ${id} AND owner_email = ${email}`;
      return res.status(200).json({ ok: true });
    }

    if (action === 'create_bill') {
      const { cart = [], customer = '', date = new Date().toISOString().slice(0, 10), taxInclusive = false } = req.body || {};
      if (!Array.isArray(cart) || !cart.length) {
        return res.status(400).json({ error: 'Bill has no items' });
      }

      const merged = new Map();
      for (const line of cart) {
        const qty = Number(line.qty);
        if (!Number.isInteger(qty) || qty <= 0) {
          return res.status(400).json({ error: 'Quantity must be at least 1' });
        }
        merged.set(Number(line.id), (merged.get(Number(line.id)) || 0) + qty);
      }

      const pool = getPool();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const locRes = await client.query(
          'SELECT next_bill_no FROM locations WHERE owner_email = $1 AND id = $2 FOR UPDATE',
          [email, locationId]
        );
        const currentNext = locRes.rows[0]?.next_bill_no || 1;
        const requestedNo = Number(req.body?.billNo);
        const billNo = Number.isInteger(requestedNo) && requestedNo > 0 ? requestedNo : currentNext;

        const ids = [...merged.keys()];
        const medsRes = await client.query(
          'SELECT id, name, hsn, price::float8 AS price, qty, gst::float8 AS gst FROM medicines WHERE owner_email = $1 AND location_id = $2 AND id = ANY($3::bigint[]) FOR UPDATE',
          [email, locationId, ids]
        );
        const medMap = new Map(medsRes.rows.map((m) => [Number(m.id), m]));

        const items = [];
        let subtotal = 0;
        let tax = 0;

        for (const [id, qty] of merged) {
          const m = medMap.get(id);
          if (!m) throw new Error('Medicine not found');
          if (m.qty < qty) throw new Error(`Only ${m.qty} left of ${m.name}`);

          let amount;
          let gstAmt;
          let itemTotal;
          if (taxInclusive) {
            itemTotal = round2(m.price * qty);
            amount = round2(itemTotal / (1 + m.gst / 100));
            gstAmt = round2(itemTotal - amount);
          } else {
            amount = round2(m.price * qty);
            gstAmt = round2((amount * m.gst) / 100);
            itemTotal = round2(amount + gstAmt);
          }

          items.push({ id, name: m.name, hsn: m.hsn || '', price: m.price, qty, gst: m.gst, amount, gstAmt, total: itemTotal });
          subtotal += amount;
          tax += gstAmt;

          await client.query('UPDATE medicines SET qty = qty - $1, updated_at = NOW() WHERE id = $2 AND owner_email = $3', [
            qty,
            id,
            email,
          ]);
        }

        const bill = {
          no: billNo,
          date: String(date),
          customer: String(customer || '').trim(),
          items,
          subtotal: round2(subtotal),
          tax: round2(tax),
          total: round2(subtotal + tax),
        };

        await client.query(
          'INSERT INTO bills (bill_no, owner_email, location_id, bill_date, customer, items, subtotal, tax, total) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)',
          [bill.no, email, locationId, bill.date, bill.customer, JSON.stringify(bill.items), bill.subtotal, bill.tax, bill.total]
        );

        await client.query('UPDATE locations SET next_bill_no = $1 WHERE owner_email = $2 AND id = $3', [
          Math.max(currentNext, billNo + 1),
          email,
          locationId,
        ]);

        await client.query('COMMIT');
        return res.status(200).json({ bill });
      } catch (txErr) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: txErr.message || 'Failed to create bill' });
      } finally {
        client.release();
      }
    }

    if (action === 'remove_bill') {
      const billNo = Number(req.body?.billNo);
      await sql`DELETE FROM bills WHERE owner_email = ${email} AND location_id = ${locationId} AND bill_no = ${billNo}`;
      return res.status(200).json({ ok: true });
    }

    if (action === 'sync_snapshot') {
      const snap = req.body?.snapshot || {};
      const meds = Array.isArray(snap.medicines) ? snap.medicines : [];
      const billsList = Array.isArray(snap.bills) ? snap.bills : [];
      const nextBillNo = Number(snap.nextBillNo || 1);

      const existingMeds = await sql`SELECT COUNT(*)::int AS c FROM medicines WHERE owner_email = ${email} AND location_id = ${locationId}`;
      const existingBills = await sql`SELECT COUNT(*)::int AS c FROM bills WHERE owner_email = ${email} AND location_id = ${locationId}`;

      if ((existingMeds[0]?.c || 0) === 0 && (existingBills[0]?.c || 0) === 0) {
        for (const m of meds) {
          await sql`
            INSERT INTO medicines (owner_email, location_id, name, batch, hsn, expiry, price, qty, gst)
            VALUES (
              ${email},
              ${locationId},
              ${String(m.name || '').trim()},
              ${String(m.batch || '').trim()},
              ${String(m.hsn || '').trim()},
              ${String(m.expiry || '')},
              ${round2(m.price)},
              ${Number(m.qty)},
              ${Number(m.gst || 0)}
            )
          `;
        }
        for (const b of billsList) {
          await sql`
            INSERT INTO bills (bill_no, owner_email, location_id, bill_date, customer, items, subtotal, tax, total)
            VALUES (
              ${Number(b.no)},
              ${email},
              ${locationId},
              ${String(b.date || '')},
              ${String(b.customer || '')},
              ${JSON.stringify(b.items || [])}::jsonb,
              ${round2(b.subtotal)},
              ${round2(b.tax)},
              ${round2(b.total)}
            )
          `;
        }
        await sql`
          UPDATE locations SET next_bill_no = ${nextBillNo}
          WHERE owner_email = ${email} AND id = ${locationId}
        `;
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'Unknown store action.' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Store request failed' });
  }
}
