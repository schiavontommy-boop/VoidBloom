const { json, query, supabaseConfigured, supabaseBaseUrl, supabase } = require('./_lib');

module.exports = async (req, res) => {
  const q = query(req);
  const secret = process.env.ADMIN_SECRET || '';
  const provided = q.get('secret') || req.headers['x-admin-secret'] || '';
  const isAdmin = !!(secret && provided === secret);

  const rawUrl = String(process.env.SUPABASE_URL || '');
  const base = supabaseBaseUrl();
  const out = {
    supabase_url_impostata: !!rawUrl,
    supabase_url_grezza_anteprima: rawUrl ? (rawUrl.slice(0, 40) + (rawUrl.length > 40 ? '…' : '')) : null,
    supabase_url_normalizzata: base || null,
    supabase_service_role_presente: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    configurato: supabaseConfigured(),
    tabella: null,
    utenti_count: null,
    ultimi_utenti: null,
    prova_inserimento: null,
    errore: null,
    calledUrl: null,
    consiglio: null,
  };

  if (!supabaseConfigured()) {
    out.consiglio = 'Mancano SUPABASE_URL e/o SUPABASE_SERVICE_ROLE_KEY. Su Vercel: Settings → Environment Variables. SUPABASE_URL deve essere SOLO https://xxxxx.supabase.co (senza /rest/v1). Poi Redeploy.';
    return json(res, 200, out);
  }

  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base)) {
    out.errore = 'SUPABASE_URL in formato non standard dopo normalizzazione';
    out.consiglio = 'In Vercel metti SOLO: https://TUOPROGETTO.supabase.co  — niente /rest/v1, niente slash finali, niente spazi. Poi Redeploy.';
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
      out.nota = 'Per email complete: ?secret=ADMIN_SECRET';
    } else {
      out.ultimi_utenti = [];
    }

    if (isAdmin) {
      const testEmail = 'test-diagnosi-' + Date.now() + '@voidbloom.local';
      try {
        const inserted = await supabase('users?on_conflict=email', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=representation',
          body: { email: testEmail, name: 'Test Diagnosi', source: 'diagnosi', opted_in_feedback: true },
        });
        out.prova_inserimento = { ok: true, email_test: testEmail };
        try { await supabase('users?email=eq.' + encodeURIComponent(testEmail), { method: 'DELETE', prefer: 'return=minimal' }); } catch (e) {}
      } catch (e) {
        out.prova_inserimento = { ok: false, errore: (e && e.message) || String(e), dettaglio: e && e.detail, calledUrl: e && e.calledUrl };
        out.consiglio = 'Tabella raggiungibile in lettura? Controlla colonne (email unique), RLS disattivata o service_role key corretta.';
      }
    } else {
      out.prova_inserimento = 'passa ?secret=ADMIN_SECRET per test di scrittura';
    }

    if (out.utenti_count === 0 && !out.consiglio) {
      out.consiglio = 'Connessione OK, 0 utenti. Registrati ORA con Google o email in finestra anonima, poi ricarica questa pagina.';
    }
  } catch (e) {
    out.tabella = 'errore';
    out.errore = (e && e.message) || String(e);
    out.dettaglio = e && e.detail;
    out.calledUrl = e && e.calledUrl;
    const msg = String(out.errore + JSON.stringify(out.dettaglio || '')).toLowerCase();
    if (/invalid path/i.test(msg)) {
      out.consiglio = 'SUPABASE_URL sbagliata. Deve essere ESATTAMENTE: https://xxxxx.supabase.co  (la trovi in Supabase → Project Settings → API → Project URL). NON aggiungere /rest/v1. Cancella la variabile su Vercel, riscrivila, Redeploy.';
    } else if (/relation|does not exist|42p01/i.test(msg)) {
      out.consiglio = 'La tabella "users" non esiste. Creala in Supabase Table Editor con almeno: email (text, unique).';
    } else if (/jwt|401|403|invalid api key|invalid authentication/i.test(msg)) {
      out.consiglio = 'Chiave sbagliata: usa service_role (Settings → API → service_role secret), NON anon/public. Redeploy.';
    } else if (/row-level security|rls|42501|permission denied/i.test(msg)) {
      out.consiglio = 'RLS blocca. Disattiva RLS su users oppure assicurati di usare service_role key.';
    } else {
      out.consiglio = 'Vedi errore/dettaglio/calledUrl. Controlla URL, service_role e nome tabella users.';
    }
  }
  return json(res, 200, out);
};
