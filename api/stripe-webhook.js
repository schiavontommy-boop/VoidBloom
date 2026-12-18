// Webhook Stripe: salva/aggiorna la tabella public.abbonamenti su Supabase.
// Eventi: checkout.session.completed (crea la riga), customer.subscription.updated/deleted (aggiorna lo stato).
// Variabili Vercel: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (whsec_...), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
//
// Robustezza: se client_reference_id non corrisponde a nessun utente (es. pagamento
// senza parametro nell'URL o link di test), cerca l'utente per email
// (customer_details.email della session o email del customer Stripe).
const crypto = require('crypto');
const { json, stripe, supabase, supabaseConfigured } = require('./_lib');

async function rawBody(req) {
  if (typeof req.body === 'string') return Buffer.from(req.body);
  if (Buffer.isBuffer(req.body)) return req.body;
  const c = []; for await (const x of req) c.push(x);
  return Buffer.concat(c);
}

function firmaValida(raw, header, secret) {
  if (!header || !secret) return false;
  const t = (header.split(',').find(p => p.startsWith('t=')) || '').slice(2);
  const v1 = header.split(',').filter(p => p.startsWith('v1=')).map(p => p.slice(3));
  if (!t || !v1.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const attesa = crypto.createHmac('sha256', secret).update(t + '.' + raw.toString('utf8')).digest('hex');
  return v1.some(f => f.length === attesa.length && crypto.timingSafeEqual(Buffer.from(f), Buffer.from(attesa)));
}

// Piano e periodo dal prezzo Stripe, con la stessa soglia di _lib.js (STUDIO_MIN_MONTHLY_CENTS)
function classifica(price) {
  const soglia = Number(process.env.STUDIO_MIN_MONTHLY_CENTS || 1500);
  const interval = price.recurring && price.recurring.interval;
  const amount = price.unit_amount || 0;
  const mensile = interval === 'year' ? amount / 12 : amount;
  return { piano: mensile >= soglia ? 'studio' : 'fiore', periodo: interval === 'year' ? 'annuale' : 'mensile' };
}

const STATI = { active: 'attivo', trialing: 'in_prova', past_due: 'attivo', canceled: 'annullato', unpaid: 'scaduto', incomplete: 'scaduto', incomplete_expired: 'scaduto', paused: 'scaduto' };
const iso = t => (t ? new Date(t * 1000).toISOString() : null);
const idDi = x => (typeof x === 'string' ? x : x && x.id) || null;

async function utenteIdDaUid(uid) {
  if (!uid) return null;
  const r = await supabase('utenti?uid=eq.' + encodeURIComponent(uid) + '&select=id&limit=1');
  return Array.isArray(r) && r[0] ? r[0].id : null;
}

// Fallback: cerca l'utente per email (Stripe la manda quasi sempre nel checkout).
async function utenteIdDaEmail(email) {
  if (!email || typeof email !== 'string') return null;
  const clean = email.toLowerCase().trim();
  if (!/^\S+@\S+\.\S+$/.test(clean)) return null;
  const r = await supabase('utenti?email=eq.' + encodeURIComponent(clean) + '&select=id&limit=1');
  return Array.isArray(r) && r[0] ? r[0].id : null;
}

// Estrae l'email da una checkout session.
function emailDaSession(s) {
  return (s && s.customer_details && s.customer_details.email)
    || (s && s.customer_email)
    || null;
}

async function emailDaCustomer(customerId) {
  if (!customerId) return null;
  try {
    const c = await stripe('/customers/' + encodeURIComponent(customerId));
    return (c && c.email) || null;
  } catch (e) {
    return null;
  }
}

// Crea o aggiorna la riga.
// 1) prova con client_reference_id / metadata.uid
// 2) se non trova l'utente, prova con l'email (più robusto quando il link di pagamento non ha il parametro)
// 3) se la riga esiste già la aggiorna comunque (per gli eventi di update/delete)
async function salvaAbbonamento(sub, uid, emailHint) {
  const item = sub.items && sub.items.data && sub.items.data[0];
  if (!item || !item.price || !item.price.recurring) return;
  const { piano, periodo } = classifica(item.price);
  const riga = {
    piano,
    periodo,
    stato: STATI[sub.status] || 'scaduto',
    stripe_customer_id: idDi(sub.customer),
    stripe_subscription_id: sub.id,
    data_inizio: iso(sub.start_date) || new Date().toISOString(),
    data_fine: iso(sub.canceled_at),
    rinnovo_automatico: !sub.cancel_at_period_end,
    updated_at: new Date().toISOString(),
  };

  let utenteId = await utenteIdDaUid(uid);

  // Secondo tentativo: email dalla session / customer
  if (!utenteId) {
    let email = emailHint || null;
    if (!email) email = await emailDaCustomer(idDi(sub.customer));
    if (email) utenteId = await utenteIdDaEmail(email);
  }

  if (utenteId) riga.utente_id = utenteId;

  if (!riga.utente_id) {
    // senza utente non si può creare la riga: si aggiorna solo se esiste già
    const esistente = await supabase('abbonamenti?stripe_subscription_id=eq.' + encodeURIComponent(sub.id) + '&select=id&limit=1');
    if (!(Array.isArray(esistente) && esistente[0])) {
      console.error('webhook: utente non trovato per client_reference_id:', uid || '(vuoto)', '— prova anche email fallita');
      return;
    }
  }

  await supabase('abbonamenti?on_conflict=stripe_subscription_id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: riga,
  });
}

async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !supabaseConfigured()) return json(res, 500, { error: 'config' });

  const raw = await rawBody(req);
  if (!firmaValida(raw, req.headers['stripe-signature'], secret)) return json(res, 400, { error: 'firma' });

  const evento = JSON.parse(raw.toString('utf8'));
  try {
    if (evento.type === 'checkout.session.completed') {
      const s = evento.data.object;
      if (s.mode !== 'subscription' || !s.subscription) return json(res, 200, { ok: true, ignorato: true });
      const sub = await stripe('/subscriptions/' + idDi(s.subscription));
      // Passa sia l'uid sia l'email della session (fallback robusto)
      await salvaAbbonamento(sub, s.client_reference_id, emailDaSession(s));
    } else if (['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(evento.type)) {
      const sub = evento.data.object;
      // Se la riga esiste già la aggiorna; altrimenti prova con metadata.uid e poi con l'email del customer
      await salvaAbbonamento(sub, sub.metadata && sub.metadata.uid, null);
    }
    return json(res, 200, { ok: true });
  } catch (e) {
    console.error('stripe-webhook', e && e.message, e && e.detail);
    return json(res, 500, { error: 'store', detail: (e && e.message) || 'errore salvataggio' });
  }
}

handler.config = { api: { bodyParser: false } };
module.exports = handler;
