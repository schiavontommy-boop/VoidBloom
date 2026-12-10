// Verifica il token di Google Sign-In e restituisce un identificativo stabile e non indovinabile.
// Risponde sempre con {error, detail}: "detail" dice in chiara parola cosa manca o non torna (non contiene segreti).
const crypto = require('crypto');
const { json, body, sameOrigin, upsertUser } = require('./_lib');

module.exports = async (req, res) => {
  if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  const cid = process.env.GOOGLE_CLIENT_ID;
  // UID_SALT è consigliata; se manca si usa la chiave Stripe come segreto di ripiego.
  const salt = process.env.UID_SALT || process.env.STRIPE_SECRET_KEY;
  if (!cid) return json(res, 500, { error: 'config', detail: 'manca GOOGLE_CLIENT_ID sul server' });
  if (!salt) return json(res, 500, { error: 'config', detail: 'manca UID_SALT sul server' });
  const b = await body(req);
  const cred = b.credential;
  if (typeof cred !== 'string' || cred.length < 100 || cred.length > 6000) return json(res, 400, { error: 'credential', detail: 'token non ricevuto' });
  try {
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred));
    const t = await r.json().catch(() => ({}));
    const fail = d => json(res, 401, { error: 'invalid', detail: d });
    if (!r.ok) return fail('token rifiutato da Google');
    if (t.aud !== cid) return fail('GOOGLE_CLIENT_ID sul server diverso da quello del sito');
    if (t.iss !== 'https://accounts.google.com' && t.iss !== 'accounts.google.com') return fail('emittente non valido');
    if (!(Number(t.exp) * 1000 > Date.now())) return fail('token scaduto: riprova');
    if (!t.sub) return fail('token senza utente');
    if (!(t.email_verified === true || t.email_verified === 'true')) return fail('email Google non verificata');
    const uid = 'g' + crypto.createHmac('sha256', salt).update(String(t.sub)).digest('hex').slice(0, 40);
    const name = t.given_name || t.name || '';
    // Salva email (e nome) su Supabase se configurato. Non blocca il login se fallisce.
    if (t.email) {
      upsertUser({ email: t.email, name, uid, source: 'google' }).catch(() => {});
    }
    return json(res, 200, { uid, name });
  } catch (e) {
    return json(res, 502, { error: 'upstream', detail: 'impossibile contattare Google dal server' });
  }
};
