# VoiceBlast — automated voice announcements

Consent-based voice broadcasting: import recipients, write (or upload) an announcement, and VoiceBlast calls everyone
through a rate-limited queue with retries, live status, analytics and a kill switch.

**React + Vite + TypeScript + Tailwind** · **Express + Socket.IO** · **Supabase Postgres/Auth (RLS)** · provider abstraction (Demo, Twilio) · free offline TTS (eSpeak-NG).

---

## ⚠️ About "free, unlimited calls" — read this first

**No telephony provider offers unlimited real phone calls for free**: real calls travel over carrier networks that charge per minute.
So VoiceBlast gives you the closest honest thing:

| Mode | Cost | What happens |
|---|---|---|
| **Demo mode (default)** | **Free, unlimited** | Whole app works; call lifecycle is simulated and every record is labelled **DEMO**. No phone is dialled. |
| Real provider (Twilio built in) | Paid per minute; trial accounts exist but are limited (typically verified numbers only) — check the provider's current terms | Real calls to opted-in recipients. |

Everything else is free: the app, database (Supabase free tier), TTS (eSpeak-NG, offline), hosting free tiers.
DotVoice is **not implemented**: I could not verify its API/plans, and this project never guesses at provider endpoints.
Adding another provider = one class implementing `TelephonyProvider` (`server/src/providers/telephony/types.ts`).

---

## Quick start (local, zero accounts needed)

Requires Node 20+. Optional: `espeak-ng` for offline TTS voices (`sudo apt install espeak-ng` / `brew install espeak-ng`).

```bash
npm install
cp server/.env.example server/.env        # defaults = local mode + demo calls
npm run seed                              # optional: demo user + sample data
npm run dev                               # API :4000, web :5173
```
Open http://localhost:5173 → enter any email (passwordless **local mode**) → **Dashboard → Load demo data**, then create a campaign
and launch it: you'll watch simulated calls progress live.

Local mode stores data in an embedded Postgres (PGlite, `server/.data/`) running the same migrations as Supabase.

## Architecture

```
web/ (React)  ──REST + Socket.IO──▶  server/ (Express)
                                       ├─ routes/            validation (zod), per-user scoping, rate limits
                                       ├─ services/campaigns lifecycle: start/pause/resume/cancel/kill-switch
                                       ├─ services/dispatcher DB-backed queue: concurrency, calls/min, delay, window, retries
                                       ├─ services/callEvents status pipeline (idempotent, out-of-order safe) → counters → sockets
                                       ├─ providers/telephony demo | twilio   (ONLY place credentials/calls live)
                                       ├─ providers/tts       eSpeak-NG | none
                                       └─ db/                 pg (Supabase) | PGlite (local), same SQL migrations
supabase/migrations/0001_schema.sql   tables, indexes, constraints, RLS policies, signup trigger
```

**Queue design.** The queue *is* the `campaign_recipients` table. A 1 s dispatcher tick claims `pending` rows atomically
(`UPDATE … WHERE status='pending'`), so it survives restarts, never double-dials, and needs no Redis. Pause/cancel/kill-switch take
effect on the next tick (≤ 1 s). Redis/BullMQ was deliberately not added — it would be a second source of truth for the same state.
Calls are only ever placed by the server; the browser never sees provider credentials.

**Call lifecycle.** pending → queued → initiated → ringing → answered → completed, or no_answer / busy / failed / cancelled.
Retryable outcomes go back to `pending` with `next_retry_at` until `maxRetries`. Stale statuses and duplicate webhooks are ignored.
A watchdog fails calls that never report a final status (5 min).

## Safety & compliance (enforced server-side)

- Consent confirmation required for every launch; opt-out list; opted-out contacts can't be selected; opt-outs are re-checked at launch.
- Hard ceilings: recipients/campaign, calls/min, concurrent calls (`HARD_MAX_*`) — "unlimited" is impossible. Safe defaults: 10/min, 2 concurrent.
- Calling window + timezone; cooldown so the same number isn't re-called soon (real calls); retries capped at 3.
- Sender identity is always spoken: *"This is an automated announcement from {sender}."*
- No caller-ID spoofing (the from-number is the account's own), no number generation, no recording, no interaction (play once → hang up).
- Kill switch pauses everything and blocks launches. Per-user data scoping on every query + RLS policies. Webhooks are signature-verified (Twilio HMAC-SHA1) and idempotent.
- Secrets only in server env; logs redact tokens and phone fields.

## Connect a real provider (Twilio)

1. Create a Twilio account; copy **Account SID** and **Auth Token**; get a voice-capable number you own.
2. Expose the API publicly over HTTPS (`ngrok http 4000`) and set `PUBLIC_BASE_URL`.
3. In `server/.env`: `TELEPHONY_PROVIDER=twilio`, `TELEPHONY_ACCOUNT_ID`, `TELEPHONY_API_SECRET`, `TELEPHONY_FROM_NUMBER`. Restart.
4. Settings → Calling provider → **Test connection**. Save your own number in Settings → Account and send a **test call** first.

If any variable is missing the server stays in demo mode and says which ones (Settings page). Twilio's webhook URLs are set per call; no console config needed.
For TTS the server pre-renders eSpeak audio at launch (so preview = what's played) and serves it from `/media/…` (unguessable UUID URLs, must be publicly reachable);
without eSpeak it falls back to the provider's built-in `<Say>`.

## Supabase setup (production)

1. Create a project. Run `supabase/migrations/0001_schema.sql` in the SQL editor (or `supabase db push`).
2. Auth → enable email confirmations; set Site URL / redirect to your frontend URL (+ `/reset-password`).
3. `server/.env`: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` (Settings → Database).
4. `web/.env`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL` (your API URL).

The API connects with a privileged DB role and scopes every query by `user_id`; RLS is defence-in-depth for any direct Supabase access.

## Deployment (free tiers)

- **Frontend → Vercel**: root `web`, build `npm run build`, output `dist`, env vars above. Add a rewrite `/(.*)` → `/index.html` for SPA routing.
- **Backend → Render** (free web service; spins down when idle — the dispatcher only runs while awake, so use a paid/always-on instance or a pinger for scheduled campaigns):
  build `npm install && npm run build -w server`, start `npm run start -w server`, set env vars, `WEB_ORIGIN` = your Vercel URL, `PUBLIC_BASE_URL` = the Render URL.
  Persistent disk is not free: uploaded/generated audio in `server/.data/media` is ephemeral on free tiers (generated audio is re-created at each launch; re-upload recordings if lost).
- **DB/Auth → Supabase** free tier.

## Tests

```bash
npm test          # 27 tests: phone/CSV validation, campaign rules, queue budget, webhooks/TwiML,
                  # plus an end-to-end engine test on embedded Postgres (retries, cancel, kill switch, tenancy)
npm run typecheck
```

## API

`GET/POST /api/campaigns`, `GET/PUT/DELETE /api/campaigns/:id`, `POST /api/campaigns/:id/{start,pause,resume,cancel,duplicate,test-call}`,
`GET /api/campaigns/:id/recipients`, `POST /api/campaigns/parse-recipients`, `GET/POST/PUT/DELETE /api/contacts`, `POST /api/contacts/import`,
`GET /api/calls`, `GET /api/calls/:id`, `GET /api/analytics/{overview,campaigns,calls}`, `POST /api/webhooks/telephony`,
plus `/api/settings/*`, `/api/tts/*`, `/api/media/upload`. Errors: `{ "error": { "code", "message", "details?" } }`.

## Known limits

- Voicemail/answering-machine detection is not enabled (provider-specific, may be billed); a voicemail that answers counts as answered.
- Credits are shown only if the provider exposes them (Twilio balance endpoint); cost estimates are indicative — your provider bills.
- Local passwordless login is for offline trials only; it is disabled automatically when `SUPABASE_URL` is set.
