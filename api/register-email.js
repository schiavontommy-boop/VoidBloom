const crypto = require('crypto');
const { json, body, sameOrigin, upsertUser, supabaseConfigured } = require('./_lib');

module.exports = async (req, res) => {
  if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  if (!supabaseConfigured()) return json(res, 200, { ok: true, stored: false, reason: 'supabase_non_configurato' });
  const b = await body(req);
  const email = String(b.email || '').toLowerCase().trim();
  let name = String(b.name || '').trim().slice(0, 80);
  if (!/^\S+@\S+\.\S+$/.test(email)) return json(res, 400, { error: 'email', detail: 'email non valida' });
  // nome obbligatorio in tabella: fallback se manca
  if (!name) name = email.split('@')[0] || 'Utente';
  // uid deterministico (stesso schema di Google: prefisso + HMAC), così la stessa email
  // ottiene sempre lo stesso identificativo e la colonna NOT NULL è sempre valorizzata
  const salt = process.env.UID_SALT || process.env.STRIPE_SECRET_KEY || 'voidbloom-email-uid';
  const uid = 'e' + crypto.createHmac('sha256', salt).update(email).digest('hex').slice(0, 40);
  try {
    const data = await upsertUser({ email, name, uid, source: 'email' });
    return json(res, 200, { ok: true, stored: !!data, uid });
  } catch (e) {
    return json(res, 500, { error: 'store', detail: (e && e.message) || 'impossibile salvare' });
  }
};
