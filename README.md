# FlowBoard — Task Management REST API

![Node.js](https://img.shields.io/badge/Node.js-22_LTS-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x_strict-3178C6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.x-000000?logo=express&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-5.x-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-3.x_Validation-3E67B1?logo=zod&logoColor=white)
![JWT](https://img.shields.io/badge/JWT-Auth-000000?logo=jsonwebtokens&logoColor=white)
![Jest](https://img.shields.io/badge/Jest-29.x_Testing-C21325?logo=jest&logoColor=white)
![Supertest](https://img.shields.io/badge/Supertest-Integration_Tests-009688?logo=testcafe&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Nginx](https://img.shields.io/badge/Nginx-Reverse_Proxy-009639?logo=nginx&logoColor=white)

> **A production-grade task management REST API — Express + Prisma + PostgreSQL + Redis, with JWT auth, token rotation, Redis Stream event processing, async audit logging, and OWASP-hardened security.**

---

## Architecture

FlowBoard runs as five Docker services orchestrated by Docker Compose.

| Service  | Technology                        | Responsibility                                                    | Port            |
| -------- | --------------------------------- | ----------------------------------------------------------------- | --------------- |
| `api`    | Node.js 22 / TypeScript / Express | HTTP requests, input validation, business logic, event publishing | 3000 (internal) |
| `worker` | Node.js 22 / TypeScript           | Redis Stream consumer, AuditLog writes, retry/DLQ logic           | —               |
| `db`     | PostgreSQL 16                     | Primary relational data store                                     | 5432 (internal) |
| `redis`  | Redis 7                           | Rate limiting, refresh token store, event stream                  | 6379 (internal) |
| `nginx`  | Nginx Alpine                      | Reverse proxy — forwards `/api/*` to api container                | **80 (host)**   |

Only Nginx is exposed to the host. All other services communicate on the internal Docker network.

---

## Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) 24+ (includes Docker Compose v2)
- No local Node.js or PostgreSQL installation required — everything runs in Docker

---

## Setup

### 1. Clone the repository

```bash
git clone <repo-url>
cd flowboard
```

### 2. Install host dependencies

```bash
npm install
```

This project uses npm workspaces — one `npm install` at the root installs dependencies for all three packages (`root`, `api`, `worker`) into a single shared `node_modules`. The app itself runs entirely in Docker — this step is for developer tooling only (IDE autocompletion, TypeScript types, log scripts).

### 3. Create your environment file

```bash
cp .env.example .env
```

Open `.env` and replace every `CHANGE_ME` placeholder:

```env
DATABASE_URL=postgresql://postgres:your_db_password@db:5432/flowboard
JWT_SECRET=your_random_64_char_hex_string_here
JWT_REFRESH_SECRET=another_random_64_char_hex_string_here
REDIS_HOST=redis
REDIS_PORT=6379
PORT=3000
NODE_ENV=development
LOG_LEVEL=info
ALLOWED_ORIGINS=http://localhost:3000
SEED_EMAIL=<YOUR_EMAIL>
SEED_PASSWORD=<YOUR_PASSWORD>
```

> JWT secrets must be **at least 32 characters**. Generate a secure value with:
>
> ```bash
> openssl rand -hex 32
> ```

---

## Scripts

All common operations are available as npm scripts from the project root. `migrate`, `seed`, `studio`, and `typecheck` require the dev stack to be running first (`npm start`).

### Lifecycle

| Script | What it does |
|--------|-------------|
| `npm start` | Start all five services detached (faster on subsequent runs) |
| `npm run start:build` | Rebuild images and start all five services detached (use after code changes) |
| `npm run down` | Stop all services |
| `npm run down:clean` | Stop all services and remove persisted volumes (fresh slate) |
| `npm run restart:nginx` | Reload Nginx after config changes without restarting the full stack |

### Logs

Services run detached — use these to tail logs after `npm start`.

| Script | What it does |
|--------|-------------|
| `npm run logs` | Raw JSON logs for both `api` and `worker` (service name prefix included) |
| `npm run logs:api` | API logs only, formatted with pino-pretty |
| `npm run logs:worker` | Worker logs only, formatted with pino-pretty |

> `logs:api` and `logs:worker` run `pino-pretty` on the host (not inside Docker). Run `npm install` at the project root once to install it.

### Database

| Script | What it does |
|--------|-------------|
| `npm run migrate` | Create and apply a new Prisma migration (prompts for a name) |
| `npm run seed` | Seed development data — one user, two boards, three tasks |
| `npm run studio` | Open Prisma Studio database browser |

### Development

| Script | What it does |
|--------|-------------|
| `npm run typecheck` | Run `tsc --noEmit` inside the api container — must pass with zero errors |

### Testing

| Script | What it does |
|--------|-------------|
| `npm test` | Build test image and run the full test suite |
| `npm run test:coverage` | Build test image and run with coverage report |

---

## Running the App

```bash
# First run or after code changes — rebuilds images, starts detached
npm run start:build

# Subsequent runs — skips rebuild, starts faster
npm start
```

All five services start detached in the correct order (PostgreSQL and Redis health-checked before the API and Worker come up). No manual steps required.

### View logs

```bash
npm run logs          # raw JSON for both services
npm run logs:api      # api only, pino-pretty formatted
npm run logs:worker   # worker only, pino-pretty formatted
```

### Verify everything is running

```bash
curl http://localhost/api/health
# { "status": "ok", "uptime": 12.34 }

curl http://localhost/api/ready
# { "status": "ready", "db": "ok", "redis": "ok" }
```

### Stop all services

```bash
npm run down

# To also remove persisted volumes (database and Redis data):
npm run down:clean
```

---

## Database

### Run migrations

```bash
npm run migrate
# or
docker compose exec api npx prisma migrate dev --name init
```

### Seed development data

Creates one user, two boards, and three tasks with hashed passwords.

```bash
npm run seed
```

> Migrations run automatically on `npm test` and `npm run test:coverage` — no manual step needed for tests.

The seed account credentials are read from `SEED_EMAIL` and `SEED_PASSWORD` in your `.env` file. If either is not set, the seed falls back to:

- **Email:** `dev@flowboard.local`
- **Password:** `DevPassword123!`

Use these credentials with `POST /auth/login` once auth routes are implemented (Day 5). The seed is idempotent — running it multiple times produces the same result.

### Open Prisma Studio (database browser)

```bash
npm run studio
```

---

## API Reference

Full endpoint contracts, request/response shapes, and error codes are documented in [`docs/api-reference.md`](docs/api-reference.md).

**Endpoint summary**

| Group      | Routes                                                                            |
| ---------- | --------------------------------------------------------------------------------- |
| Auth       | `POST /auth/register` `POST /auth/login` `POST /auth/refresh` `POST /auth/logout` |
| Boards     | `GET /boards` `POST /boards` `GET /boards/:id` `DELETE /boards/:id`               |
| Tasks      | `GET /tasks/:id` `POST /tasks` `PATCH /tasks/:id` `DELETE /tasks/:id`             |
| Audit Logs | `GET /audit-logs`                                                                 |
| Health     | `GET /health` `GET /ready`                                                        |

All routes are prefixed with `/api` through Nginx. Authenticated routes require `Authorization: Bearer <accessToken>`. All responses use `{ "success": true, "data": ... }` / `{ "success": false, "message": ..., "code": ... }`.

---

## Running Tests

Tests run inside Docker against a dedicated test database (`flowboard_test`) — no host setup needed.

### Run the full test suite

```bash
npm test
# or
docker compose -f docker-compose.test.yml up --build --abort-on-container-exit
```

### Run with coverage report

```bash
npm run test:coverage
# or
docker compose -f docker-compose.test.yml run --rm api \
  sh -c 'npx prisma migrate deploy && npx jest --runInBand --forceExit --coverage'
```

### Run a single test file

```bash
# After npm test has already run (db and redis are still up, schema is applied)
docker compose -f docker-compose.test.yml run --rm api \
  sh -c "npx jest --runInBand --forceExit tests/auth.test.ts"
```

> The test api container exits immediately after `npm test` — `exec` won't work because there is nothing to exec into. `run` creates a fresh one-shot container from the same test image instead.

Coverage gate: **≥ 80% lines** and **≥ 80% branches**.

### Test files

| File                      | Coverage                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `tests/auth.test.ts`      | Register, login, refresh, replay attack, logout, rate limit                          |
| `tests/boards.test.ts`    | CRUD, ownership (403), unauthenticated (401), validation (422)                       |
| `tests/tasks.test.ts`     | CRUD, ownership (403), unauthenticated (401), validation (422)                       |
| `tests/auditLogs.test.ts` | `GET /audit-logs` — data isolation, 401 without token                                |
| `tests/health.test.ts`    | `/health` and `/ready` endpoints (Day 14 — todo placeholders until routes are built) |

---

## TypeScript

Run the type checker inside the container (must pass with zero errors):

```bash
npm run typecheck
# or (worker)
docker compose exec worker npx tsc --noEmit
```

---

## Project Structure

```
flowboard/
├── api/
│   ├── src/
│   │   ├── app.ts                  # Express setup, middleware stack, global error handler
│   │   ├── routes/
│   │   │   ├── auth.ts             # /auth/* — register, login, refresh, logout
│   │   │   ├── boards.ts           # /boards/* — CRUD
│   │   │   ├── tasks.ts            # /tasks/* — CRUD + event publishing
│   │   │   └── health.ts           # /health, /ready
│   │   ├── middleware/
│   │   │   ├── authenticate.ts     # JWT verification, attaches req.user
│   │   │   └── rateLimiter.ts      # Redis INCR/EXPIRE, fail-open on Redis error
│   │   ├── lib/
│   │   │   ├── prisma.ts           # Prisma Client singleton
│   │   │   ├── redis.ts            # ioredis client singleton
│   │   │   ├── logger.ts           # Pino logger with redaction config
│   │   │   └── events.ts           # publishTaskEvent — writes to tasks:events stream
│   │   └── errors/
│   │       └── AppError.ts         # Custom error class + globalErrorHandler middleware
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── migrations/
│   │   └── seed.ts
│   └── tests/
│       ├── auth.test.ts
│       ├── boards.test.ts
│       ├── tasks.test.ts
│       ├── auditLogs.test.ts
│       └── health.test.ts
├── worker/
│   └── src/
│       ├── index.ts                # Consumer loop — XREADGROUP, writeAuditLog, retry, DLQ
│       └── lib/
│           ├── prisma.ts           # Prisma Client singleton (worker-specific)
│           ├── redis.ts            # ioredis singleton (worker-specific)
│           └── logger.ts           # Pino singleton (worker-specific)
├── nginx/
│   └── nginx.conf
├── docs/
│   ├── api-reference.md            # Full endpoint contracts, request/response shapes, error codes
│   ├── data-model.md               # ERD diagram, entity descriptions, enum values
│   ├── error-handling.md           # AppError architecture, globalErrorHandler, error flows
│   └── troubleshooting.md          # Common issues — Docker, DB, Redis, auth, tests, Security Gate
├── docker-compose.yml
├── docker-compose.test.yml
├── .env.example
└── README.md
```

---

## Data Model

Entity relationships, field definitions, enum values, and the async AuditLog write path are documented in [`docs/data-model.md`](docs/data-model.md).

```
User ──< Board ──< Task
User ──< AuditLog
```

---

## Documentation

| Document                                             | Description                                                                         |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [`docs/api-reference.md`](docs/api-reference.md)     | Full endpoint contracts, request/response shapes, and error code reference          |
| [`docs/data-model.md`](docs/data-model.md)           | ERD diagram, entity field reference, enum values, and the async AuditLog write path |
| [`docs/error-handling.md`](docs/error-handling.md)   | AppError architecture, globalErrorHandler, validation, and common error flows       |
| [`docs/troubleshooting.md`](docs/troubleshooting.md) | Fixes for Docker, database, Redis, auth, worker, TypeScript, and test issues        |

---

## Security Features

- **JWT** — HS256 algorithm pinned; 15-minute access tokens; 7-day refresh tokens
- **Token rotation** — old refresh token deleted from Redis before issuing a new pair; replay attack returns 401
- **bcrypt** — cost factor 12 for password hashing
- **Ownership checks** — every board/task route verifies `req.user.id === resource.ownerId`; mismatch returns 403
- **Rate limiting** — Redis-backed IP rate limiter on `/auth/login` and `/auth/register`; fails open on Redis error
- **Helmet** — security headers on every response
- **CORS** — restricted to `ALLOWED_ORIGINS` env var
- **Body size limit** — 10kb max; larger bodies return 413
- **Mass assignment prevention** — Zod `.strict()` on all body schemas; unknown fields rejected with 422
- **No stack traces in production** — `NODE_ENV=production` strips error details from responses

---

## Milestone Commits

| Day | Commit tag                                                                    |
| --- | ----------------------------------------------------------------------------- |
| 1   | `day-01: environment setup, AppError, global error handler`                   |
| 2   | `day-02: typed task routes with Zod validation`                               |
| 3   | `day-03: prisma schema, migration, seed data`                                 |
| 4   | `day-04: boards CRUD, full route layer`                                       |
| 5   | `week-01 complete: API, auth foundation, Prisma schema`                       |
| 6   | `day-06: Redis client, rate limiter middleware`                               |
| 7   | `day-07: refresh token rotation, logout endpoint`                             |
| 8   | `day-08: Redis Stream events, worker consumer, AuditLog integration`          |
| 9   | `day-09: integration test suite`                                              |
| 10  | `week-02 complete: Redis, worker, auth hardening, test suite`                 |
| 11  | `day-11: Helmet, CORS, ownership checks`                                      |
| 12  | `day-12: brute-force protection, mass assignment prevention`                  |
| 13  | `day-13: Pino structured logging`                                             |
| 14  | `day-14: health checks, DLQ documentation`                                    |
| 15  | `week-03 complete: OWASP hardening, production patterns, Security Gate ready` |

---

> Node.js Engineering Program — Part 2 | Stratpoint Global Outsourcing
