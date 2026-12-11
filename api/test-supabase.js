const { json, query, supabaseConfigured, supabaseBaseUrl, supabase } = require('./_lib');

module.exports = async (req, res) => {
  const q = query(req);
  const secretEnv = process.env.ADMIN_SECRET || '';
  const provided = String(q.get('secret') || req.headers['x-admin-secret'] || '');
  const isAdmin = !!(secretEnv && provided && provided === secretEnv);

  const rawUrl = String(process.env.SUPABASE_URL || '');
  const base = supabaseBaseUrl();
  const out = {
    supabase_url_impostata: !!rawUrl,
    supabase_url_normalizzata: base || null,
    supabase_service_role_presente: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    admin_secret_impostato_su_vercel: !!secretEnv,
    secret_passato_nell_url: !!provided,
    secret_corretto: isAdmin,
    configurato: supabaseConfigured(),
    tabella: null,
    utenti_count: null,
    ultimi_utenti: null,
    prova_inserimento: null,
    errore: null,
    consiglio: null,
  };

  if (!supabaseConfigured()) {
    out.consiglio = 'Mancano SUPABASE_URL e/o SUPABASE_SERVICE_ROLE_KEY su Vercel. Poi Redeploy.';
    return json(res, 200, out);
  }

  try {
    const users = await supabase('users?select=id,email,name,source,created_at&order=created_at.desc&limit=10');
    out.tabella = 'ok';
    out.utenti_count = Array.isArray(users) ? users.length : 0;
    if (isAdmin && Array.isArray(users)) {
      out.ultimi_utenti = users.map(u => ({ email: u.email, name: u.name || null, source: u.source || null, created_at: u.created_at || null }));
    } else if (Array.isArray(users) && users.length) {
      out.ultimi_utenti = users.map(u => ({ email: u.email ? u.email.slice(0, 3) + '…@…' : null, name: u.name ? 'presente' : null, source: u.source || null }));
    } else {
      out.ultimi_utenti = [];
    }

    if (!secretEnv) {
      out.prova_inserimento = 'bloccato';
      out.consiglio = 'ADMIN_SECRET non è impostato su Vercel. Aggiungi la variabile ADMIN_SECRET (una password a caso), spunta Production, salva, Redeploy. Poi apri: /api/test-supabase?secret=LA_PASSWORD_CHE_HAI_MESSO';
      return json(res, 200, out);
    }

    if (!provided) {
      out.prova_inserimento = 'bloccato';
      out.consiglio = 'Nell\'URL manca ?secret=... Aggiungi la stessa password di ADMIN_SECRET, esempio: /api/test-supabase?secret=miaPassword123';
      return json(res, 200, out);
    }

    if (!isAdmin) {
      out.prova_inserimento = 'bloccato';
      out.consiglio = 'Il secret nell\'URL NON coincide con ADMIN_SECRET su Vercel. Controlla di non avere spazi, e di aver fatto Redeploy dopo aver salvato la variabile.';
      return json(res, 200, out);
    }

    // Test scrittura
    const testEmail = 'test-diagnosi-' + Date.now() + '@voidbloom.local';
    try {
      await supabase('users?on_conflict=email', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: { email: testEmail, name: 'Test Diagnosi', source: 'diagnosi', opted_in_feedback: true },
      });
      out.prova_inserimento = { ok: true, email_test: testEmail };
      try {
        await supabase('users?email=eq.' + encodeURIComponent(testEmail), { method: 'DELETE', prefer: 'return=minimal' });
      } catch (e) {}
      if (out.utenti_count === 0) {
        out.consiglio = 'Scrittura OK. Ora registrati in finestra anonima (Google o email), poi ricarica questa pagina: utenti_count deve salire.';
      }
    } catch (e) {
      out.prova_inserimento = {
        ok: false,
        errore: (e && e.message) || String(e),
        dettaglio: e && e.detail,
        calledUrl: e && e.calledUrl,
      };
      const msg = String((e && e.message) || '').toLowerCase();
      if (/on conflict|unique|42p10/i.test(msg)) {
        out.consiglio = 'Sulla colonna email manca ancora UNIQUE. In Supabase: Table Editor → users → email → attiva Unique, oppure SQL: ALTER TABLE users ADD CONSTRAINT users_email_unique UNIQUE (email);';
      } else if (/column|schema cache|pgrst/i.test(msg)) {
        out.consiglio = 'Manca qualche colonna (name, source, opted_in_feedback...). Aggiungile alla tabella users.';
      } else {
        out.consiglio = 'Scrittura fallita: vedi prova_inserimento.errore';
      }
    }
  } catch (e) {
    out.tabella = 'errore';
    out.errore = (e && e.message) || String(e);
    out.dettaglio = e && e.detail;
    out.calledUrl = e && e.calledUrl;
    out.consiglio = 'Errore di lettura tabella. Controlla nome tabella users e service_role key.';
  }

  return json(res, 200, out);
};
