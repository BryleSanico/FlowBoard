# FlowBoard — Claude Code Context

> Node.js Engineering Program — Part 2 | Stratpoint Global Outsourcing

---

## What Is FlowBoard

FlowBoard is a production-grade task management REST API — the kind of backend that powers tools like Trello or Jira. It is the capstone project for Part 2. It is **not a toy**: it must pass a **Security Gate** where the trainer runs `docker compose up`, executes the full test suite, and asks the trainee to explain every implementation decision.

Every file generated must be something the trainee can read, understand, and defend verbally.

---

## Architecture

FlowBoard runs as five Docker containers orchestrated by Docker Compose. Nothing runs outside Docker.

| Service  | Technology                         | Responsibility                                                    | Port |
| -------- | ---------------------------------- | ----------------------------------------------------------------- | ---- |
| `api`    | Node.js 22+ / TypeScript / Express | HTTP requests, input validation, business logic, event publishing | 3000 |
| `worker` | Node.js 22+ / TypeScript           | Redis Stream consumer, AuditLog writes, retry/DLQ logic           | —    |
| `db`     | PostgreSQL 16                      | Primary data store (User, Board, Task, AuditLog)                  | 5432 |
| `redis`  | Redis 7                            | Rate limiting, refresh token store, event stream                  | 6379 |
| `nginx`  | Nginx Alpine                       | Reverse proxy, forwards `/api/*` to api container                 | 80   |

### Request Flow (PATCH /tasks/:id example)

1. Request hits Nginx on port 80
2. Nginx proxies to api container on port 3000
3. `authenticate` middleware verifies JWT (self-contained — no Redis/DB call)
4. Route handler validates `req.params` and `req.body` with Zod
5. Prisma Client updates the task in PostgreSQL
6. `publishTaskEvent` writes a `TASK_UPDATED` event to the `tasks:events` Redis Stream
7. API returns `{ success: true, data: updatedTask }` immediately
8. Worker reads the event via `XREADGROUP`, writes an `AuditLog` row, calls `XACK`

---

## Repository Structure

```
flowboard/
├── api/
│   ├── src/
│   │   ├── app.ts                  # Express setup — middleware stack, route mounting, global error handler
│   │   ├── routes/
│   │   │   ├── auth.ts
│   │   │   ├── boards.ts
│   │   │   ├── tasks.ts
│   │   │   └── health.ts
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
│       └── health.test.ts
├── worker/
│   └── src/
│       ├── index.ts                # Consumer loop entry point — XREADGROUP, retry, DLQ, writeAuditLog
│       └── lib/
│           ├── logger.ts           # Pino singleton (worker-specific — separate container)
│           ├── prisma.ts           # Prisma Client singleton (worker-specific)
│           └── redis.ts            # ioredis singleton (worker-specific)
├── docker-compose.yml
├── docker-compose.test.yml
├── .env.example
└── CLAUDE.md
```

---

## Tech Stack

| Technology              | Version    | Role                                     |
| ----------------------- | ---------- | ---------------------------------------- |
| Node.js                 | 22 LTS     | Runtime for api and worker               |
| TypeScript              | 5.x strict | Static typing — no implicit any          |
| Express                 | 4.x        | HTTP framework                           |
| Prisma                  | 5.x        | ORM, migrations, typed queries           |
| Zod                     | 3.x        | Runtime validation, inferred TS types    |
| PostgreSQL              | 16         | Primary database                         |
| Redis                   | 7          | Rate limiting, sessions, event streaming |
| ioredis                 | 5.x        | Redis client (api + worker)              |
| jsonwebtoken            | 9.x        | JWT sign/verify                          |
| bcrypt                  | 5.x        | Password hashing, cost factor 12         |
| Pino                    | 8.x        | Structured JSON logging                  |
| Jest                    | 29.x       | Test runner                              |
| Supertest               | 6.x        | HTTP assertions against Express app      |
| Helmet                  | 7.x        | Security headers middleware              |
| Docker / Docker Compose | 24+ / v2   | Container orchestration                  |
| Nginx                   | Alpine     | Reverse proxy                            |

---

## Data Model (Prisma)

```prisma
model User {
  id        String     @id @default(uuid())
  email     String     @unique
  password  String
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
  action    String
  entity    String
  entityId  String
  createdAt DateTime @default(now())
}

enum TaskStatus { TODO IN_PROGRESS REVIEW DONE }
enum Priority   { LOW MEDIUM HIGH }
```

---

## Commit Convention

Every day's work is committed with the exact milestone tag from the project brief. The trainer verifies git history against this list.

| Day | Commit message                                                                |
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

## Product Requirements

The PRD defines the acceptance criteria, endpoint contracts, and feature specifications that all implementations must satisfy. Agents should treat the PRD as the source of truth for what counts as "done."

@.claude/context/PRD.md

The dev tasks guide breaks the 15-day program into day-by-day implementation checklists — specific files, ordered steps, and verification commands for each milestone.

@.claude/context/dev-tasks.md

---

## Development Guidelines

The rules below are the authoritative standards for every file written in this project. All agents and skills enforce these. When in doubt about a decision, the rule file wins over intuition.

### Architecture & Design

How services are structured, how they communicate, and how configuration is managed.

@.claude/rules/architecture.md

### Coding Conventions

TypeScript strict mode, naming, import order, handler patterns, and the no-comment rule.

@.claude/rules/coding-conventions.md

### API Design

Resource naming, HTTP method semantics, response envelope, validation responses, and route organization.

@.claude/rules/api-design.md

### Error Handling

The AppError pattern, global handler implementation, HTTP status code standards, and operational vs programmer error distinction.

@.claude/rules/error-handling.md

### Authentication & Security

JWT algorithm pinning, bcrypt cost factor, token rotation, ownership checks, security middleware order, and OWASP compliance.

@.claude/rules/auth-and-security.md

### Database

Prisma singleton, query safety, schema conventions, migration hygiene, N+1 prevention, and ownership-scoped queries.

@.claude/rules/database.md

### Redis & Events

Key naming, atomic TTL, token rotation window, stream setup, XACK timing, and the DLQ format.

@.claude/rules/redis-and-events.md

### Logging

Pino configuration, structured JSON output, HTTP request logging, sensitive field redaction, and log levels.

@.claude/rules/logging.md

### Testing

Integration-first philosophy, no mocking, coverage gate (80% lines + branches), required test cases per endpoint type, and Security Gate test matrix.

@.claude/rules/testing.md

### Docker & Infrastructure

Container rules, Dockerfile best practices, Compose health checks, environment variable handling, and Nginx proxying.

@.claude/rules/docker.md

### AI Workflow (Explore → Plan → Act → Verify)

The mandatory four-phase engineering cycle. Every implementation task follows this sequence. Defines phase rules, plan contract requirements, and anti-patterns to avoid.

@.claude/rules/ai-workflow.md

---

## Available Tools

### Skills (invoke with `/`)

| Skill                  | What it does                                                                     |
| ---------------------- | -------------------------------------------------------------------------------- |
| `/workflow <task>`     | Full Explore → Plan → Act → Verify cycle. Gated — pauses after Plan for approval |
| `/security [path]`     | Full OWASP Top 10 audit of FlowBoard source files                                |
| `/tests [path]`        | Generate or review integration tests for a route file or feature                 |
| `/docs <tech> [topic]` | Fetch official documentation for any technology in the stack                     |

### Agents (auto-invoked by Claude)

| Agent              | When it activates                                                             |
| ------------------ | ----------------------------------------------------------------------------- |
| `backend-engineer` | Any implementation task — routes, middleware, handlers, Prisma, Redis, worker |
| `security-auditor` | Security review, vulnerability check, pre-gate audit requests                 |
| `qa-tester`        | Write tests, review test coverage, check test suite completeness              |
