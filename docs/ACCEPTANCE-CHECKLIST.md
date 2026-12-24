# Krikbuzz Live acceptance checklist

Run these against the deployed URL before submission.

## Contract
- [ ] `GET /api/health` returns `{ "status": "ok" }`.
- [ ] Signup returns a token and FAN user; duplicate email returns 409.
- [ ] Login returns a token; wrong password returns 401.
- [ ] Fan cannot call `POST /api/matches/demo/simulate` (403).
- [ ] `GET /api/matches/demo/balls?since=N` returns only `seq > N`, ascending.
- [ ] Socket connects at `/ws?matchId=demo&since=N`; replay is ascending, then live events continue.
- [ ] At least one demo delivery is persisted every three seconds.
- [ ] Score total includes extras; overs count legal balls only.
- [ ] Prediction is unique per fan/innings/over and locks once that over starts.
- [ ] Prediction points are 10 exact, 3 adjacent bucket, otherwise 0.
- [ ] Chat allows at most five messages per ten seconds per account and returns 422 for blocked content.
- [ ] Ask-the-match refuses unsupported questions and derives numeric answers from stored balls.

## Resilience and security
- [ ] Refresh the browser during a live match; score catches up.
- [ ] Disconnect network, wait for deliveries, reconnect with last sequence; no gaps or duplicates.
- [ ] Verify no password hash or secret appears in API responses or frontend bundles.
- [ ] Verify HTTPS/WSS, strict production CORS, strong JWT secret and database backups.
- [ ] Load-test 50 concurrent clients and record p95 delivery latency under one second.
- [ ] Test two API instances only after Redis adapter and a single simulator worker/lease are configured.

## Walkthrough talking points
- Reconnect: subscribe in buffering mode, query persisted events after `since`, emit ordered replay, flush buffered live events, deduplicate by sequence.
- Grounded AI: match Q&A uses database aggregates and a fixed supported-question set; generated commentary is constrained to delivery facts and runs asynchronously.
- 100k users: first bottlenecks are connection memory, fan-out and database writes; use Redis pub/sub, horizontal WebSocket nodes, a dedicated simulator/worker, connection limits, backpressure, caching and observability.
