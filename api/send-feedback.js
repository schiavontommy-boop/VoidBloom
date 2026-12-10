// Endpoint admin: invia email di feedback agli utenti salvati su Supabase.
// Protetto da header x-admin-secret (deve coincidere con ADMIN_SECRET su Vercel).
// Uso esempio:
//   curl -X POST https://TUODOMINIO/api/send-feedback \
//     -H "content-type: application/json" \
//     -H "x-admin-secret: LA_TUA_PASSWORD" \
//     -d '{"limit":20}'
const { json, body, sameOrigin, supabase, supabaseConfigured, resendConfigured, sendEmail } = require('./_lib');

module.exports = async (req, res) => {
  if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });

  const secret = process.env.ADMIN_SECRET;
  if (!secret) return json(res, 500, { error: 'config', detail: 'manca ADMIN_SECRET sul server' });
  if (req.headers['x-admin-secret'] !== secret) {
    return json(res, 401, { error: 'unauthorized', detail: 'segreto admin non valido' });
  }

  if (!supabaseConfigured()) {
    return json(res, 500, { error: 'config', detail: 'manca SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY' });
  }
  if (!resendConfigured()) {
    return json(res, 500, { error: 'config', detail: 'manca RESEND_API_KEY' });
  }

  const b = await body(req);
  const limit = Math.min(Math.max(parseInt(b.limit, 10) || 30, 1), 100);
  const onlyNeverSent = b.only_never_sent !== false; // default true
  const from = process.env.FEEDBACK_FROM || 'VOIDBLOOM <onboarding@resend.dev>'; // cambia dopo aver verificato il dominio
  const subject = b.subject || 'Come sta andando con VOIDBLOOM?';
  const customHtml = typeof b.html === 'string' ? b.html : null;

  try {
    // Prende utenti che hanno accettato feedback
    let path = 'users?select=id,email,name,last_feedback_sent_at&opted_in_feedback=eq.true&order=created_at.asc&limit=' + limit;
    if (onlyNeverSent) path += '&last_feedback_sent_at=is.null';

    const users = await supabase(path);
    if (!Array.isArray(users) || !users.length) {
      return json(res, 200, { ok: true, sent: 0, message: 'nessun utente da contattare' });
    }

    let sent = 0;
    const errors = [];

    for (const user of users) {
      if (!user.email) continue;
      const name = user.name || '';
      const html = customHtml || `
        <p>Ciao ${name ? name : ''},</p>
        <p>sono Tommaso, il fondatore di VOIDBLOOM.</p>
        <p>Vorrei sapere come sta andando la tua esperienza con l'app: cosa ti è piaciuto, cosa manca, e se stai riuscendo a usarla per il tuo business.</p>
        <p>Puoi rispondermi pure a questa email: leggo tutto personalmente.</p>
        <p>Grazie,<br>Tommaso</p>
      `;

      try {
        await sendEmail({
          from,
          to: user.email,
          subject,
          html,
        });

        // Segna che abbiamo inviato
        await supabase('users?id=eq.' + encodeURIComponent(user.id), {
          method: 'PATCH',
          body: { last_feedback_sent_at: new Date().toISOString() },
        });
        sent++;
      } catch (e) {
        errors.push({ email: user.email, error: (e && e.message) || 'errore' });
      }
    }

    return json(res, 200, {
      ok: true,
      sent,
      total: users.length,
      errors: errors.length ? errors.slice(0, 10) : undefined,
    });
  } catch (e) {
    console.error('send-feedback', e && e.message);
    return json(res, 500, {
      error: 'send',
      detail: (e && e.message) || 'errore durante l\'invio',
    });
  }
};
