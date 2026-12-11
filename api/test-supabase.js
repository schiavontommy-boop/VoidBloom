// Diagnosi Supabase — non deve mai andare in 500 non gestito
let lib;
try {
  lib = require('./_lib');
} catch (e) {
  module.exports = (req, res) => {
    res.statusCode = 200;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({
      errore: 'impossibile caricare api/_lib.js',
      dettaglio: String(e && e.message || e),
      consiglio: 'Carica anche api/_lib.js aggiornato dallo zip e fai Redeploy.',
    }));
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

    const rawUrl = String(process.env.SUPABASE_URL || '').trim();
    let base = rawUrl.replace(/\s+/g, '').replace(/\/+$/, '').replace(/\/rest\/v1$/i, '').replace(/\/+$/, '');

    const out = {
      supabase_url_impostata: !!rawUrl,
      supabase_url_normalizzata: base || null,
      supabase_service_role_presente: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
      admin_secret_impostato_su_vercel: !!secretEnv,
      secret_passato_nell_url: !!provided,
      secret_corretto: isAdmin,
      lib_ha_supabase: typeof lib.supabase === 'function',
      tabella: null,
      utenti_count: null,
      ultimi_utenti: null,
      prova_inserimento: null,
      errore: null,
      consiglio: null,
    };

    if (!rawUrl || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      out.consiglio = 'Mancano SUPABASE_URL e/o SUPABASE_SERVICE_ROLE_KEY. Poi Redeploy.';
      return json(res, 200, out);
    }

    if (typeof lib.supabase !== 'function') {
      out.errore = '_lib.js senza funzioni Supabase';
      out.consiglio = 'api/_lib.js sul server è vecchio. Carica _lib.js dallo zip aggiornato e Redeploy.';
      return json(res, 200, out);
    }

    // Lettura utenti
    try {
      const users = await lib.supabase('users?select=id,email,name,source,created_at&order=created_at.desc&limit=10');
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
          email: u.email ? u.email.slice(0, 3) + '…@…' : null,
          name: u.name ? 'presente' : null,
          source: u.source || null,
        }));
      } else {
        out.ultimi_utenti = [];
      }
    } catch (e) {
      out.tabella = 'errore';
      out.errore = (e && e.message) || String(e);
      out.dettaglio = e && e.detail;
      out.calledUrl = e && e.calledUrl;
      const msg = String(out.errore).toLowerCase();
      if (/invalid path/i.test(msg)) {
        out.consiglio = 'SUPABASE_URL deve essere solo https://xxxxx.supabase.co';
      } else if (/relation|does not exist|42p01/i.test(msg)) {
        out.consiglio = 'Crea la tabella users su Supabase.';
      } else if (/jwt|401|403|api key/i.test(msg)) {
        out.consiglio = 'Usa la service_role key, non anon.';
      } else {
        out.consiglio = 'Errore lettura tabella: vedi errore/dettaglio.';
      }
      return json(res, 200, out);
    }

    // Secret checks
    if (!secretEnv) {
      out.prova_inserimento = 'bloccato';
      out.consiglio = 'Imposta ADMIN_SECRET su Vercel, Redeploy, poi apri /api/test-supabase?secret=TUA_PASSWORD';
      return json(res, 200, out);
    }
    if (!provided) {
      out.prova_inserimento = 'bloccato';
      out.consiglio = 'Aggiungi ?secret=TUA_PASSWORD all\'URL (stesso valore di ADMIN_SECRET).';
      return json(res, 200, out);
    }
    if (!isAdmin) {
      out.prova_inserimento = 'bloccato';
      out.consiglio = 'Password nell\'URL diversa da ADMIN_SECRET (o manca Redeploy dopo averla salvata).';
      return json(res, 200, out);
    }

    // Test scrittura
    const testEmail = 'test-diagnosi-' + Date.now() + '@voidbloom.local';
    try {
      await lib.supabase('users?on_conflict=email', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=representation',
        body: {
          email: testEmail,
          name: 'Test Diagnosi',
          source: 'diagnosi',
          opted_in_feedback: true,
        },
      });
      out.prova_inserimento = { ok: true, email_test: testEmail };
      try {
        await lib.supabase('users?email=eq.' + encodeURIComponent(testEmail), {
          method: 'DELETE',
          prefer: 'return=minimal',
        });
      } catch (e) {}
      if (out.utenti_count === 0) {
        out.consiglio = 'Scrittura OK. Registrati in finestra anonima, poi ricarica: utenti_count deve salire.';
      } else {
        out.consiglio = 'Tutto OK: tabella leggibile e scrivibile.';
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
        out.consiglio = 'Manca UNIQUE su email. SQL: ALTER TABLE users ADD CONSTRAINT users_email_unique UNIQUE (email);';
      } else if (/column|schema cache|could not find/i.test(msg)) {
        out.consiglio = 'Manca una colonna (name, source, opted_in_feedback...). Aggiungila in Table Editor.';
      } else {
        out.consiglio = 'Scrittura fallita: vedi prova_inserimento.errore';
      }
    }

    return json(res, 200, out);
  } catch (e) {
    // Mai 500 generico
    return json(res, 200, {
      errore: 'eccezione non gestita',
      dettaglio: String(e && e.message || e),
      stack: String(e && e.stack || '').split('\n').slice(0, 4),
      consiglio: 'Carica api/_lib.js e api/test-supabase.js dallo zip più recente e Redeploy.',
    });
  }
};
