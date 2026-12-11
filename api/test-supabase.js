// Diagnosi Supabase: apri nel browser
//   https://TUODOMINIO/api/test-supabase
// oppure con segreto admin:
//   https://TUODOMINIO/api/test-supabase?secret=LA_TUA_ADMIN_SECRET
// Mostra se le variabili ci sono, se la tabella risponde, quanti utenti ci sono, e prova un inserimento di test.
const { json, query, supabaseConfigured, supabase } = require('./_lib');

module.exports = async (req, res) => {
  const q = query(req);
  const secret = process.env.ADMIN_SECRET || '';
  const provided = q.get('secret') || req.headers['x-admin-secret'] || '';
  const isAdmin = secret && provided === secret;

  const out = {
    supabase_url_presente: !!process.env.SUPABASE_URL,
    supabase_service_role_presente: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    configurato: supabaseConfigured(),
    tabella: null,
    utenti_count: null,
    ultimi_utenti: null,
    prova_inserimento: null,
    errore: null,
    consiglio: null,
  };

  if (!supabaseConfigured()) {
    out.consiglio = 'Mancano SUPABASE_URL e/o SUPABASE_SERVICE_ROLE_KEY su Vercel. Aggiungile (Environment Variables, spunta Production) e fai Redeploy.';
    return json(res, 200, out);
  }

  try {
    // 1) Conta / legge utenti
    const users = await supabase('users?select=id,email,name,source,created_at&order=created_at.desc&limit=10');
    out.tabella = 'ok';
    out.utenti_count = Array.isArray(users) ? users.length : 0;
    if (isAdmin && Array.isArray(users)) {
      out.ultimi_utenti = users.map(u => ({
        email: u.email,
        name: u.name || null,
        source: u.source || null,
        created_at: u.created_at || null,
      }));
    } else if (Array.isArray(users) && users.length) {
      out.ultimi_utenti = users.map(u => ({
        email: u.email ? (u.email.slice(0, 3) + '…@…') : null,
        name: u.name ? 'presente' : null,
        source: u.source || null,
        created_at: u.created_at || null,
      }));
      out.nota = 'Per vedere email complete aggiungi ?secret=ADMIN_SECRET all\'URL';
    } else {
      out.ultimi_utenti = [];
    }

    // 2) Prova inserimento di test (solo se admin)
    if (isAdmin) {
      const testEmail = 'test-diagnosi-' + Date.now() + '@voidbloom.local';
      try {
        const inserted = await supabase('users?on_conflict=email', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=representation',
          body: {
            email: testEmail,
            name: 'Test Diagnosi',
            source: 'diagnosi',
            opted_in_feedback: true,
          },
        });
        out.prova_inserimento = {
          ok: true,
          email_test: testEmail,
          risultato: Array.isArray(inserted) ? inserted[0] : inserted,
        };
        // pulizia riga di test
        try {
          await supabase('users?email=eq.' + encodeURIComponent(testEmail), { method: 'DELETE', prefer: 'return=minimal' });
        } catch (e) { /* ok se non cancella */ }
      } catch (e) {
        out.prova_inserimento = {
          ok: false,
          errore: (e && e.message) || String(e),
          dettaglio: e && e.detail,
        };
        out.consiglio = 'La tabella esiste ma l\'inserimento fallisce. Controlla: colonne (email unique), RLS, e che stai usando la service_role key (non anon).';
      }
    } else {
      out.prova_inserimento = 'salta: passa ?secret=ADMIN_SECRET per provare un inserimento reale';
    }

    if (out.utenti_count === 0 && !out.consiglio) {
      out.consiglio = 'Connessione OK ma 0 utenti. Registrati ORA con Google o email (finestra anonima), poi ricarica questa pagina. I soli visitatori non vengono salvati.';
    }
  } catch (e) {
    out.tabella = 'errore';
    out.errore = (e && e.message) || String(e);
    out.dettaglio = e && e.detail;
    const msg = String(out.errore + JSON.stringify(out.dettaglio || '')).toLowerCase();
    if (msg.includes('relation') || msg.includes('does not exist') || msg.includes('42p01')) {
      out.consiglio = 'La tabella "users" non esiste. Creala su Supabase (Table Editor) con colonna email (text, unique).';
    } else if (msg.includes('jwt') || msg.includes('401') || msg.includes('403') || msg.includes('invalid api key')) {
      out.consiglio = 'Chiave sbagliata: usa la service_role key (Settings → API su Supabase), non l\'anon key. Poi Redeploy su Vercel.';
    } else if (msg.includes('row-level security') || msg.includes('rls') || msg.includes('42501')) {
      out.consiglio = 'RLS blocca le scritture. Disattiva RLS sulla tabella users in test, oppure usa la service_role key.';
    } else {
      out.consiglio = 'Vedi "errore" e "dettaglio". Controlla URL Supabase, service_role key e nome tabella "users".';
    }
  }

  return json(res, 200, out);
};
