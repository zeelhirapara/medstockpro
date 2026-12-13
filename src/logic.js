// Pure business logic: stock and billing. No DOM, no storage.

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function createStore(initial = { medicines: [], bills: [], nextBillNo: 1 }) {
  const state = {
    medicines: initial.medicines.map((m) => ({ ...m })),
    bills: initial.bills.map((b) => ({ ...b, items: b.items.map((i) => ({ ...i })) })),
    nextBillNo: initial.nextBillNo || 1,
  };

  function validateMedicine(m) {
    if (!m.name || !String(m.name).trim()) throw new Error('Name is required');
    if (!(Number(m.price) >= 0)) throw new Error('Price must be 0 or more');
    if (!Number.isInteger(Number(m.qty)) || Number(m.qty) < 0) throw new Error('Quantity must be a whole number, 0 or more');
    if (m.gst != null && !(Number(m.gst) >= 0 && Number(m.gst) <= 28)) throw new Error('GST must be between 0 and 28');
  }

  function addMedicine(m) {
    validateMedicine(m);
    const item = {
      id: state.medicines.length ? Math.max(...state.medicines.map((x) => x.id)) + 1 : 1,
      name: String(m.name).trim(),
      batch: String(m.batch || '').trim(),
      hsn: String(m.hsn || '').trim(),
      expiry: m.expiry || '',
      price: round2(m.price),
      qty: Number(m.qty),
      gst: Number(m.gst || 0),
    };
    state.medicines.push(item);
    return item;
  }

  function updateMedicine(id, changes) {
    const m = state.medicines.find((x) => x.id === id);
    if (!m) throw new Error('Medicine not found');
    const next = { ...m, ...changes };
    validateMedicine(next);
    Object.assign(m, { ...next, hsn: String(next.hsn || '').trim(), price: round2(next.price), qty: Number(next.qty), gst: Number(next.gst || 0) });
    return m;
  }

  function removeMedicine(id) {
    state.medicines = state.medicines.filter((x) => x.id !== id);
  }

  function removeBill(no) {
    state.bills = state.bills.filter((b) => b.no !== no);
  }

  function search(q) {
    const s = String(q || '').trim().toLowerCase();
    if (!s) return [...state.medicines];
    return state.medicines.filter(
      (m) =>
        m.name.toLowerCase().includes(s) ||
        m.batch.toLowerCase().includes(s) ||
        String(m.hsn || '').toLowerCase().includes(s)
    );
  }

  function lowStock(threshold = 10) {
    return state.medicines.filter((m) => m.qty <= threshold);
  }

  function expiringBy(dateStr) {
    return state.medicines.filter((m) => m.expiry && m.expiry <= dateStr);
  }

  // cart: [{ id, qty }]
  function createBill(cart, { customer = '', date = new Date().toISOString().slice(0, 10), taxInclusive = false } = {}) {
    if (!cart.length) throw new Error('Bill has no items');
    const merged = new Map();
    for (const line of cart) {
      const qty = Number(line.qty);
      if (!Number.isInteger(qty) || qty <= 0) throw new Error('Quantity must be at least 1');
      merged.set(line.id, (merged.get(line.id) || 0) + qty);
    }
    // Check stock first so a failed bill changes nothing.
    for (const [id, qty] of merged) {
      const m = state.medicines.find((x) => x.id === id);
      if (!m) throw new Error('Medicine not found');
      if (m.qty < qty) throw new Error(`Only ${m.qty} left of ${m.name}`);
    }
    const items = [];
    let subtotal = 0;
    let tax = 0;
    for (const [id, qty] of merged) {
      const m = state.medicines.find((x) => x.id === id);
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
      m.qty -= qty;
    }
    const bill = {
      no: state.nextBillNo++,
      date,
      customer: String(customer || '').trim(),
      items,
      subtotal: round2(subtotal),
      tax: round2(tax),
      total: round2(subtotal + tax),
    };
    state.bills.push(bill);
    return bill;
  }

  function todaySales(date = new Date().toISOString().slice(0, 10)) {
    return round2(state.bills.filter((b) => b.date === date).reduce((s, b) => s + b.total, 0));
  }

  // One entry per day for the last `days` days, oldest first.
  function salesByDay(days = 7, endDate = new Date().toISOString().slice(0, 10)) {
    const totals = {};
    for (const b of state.bills) totals[b.date] = (totals[b.date] || 0) + b.total;
    const end = new Date(endDate + 'T00:00:00Z');
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(end.getTime() - i * 864e5).toISOString().slice(0, 10);
      out.push({ date: d, total: round2(totals[d] || 0) });
    }
    return out;
  }

  // Best-selling medicines across all bills, by revenue.
  function topItems(limit = 5) {
    const agg = new Map();
    for (const b of state.bills) {
      for (const i of b.items) {
        const cur = agg.get(i.name) || { name: i.name, qty: 0, total: 0 };
        cur.qty += i.qty;
        cur.total = round2(cur.total + i.total);
        agg.set(i.name, cur);
      }
    }
    return [...agg.values()].sort((a, b) => b.total - a.total).slice(0, limit);
  }

  function inventoryValue() {
    return round2(state.medicines.reduce((s, m) => s + m.price * m.qty, 0));
  }

  function gstSummary() {
    const slabs = new Map();
    for (const b of state.bills) {
      for (const i of b.items) {
        const rate = Number(i.gst || 0);
        const cur = slabs.get(rate) || { rate, taxable: 0, totalTax: 0, totalSales: 0 };
        cur.taxable = round2(cur.taxable + Number(i.amount || 0));
        cur.totalTax = round2(cur.totalTax + Number(i.gstAmt || 0));
        cur.totalSales = round2(cur.totalSales + Number(i.total || 0));
        slabs.set(rate, cur);
      }
    }
    return [...slabs.values()]
      .sort((a, b) => a.rate - b.rate)
      .map((s) => {
        const cgst = round2(s.totalTax / 2);
        return {
          ...s,
          cgst,
          sgst: round2(s.totalTax - cgst),
        };
      });
  }

  function snapshot() {
    return JSON.parse(JSON.stringify(state));
  }

  return { state, addMedicine, updateMedicine, removeMedicine, removeBill, search, lowStock, expiringBy, createBill, todaySales, salesByDay, topItems, inventoryValue, gstSummary, snapshot };
}

export { createStore, round2 };