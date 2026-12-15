const { json, body, sameOrigin, supabase, supabaseConfigured, resendConfigured, sendEmail } = require('./_lib');
module.exports = async (req, res) => {
  if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  if (!process.env.ADMIN_SECRET || req.headers['x-admin-secret'] !== process.env.ADMIN_SECRET) return json(res, 401, { error: 'unauthorized' });
  if (!supabaseConfigured() || !resendConfigured()) return json(res, 500, { error: 'config' });
  const b = await body(req);
  const limit = Math.min(Math.max(parseInt(b.limit, 10) || 30, 1), 100);
  let path = 'utenti?select=id,email,nome,last_feedback_sent_at&opted_in_feedback=eq.true&limit=' + limit;
  if (b.only_never_sent !== false) path += '&last_feedback_sent_at=is.null';
  const users = await supabase(path);
  let sent = 0;
  for (const user of users || []) {
    if (!user.email) continue;
    try {
      await sendEmail({ from: process.env.FEEDBACK_FROM || 'VOIDBLOOM <onboarding@resend.dev>', to: user.email, subject: b.subject || 'Come sta andando con VOIDBLOOM?', html: b.html || ('<p>Ciao '+(user.nome||'')+',</p><p>sono Tommaso di VOIDBLOOM.</p>') });
      await supabase('utenti?id=eq.'+encodeURIComponent(user.id), { method:'PATCH', body:{ last_feedback_sent_at: new Date().toISOString() } });
      sent++;
    } catch (e) {}
  }
  return json(res, 200, { ok: true, sent });
};
