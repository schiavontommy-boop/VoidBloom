// Piano attivo di una persona, letto da Stripe (fonte di verità).
const { OKID, SID, json, query, sessionsFor, summarize } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return json(res, 405, { error: 'method' });
  const q = query(req);
  const uid = q.get('uid') || '';
  if (!OKID.test(uid)) return json(res, 200, { plan: 'seed', period: null, sids: [] });
  const sids = (q.get('sid') || '').split(',').map(x => x.trim()).filter(x => SID.test(x));
  const search = q.get('search') === '1';
  if (!sids.length && !search) return json(res, 200, { plan: 'seed', period: null, sids: [] });
  try {
    const sessions = await sessionsFor(uid, sids, search);
    const sum = summarize(sessions);
    const out = { plan: sum.plan, period: sum.period, sids: sum.sids };
    if (q.get('diag') === '1') out.diag = { sessioni: sessions.length, modalita: (process.env.STRIPE_SECRET_KEY || '').startsWith('sk_live') ? 'live' : 'test' };
    return json(res, 200, out);
  } catch (e) {
    if (e.config) return json(res, 500, { error: 'config' });
    return json(res, 502, { error: 'upstream' });
  }
};
