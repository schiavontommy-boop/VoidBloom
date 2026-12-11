let lib;
try { lib = require('./_lib'); } catch (e) {
  module.exports = (req, res) => {
    res.statusCode = 200; res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ errore: 'impossibile caricare _lib.js', dettaglio: String(e && e.message || e) }));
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
      supabase_url_impostata: !!process.env.SUPABASE_URL,
      supabase_service_role_presente: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
      admin_secret_impostato_su_vercel: !!secretEnv,
      secret_passato_nell_url: !!provided,
      secret_corretto: isAdmin,
      lib_ha_supabase: typeof lib.supabase === 'function',
      tabella: null, utenti_count: null, ultimi_utenti: null, prova_inserimento: null, errore: null, consiglio: null,
    };
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      out.consiglio = 'Mancano variabili Supabase su Vercel + Redeploy.';
      return json(res, 200, out);
    }
    try {
      const users = await lib.supabase('utenti?select=id,email,nome,fonte,created_at&order=created_at.desc&limit=10');
      out.tabella = 'ok';
      out.utenti_count = Array.isArray(users) ? users.length : 0;
      out.ultimi_utenti = isAdmin && Array.isArray(users) ? users : (Array.isArray(users) ? users.map(u => ({ email: u.email ? u.email.slice(0,3)+'…' : null, nome: u.nome||null, fonte: u.fonte||null })) : []);
    } catch (e) {
      out.tabella = 'errore'; out.errore = (e && e.message) || String(e); out.dettaglio = e && e.detail; out.calledUrl = e && e.calledUrl;
      out.consiglio = /42p01|does not exist/i.test(String(out.errore)) ? 'Tabella deve chiamarsi utenti' : 'Vedi errore';
      return json(res, 200, out);
    }
    if (!isAdmin) {
      out.prova_inserimento = 'bloccato';
      out.consiglio = !secretEnv ? 'Imposta ADMIN_SECRET + Redeploy' : !provided ? 'Aggiungi ?secret=PASSWORD all URL' : 'Password non corretta';
      return json(res, 200, out);
    }
    const testEmail = 'test-diagnosi-' + Date.now() + '@voidbloom.local';
    try {
      await lib.supabase('utenti?on_conflict=email', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=representation',
        body: { email: testEmail, nome: 'Test', fonte: 'diagnosi', opted_in_feedback: true },
      });
      out.prova_inserimento = { ok: true, email_test: testEmail };
      try { await lib.supabase('utenti?email=eq.' + encodeURIComponent(testEmail), { method: 'DELETE', prefer: 'return=minimal' }); } catch (e) {}
      out.consiglio = 'Scrittura OK. Registrati sul sito e ricarica Table Editor utenti.';
    } catch (e) {
      out.prova_inserimento = { ok: false, errore: (e && e.message) || String(e), dettaglio: e && e.detail };
      const msg = String((e && e.message) || '');
      out.consiglio = /42P10|on conflict|unique/i.test(msg) ? 'Manca UNIQUE su email' : (/column|PGRST/i.test(msg) ? 'Controlla nomi colonne' : 'Vedi errore scrittura');
    }
    return json(res, 200, out);
  } catch (e) {
    return json(res, 200, { errore: String(e && e.message || e) });
  }
};
