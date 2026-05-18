# FlowBoard — Product Requirements Document

> Node.js Engineering Program — Part 2 | Stratpoint Global Outsourcing
> Source of truth for all features, acceptance criteria, and API contracts.
> Agents and skills treat this document as the authoritative definition of "done."

---

## 1. Product Overview

### 1.1 Vision

FlowBoard is a production-grade task management REST API built as a capstone project for Part 2 of Stratpoint's Node.js Engineering Program. It demonstrates every technology and engineering discipline introduced in the program: TypeScript strict mode, Docker containerization, PostgreSQL via Prisma, Redis for sessions and event streaming, JWT authentication, background job processing, OWASP security hardening, and integration-tested code.

### 1.2 Goal

By Day 15, FlowBoard must pass the **Security Gate** — a live review where the trainer:
1. Runs `docker compose up` and confirms all five services start without manual intervention
2. Executes the full integration test suite and confirms ≥ 80% coverage
3. Asks the trainee to explain every implementation decision verbally

### 1.3 Success Criteria

FlowBoard is complete when:
- All 15 daily commits exist in git history with the exact milestone tags
- `docker compose up` starts all five services cleanly
- `npx tsc --noEmit` passes with zero errors
- `npx jest --coverage` shows ≥ 80% lines and ≥ 80% branches
- Every item in the Security Gate checklist (Section 7) is checked
- The trainee can answer: *"Walk me through what happens from the moment a `PATCH /tasks/:id` request hits Nginx to the moment the AuditLog row is written."*

---

## 2. System Architecture

### 2.1 Services

| Service | Technology | Responsibility | Internal Port |
|---------|-----------|----------------|--------------|
| `api` | Node.js 22 LTS / TypeScript / Express 4 | Handle all HTTP requests, validate input, run business logic, publish events | 3000 |
| `worker` | Node.js 22 LTS / TypeScript | Consume Redis Stream events, write AuditLog records, handle retries and DLQ | — (no HTTP) |
| `db` | PostgreSQL 16 | Primary relational data store | 5432 |
| `redis` | Redis 7 | Rate limiting, refresh token store, event stream (`tasks:events`) | 6379 |
| `nginx` | Nginx Alpine | Reverse proxy — forwards `/api/*` to api container | 80 (host-exposed) |

Only `nginx` exposes a port to the host. All other services communicate on the internal Docker network.

### 2.2 End-to-End Request Flow

Example: `PATCH /tasks/:id`

```
Client
  │
  ▼
Nginx :80  ──────────────────────────────────────────────────────────────────────────────
  │  proxy_pass → api:3000
  ▼
authenticate middleware  ──  jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] })
  │  attaches req.user = { id, email }
  ▼
Zod validation  ──  TaskIdParamSchema.parse(req.params) + UpdateTaskSchema.parse(req.body)
  │
  ▼
Ownership check  ──  task.userId === req.user.id  →  403 if mismatch
  │
  ▼
prisma.task.update(...)  ──  PostgreSQL write
  │
  ▼
publishTaskEvent(TASK_UPDATED, taskId, userId, payload)  ──  redis.xadd('tasks:events', ...)
  │
  ▼
res.json({ success: true, data: updatedTask })  ──  immediate response

  (async, separately)
Worker container
  │
  ▼
redis.xreadgroup('GROUP', 'audit-group', 'worker-1', ...)  ──  reads from tasks:events
  │
  ▼
prisma.auditLog.create(...)  ──  writes AuditLog row
  │
  ▼
redis.xack('tasks:events', 'audit-group', streamId)
```

---

## 3. Data Model

### 3.1 Entities

```
User ──< Board ──< Task
User ──< AuditLog
```

### 3.2 Schema

```prisma
model User {
  id        String     @id @default(uuid())
  email     String     @unique
  password  String                          // bcrypt hash, never plaintext
  createdAt DateTime   @default(now())
  boards    Board[]
  auditLogs AuditLog[]
}

model Board {
  id        String   @id @default(uuid())
  name      String
  ownerId   String
  owner     User     @relation(fields: [ownerId], references: [id])
  tasks     Task[]
  createdAt DateTime @default(now())
}

model Task {
  id          String     @id @default(uuid())
  title       String
  description String?
  status      TaskStatus @default(TODO)
  priority    Priority   @default(MEDIUM)
  boardId     String
  board       Board      @relation(fields: [boardId], references: [id])
  createdAt   DateTime   @default(now())
  updatedAt   DateTime   @updatedAt
}

model AuditLog {
  id        String   @id @default(uuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id])
  action    String                          // 'CREATED' | 'UPDATED' | 'DELETED'
  entity    String                          // 'Task'
  entityId  String                          // task UUID
  createdAt DateTime @default(now())
}

enum TaskStatus { TODO  IN_PROGRESS  REVIEW  DONE }
enum Priority   { LOW   MEDIUM       HIGH }
```

---

## 4. Feature Specifications

---

### F-001 — Authentication

**Delivered:** Day 5 (foundation), Day 7 (token rotation)
**Commit tags:** `week-01 complete`, `day-07: refresh token rotation, logout endpoint`

#### Description
Users register with an email and password. On login, they receive a short-lived access token and a long-lived refresh token. All board and task endpoints require a valid Bearer token. Sessions are managed via Redis.

#### Endpoints

| Method | Path | Auth | Day |
|--------|------|------|-----|
| POST | `/auth/register` | None | 5 |
| POST | `/auth/login` | None | 5 |
| POST | `/auth/refresh` | None (uses refresh token in body) | 7 |
| POST | `/auth/logout` | Bearer token | 7 |

#### Request / Response Contracts

**POST /auth/register**
```
Request body:
{
  "email": string (valid email format),
  "password": string (min 8 characters)
}

Response 201:
{
  "success": true,
  "data": {
    "user": { "id": UUID, "email": string },
    "accessToken": string,
    "refreshToken": string
  }
}

Error 409 — duplicate email:
{ "success": false, "message": "Email already registered", "code": "EMAIL_CONFLICT" }

Error 422 — validation failure:
{ "success": false, "message": "Validation failed", "code": "VALIDATION_ERROR", "errors": { ... } }
```

**POST /auth/login**
```
Request body:
{
  "email": string,
  "password": string
}

Response 200:
{
  "success": true,
  "data": {
    "accessToken": string,
    "refreshToken": string
  }
}

Error 401 — wrong credentials (generic — no user enumeration):
{ "success": false, "message": "Invalid credentials", "code": "INVALID_CREDENTIALS" }

Error 429 — rate limit exceeded:
{ "success": false, "message": "Too many requests", "code": "RATE_LIMIT_EXCEEDED" }
```

**POST /auth/refresh**
```
Request body:
{ "refreshToken": string }

Response 200:
{
  "success": true,
  "data": {
    "accessToken": string,
    "refreshToken": string    // new token — old token is now invalid
  }
}

Error 401 — token invalid, expired, or already used (replay attack):
{ "success": false, "message": "Invalid or expired token", "code": "INVALID_TOKEN" }
```

**POST /auth/logout**
```
Headers: Authorization: Bearer <accessToken>

Request body:
{ "refreshToken": string }

Response 204 — no body

Error 401 — no/invalid Bearer token:
{ "success": false, "message": "Unauthorized", "code": "UNAUTHORIZED" }
```

#### Acceptance Criteria

- [ ] `POST /auth/register` hashes the password with bcrypt, cost factor 12+. Password is never stored in plaintext.
- [ ] `POST /auth/login` returns `accessToken` (JWT, 15 min TTL) and `refreshToken` (JWT, 7 day TTL).
- [ ] Login failure returns the same generic message regardless of whether the email or password is wrong (no user enumeration).
- [ ] `POST /auth/refresh` deletes the old refresh token from Redis **before** issuing the new pair (rotation window closed).
- [ ] Using a rotated (already-used) refresh token returns `401` — replay attack blocked.
- [ ] `POST /auth/logout` accepts `refreshToken` in the request body; verifies the JWT to extract `tokenId`; deletes `refresh:{userId}:{tokenId}` from Redis. Subsequent refresh attempts with that token return `401`.
- [ ] Rate limiter on `/auth/login` and `/auth/register` returns `429` after the configured request limit.
- [ ] Rate limiter fails open — Redis failure does not block traffic.

---

### F-002 — Board Management

**Delivered:** Day 4
**Commit tag:** `day-04: boards CRUD, full route layer`

#### Description
Users create and manage boards. Each board belongs to one owner. Only the owner can read their boards or delete them.

#### Endpoints

| Method | Path | Auth | Ownership |
|--------|------|------|-----------|
| GET | `/boards` | Bearer | Returns only boards owned by `req.user.id` |
| POST | `/boards` | Bearer | Sets `ownerId = req.user.id` |
| GET | `/boards/:id` | Bearer | 403 if not owner |
| DELETE | `/boards/:id` | Bearer | 403 if not owner |

#### Request / Response Contracts

**GET /boards**
```
Response 200:
{ "success": true, "data": [ { "id": UUID, "name": string, "ownerId": UUID, "createdAt": ISO8601 }, ... ] }
```

**POST /boards**
```
Request body:
{ "name": string (min 1, max 100) }

Response 201:
{ "success": true, "data": { "id": UUID, "name": string, "ownerId": UUID, "createdAt": ISO8601 } }
```

**GET /boards/:id**
```
Response 200:
{ "success": true, "data": { "id": UUID, "name": string, "ownerId": UUID, "tasks": [...], "createdAt": ISO8601 } }

Error 403: { "success": false, "message": "Forbidden", "code": "FORBIDDEN" }
Error 404: { "success": false, "message": "Board not found", "code": "BOARD_NOT_FOUND" }
```

**DELETE /boards/:id**
```
Response 204 — no body

Error 403: { "success": false, "message": "Forbidden", "code": "FORBIDDEN" }
Error 404: { "success": false, "message": "Board not found", "code": "BOARD_NOT_FOUND" }
```

#### Acceptance Criteria

- [ ] `GET /boards` returns only boards where `ownerId = req.user.id`. Other users' boards are never returned.
- [ ] `POST /boards` sets `ownerId` from `req.user.id` — not from the request body.
- [ ] `GET /boards/:id` returns `403` (not `404`) when the board exists but belongs to a different user.
- [ ] `DELETE /boards/:id` returns `403` when the board belongs to a different user.
- [ ] All board routes return `401` when no Bearer token is provided.
- [ ] Board name is validated with Zod before reaching Prisma.

---

### F-003 — Task Management

**Delivered:** Day 2 (typed routes), Day 4 (wired to router), Day 5 (auth protected)
**Commit tags:** `day-02`, `day-04`, `week-01 complete`

#### Description
Full CRUD for tasks. Tasks belong to a board. All mutations are ownership-enforced and trigger an async audit event via Redis Stream.

#### Endpoints

| Method | Path | Auth | Ownership |
|--------|------|------|-----------|
| GET | `/tasks/:id` | Bearer | 403 if not owner |
| POST | `/tasks` | Bearer | Sets task owner from `req.user.id` |
| PATCH | `/tasks/:id` | Bearer | 403 if not owner |
| DELETE | `/tasks/:id` | Bearer | 403 if not owner |

#### Request / Response Contracts

**GET /tasks/:id**
```
Response 200:
{
  "success": true,
  "data": {
    "id": UUID,
    "title": string,
    "description": string | null,
    "status": "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE",
    "priority": "LOW" | "MEDIUM" | "HIGH",
    "boardId": UUID,
    "createdAt": ISO8601,
    "updatedAt": ISO8601
  }
}
```

**POST /tasks**
```
Request body:
{
  "title": string (min 1, max 255),
  "description": string (optional),
  "priority": "LOW" | "MEDIUM" | "HIGH" (default: "MEDIUM"),
  "boardId": UUID (required)
}

Response 201:
{ "success": true, "data": { ...task } }

Error 422 — validation:
{ "success": false, "message": "Validation failed", "code": "VALIDATION_ERROR", "errors": { ... } }
```

**PATCH /tasks/:id**
```
Request body (all fields optional — at least one required):
{
  "title": string (optional, min 1, max 255),
  "description": string (optional),
  "status": "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE" (optional),
  "priority": "LOW" | "MEDIUM" | "HIGH" (optional)
}

Response 200:
{ "success": true, "data": { ...updatedTask } }
```

**DELETE /tasks/:id**
```
Response 204 — no body
```

#### Acceptance Criteria

- [ ] All task routes return `401` without a valid Bearer token.
- [ ] `GET /tasks/:id` returns `403` when the task's board owner is not `req.user.id`.
- [ ] `POST /tasks` validates body with Zod — unknown fields are stripped before reaching Prisma.
- [ ] `POST /tasks` does not accept `ownerId` or `userId` from the request body — these are server-assigned.
- [ ] `PATCH /tasks/:id` validates that `status` is a valid `TaskStatus` enum value — invalid value returns `422`.
- [ ] `PATCH /tasks/:id` allows partial updates — not all fields are required.
- [ ] `DELETE /tasks/:id` returns `403` when task belongs to a different user.
- [ ] Every task mutation (`POST`, `PATCH`, `DELETE`) publishes an event to `tasks:events` Redis Stream.
- [ ] `npx tsc --noEmit` passes on all route handlers — all params and bodies are Zod-inferred typed.

---

### F-004 — Async Event Processing & Audit Log

**Delivered:** Day 8
**Commit tag:** `day-08: Redis Stream events, worker consumer, AuditLog integration`

#### Description
Every task mutation publishes an event to the `tasks:events` Redis Stream. The Worker service (separate container, no HTTP server) consumes events via a consumer group, writes an `AuditLog` record to PostgreSQL for each event, and acknowledges processing. Failed events are retried up to 3 times and then moved to a dead-letter queue.

#### Endpoints

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| GET | `/audit-logs` | Bearer | Returns audit logs owned by `req.user.id` only |

**GET /audit-logs**
```
Response 200:
{
  "success": true,
  "data": [
    {
      "id": UUID,
      "action": "CREATED" | "UPDATED" | "DELETED",
      "entity": "Task",
      "entityId": UUID,
      "createdAt": ISO8601
    },
    ...
  ]
}
```

#### Event Contract (Redis Stream: `tasks:events`)

| Field | Type | Value |
|-------|------|-------|
| `action` | string | `CREATED` \| `UPDATED` \| `DELETED` |
| `taskId` | string | UUID of the task |
| `userId` | string | UUID of the authenticated user |
| `payload` | string | JSON-encoded changed fields |
| `ts` | string | Unix timestamp in ms |

#### Dead-Letter Queue Contract (Redis List: `tasks:events:dlq`)

Each entry is a JSON string:
```json
{
  "streamId": "<Redis stream entry ID>",
  "action": "CREATED | UPDATED | DELETED",
  "taskId": "<UUID>",
  "userId": "<UUID>",
  "payload": "<original payload string>",
  "ts": "<original timestamp>",
  "failedAt": "<ISO 8601>",
  "retries": 3,
  "lastError": "<error message>"
}
```

#### Acceptance Criteria

- [ ] `publishTaskEvent` is called after every task `POST`, `PATCH`, and `DELETE` — not just create.
- [ ] Worker starts without errors and creates consumer group `audit-group` with `MKSTREAM` on startup.
- [ ] Worker reads via `XREADGROUP GROUP audit-group worker-1 COUNT 10 BLOCK 5000`.
- [ ] `AuditLog` row is written to PostgreSQL for every `CREATED`, `UPDATED`, and `DELETED` event.
- [ ] `XACK` is called **after** the `AuditLog` write succeeds — not before.
- [ ] If Prisma throws during AuditLog write, the message is **not** acknowledged — it re-enters the retry queue.
- [ ] After 3 consecutive failures, the message is pushed to `tasks:events:dlq` and then `XACK`ed.
- [ ] Messages are never silently dropped.
- [ ] `GET /audit-logs` returns only logs where `userId = req.user.id`.
- [ ] `GET /audit-logs` returns `401` without a valid Bearer token.

---

### F-005 — Rate Limiting

**Delivered:** Day 6
**Commit tag:** `day-06: Redis client, rate limiter middleware`

#### Description
Auth endpoints are protected against brute-force attacks via a Redis-backed rate limiter. The limiter tracks requests per IP. If Redis is unavailable, the limiter fails open (does not block traffic).

#### Acceptance Criteria

- [ ] Rate limiter middleware is applied **only** to `POST /auth/login` and `POST /auth/register`.
- [ ] After the configured request limit is exceeded, subsequent requests return `429`.
- [ ] Rate limit key pattern: `rate:{ip}` with TTL of 900 seconds (15 minutes).
- [ ] Redis client error does not crash the process — error is logged, `next()` is called.
- [ ] `app.set('trust proxy', 1)` is set so `req.ip` returns the real client IP behind Nginx.

---

### F-006 — Security Hardening

**Delivered:** Days 11–12
**Commit tags:** `day-11: Helmet, CORS, ownership checks`, `day-12: brute-force protection, mass assignment prevention`

#### Description
FlowBoard implements the OWASP API Security Top 10 controls relevant to this service. Security middleware is applied in a defined order in `app.ts`. Input sanitization prevents mass assignment. Production builds strip stack traces from error responses.

#### Security Middleware Stack (app.ts order)

```
1. helmet()
2. cors({ origin: process.env.ALLOWED_ORIGINS?.split(','), credentials: true })
3. express.json({ limit: '10kb' })
4. app.set('trust proxy', 1)
5. pino-http  (request logging)
6. route-level: rateLimiter on POST /auth/login and POST /auth/register
```

#### Acceptance Criteria

- [ ] `helmet()` applied — `X-Content-Type-Options`, `X-Frame-Options`, `Strict-Transport-Security` present in response headers.
- [ ] CORS `origin` is not `'*'` — reads from `process.env.ALLOWED_ORIGINS`.
- [ ] Request body larger than 10kb returns `413`.
- [ ] `POST /tasks` with body `{ "title": "x", "isAdmin": true, "ownerId": "other-id" }` — extra fields are stripped, not stored.
- [ ] `NODE_ENV=production` — error responses contain no stack trace, no Prisma error detail.
- [ ] All board and task ownership checks return `403` (not `404`) when resource belongs to a different user.
- [ ] Failed login rate limit triggers `429` after N attempts within the window.
- [ ] No secrets hardcoded in source — all from env vars. `.env` is gitignored.
- [ ] `jwt.verify` always called with `{ algorithms: ['HS256'] }`.

---

### F-007 — Observability

**Delivered:** Days 13–14
**Commit tags:** `day-13: Pino structured logging`, `day-14: health checks, DLQ documentation`

#### Description
Every HTTP request is logged via `pino-http`. Sensitive fields are redacted at the logger level. The API exposes `/health` (liveness) and `/ready` (dependency check) endpoints for monitoring.

#### Endpoints

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| GET | `/health` | None | Liveness — always responds if process is running |
| GET | `/ready` | None | Readiness — checks DB and Redis connectivity |

**GET /health**
```
Response 200:
{ "status": "ok", "uptime": <number in seconds> }
```

**GET /ready**
```
Response 200 — all dependencies healthy:
{ "status": "ready", "db": "ok", "redis": "ok" }

Response 503 — dependency unavailable:
{ "success": false, "message": "Service not ready", "code": "NOT_READY" }
```

#### Acceptance Criteria

- [ ] No `console.log`, `console.error`, or `console.warn` anywhere in `api/src/` or `worker/src/`.
- [ ] `pino-http` middleware logs every request: method, path, status code, response time.
- [ ] `req.headers.authorization` does not appear in any log output (redacted).
- [ ] `body.password` does not appear in any log output (redacted).
- [ ] `GET /health` returns `200` with `uptime` when the process is running.
- [ ] `GET /ready` returns `200` when both PostgreSQL (`SELECT 1`) and Redis (`PING`) succeed.
- [ ] `GET /ready` returns `503` when PostgreSQL or Redis is unreachable (tested by stopping the container).
- [ ] Log level is controlled by `LOG_LEVEL` env var. Defaults to `info`.

---

## 5. Non-Functional Requirements

| Requirement | Specification |
|-------------|--------------|
| **TypeScript** | Strict mode on. Zero `any`. All function signatures annotated. `npx tsc --noEmit` = 0 errors. |
| **Test coverage** | ≥ 80% lines AND ≥ 80% branches via `npx jest --coverage`. |
| **Containerization** | All services run in Docker. Nothing runs outside Docker. `docker compose up` starts everything. |
| **Startup** | No manual intervention required after `docker compose up`. Services are healthy-checked. |
| **No secrets in source** | All sensitive values from env vars. `.env` gitignored. `.env.example` documents all vars. |
| **Response time** | No explicit SLA for training scope. No blocking I/O on the event loop. |
| **Error format** | All errors: `{ success: false, message, code }`. No stack traces in `NODE_ENV=production`. |
| **Request validation** | Every route accepting input has a Zod schema. UUID path params validated. Unknown fields stripped. |

---

## 6. Implementation Milestones

| Week | Day | Deliverable | Commit Tag |
|------|-----|-------------|------------|
| 1 | 1 | Docker Compose stack running; AppError class; globalErrorHandler wired into app.ts; AI context file configured | `day-01: environment setup, AppError, global error handler` |
| 1 | 2 | Typed Express route handlers for tasks (GET, POST, PATCH, DELETE); Zod schemas; `tsc --noEmit` passes | `day-02: typed task routes with Zod validation` |
| 1 | 3 | Prisma schema (User, Board, Task, AuditLog, enums); migration runs; seed loads; Prisma Studio confirms records | `day-03: prisma schema, migration, seed data` |
| 1 | 4 | Boards CRUD complete; all task routes wired to router and tested in API client | `day-04: boards CRUD, full route layer` |
| 1 | 5 | `/auth/register` and `/auth/login` return JWT tokens; `authenticate` middleware protects board and task routes; unauthenticated → 401 | `week-01 complete: API, auth foundation, Prisma schema` |
| 2 | 6 | ioredis client; rate limiter middleware on auth endpoints; Redis failure handled gracefully | `day-06: Redis client, rate limiter middleware` |
| 2 | 7 | `/auth/refresh` with token rotation; `/auth/logout` deletes Redis key; replay attack → 401 | `day-07: refresh token rotation, logout endpoint` |
| 2 | 8 | `publishTaskEvent` publishes to `tasks:events`; Worker consumer loop via XREADGROUP; AuditLog written; XACK after success; DLQ after 3 retries | `day-08: Redis Stream events, worker consumer, AuditLog integration` |
| 2 | 9 | Integration tests for all endpoints; ≥ 1 happy-path + 1 error-path per endpoint | `day-09: integration test suite` |
| 2 | 10 | Coverage ≥ 80% lines and branches; all Week 1–2 milestones verified | `week-02 complete: Redis, worker, auth hardening, test suite` |
| 3 | 11 | Helmet; CORS restricted; body size limit 10kb; trust proxy; ownership checks return 403 | `day-11: Helmet, CORS, ownership checks` |
| 3 | 12 | Brute-force protection; mass assignment prevention (Zod strict); no stack traces in production | `day-12: brute-force protection, mass assignment prevention` |
| 3 | 13 | Pino logger; all console.log replaced; pino-http on every request; Authorization and password redacted | `day-13: Pino structured logging` |
| 3 | 14 | `/health` and `/ready` endpoints; `/ready` returns 503 when dependency is down; DLQ format documented | `day-14: health checks, DLQ documentation` |
| 3 | 15 | Security Gate self-review checklist completed; trainer notified | `week-03 complete: OWASP hardening, production patterns, Security Gate ready` |

---

## 7. Security Gate Checklist

This is the final acceptance test. Every item must be verifiable against the running system.

### 7.1 Repository & Build
- [ ] All 15 daily commits in git history with exact commit tags
- [ ] `docker compose up` starts all five services without manual steps
- [ ] `npx tsc --noEmit` → zero TypeScript errors
- [ ] No hardcoded secrets — all sensitive values from env vars
- [ ] `.env.example` is current with all required variables and placeholder values

### 7.2 Authentication & Authorization
- [ ] Register creates user with bcrypt hash, cost factor 12+
- [ ] Login returns `accessToken` (15 min) and `refreshToken` (7 days)
- [ ] Refresh issues new token pair and invalidates old token in Redis
- [ ] Replay attack: same refresh token used twice → second use returns `401`
- [ ] Logout accepts `refreshToken` in request body; deletes `refresh:{userId}:{tokenId}` from Redis
- [ ] All board and task routes require Bearer token → `401` without it
- [ ] Accessing another user's resource returns `403`

### 7.3 Input Validation
- [ ] Every body-accepting route has a Zod schema
- [ ] Path param IDs validated as UUIDs
- [ ] Invalid body → `422` with descriptive message
- [ ] `req.body` never spread directly into Prisma
- [ ] Unknown fields stripped (not passed through)

### 7.4 Security Middleware
- [ ] Helmet headers present in responses (`X-Content-Type-Options`, etc.)
- [ ] CORS restricted to `ALLOWED_ORIGINS` env var — not `'*'`
- [ ] Body > 10kb → `413`
- [ ] Rate limiter → `429` after limit on auth endpoints
- [ ] No stack traces in `NODE_ENV=production` error responses

### 7.5 Redis Integration
- [ ] Rate limit keys `rate:{ip}` visible in Redis CLI with TTL 900
- [ ] Refresh token keys `refresh:{userId}:{tokenId}` have TTL 604800
- [ ] `tasks:events` stream has entries after task mutations (`XLEN tasks:events > 0`)
- [ ] Redis failure in rate limiter → traffic not blocked

### 7.6 Worker & Audit Log
- [ ] Worker starts and connects to stream without errors
- [ ] Consumer group `audit-group` exists (`XINFO GROUPS tasks:events`)
- [ ] AuditLog row created for every task create, update, and delete
- [ ] XACK called after successful processing
- [ ] Failed messages → DLQ after 3 retries
- [ ] DLQ key format documented: `tasks:events:dlq`, Redis List, JSON entries

### 7.7 Tests
- [ ] Test command: `docker compose -f docker-compose.test.yml exec api npx jest`
- [ ] Coverage ≥ 80% lines AND ≥ 80% branches
- [ ] Auth: register success, duplicate email, login success, wrong password, refresh, replay attack, logout
- [ ] Tasks: create success, create validation error, get 404, update 403 wrong owner, delete 404
- [ ] Rate limiter: 429 after limit exceeded
- [ ] Health: `/health` 200, `/ready` 200

### 7.8 Observability
- [ ] `/health` → `200 { status: 'ok', uptime: N }`
- [ ] `/ready` → `200 { status: 'ready', db: 'ok', redis: 'ok' }` when deps are up
- [ ] `/ready` → `503` when DB or Redis stopped
- [ ] Every request logged: method, path, status, duration
- [ ] `authorization` header redacted in logs
- [ ] `password` field redacted in logs

---

## 8. Glossary

| Term | Definition |
|------|-----------|
| Access Token | Short-lived JWT (15 min). Sent in `Authorization: Bearer` on every protected request. |
| Refresh Token | Long-lived JWT (7 days). Used only to get a new token pair. Stored in Redis as `refresh:{userId}:{tokenId}`. Invalidated on use. |
| Token Rotation | On refresh: old token deleted from Redis, new pair issued. Reuse of old token → 401. |
| Consumer Group | Redis Streams feature allowing multiple consumers to share a stream without duplicate processing. `audit-group` in FlowBoard. |
| XREADGROUP | Redis command the Worker uses to read events as a named consumer. `>` means undelivered messages only. |
| XACK | Redis command to acknowledge successful message processing. Removes it from the pending entries list. |
| Dead-Letter Queue | Redis List at `tasks:events:dlq`. Events that failed 3 times are pushed here for operator inspection. |
| AppError | Custom error class extending `Error`. Carries `statusCode` (HTTP) and `code` (machine-readable string). |
| Global Error Handler | Last Express middleware. Catches all `next(err)` calls. Returns standard `{ success, message, code }` shape. |
| Ownership Check | Handler-level check: `req.user.id === resource.ownerId`. Mismatch → 403. Always before the DB write. |
| Security Gate | Final trainer review. Live system must pass all checklist items. Trainee must explain every decision verbally. |
| Fail-Open | When Redis is unavailable in the rate limiter, traffic passes through (not blocked). Error is logged. |
