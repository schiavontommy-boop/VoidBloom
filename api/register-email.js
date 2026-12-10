// Salva l'email di chi si registra con email+password (client-side).
// Chiamato dal frontend dopo una registrazione riuscita.
// Non verifica la password (resta solo sul dispositivo dell'utente).
const { json, body, sameOrigin, upsertUser, supabaseConfigured } = require('./_lib');

module.exports = async (req, res) => {
  if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });

  if (!supabaseConfigured()) {
    // Supabase non configurato: non è un errore bloccante per l'utente
    return json(res, 200, { ok: true, stored: false, reason: 'supabase_non_configurato' });
  }

  const b = await body(req);
  const email = String(b.email || '').toLowerCase().trim();
  const name = String(b.name || '').trim().slice(0, 80) || null;

  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return json(res, 400, { error: 'email', detail: 'email non valida' });
  }

  try {
    const data = await upsertUser({ email, name, source: 'email' });
    return json(res, 200, { ok: true, stored: !!data });
  } catch (e) {
    console.error('register-email', e && e.message);
    return json(res, 500, { error: 'store', detail: 'impossibile salvare l\'email' });
  }
};
