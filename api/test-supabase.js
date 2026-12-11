let lib;
try { lib = require('./_lib'); } catch (e) {
  module.exports = (req, res) => {
    res.statusCode = 200; res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ errore: 'impossibile caricare _lib.js', dettaglio: String(e && e.message || e), consiglio: 'Carica api/_lib.js aggiornato e Redeploy.' }));
  };
  return;
}
const { json, query } = lib;
module.exports = async (req, res) => {
  try {
    const q = query(req);
    const secretEnv = process.env.ADMIN_SECRET || '';
    const provided = String(q.get('secret') || req.headers['x-admin-secret'] || '');
    const isAdmin = !!(secretEnv && provided && provided === secretEnv);
    const out = {
      tabella_usata: 'utenti',
      colonne: 'email, nome, uid, fonte, opted_in_feedback, ultimo_feedback_inviato_alle',
      supabase_url_impostata: !!process.env.SUPABASE_URL,
      supabase_service_role_presente: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
      admin_secret_impostato_su_vercel: !!secretEnv,
      secret_passato_nell_url: !!provided,
      secret_corretto: isAdmin,
      lib_ha_supabase: typeof lib.supabase === 'function',
      tabella: null, utenti_count: null, ultimi_utenti: null, prova_inserimento: null, errore: null, consiglio: null,
    };
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      out.consiglio = 'Mancano SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY. Redeploy dopo averle impostate.';
      return json(res, 200, out);
    }
    if (typeof lib.supabase !== 'function') {
      out.errore = '_lib.js senza supabase'; out.consiglio = 'Carica _lib.js aggiornato dallo zip e Redeploy.';
      return json(res, 200, out);
    }
    try {
      const users = await lib.supabase('utenti?select=id,email,nome,fonte&order=id.desc&limit=10');
      out.tabella = 'ok';
      out.utenti_count = Array.isArray(users) ? users.length : 0;
      if (isAdmin && Array.isArray(users)) out.ultimi_utenti = users;
      else if (Array.isArray(users) && users.length) out.ultimi_utenti = users.map(u => ({ email: u.email ? u.email.slice(0,3)+'…@…' : null, nome: u.nome ? 'presente' : null, fonte: u.fonte }));
      else out.ultimi_utenti = [];
    } catch (e) {
      out.tabella = 'errore'; out.errore = (e && e.message) || String(e); out.dettaglio = e && e.detail; out.calledUrl = e && e.calledUrl;
      const msg = String(out.errore).toLowerCase();
      if (/relation|does not exist|42p01/i.test(msg)) out.consiglio = 'La tabella deve chiamarsi esattamente "utenti".';
      else if (/jwt|401|403|api key/i.test(msg)) out.consiglio = 'Usa service_role key.';
      else out.consiglio = 'Vedi errore. Controlla nome tabella utenti e colonne.';
      return json(res, 200, out);
    }
    if (!secretEnv) { out.prova_inserimento = 'bloccato'; out.consiglio = 'Imposta ADMIN_SECRET su Vercel, Redeploy, poi ?secret=PASSWORD'; return json(res, 200, out); }
    if (!provided) { out.prova_inserimento = 'bloccato'; out.consiglio = 'Aggiungi ?secret=TUA_PASSWORD all\'URL'; return json(res, 200, out); }
    if (!isAdmin) { out.prova_inserimento = 'bloccato'; out.consiglio = 'Password diversa da ADMIN_SECRET (o manca Redeploy).'; return json(res, 200, out); }
    const testEmail = 'test-diagnosi-' + Date.now() + '@voidbloom.local';
    try {
      await lib.supabase('utenti?on_conflict=email', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=representation',
        body: { email: testEmail, nome: 'Test Diagnosi', fonte: 'diagnosi', opted_in_feedback: true },
      });
      out.prova_inserimento = { ok: true, email_test: testEmail };
      try { await lib.supabase('utenti?email=eq.' + encodeURIComponent(testEmail), { method: 'DELETE', prefer: 'return=minimal' }); } catch (e) {}
      out.consiglio = out.utenti_count === 0 ? 'Scrittura OK sulla tabella utenti. Registrati sul sito, poi ricarica.' : 'Tutto OK.';
    } catch (e) {
      out.prova_inserimento = { ok: false, errore: (e && e.message) || String(e), dettaglio: e && e.detail, calledUrl: e && e.calledUrl };
      const msg = String((e && e.message) || '').toLowerCase();
      if (/on conflict|unique|42p10/i.test(msg)) out.consiglio = 'Manca UNIQUE su email. SQL: ALTER TABLE utenti ADD CONSTRAINT utenti_email_unique UNIQUE (email);';
      else if (/column|schema cache|could not find/i.test(msg)) out.consiglio = 'Nomi colonne: email, nome, uid, fonte, opted_in_feedback, ultimo_feedback_inviato_alle';
      else out.consiglio = 'Scrittura fallita: vedi prova_inserimento.errore';
    }
    return json(res, 200, out);
  } catch (e) {
    return json(res, 200, { errore: 'eccezione', dettaglio: String(e && e.message || e), consiglio: 'Redeploy con zip completo.' });
  }
};
