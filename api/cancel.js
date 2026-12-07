// Disdetta immediata dell'abbonamento della persona: poi il piano torna al gratuito.
// Si annullano solo gli abbonamenti collegati a questo uid (client_reference_id), mai quelli di altri.
const { OKID, SID, json, body, stripe, sessionsFor, activeSubs, sameOrigin } = require('./_lib');

module.exports = async (req, res) => {
  if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  const b = await body(req);
  const uid = String(b.uid || '');
  if (!OKID.test(uid)) return json(res, 400, { error: 'uid', detail: 'identificativo non valido' });
  const sids = String(b.sid || '').split(',').map(x => x.trim()).filter(x => SID.test(x));
  try {
    const subs = activeSubs(await sessionsFor(uid, sids, true));
    let done = 0;
    for (const id of subs) { await stripe('/subscriptions/' + id, { method: 'DELETE' }); done++; }
    return json(res, 200, { ok: true, canceled: done });
  } catch (e) {
    if (e.config) return json(res, 500, { error: 'config', detail: 'manca STRIPE_SECRET_KEY sul server' });
    return json(res, 502, { error: 'upstream', detail: String(e.message || 'errore Stripe').slice(0, 160) });
  }
};
