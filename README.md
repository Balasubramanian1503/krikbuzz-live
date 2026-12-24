# Krikbuzz Live

A mobile-first, Cricbuzz-inspired live cricket centre with public scores, JWT fan/admin accounts, replayable real-time ball events, over predictions, leaderboard, moderated chat and grounded match Q&A.

## Stack
- React + Vite + TypeScript + Tailwind CSS
- Node.js + Express + Socket.IO
- PostgreSQL + Prisma
- JWT + bcrypt, Helmet, CORS, rate limits, Zod validation
- Optional Gemini-compatible LLM integration

## Local setup
Requirements: Node 20+, PostgreSQL 15+.

1. `npm install`
2. Copy `api/.env.example` to `api/.env` and set `DATABASE_URL`, `JWT_SECRET`, `CLIENT_ORIGIN`. Add `GEMINI_API_KEY` optionally.
3. `npm run db:generate && npm run db:push && npm run db:seed`
4. `npm run dev` (API on :4000, web on :5173)

The demo simulator starts automatically and generates a delivery approximately every 2.5 seconds. It is deliberately server-side; browser refreshes do not reset match state.

## Demo accounts
Seed creates `admin@krikbuzz.local` / `DemoAdmin!2026` and `fan@krikbuzz.local` / `DemoFan!2026`. Change these immediately outside local development.

## API contract
- `GET /api/health`
- `POST /api/auth/signup`, `POST /api/auth/login`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>`
- Socket.IO WebSocket endpoint `/ws?matchId=demo&since=<seq>` (the `ball` event payload has `type:"ball"` and increasing `seq`)
- `POST /api/matches/:id/predictions`, `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`, `GET /api/matches/:id/chat`
- `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin only)

## Security and production notes
Passwords are bcrypt-hashed; tokens are short-lived JWTs; authorization is checked on the server. Inputs are validated, Helmet sets security headers, API endpoints are rate-limited, chat has a dedicated 5-per-10-second limit, and database access uses Prisma parameterized queries. Secrets belong in environment variables. Use HTTPS/WSS, a managed PostgreSQL service, a strong random JWT secret, strict CORS origins, database backups, dependency scanning and log/alert monitoring in production.

For multiple API instances, configure Redis and a Socket.IO Redis adapter before horizontal scaling. The in-process simulator is intended for a single instance; production multi-instance deployments should run one dedicated simulator worker with a database lease/lock. This project is a secure foundation, not a claim of being attack-proof. Load-test before advertising 50-client/100k-fan capacity.

## Important implementation detail: reconnect
The socket joins a match room in buffering mode, reads persisted balls after the client's `since` sequence, emits replay in ascending order, then flushes any live events buffered during replay (deduplicated by sequence). This closes the replay/live race window.

## AI guardrails
Commentary is generated asynchronously from the delivery facts only and never gates score broadcasting; a later `commentary` socket event enriches the already-delivered ball. Ask-the-match uses deterministic queries against stored match data for supported questions; unknown questions are refused rather than handed to an unconstrained model. Moderation uses an optional LLM check plus a conservative local fallback. No AI-generated numeric match facts are trusted.
