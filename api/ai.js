// api/ai.js — AUTONOMO (non dipende da altri file di /api). Generazione testi in streaming.
// Variabili su Vercel: GEMINI_API_KEY e/o GROQ_API_KEY (consigliate), oppure AI_API_KEY / ANTHROPIC_API_KEY.
// Prova in ordine i provider e, per ognuno, più modelli: se uno è rifiutato, scaduto, in limite o non risponde, passa al successivo.
// Controllo: apri /api/ai?test=1 nel browser: prova davvero ogni provider e dice quale funziona e quale no (nessun segreto mostrato).
const hits = new Map();
const json = (res, st, o) => { res.statusCode = st; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(o)); };
const clean = t => String(t || '').replace(/[A-Za-z0-9_\-]{20,}/g, '…').replace(/\s+/g, ' ').slice(0, 140);
const sameOrigin = req => { const o = req.headers && req.headers.origin; if (!o) return true; try { const h = new URL(o).host; return h === req.headers.host || h === req.headers['x-forwarded-host']; } catch (e) { return false; } };
async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const c = []; for await (const x of req) c.push(x);
  try { return JSON.parse(Buffer.concat(c).toString() || '{}'); } catch (e) { return {}; }
}
const uniq = a => a.filter((x, i) => x && a.indexOf(x) === i);

function combos() {
  const e = process.env, out = [];
  if (e.GEMINI_API_KEY) for (const m of uniq([e.GEMINI_MODEL, 'gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash']))
    out.push({ name: 'gemini', kind: 'openai', key: e.GEMINI_API_KEY, model: m, url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', extra: m === 'gemini-2.5-flash' ? { reasoning_effort: 'none' } : {} });
  if (e.GROQ_API_KEY) {
    // qwen con reasoning disattivato (risponde in delta.content). gpt-oss solo come riserva.
    const models = uniq([e.GROQ_MODEL, 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b']);
    for (const m of models) {
      const extra = {};
      if (m.startsWith('qwen/')) extra.reasoning_effort = 'none';
      if (m.startsWith('openai/gpt-oss')) { extra.include_reasoning = false; extra.reasoning_effort = 'low'; }
      out.push({ name: 'groq', kind: 'openai', key: e.GROQ_API_KEY, model: m, url: 'https://api.groq.com/openai/v1/chat/completions', extra });
    }
  }
  if (e.AI_API_KEY || e.ANTHROPIC_API_KEY) {
    const prov = (e.AI_PROVIDER || (e.AI_API_KEY && !e.ANTHROPIC_API_KEY ? 'openai' : 'anthropic')).toLowerCase();
    if (prov === 'openai') out.push({ name: 'custom', kind: 'openai', key: e.AI_API_KEY, model: e.AI_MODEL || 'gpt-4o-mini', url: e.AI_API_URL || 'https://api.openai.com/v1/chat/completions', extra: {} });
    else out.push({ name: 'anthropic', kind: 'anthropic', key: e.AI_API_KEY || e.ANTHROPIC_API_KEY, model: e.AI_MODEL || 'claude-sonnet-4-6', extra: {} });
  }
  return out;
}

function request(c, msgs, max, temp, stream, signal) {
  if (c.kind === 'openai') {
    return fetch(c.url, { method: 'POST', signal, headers: { authorization: 'Bearer ' + c.key, 'content-type': 'application/json' },
      body: JSON.stringify(Object.assign({ model: c.model, messages: msgs, temperature: temp, max_tokens: max, stream }, c.extra)) });
  }
  const system = msgs.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const chat = msgs.filter(m => m.role !== 'system');
  if (!chat.length || chat[0].role !== 'user') chat.unshift({ role: 'user', content: '.' });
  return fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal, headers: { 'x-api-key': c.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: c.model, max_tokens: max, temperature: temp, stream, system: system || undefined, messages: chat }) });
}
const limited = ip => { const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 60000); if (h.length >= Number(process.env.AI_RPM || 12)) return true; h.push(now); hits.set(ip, h); return false; };
const ipOf = req => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';

module.exports = async (req, res) => {
  const list = combos();
  if (req.method === 'GET') {
    const q = (() => { try { return new URL(req.url, 'http://x').searchParams; } catch (e) { return new URLSearchParams(); } })();
    const info = { funzione: 'attiva', provider: [...new Set(list.map(c => c.name))].join(' → ') || 'nessuno', modello: list.map(c => c.model).join(' → ') || '-',
      chiave: list.length ? 'presente' : 'MANCANTE (imposta GEMINI_API_KEY o GROQ_API_KEY e fai Redeploy)',
      chiavi: { GEMINI_API_KEY: !!process.env.GEMINI_API_KEY, GROQ_API_KEY: !!process.env.GROQ_API_KEY } };
    if (q.get('test') !== '1') return json(res, 200, info);
    if (!list.length) return json(res, 200, Object.assign(info, { verdetto: 'NESSUNA CHIAVE LETTA: i nomi delle variabili devono essere esattamente GEMINI_API_KEY e GROQ_API_KEY, e dopo averle aggiunte serve Deployments → Redeploy.' }));
    if (limited(ipOf(req))) return json(res, 429, { error: 'rate', detail: 'troppe prove: riprova tra un minuto' });
    const prove = []; const deadKeys = new Set();
    for (const c of list) {
      if (deadKeys.has(c.name)) { prove.push({ provider: c.name, modello: c.model, esito: 'saltato (chiave rifiutata)' }); continue; }
      const t0 = Date.now();
      try {
        const r = await request(c, [{ role: 'user', content: 'Rispondi solo: ok' }], 8, 0, false, AbortSignal.timeout(10000));
        const t = await r.text().catch(() => '');
        if (r.ok) prove.push({ provider: c.name, modello: c.model, esito: 'OK', ms: Date.now() - t0 });
        else { prove.push({ provider: c.name, modello: c.model, esito: 'HTTP ' + r.status, dettaglio: clean(t) }); if (r.status === 401 || r.status === 403) deadKeys.add(c.name); }
      } catch (e) { prove.push({ provider: c.name, modello: c.model, esito: 'ERRORE', dettaglio: e && e.name === 'TimeoutError' ? 'nessuna risposta in 10 secondi' : clean(e && e.message) }); }
    }
    const ok = prove.filter(p => p.esito === 'OK');
    return json(res, 200, Object.assign(info, { prove, verdetto: ok.length ? 'L\'AI FUNZIONA: risponde ' + ok[0].provider + ' (' + ok[0].modello + ', ' + ok[0].ms + ' ms).' : 'NESSUN PROVIDER RISPONDE: guarda "esito" e "dettaglio" qui sotto (HTTP 401/403 = chiave sbagliata, 429 = limite gratuito raggiunto, 404 = modello non disponibile).' }));
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
  if (!list.length) return json(res, 500, { error: 'config', detail: 'manca GEMINI_API_KEY o GROQ_API_KEY sul server (nome esatto + Redeploy)' });
  if (limited(ipOf(req))) return json(res, 429, { error: 'rate', detail: 'troppe richieste al minuto' });

  const b = await readBody(req);
  const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(0, 20).filter(m => m && typeof m.content === 'string' && ['system', 'user', 'assistant'].includes(m.role));
  if (!msgs.length || msgs.reduce((n, m) => n + m.content.length, 0) > 40000) return json(res, 400, { error: 'messages' });
  const max = Math.min(Math.max(parseInt(b.max_tokens, 10) || 1500, 100), 2000);
  const temp = Math.min(Math.max(Number(b.temperature) || 0.4, 0), 1);

  const ctl = new AbortController(); res.on('close', () => ctl.abort());
  let used = null, it = null, first = null; const errs = [], deadKeys = new Set();
  for (const c of list.slice(0, 8)) {
    if (deadKeys.has(c.name)) continue;
    try {
      const sig = AbortSignal.any ? AbortSignal.any([ctl.signal, AbortSignal.timeout(14000)]) : ctl.signal;
      const r = await request(c, msgs, max, temp, true, sig);
      if (!r.ok || !r.body) { const t = await r.text().catch(() => ''); errs.push(c.name + '/' + c.model + ' HTTP ' + r.status + (t ? ' ' + clean(t) : '')); if (r.status === 401 || r.status === 403) deadKeys.add(c.name); continue; }
      const iter = r.body[Symbol.asyncIterator](); const f = await iter.next();   // si controlla che arrivi davvero del testo prima di rispondere
      const txt = f.done ? '' : Buffer.from(f.value).toString('utf8');
      if (f.done || !/data:/.test(txt) || /"error"/.test(txt.slice(0, 200))) { errs.push(c.name + '/' + c.model + ' risposta vuota o con errore ' + clean(txt)); continue; }
      used = c; it = iter; first = f.value; break;
    } catch (e) { errs.push(c.name + '/' + c.model + ': ' + (e && e.name === 'TimeoutError' ? 'nessuna risposta in 14 secondi' : clean(e && e.message))); if (ctl.signal.aborted) return res.end(); }
  }
  if (!used) return json(res, 502, { error: 'upstream', detail: errs.join(' | ').slice(0, 420) });

  res.statusCode = 200;
  res.setHeader('content-type', 'text/event-stream; charset=utf-8');
  res.setHeader('cache-control', 'no-cache, no-transform');
  res.setHeader('x-accel-buffering', 'no');
  const send = t => res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: t } }] }) + '\n\n');
  try {
    if (used.kind === 'openai') {
      res.write(Buffer.from(first));
      for (let n = await it.next(); !n.done; n = await it.next()) res.write(Buffer.from(n.value));
    } else {
      const dec = new TextDecoder(); let buf = '';
      const feed = chunk => { buf += dec.decode(chunk, { stream: true }); let i;
        while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line.startsWith('data:')) continue;
          try { const ev = JSON.parse(line.slice(5)); if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta' && ev.delta.text) send(ev.delta.text); } catch (e) { /* riga non JSON */ } } };
      feed(first); for (let n = await it.next(); !n.done; n = await it.next()) feed(n.value);
      res.write('data: [DONE]\n\n');
    }
  } catch (e) { /* connessione chiusa dal client */ }
  res.end();
};
