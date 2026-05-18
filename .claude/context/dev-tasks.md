# FlowBoard — Development Tasks

> Day-by-day implementation guide for the 15-day capstone program.
> Each section maps to one milestone commit. Work through steps in order — each day builds on the last.
> Use `/workflow <task>` to invoke the full Explore → Plan → Act → Verify cycle for each task.

---

## Day 1 — Environment Setup, AppError, Global Error Handler

**Commit:** `day-01: environment setup, AppError, global error handler`
**Goal:** Five Docker services running; error infrastructure wired into Express.

### Files
```
CREATE  docker-compose.yml
CREATE  docker-compose.test.yml
CREATE  .env.example
CREATE  api/Dockerfile
CREATE  worker/Dockerfile
CREATE  nginx/nginx.conf
CREATE  api/tsconfig.json
CREATE  api/package.json
CREATE  api/src/app.ts
CREATE  api/src/errors/AppError.ts
CREATE  api/src/lib/logger.ts
```

### Steps
- [ ] Write `docker-compose.yml` — five services: api, worker, db, redis, nginx. Only nginx exposes port 80.
- [ ] Add health checks to db (`pg_isready`) and redis (`redis-cli ping`) with `depends_on` conditions.
- [ ] Write `docker-compose.test.yml` — overrides `DATABASE_URL` to a separate test database.
- [ ] Write `.env.example` with all required variables and placeholder values (no real secrets).
- [ ] Write `api/Dockerfile` — multi-stage build, `node:22-alpine`, non-root user, `npm ci`.
- [ ] Write `worker/Dockerfile` — same pattern as api.
- [ ] Write `nginx/nginx.conf` — proxy `/api/*` to `api:3000`, set `X-Forwarded-For`.
- [ ] Write `api/tsconfig.json` — `strict: true`, `noImplicitAny: true`, target `ES2022`.
- [ ] Write `api/src/errors/AppError.ts` — `AppError` class with `statusCode`, `code`, `Object.setPrototypeOf`; `isAppError` type guard; `globalErrorHandler` middleware.
- [ ] Write `api/src/lib/logger.ts` — Pino singleton, redact `req.headers.authorization`, `body.password`, `body.token`, `body.refreshToken`.
- [ ] Write `api/src/app.ts` — Express setup, mount `globalErrorHandler` as last middleware.

### Verify
- [ ] `docker compose up` — all five services start without errors.
- [ ] `docker compose exec api npx tsc --noEmit` — zero errors.
- [ ] `curl http://localhost/api/nonexistent` — returns `{ success: false, message: ..., code: 'INTERNAL_ERROR' }`.

**Workflow:** `/workflow set up Docker Compose stack with AppError and global error handler`

---

## Day 2 — Typed Task Routes with Zod Validation

**Commit:** `day-02: typed task routes with Zod validation`
**Goal:** Task route handlers typed and validated — no DB yet, but `tsc --noEmit` passes clean.

### Files
```
CREATE  api/src/routes/tasks.ts
MODIFY  api/src/app.ts   — mount tasks router at /tasks
```

### Steps
- [ ] Define Zod schemas: `TaskIdParamSchema` (UUID), `CreateTaskSchema`, `UpdateTaskSchema` (all fields optional, at least one).
- [ ] Write named handler functions: `getTask`, `createTask`, `updateTask`, `deleteTask` — fully typed `Request<Params, _, Body>` signatures.
- [ ] Stub responses with hardcoded data (no Prisma yet) — correct shape: `{ success: true, data: ... }`.
- [ ] All catch blocks call `next(err)` — no `res.json()` in catch.
- [ ] Mount router in `app.ts` at `/tasks`.

### Verify
- [ ] `npx tsc --noEmit` — zero errors.
- [ ] `POST /tasks` with missing `title` → `422` with `VALIDATION_ERROR` and field errors.
- [ ] `PATCH /tasks/not-a-uuid` → `422` from param validation.
- [ ] `GET /tasks/:id` → `200` with stub data shape.

**Workflow:** `/workflow implement typed task route handlers with Zod validation`

---

## Day 3 — Prisma Schema, Migration, Seed Data

**Commit:** `day-03: prisma schema, migration, seed data`
**Goal:** Database schema live; seed data queryable in Prisma Studio.

### Files
```
CREATE  api/prisma/schema.prisma
CREATE  api/prisma/seed.ts
CREATE  api/src/lib/prisma.ts
```

### Steps
- [ ] Write `schema.prisma` — User, Board, Task, AuditLog models; `TaskStatus` and `Priority` enums; all UUIDs; `@updatedAt` on Task.
- [ ] Write `api/src/lib/prisma.ts` — singleton `PrismaClient`, export named `prisma`.
- [ ] Run initial migration: `docker compose exec api npx prisma migrate dev --name init`.
- [ ] Write `seed.ts` — idempotent with `upsert`; bcrypt hash passwords at cost 12; create one user, two boards, three tasks.
- [ ] Run seed: `docker compose exec api npx prisma db seed`.
- [ ] Verify in Prisma Studio: `docker compose exec api npx prisma studio`.

### Verify
- [ ] `docker compose exec api npx tsc --noEmit` — zero errors.
- [ ] Prisma Studio shows User, Board, Task, AuditLog records from seed.
- [ ] `docker compose exec db psql -U postgres -d flowboard -c "\dt"` — all four tables present.

**Workflow:** `/workflow set up Prisma schema with migrations and seed data`

---

## Day 4 — Boards CRUD, Full Route Layer

**Commit:** `day-04: boards CRUD, full route layer`
**Goal:** Boards CRUD complete; task routes wired to Prisma; all routes testable via API client.

### Files
```
CREATE  api/src/routes/boards.ts
MODIFY  api/src/routes/tasks.ts   — replace stubs with real Prisma queries
MODIFY  api/src/app.ts            — mount boards router at /boards
```

### Steps
- [ ] Write Zod schemas: `BoardIdParamSchema`, `CreateBoardSchema` (name, min 1 max 100).
- [ ] Write board handlers: `listBoards`, `createBoard`, `getBoard`, `deleteBoard` — Prisma-backed.
- [ ] Replace task route stubs with real `prisma.task` queries.
- [ ] Add `SIGTERM` handler in `app.ts` calling `prisma.$disconnect()`.
- [ ] Confirm `SELECT` only required fields — never return `password` field from User.

### Verify
- [ ] `POST /boards` with `{ "name": "My Board" }` → `201` with board object.
- [ ] `GET /boards` → `200` with array.
- [ ] `DELETE /boards/:id` → `204`.
- [ ] `POST /tasks` with valid `boardId` → `201` with task object.
- [ ] `npx tsc --noEmit` — zero errors.

**Workflow:** `/workflow implement boards CRUD and wire task routes to Prisma`

---

## Day 5 — Auth Foundation, JWT Middleware, Route Protection

**Commit:** `week-01 complete: API, auth foundation, Prisma schema`
**Goal:** Registration and login return JWT tokens; all board and task routes require Bearer token.

### Files
```
CREATE  api/src/routes/auth.ts
CREATE  api/src/middleware/authenticate.ts
MODIFY  api/src/routes/boards.ts   — apply authenticate middleware
MODIFY  api/src/routes/tasks.ts    — apply authenticate middleware
MODIFY  api/src/app.ts             — mount auth router at /auth
```

### Steps
- [ ] Write `RegisterSchema` (email, password min 8) and `LoginSchema`.
- [ ] `POST /auth/register` — bcrypt hash at cost 12, create User, return `{ user, accessToken, refreshToken }`. Return `409` on duplicate email.
- [ ] `POST /auth/login` — `bcrypt.compare`, generic `401` for any failure (no user enumeration). Return `{ accessToken, refreshToken }`.
- [ ] Access token: `jwt.sign({ sub: userId, email }, JWT_SECRET, { expiresIn: '15m' })`.
- [ ] Refresh token: `jwt.sign({ sub: userId }, JWT_REFRESH_SECRET, { expiresIn: '7d' })`.
- [ ] Write `authenticate.ts` — `jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] })`, attach `req.user: JWTPayload`, throw `401` on failure.
- [ ] Apply `router.use(authenticate)` at the top of boards and tasks routers.
- [ ] Add required env var validation at startup (DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET, REDIS_HOST).

### Verify
- [ ] `POST /auth/register` with valid body → `201` with tokens.
- [ ] `POST /auth/register` with same email → `409 EMAIL_CONFLICT`.
- [ ] `POST /auth/login` with wrong password → `401 INVALID_CREDENTIALS`.
- [ ] `GET /boards` without token → `401 UNAUTHORIZED`.
- [ ] `GET /boards` with valid token → `200`.
- [ ] `npx tsc --noEmit` — zero errors.

**Workflow:** `/workflow implement auth register, login, and JWT authenticate middleware`

---

## Day 6 — Redis Client, Rate Limiter Middleware

**Commit:** `day-06: Redis client, rate limiter middleware`
**Goal:** ioredis wired; rate limiter on auth endpoints; Redis failure does not block traffic.

### Files
```
CREATE  api/src/lib/redis.ts
CREATE  api/src/middleware/rateLimiter.ts
MODIFY  api/src/routes/auth.ts   — apply rateLimiter to /login and /register
```

### Steps
- [ ] Write `api/src/lib/redis.ts` — ioredis singleton; `host: process.env.REDIS_HOST ?? 'redis'`; `port: Number(process.env.REDIS_PORT) || 6379` (use `||` not `??`); `redis.on('error', ...)` logs but does not crash.
- [ ] Write `rateLimiter.ts` — `redis.incr('rate:{ip}')`, if count === 1 set `redis.expire(key, 900)`, throw `429` if count > MAX_REQUESTS.
- [ ] Fail-open: catch Redis errors, log with Pino, call `next()`.
- [ ] Apply `rateLimiter` to `POST /auth/login` and `POST /auth/register` only — not globally.
- [ ] `app.set('trust proxy', 1)` in `app.ts` so `req.ip` returns client IP behind Nginx.

### Verify
- [ ] `docker compose exec redis redis-cli KEYS "rate:*"` — key appears after auth request.
- [ ] `docker compose exec redis redis-cli TTL "rate:127.0.0.1"` — shows ~900.
- [ ] Exceed limit → `429 RATE_LIMIT_EXCEEDED`.
- [ ] Stop redis container, make auth request → traffic passes through (fail-open).
- [ ] `npx tsc --noEmit` — zero errors.

**Workflow:** `/workflow implement Redis client singleton and rate limiter middleware`

---

## Day 7 — Refresh Token Rotation, Logout Endpoint

**Commit:** `day-07: refresh token rotation, logout endpoint`
**Goal:** Token rotation complete; replay attack returns 401; logout invalidates server-side session.

### Files
```
MODIFY  api/src/routes/auth.ts   — add /refresh and /logout handlers
```

### Steps
- [ ] On `POST /auth/login` and `POST /auth/register`: store refresh token in Redis — `redis.set('refresh:{userId}:{tokenId}', userId, 'EX', 604800)`.
- [ ] Write `POST /auth/refresh`:
  1. Verify token with `JWT_REFRESH_SECRET` and `{ algorithms: ['HS256'] }`.
  2. Extract `userId` and `tokenId` from payload.
  3. Check `redis.get('refresh:{userId}:{tokenId}')` — `401` if missing.
  4. `redis.del(...)` the old key before issuing the new pair.
  5. Generate new `tokenId` via `crypto.randomUUID()`, store new key, return new token pair.
- [ ] Write `POST /auth/logout` (requires `authenticate`):
  1. Parse `refreshToken` from request body with `RefreshSchema`.
  2. Call `jwt.verify(refreshToken, JWT_REFRESH_SECRET, { algorithms: ['HS256'] })` to extract `tokenId` (`jti` claim).
  3. `redis.del('refresh:{req.user.id}:{tokenId}')`.
  4. If token is already expired/invalid, skip the delete and return `204` — the session is effectively gone.
  5. Return `204 No Content`.

### Verify
- [ ] `POST /auth/refresh` with valid token → `200` with new token pair.
- [ ] `POST /auth/refresh` with same token again → `401 INVALID_TOKEN` (replay blocked).
- [ ] `POST /auth/logout` with `{ refreshToken }` body and Bearer header → `204`.
- [ ] `POST /auth/refresh` after logout → `401` (Redis key deleted).
- [ ] `docker compose exec redis redis-cli KEYS "refresh:*"` — key present after login, gone after logout.
- [ ] `npx tsc --noEmit` — zero errors.

**Workflow:** `/workflow implement refresh token rotation and logout endpoint`

---

## Day 8 — Redis Stream Events, Worker Consumer, AuditLog Integration

**Commit:** `day-08: Redis Stream events, worker consumer, AuditLog integration`
**Goal:** Every task mutation publishes to Redis Stream; Worker writes AuditLog; DLQ handles failures.

### Files
```
CREATE  api/src/lib/events.ts                 — publishTaskEvent (single-object param, fail-open)
MODIFY  api/src/routes/tasks.ts               — call publishTaskEvent after each mutation
CREATE  api/src/routes/auditLogs.ts           — GET /audit-logs (F-004)
MODIFY  api/src/app.ts                        — mount auditLogs router at /audit-logs
CREATE  worker/src/lib/logger.ts              — Pino singleton (worker is a separate container)
CREATE  worker/src/lib/prisma.ts              — Prisma Client singleton (worker-specific)
CREATE  worker/src/lib/redis.ts               — ioredis singleton (worker-specific)
CREATE  worker/src/index.ts                   — full XREADGROUP consumer loop
```

> **Note on handler consolidation:** `CREATED`, `UPDATED`, and `DELETED` all call `prisma.auditLog.create` with the same structure — only the `action` string differs. Per the coding-convention DRY rule (N files differing only by a string literal = one function with a parameter), these are implemented as a single `writeAuditLog(event)` function inside `worker/src/index.ts`. No separate `handlers/` directory is needed.

### Steps
- [ ] Write `api/src/lib/events.ts`:
  - Export `publishTaskEvent(event: { action, taskId, userId, payload })` — single-object parameter.
  - Calls `redis.xadd('tasks:events', '*', 'action', event.action, 'taskId', event.taskId, 'userId', event.userId, 'payload', JSON.stringify(event.payload), 'ts', String(Date.now()))`.
  - **Fail-open:** catches all Redis errors, logs at `warn`, never throws. The DB write already succeeded; the audit event is best-effort.
- [ ] Call `publishTaskEvent` in `tasks.ts` after every task `POST`, `PATCH`, and `DELETE` — after the DB write, before `res.json()`.
- [ ] Write `api/src/routes/auditLogs.ts` — `GET /audit-logs` with `authenticate` middleware; `prisma.auditLog.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' } })`; return `{ success: true, data: logs }`.
- [ ] Mount auditLogs router in `app.ts` at `/audit-logs`.
- [ ] Write `worker/src/lib/{logger,prisma,redis}.ts` — same singleton patterns as the API lib files; worker is a separate Docker container so it cannot import from `api/src/`.
- [ ] Write `worker/src/index.ts` — consumer loop:
  1. Create consumer group `audit-group` with `MKSTREAM`; ignore `BUSYGROUP` error.
  2. `XREADGROUP GROUP audit-group worker-1 COUNT 10 BLOCK 5000 STREAMS tasks:events >`.
  3. `parseFields(fields: string[]): TaskEvent` — convert the flat ioredis key/value array to a typed object.
  4. Validate `event.action` against `KNOWN_ACTIONS` Set at runtime (Redis data is untyped strings).
  5. `writeAuditLog(event)` — single function, calls `prisma.auditLog.create({ data: { userId, action, entity: 'Task', entityId: taskId } })`.
  6. `XACK` only after `writeAuditLog` succeeds.
  7. Retry up to 3 times on failure (`Map<streamId, number>` for in-memory retry count); after 3 failures push to `tasks:events:dlq` (Redis List, JSON), then `XACK`.
  8. DLQ push in its own try/catch — if it fails, log critical and still `XACK` to prevent PEL growth.
- [ ] Add `SIGTERM` handler (sets `running = false` to exit loop gracefully) and `unhandledRejection` handler in worker `index.ts`.

### Verify
- [ ] Create a task → `docker compose exec redis redis-cli XLEN tasks:events` shows count > 0.
- [ ] `docker compose exec redis redis-cli XINFO GROUPS tasks:events` — `audit-group` present, `name: audit-group`.
- [ ] `GET /audit-logs` with valid Bearer token → `200` with AuditLog rows (action, entity, entityId).
- [ ] `GET /audit-logs` without Bearer token → `401 UNAUTHORIZED`.
- [ ] Simulate Prisma failure in `writeAuditLog` (comment out DB temporarily) → message appears in `tasks:events:dlq` after 3 retries.
- [ ] `docker compose exec api npx tsc --noEmit` — zero errors.
- [ ] `docker compose exec worker npx tsc --noEmit` — zero errors.

**Workflow:** `/workflow implement publishTaskEvent, worker consumer loop, and AuditLog integration`

---

## Day 9 — Integration Test Suite

**Commit:** `day-09: integration test suite`
**Goal:** Full test suite covering happy paths and all required error cases per endpoint.

### Files
```
CREATE  api/tests/auth.test.ts
CREATE  api/tests/boards.test.ts
CREATE  api/tests/tasks.test.ts
CREATE  api/tests/auditLogs.test.ts
CREATE  api/tests/health.test.ts
```

### Steps
- [ ] **auth.test.ts**: register success, duplicate email (409), login success, wrong password (401), refresh success, replay attack (second refresh → 401), logout (204) — send `{ refreshToken }` in body with Bearer header, rate limit (429).
- [ ] **boards.test.ts**: list boards (200), create board (201), create with invalid name (422), get own board (200), get other user's board (403), delete own board (204), delete other user's board (403), all routes without token (401).
- [ ] **tasks.test.ts**: create task (201), create with missing title (422), get own task (200), get other user's task (403), update status (200), update with invalid status (422), update other user's task (403), delete own task (204), delete other user's task (403), all routes without token (401).
- [ ] **auditLogs.test.ts**: `GET /audit-logs` returns 200 with logs after task mutations; returns 401 without token; returns only the authenticated user's logs (not another user's).
- [ ] **health.test.ts**: `/health` returns 200 with `uptime`, `/ready` returns 200 with db and redis status.
- [ ] Each file: `beforeAll` registers test user via API, `afterAll` cleans up in FK-safe order (AuditLog → Task → Board → User) and calls `prisma.$disconnect()`.
- [ ] Second user registered inline for ownership conflict tests.

### Verify
- [ ] `docker compose -f docker-compose.test.yml exec api npx jest` — all tests pass.
- [ ] `docker compose -f docker-compose.test.yml exec api npx jest --coverage` — ≥ 80% lines AND ≥ 80% branches.

**Workflow:** `/tests` (invoke the tests skill for each route file)

---

## Day 10 — Week 2 Verification

**Commit:** `week-02 complete: Redis, worker, auth hardening, test suite`
**Goal:** All Week 1–2 milestones verified; coverage gate passes; `docker compose up` is clean.

### Steps
- [ ] `docker compose down -v && docker compose up --build` — all five services start healthy from scratch.
- [ ] `npx tsc --noEmit` — zero errors.
- [ ] `npx jest --coverage` — ≥ 80% lines AND ≥ 80% branches.
- [ ] `docker compose exec redis redis-cli KEYS "*"` — confirm `rate:*` and `refresh:*` key patterns exist after auth requests.
- [ ] `docker compose exec redis redis-cli XINFO GROUPS tasks:events` — `audit-group` present, pending count 0.
- [ ] Review all 7.1–7.6 Security Gate checklist items — mark any gaps.
- [ ] Fix any gaps found before committing.

---

## Day 11 — Helmet, CORS, Ownership Checks

**Commit:** `day-11: Helmet, CORS, ownership checks`
**Goal:** Security middleware stack applied in correct order; ownership checks return 403.

### Files
```
MODIFY  api/src/app.ts              — add helmet, cors, body limit, trust proxy in correct order
MODIFY  api/src/routes/boards.ts   — enforce 403 on ownership failure
MODIFY  api/src/routes/tasks.ts    — enforce 403 on ownership failure
```

### Steps
- [ ] Install and apply in `app.ts` in this exact order: `helmet()` → `cors({ origin: ALLOWED_ORIGINS.split(','), credentials: true })` → `express.json({ limit: '10kb' })` → `app.set('trust proxy', 1)` → pino-http → routes.
- [ ] `ALLOWED_ORIGINS` comes from `process.env.ALLOWED_ORIGINS` — never hardcoded, never `'*'`.
- [ ] Audit every board and task mutating handler: fetch resource first, check `resource.ownerId !== req.user.id` → throw `AppError('Forbidden', 403, 'FORBIDDEN')` before any DB write.
- [ ] `GET /boards/:id` and `GET /tasks/:id` — return `403` (not `404`) when resource exists but belongs to another user.

### Verify
- [ ] `curl -I http://localhost/api/health` — response includes `X-Content-Type-Options`, `X-Frame-Options`.
- [ ] `POST /boards` with body > 10kb → `413`.
- [ ] Access another user's board with valid token → `403 FORBIDDEN`.
- [ ] `npx tsc --noEmit` — zero errors.

**Workflow:** `/workflow add Helmet, CORS, and ownership check enforcement`

---

## Day 12 — Brute-Force Protection, Mass Assignment Prevention

**Commit:** `day-12: brute-force protection, mass assignment prevention`
**Goal:** Unknown fields stripped; stack traces absent in production; rate limit confirmed.

### Files
```
MODIFY  api/src/routes/tasks.ts    — add .strict() to body schemas
MODIFY  api/src/routes/boards.ts   — add .strict() to body schemas
MODIFY  api/src/routes/auth.ts     — add .strict() to body schemas
MODIFY  api/src/errors/AppError.ts — confirm production stack trace suppression
```

### Steps
- [ ] Add `.strict()` to every Zod body schema — unknown fields return `422` instead of being passed to Prisma.
- [ ] Confirm `CreateTaskSchema` does not accept `ownerId`, `userId`, or `isAdmin` — test with `POST /tasks` body including those fields.
- [ ] Confirm `globalErrorHandler` returns no `stack` property when `NODE_ENV=production`.
- [ ] Confirm no Prisma error messages leak in production error responses.
- [ ] Re-run rate limiter test — `POST /auth/login` returns `429` after limit.

### Verify
- [ ] `POST /tasks` with `{ "title": "x", "ownerId": "injected" }` → task created with server-assigned owner, `ownerId` not overridden.
- [ ] `NODE_ENV=production docker compose exec api ...` — error response has no `stack` field.
- [ ] `npx tsc --noEmit` — zero errors.

**Workflow:** `/workflow add mass assignment prevention and production error hardening`

---

## Day 13 — Pino Structured Logging

**Commit:** `day-13: Pino structured logging`
**Goal:** Every request logged; sensitive fields redacted; no console statements remain.

### Files
```
MODIFY  api/src/app.ts       — add pino-http middleware
MODIFY  api/src/lib/logger.ts — confirm redact config complete
MODIFY  worker/src/index.ts  — confirm Pino used throughout
```

### Steps
- [ ] Add `pino-http({ logger, customLogLevel })` to `app.ts` — logs method, path, status, response time on every request. 4xx → `warn`, 5xx → `error`.
- [ ] Grep for `console.log`, `console.error`, `console.warn` in `api/src/` and `worker/src/` — must find zero results.
- [ ] Confirm `logger.ts` redacts: `req.headers.authorization`, `body.password`, `body.token`, `body.refreshToken`.
- [ ] Worker logs at `info` on startup and on consumer group creation.
- [ ] Worker logs `{ streamId, action, taskId }` on every event processed.

### Verify
- [ ] `docker compose logs api` after making a request — JSON log entry with method, url, statusCode, responseTime visible.
- [ ] Make a login request — `authorization` header absent from logs.
- [ ] `grep -r "console\." api/src/ worker/src/` → no results.
- [ ] `npx tsc --noEmit` — zero errors.

**Workflow:** `/workflow implement Pino structured logging and replace all console statements`

---

## Day 14 — Health Checks, DLQ Documentation

**Commit:** `day-14: health checks, DLQ documentation`
**Goal:** `/health` and `/ready` endpoints live; `/ready` returns 503 when a dependency is down.

### Files
```
CREATE  api/src/routes/health.ts
MODIFY  api/src/app.ts   — mount health router (no authenticate middleware)
```

### Steps
- [ ] Write `GET /health` — returns `{ status: 'ok', uptime: process.uptime() }`. No auth. No DB/Redis calls.
- [ ] Write `GET /ready`:
  1. `await prisma.$queryRaw\`SELECT 1\`` — catch failure, mark db as `'error'`.
  2. `await redis.ping()` — catch failure, mark redis as `'error'`.
  3. If both pass → `200 { status: 'ready', db: 'ok', redis: 'ok' }`.
  4. If either fails → `503 { success: false, message: 'Service not ready', code: 'NOT_READY' }`.
- [ ] Mount health router before `authenticate` — health endpoints must not require a token.
- [ ] Confirm DLQ format is documented in `.claude/rules/redis-and-events.md` (already done — verify).

### Verify
- [ ] `curl http://localhost/api/health` → `200 { status: 'ok', uptime: N }`.
- [ ] `curl http://localhost/api/ready` → `200 { status: 'ready', db: 'ok', redis: 'ok' }`.
- [ ] `docker compose stop db` → `curl /api/ready` → `503`.
- [ ] `docker compose start db` → `/api/ready` recovers to `200`.
- [ ] `npx tsc --noEmit` — zero errors.

**Workflow:** `/workflow implement health and readiness endpoints`

---

## Day 15 — Security Gate Self-Review

**Commit:** `week-03 complete: OWASP hardening, production patterns, Security Gate ready`
**Goal:** Every Security Gate checklist item verified; trainer notified.

### Steps

**Repository & Build**
- [ ] All 15 commits in git history with exact tags — `git log --oneline`.
- [ ] `docker compose up --build` — all five services start from scratch without errors.
- [ ] `npx tsc --noEmit` — zero errors.
- [ ] `grep -r "JWT_SECRET\|DATABASE_URL\|password123" api/src/ worker/src/` — no hardcoded secrets.
- [ ] `.env.example` has all required vars with placeholder values.

**Authentication & Authorization**
- [ ] Register hashes password with bcrypt cost 12+ — confirm in `auth.ts`.
- [ ] Login returns `accessToken` (15m) and `refreshToken` (7d) — check `expiresIn` values.
- [ ] Refresh rotation: old token deleted before new pair issued — verify `redis.del` call order.
- [ ] Replay attack: same refresh token used twice → second returns `401` — test manually.
- [ ] Logout: `redis.del` called; subsequent refresh → `401` — test manually.
- [ ] All board/task routes → `401` without token, `403` for wrong owner.

**Input Validation**
- [ ] Every body-accepting route has a Zod schema with `.strict()`.
- [ ] UUID path params validated.
- [ ] `POST /tasks` with `{ "ownerId": "fake" }` → field stripped from DB write.

**Security Middleware**
- [ ] Helmet headers in response — `curl -I`.
- [ ] CORS `origin` reads from `ALLOWED_ORIGINS` — grep `app.ts`.
- [ ] Body > 10kb → `413`.
- [ ] Rate limiter → `429` on auth endpoints.
- [ ] `NODE_ENV=production` → no stack trace in error response.

**Redis**
- [ ] `KEYS "rate:*"` visible with TTL 900.
- [ ] `KEYS "refresh:*"` visible with TTL 604800.
- [ ] `XLEN tasks:events` > 0 after task mutations.
- [ ] Rate limiter Redis failure → fail-open, traffic passes.

**Worker & Audit Log**
- [ ] Worker starts, connects to stream, logs startup.
- [ ] `XINFO GROUPS tasks:events` — `audit-group` exists.
- [ ] AuditLog row created for create, update, delete — check DB.
- [ ] XACK called after successful processing.
- [ ] DLQ entries appear after forced handler failure.

**Tests**
- [ ] `npx jest --coverage` — ≥ 80% lines AND ≥ 80% branches.
- [ ] All Security Gate required test cases present (see `testing.md`).

**Observability**
- [ ] `/health` → `200`.
- [ ] `/ready` → `200` up, `503` when dep stopped.
- [ ] `authorization` and `password` absent from logs.

**Verbal Prep**
- [ ] Walk through: *"What happens from PATCH /tasks/:id hitting Nginx to AuditLog written?"*
- [ ] Explain: token rotation, replay attack prevention, fail-open rate limiter, DLQ retry logic.
- [ ] Notify trainer — Security Gate ready.

**Workflow:** `/security` (run full OWASP audit before notifying trainer)
