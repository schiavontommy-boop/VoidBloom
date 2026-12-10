// Funzioni condivise dagli endpoint. I file che iniziano con "_" non diventano rotte pubbliche.
const OKID = /^[A-Za-z0-9_-]{10,100}$/;
const SID = /^cs_(test|live)_[A-Za-z0-9]+$/;

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(obj));
}

async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch (e) { return {}; }
}

// Rifiuta le richieste che arrivano da un altro sito (protegge chiavi AI, disdette e pagamenti dall'uso da pagine altrui).
function sameOrigin(req) {
  const o = req.headers && req.headers.origin;
  if (!o) return true; // chiamate dirette (curl, test): niente Origin
  try { return new URL(o).host === req.headers.host; } catch (e) { return false; }
}

function query(req) {
  try { return new URL(req.url, 'http://x').searchParams; } catch (e) { return new URLSearchParams(); }
}

async function stripe(path, opts) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) { const e = new Error('config'); e.config = true; throw e; }
  const o = opts || {};
  const r = await fetch('https://api.stripe.com/v1' + path, {
    method: o.method || (o.form ? 'POST' : 'GET'),
    headers: Object.assign({ authorization: 'Bearer ' + key }, o.form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    body: o.form ? new URLSearchParams(o.form).toString() : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || 'stripe ' + r.status); e.status = r.status; throw e; }
  return j;
}

// Sessioni di pagamento Stripe collegate a questa persona (client_reference_id === uid).
async function sessionsFor(uid, sids, search) {
  const out = new Map();
  for (const id of (sids || []).slice(0, 5)) {
    try {
      const s = await stripe('/checkout/sessions/' + id + '?expand[]=subscription');
      if (s.client_reference_id === uid) out.set(s.id, s);
    } catch (e) { if (e.config) throw e; }
  }
  if (search) {
    let after = null;
    for (let i = 0; i < 5; i++) {
      const l = await stripe('/checkout/sessions?limit=100&expand[]=data.subscription' + (after ? '&starting_after=' + after : ''));
      for (const s of l.data) if (s.client_reference_id === uid) out.set(s.id, s);
      if (!l.has_more || !l.data.length) break;
      after = l.data[l.data.length - 1].id;
    }
  }
  return [...out.values()];
}

// past_due = pagamento rinnovo fallito ma Stripe sta ancora riprovando: l'accesso resta finché l'abbonamento non viene annullato.
// Piano dall'importo: da STUDIO_MIN_MONTHLY_CENTS (default 15 €/mese equivalenti) in su è Studio, altrimenti Fiore.
// Abbonamenti ancora in corso (da annullare con /api/cancel).
function activeSubs(sessions) {
  const ids = new Set();
  for (const s of sessions) {
    const sub = s.subscription && typeof s.subscription === 'object' ? s.subscription : null;
    if (sub && ['active', 'trialing', 'past_due'].includes(sub.status)) ids.add(sub.id);
  }
  return [...ids];
}

function summarize(sessions) {
  const studioMin = Number(process.env.STUDIO_MIN_MONTHLY_CENTS || 1500);
  const rank = { seed: 0, flower: 1, studio: 2 };
  let best = { plan: 'seed', period: null }, customer = null;
  const sids = [];
  for (const s of sessions) {
    const sub = s.subscription && typeof s.subscription === 'object' ? s.subscription : null;
    if (!sub || !['active', 'trialing', 'past_due'].includes(sub.status)) continue;
    const item = sub.items && sub.items.data && sub.items.data[0];
    const price = item && item.price;
    if (!price || !price.recurring) continue;
    const interval = price.recurring.interval;
    const amount = price.unit_amount || 0;
    const monthly = interval === 'year' ? amount / 12 : amount;
    const plan = monthly >= studioMin ? 'studio' : 'flower';
    sids.push(s.id);
    if (!customer) customer = typeof s.customer === 'string' ? s.customer : (s.customer && s.customer.id) || null;
    if (rank[plan] > rank[best.plan]) { best = { plan, period: interval === 'year' ? 'year' : 'month' }; customer = typeof s.customer === 'string' ? s.customer : (s.customer && s.customer.id) || customer; }
  }
  return { plan: best.plan, period: best.period, sids: sids.slice(0, 5), customer };
}

// ---- Supabase (REST, senza SDK) ----
// Tabella consigliata "users":
// id (uuid, PK, default gen_random_uuid()), email (text, unique), name (text),
// uid (text), source (text), opted_in_feedback (bool default true),
// last_feedback_sent_at (timestamptz), created_at (timestamptz default now())
function supabaseConfigured() {
  return !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function supabase(path, opts) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const e = new Error('supabase_config');
    e.config = true;
    throw e;
  }
  const o = opts || {};
  const headers = Object.assign(
    {
      apikey: key,
      authorization: 'Bearer ' + key,
      'content-type': 'application/json',
      prefer: o.prefer || 'return=representation',
    },
    o.headers || {}
  );
  const r = await fetch(url.replace(/\/$/, '') + '/rest/v1/' + path.replace(/^\//, ''), {
    method: o.method || 'GET',
    headers,
    body: o.body ? JSON.stringify(o.body) : undefined,
  });
  const text = await r.text().catch(() => '');
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch (e) { j = { raw: text }; }
  if (!r.ok) {
    const e = new Error((j && (j.message || j.error)) || ('supabase ' + r.status));
    e.status = r.status;
    e.detail = j;
    throw e;
  }
  return j;
}

// Upsert di un utente (email unica). Non blocca il login se Supabase non è configurato.
async function upsertUser({ email, name, uid, source }) {
  if (!supabaseConfigured()) return null;
  if (!email || typeof email !== 'string') return null;
  const cleanEmail = email.toLowerCase().trim();
  if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) return null;
  try {
    return await supabase('users?on_conflict=email', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=representation',
      body: {
        email: cleanEmail,
        name: name || null,
        uid: uid || null,
        source: source || 'unknown',
        opted_in_feedback: true,
      },
    });
  } catch (e) {
    console.error('upsertUser', e && e.message);
    return null;
  }
}

// ---- Resend (invio email) ----
function resendConfigured() {
  return !!process.env.RESEND_API_KEY;
}

async function sendEmail({ from, to, subject, html, text }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    const e = new Error('resend_config');
    e.config = true;
    throw e;
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + key,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ from, to: Array.isArray(to) ? to : [to], subject, html, text }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error((j && j.message) || ('resend ' + r.status));
    e.status = r.status;
    e.detail = j;
    throw e;
  }
  return j;
}

module.exports = {
  OKID, SID, json, body, query, sameOrigin, stripe, sessionsFor, summarize, activeSubs,
  supabaseConfigured, supabase, upsertUser, resendConfigured, sendEmail,
};
