# VOIDBLOOM — pacchetto del sito

Sito statico (`index.html`) + funzioni serverless nella cartella `api/` (senza dipendenze, Node 18+).
Pensato per **Vercel**: carica il contenuto di questa cartella nello stesso progetto collegato al tuo dominio e il dominio resta lo stesso.

## Contenuto
- `index.html` — l'app con tutte le modifiche (10 lingue integrate, menu mobile, registrazione obbligatoria, dati separati per account, cambio piano).
- `api/config.js` — dà all'app l'ID client di Google.
- `api/google.js` — verifica l'accesso con Google e crea un identificativo non indovinabile.
- `api/plan.js` — legge da Stripe il piano attivo della persona.
- `api/portal.js` — apre il portale Stripe per gestire o disdire l'abbonamento.
- `api/cancel.js` — disdetta immediata dell'abbonamento dall'app (pulsante «Disdici abbonamento»); poi la persona torna ai Piani con il piano gratuito. Annulla solo gli abbonamenti collegati al suo identificativo.
- `api/robots.js`, `api/sitemap.js` — `/robots.txt` e `/sitemap.xml` generati dal dominio (rewrite in `vercel.json`).
- `privacy.html`, `termini.html` — bozze da completare.
- `api/ai.js` — generazione AI lato server in streaming (opzionale).
- `api/register-email.js` — salva l'email di chi si registra con email+password (Supabase).
- `api/send-feedback.js` — invio email di feedback (admin, protetto da ADMIN_SECRET + Resend).
- `vercel.json`, `package.json`, `.env.example`.

## Se qualcosa non va: apri la diagnosi
Dopo il deploy apri `https://TUODOMINIO/diagnosi.html` (meglio in una finestra anonima). Controlla versione del sito, cache, `/api/config`, `/api/google`, `/api/ai` (con una vera prova di generazione) e `/api/plan`, e per ogni problema scrive cosa correggere. Quando hai finito puoi cancellare quel file.

## I 7 fattori dell'«iceberg» (dal video) e cosa è stato fatto
| Fattore | Cosa c'è ora | Cosa devi fare tu |
|---|---|---|
| **Appare su Google** | Titolo e descrizione con le parole che la gente cerca, in italiano e in inglese (e adattati alle altre 9 lingue quando l'utente cambia lingua), parole chiave, dati strutturati (schema.org: applicazione, FAQ, sito), un testo descrittivo bilingue in fondo alla pagina, canonical, `robots.txt` e `sitemap.xml` generati dal tuo dominio, `h1` unico | In Google Search Console aggiungi il sito e invia `/sitemap.xml` |
| **Abre rápido** | Pagina ~145 KB compressa, font non bloccanti, cache lunga per le icone, API mai in cache | Controlla il punteggio su pagespeed.web.dev |
| **Cabe no celular** | Layout mobile, menu hamburger, scrittura da destra a sinistra per arabo/urdu | — |
| **Sito seguro** | HTTPS con HSTS, anti-clickjacking, `nosniff`, Referrer/Permissions-Policy, controllo dell'origine sulle API (nessun altro sito può usare le tue chiavi AI), password con hash PBKDF2 e blocco dopo 5 tentativi, testo dell'AI sempre «escapato» | La CSP completa è in **sola segnalazione** (`Content-Security-Policy-Report-Only`): apri il sito con la console del browser, se non vedi violazioni rinomina l'header in `Content-Security-Policy` |
| **WhatsApp in 1 tocco** | Pulsante fisso con messaggio già scritto nella lingua scelta | Il numero `393519649540` è già in `WA_NUMBER` dentro `index.html` (puoi cambiarlo lì o con `WHATSAPP_NUMBER` su Vercel) |
| **Tu vê quem chegou** | Eventi anonimi (prova, registrazione, accesso, trasmutazione, apertura pagamento, disdetta, lingua) + visite con Vercel Web Analytics, senza cookie e senza testi o email | Nel progetto Vercel: tab Analytics → Enable. Gli eventi personalizzati richiedono un piano che li includa |
| **O site é teu** | `privacy.html` e `termini.html`, link nel footer | Vedi la lista qui sotto |

### Il sito è tuo: lista di controllo
- Il dominio è registrato a **tuo** nome (controlla il titolare presso il registrar) e hai tu l'accesso.
- Il repository GitHub e il progetto Vercel sono nel **tuo** account.
- Le chiavi (Stripe, Google, Gemini/Groq) sono create dai **tuoi** account e salvate solo come variabili d'ambiente.
- `privacy.html` e `termini.html` sono compilati con il titolare e l'email di contatto: fai comunque rivedere i testi a un professionista.

## Messa online
1. Se hai già una cartella `api/` che funziona (soprattutto `google.js`, `plan.js`, `portal.js`), **tienila**: per le ultime modifiche dell'app basta sostituire `index.html`. Altrimenti copia questi file **sopra** al tuo progetto, senza cancellare gli altri: il sito usa anche `manifest.webmanifest`, `sw.js` e la cartella `icons/`, che non sono in questo pacchetto. Se dopo il deploy vedi ancora la vecchia versione, il service worker (`sw.js`) la sta servendo dalla cache: in Chrome apri DevTools → Application → Service Workers → «Unregister», poi «Clear site data»; oppure prova in una finestra anonima.
2. In Vercel → Settings → Environment Variables inserisci le variabili di `.env.example` che ti servono, poi rifai il deploy.
3. Stripe: nel Payment Link, come pagina dopo il pagamento imposta
   `https://TUODOMINIO/?pagamento=ok&session_id={CHECKOUT_SESSION_ID}`
   L'app collega ogni pagamento alla persona con `client_reference_id`.
4. Google (se lo usi): in Google Cloud aggiungi `https://TUODOMINIO` tra le «Origini JavaScript autorizzate».

## Se compare «Il servizio AI non risponde»
L'app **non usa più servizi gratuiti di terzi senza chiave**: genera i testi solo tramite `/api/ai` (Gemini, riserva Groq). Se il messaggio «Il servizio AI non risponde» compare sempre, manca la chiave sul server o il provider rifiuta la richiesta. Serve **almeno una chiave AI**:
1. Crea una chiave gratuita: Gemini su https://aistudio.google.com/apikey oppure Groq su https://console.groq.com/keys.
2. In Vercel → Settings → Environment Variables aggiungi `GEMINI_API_KEY` (o `GROQ_API_KEY`, o entrambe: la seconda fa da riserva). Spunta Production, Preview e Development.
3. Deployments → ⋯ → **Redeploy** (senza il redeploy la variabile non viene letta).
4. Apri `https://TUODOMINIO/api/ai`: deve comparire `"chiave":"presente"`. Poi prova una trasmutazione.
**Controllo rapido:** apri `https://TUODOMINIO/api/ai?test=1`: prova davvero Gemini e Groq e scrive nel campo `verdetto` quale funziona e perché uno fallisce. `api/ai.js` è autonomo: basta caricare questo solo file nella cartella `api/` (non dipende dagli altri) e rifare il deploy.
Per vedere la causa tecnica di un errore dell'app aggiungi `?debug=1` all'indirizzo del sito: sotto il messaggio compare `[server: ...]`.

## Se l'accesso con Google dà errore
Ora il messaggio finisce con il motivo tra parentesi quadre. Cosa significano:
- `[manca GOOGLE_CLIENT_ID sul server]` / `[manca UID_SALT sul server]` → aggiungi la variabile in Vercel e rifai il deploy.
- `[GOOGLE_CLIENT_ID sul server diverso da quello del sito]` → l'ID in Vercel non è quello del client OAuth usato dal sito: copia quello giusto da Google Cloud → Credenziali.
- `[/api/google non trovata: manca la cartella api]` → la cartella `api` non è nel deploy.
- Un errore mostrato **da Google** (finestra con «origin_mismatch» o «origin not allowed») → in Google Cloud, sul client OAuth, aggiungi `https://TUODOMINIO` (e `https://www.TUODOMINIO` se lo usi) alle «Origini JavaScript autorizzate». Le modifiche possono impiegare qualche minuto.
- Se avevi già un tuo `api/google.js` funzionante, **non sovrascriverlo**: l'app chiede solo `{uid, name}`. Con il mio, l'identificativo degli utenti Google cambia, e chi aveva già un abbonamento collegato al vecchio non lo ritroverebbe.
- Imposta `UID_SALT` (stringa lunga e casuale) e non cambiarla più: se manca, si usa la chiave Stripe e cambiarla (test → live) cambierebbe gli identificativi.

## Da sapere
- I link di pagamento dentro `index.html` (costante `STRIPE`) sono **di prova** (`test_`). In produzione sostituiscili con quelli live e usa `sk_live_...`.
- La disdetta dall'app è **immediata**: il piano a pagamento finisce subito e non c'è rimborso del periodo non usato. Chi preferisce disdire a fine periodo usa «Gestisci pagamento» (portale Stripe). Se manca `api/cancel.js` il pulsante apre in automatico il portale Stripe.
- Il piano si decide dall'importo dell'abbonamento: da 15 €/mese equivalenti in su è Studio, sotto è Fiore (con i prezzi attuali 9/79 € e 29/254 €). Si regola con `STUDIO_MIN_MONTHLY_CENTS`.
- Senza una chiave AI (GEMINI_API_KEY o GROQ_API_KEY) la generazione dei testi non funziona: non c'è più un ripiego gratuito.
- Le password dell'accesso con email non sono verificate (non c'è un database utenti): l'accesso protetto è quello con Google.
- Su Netlify o Cloudflare le funzioni vanno adattate alla loro interfaccia.


## Database utenti + email di feedback (nuovo)

Per salvare le email di chi si registra (Google o email) e potergli mandare feedback:

### 1. Crea il database su Supabase
1. Vai su https://supabase.com e crea un progetto gratuito.
2. Table Editor → New table → nome `users`.
3. Colonne:
   - `id` → uuid, Primary Key, Default: `gen_random_uuid()`
   - `email` → text, Unique, Not null
   - `name` → text (nullable)
   - `uid` → text (nullable)
   - `source` → text (nullable)
   - `opted_in_feedback` → bool, Default: `true`
   - `last_feedback_sent_at` → timestamptz (nullable)
   - `created_at` → timestamptz, Default: `now()`
4. In Project Settings → API copia **Project URL** e **service_role key**.

### 2. Configura Resend (per mandare le email)
1. Vai su https://resend.com e crea un account.
2. Crea un'API Key.
3. (Consigliato) Aggiungi e verifica il tuo dominio in Domains.

### 3. Variabili d'ambiente su Vercel
Aggiungi queste variabili (Settings → Environment Variables) e fai **Redeploy**:

```
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi...
RESEND_API_KEY=re_xxxxxxxx
ADMIN_SECRET=una_password_segreta_lunga_e_casuale
FEEDBACK_FROM=VOIDBLOOM <ceo@tuodominio.com>
```

`FEEDBACK_FROM` deve usare un indirizzo del dominio verificato su Resend (altrimenti usa temporaneamente `onboarding@resend.dev`).

### 4. File nuovi / modificati
- `api/_lib.js` — helper Supabase + Resend
- `api/google.js` — salva automaticamente email + nome quando qualcuno entra con Google
- `api/register-email.js` — salva email quando qualcuno si registra con email+password
- `api/send-feedback.js` — endpoint admin per mandare le email di feedback
- `index.html` — chiama `/api/register-email` dopo una registrazione con email

### 5. Come mandare le email di feedback
Da terminale (o da un tool come Postman):

```bash
curl -X POST https://TUODOMINIO/api/send-feedback \
  -H "content-type: application/json" \
  -H "x-admin-secret: LA_TUA_PASSWORD_ADMIN" \
  -d '{"limit":20}'
```

Parametri opzionali nel body:
- `limit` (default 30, max 100)
- `only_never_sent` (default true)
- `subject` (oggetto personalizzato)
- `html` (corpo HTML personalizzato)

Le email vengono inviate solo a chi ha `opted_in_feedback = true` e (di default) non ha ancora ricevuto feedback.

### Note importanti
- Se Supabase o Resend non sono configurati, il login e la registrazione **continuano a funzionare** normalmente (non si blocca nulla).
- Le email restano sul tuo Supabase; solo tu (con `ADMIN_SECRET`) puoi inviare feedback.
- Rispetta il GDPR: nel form di registrazione è già implicito l'uso del servizio; se vuoi essere più esplicito puoi aggiungere una checkbox di consenso.
