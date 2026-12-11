// Apre il portale clienti Stripe (gestione/disdetta abbonamento).
const { OKID, SID, json, body, stripe, sessionsFor, summarize, sameOrigin } = require('./_lib');

module.exports = async (req, res) => {
  if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  const b = await body(req);
  const uid = String(b.uid || '');
  if (!OKID.test(uid)) return json(res, 400, { error: 'uid' });
  const sids = String(b.sid || '').split(',').map(x => x.trim()).filter(x => SID.test(x));
  try {
    const sum = summarize(await sessionsFor(uid, sids, true));
    if (!sum.customer) return json(res, 404, { error: 'nocustomer' });
    const site = (process.env.SITE_URL || ('https://' + req.headers.host)).replace(/\/$/, '');
    const p = await stripe('/billing_portal/sessions', { form: { customer: sum.customer, return_url: site + '/' } });
    return json(res, 200, { url: p.url });
  } catch (e) {
    if (e.config) return json(res, 500, { error: 'config' });
    return json(res, 502, { error: 'upstream' });
  }
};
