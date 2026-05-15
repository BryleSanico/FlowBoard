---
name: tests
description: FlowBoard integration test conventions, patterns, and code templates for Jest + Supertest. Reference for writing tests against the real PostgreSQL and Redis test stack. Accepts an optional route file or feature name — defaults to generating the full test suite.
argument-hint: "[optional] route file or feature (e.g. api/src/routes/tasks.ts or 'auth')"
---

# /tests — FlowBoard Test Writing Skill

Generate or review integration tests for FlowBoard endpoints.

**Usage:**
- `/tests` — generates the full test suite scaffold for all route groups
- `/tests <path or feature>` — generates or reviews tests for a specific file or feature (e.g. `/tests api/src/routes/auth.ts`)

---

## Instructions

**Target:** $ARGUMENTS (if empty, generate the full suite covering auth, boards, tasks, and health)

If a source file is given, read it first — derive all endpoint paths, status codes, Zod schema fields, and ownership checks from the actual code before writing a single test.

---

## Stack & Commands

| Item | Value |
|------|-------|
| Test runner | Jest 29 |
| HTTP assertions | Supertest 6 |
| DB client | Prisma Client (real DB — no mocks) |
| Redis client | ioredis (real Redis — no mocks) |
| Run tests | `docker compose -f docker-compose.test.yml exec api npx jest` |
| Run with coverage | `docker compose -f docker-compose.test.yml exec api npx jest --coverage` |
| Coverage target | **>= 80% lines AND >= 80% branches** |

**No mocking.** Tests run against the real test stack. Never mock Prisma, Redis, or the Express app.

---

## File Layout

One file per route group under `api/tests/`:

```
api/tests/
├── auth.test.ts
├── boards.test.ts
├── tasks.test.ts
└── health.test.ts
```

---

## Standard File Structure

Every test file follows this shape:

```typescript
import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';

let accessToken: string;
let userId: string;

beforeAll(async () => {
  const res = await request(app).post('/auth/register').send({
    email: 'test@flowboard.test',
    password: 'TestPass123!',
  });
  accessToken = res.body.data.accessToken;
  userId = res.body.data.user.id;
});

afterAll(async () => {
  await prisma.auditLog.deleteMany();
  await prisma.task.deleteMany();
  await prisma.board.deleteMany();
  await prisma.user.deleteMany({ where: { email: 'test@flowboard.test' } });
  await prisma.$disconnect();
});
```

Rules:
- Always register a **fresh test user** in `beforeAll` — never assume existing data.
- `afterAll` must clean up in dependency order: AuditLog → Task → Board → User.
- Each `describe` block maps to one endpoint: `describe('POST /tasks', () => { ... })`.
- Test names state the assertion directly: `'returns 201 with the created task'`, `'returns 422 when title is missing'`.

---

## Minimum Coverage Per Endpoint

Every endpoint needs **at least** these tests. Derive additional cases from the actual handler code.

| Endpoint type | Required tests |
|---------------|---------------|
| Public | happy-path success |
| Authenticated | happy-path success + `401` when no token |
| Ownership-protected | happy-path + `401` no token + `403` wrong user's resource |
| Body validation | happy-path + `422` for each required field missing + `422` for invalid enum |
| Not-found resource | `404` when ID does not exist |

---

## Required Test Cases by Route Group

### auth.test.ts

```
POST /auth/register
  ✓ returns 201 with accessToken and refreshToken
  ✗ returns 409 when email already exists

POST /auth/login
  ✓ returns 200 with tokens when credentials are correct
  ✗ returns 401 when password is wrong
  ✗ returns 401 when email does not exist

POST /auth/refresh
  ✓ returns 200 with new token pair
  ✗ returns 401 when refresh token is invalid or expired
  ✗ returns 401 when same refresh token is used twice (replay attack)

POST /auth/logout
  ✓ returns 204 and token is invalidated
  ✗ returns 401 when no token provided

Rate limiter — POST /auth/login
  ✗ returns 429 after limit exceeded
```

### tasks.test.ts

```
GET /tasks/:id
  ✓ returns 200 with the task
  ✗ returns 401 when no token
  ✗ returns 404 when task does not exist

POST /tasks
  ✓ returns 201 with created task
  ✗ returns 401 when no token
  ✗ returns 422 when title is missing
  ✗ returns 422 when boardId is not a valid UUID

PATCH /tasks/:id
  ✓ returns 200 with updated task
  ✗ returns 401 when no token
  ✗ returns 403 when task belongs to different user
  ✗ returns 404 when task does not exist
  ✗ returns 422 when status is invalid enum value

DELETE /tasks/:id
  ✓ returns 204
  ✗ returns 401 when no token
  ✗ returns 403 when task belongs to different user
  ✗ returns 404 when task does not exist
```

### boards.test.ts

```
GET /boards
  ✓ returns 200 with only the user's own boards
  ✗ returns 401 when no token

POST /boards
  ✓ returns 201 with created board
  ✗ returns 401 when no token
  ✗ returns 422 when name is missing

GET /boards/:id
  ✓ returns 200 with the board
  ✗ returns 401 when no token
  ✗ returns 403 when board belongs to different user
  ✗ returns 404 when board does not exist

DELETE /boards/:id
  ✓ returns 204
  ✗ returns 401 when no token
  ✗ returns 403 when board belongs to different user
  ✗ returns 404 when board does not exist
```

### health.test.ts

```
GET /health
  ✓ returns 200 with { status: 'ok', uptime: <number> }

GET /ready
  ✓ returns 200 with { status: 'ready', db: 'ok', redis: 'ok' }
```

---

## Reusable Patterns

### Second user for ownership conflict tests

```typescript
let otherToken: string;

beforeAll(async () => {
  const res = await request(app).post('/auth/register').send({
    email: 'other@flowboard.test',
    password: 'OtherPass123!',
  });
  otherToken = res.body.data.accessToken;
});
```

Clean up in `afterAll`: `await prisma.user.deleteMany({ where: { email: 'other@flowboard.test' } })`.

### Seeding a resource for GET / PATCH / DELETE tests

```typescript
let boardId: string;
let taskId: string;

beforeAll(async () => {
  const boardRes = await request(app)
    .post('/boards')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name: 'Test Board' });
  boardId = boardRes.body.data.id;

  const taskRes = await request(app)
    .post('/tasks')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ title: 'Seed Task', priority: 'MEDIUM', boardId });
  taskId = taskRes.body.data.id;
});
```

### Replay attack test

```typescript
it('returns 401 when the same refresh token is used twice', async () => {
  const loginRes = await request(app)
    .post('/auth/login')
    .send({ email: 'test@flowboard.test', password: 'TestPass123!' });
  const { refreshToken } = loginRes.body.data;

  await request(app).post('/auth/refresh').send({ refreshToken }).expect(200);
  await request(app).post('/auth/refresh').send({ refreshToken }).expect(401);
});
```

### Rate limiter test

```typescript
it('returns 429 after exceeding the rate limit', async () => {
  const limit = Number(process.env.RATE_LIMIT_MAX ?? 100);
  for (let i = 0; i < limit; i++) {
    await request(app)
      .post('/auth/login')
      .send({ email: 'flood@test.com', password: 'wrong' });
  }
  const res = await request(app)
    .post('/auth/login')
    .send({ email: 'flood@test.com', password: 'wrong' });
  expect(res.status).toBe(429);
});
```

---

## After Generating Tests

Always report:
1. Total test count generated
2. Which Security Gate items are now covered
3. Which required cases are still missing (if any)
4. Estimated coverage impact (lines and branches)
