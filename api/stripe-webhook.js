// Webhook Stripe: salva/aggiorna la tabella public.abbonamenti su Supabase.
// Eventi: checkout.session.completed (crea la riga), customer.subscription.updated/deleted (aggiorna lo stato).
// Variabili Vercel: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (whsec_...), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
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

// Crea o aggiorna la riga. Alla creazione serve l'uid (client_reference_id); dopo, la riga esiste già.
async function salvaAbbonamento(sub, uid) {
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
  const utenteId = await utenteIdDaUid(uid);
  if (utenteId) riga.utente_id = utenteId;
  if (!riga.utente_id) {
    // senza utente non si può creare la riga: si prova a recuperarla se esiste già
    const esistente = await supabase('abbonamenti?stripe_subscription_id=eq.' + encodeURIComponent(sub.id) + '&select=id&limit=1');
    if (!(Array.isArray(esistente) && esistente[0])) { console.error('webhook: utente non trovato per uid', uid); return; }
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
      await salvaAbbonamento(sub, s.client_reference_id);
    } else if (['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(evento.type)) {
      const sub = evento.data.object;
      // Se la riga esiste già la aggiorna (uid non necessario); altrimenti arriverà checkout.session.completed.
      await salvaAbbonamento(sub, sub.metadata && sub.metadata.uid);
    }
    return json(res, 200, { ok: true });
  } catch (e) {
    console.error('stripe-webhook', e && e.message, e && e.detail);
    return json(res, 500, { error: 'store' });
  }
}

handler.config = { api: { bodyParser: false } };
module.exports = handler;
