# Testing Rules

> References: [Jest Documentation](https://jestjs.io/docs/getting-started) · [Supertest README](https://github.com/visionmedia/supertest) · [Testing Trophy (Kent C. Dodds)](https://kentcdodds.com/blog/the-testing-trophy-and-testing-classifications) · [Node.js Testing Best Practices](https://github.com/goldbergyoni/javascript-testing-best-practices)

---

## Philosophy

**1. Integration tests are the primary test type for this API.**
Unit tests on pure functions are valuable. But for a data-access-heavy API, integration tests (real HTTP → real DB → real Redis) catch the most regressions with the least test-code overhead. Don't mock what you can run.

**2. Never mock Prisma, Redis, or the Express app.**
Mocking infrastructure clients lets tests pass while the real integration is broken — this is exactly what FlowBoard's training is designed to prevent.

**3. Tests prove the contract, not the implementation.**
Test what the endpoint returns (status code, response shape), not how it achieves it internally. If you refactor a handler's internals without changing its behavior, no test should break.

---

## Stack and Commands

**4. All tests run inside Docker — no host-level `jest` invocation.**
```bash
# Run full suite
docker compose -f docker-compose.test.yml exec api npx jest

# Run with coverage report
docker compose -f docker-compose.test.yml exec api npx jest --coverage

# Run a single file
docker compose -f docker-compose.test.yml exec api npx jest tests/auth.test.ts
```

**5. Coverage gate: >= 80% lines AND >= 80% branches. Both must pass.**
Branch coverage is harder to hit than line coverage — it requires covering both sides of every conditional. Write tests for error paths specifically.

---

## Test File Structure

**6. One test file per route group.**
```
api/tests/auth.test.ts
api/tests/boards.test.ts
api/tests/tasks.test.ts
api/tests/health.test.ts
```

**7. `beforeAll` registers a fresh test user. `afterAll` cleans up and disconnects.**
```typescript
beforeAll(async () => {
  const res = await request(app).post('/auth/register').send({
    email: 'test@flowboard.test',
    password: 'TestPass123!',
  })
  accessToken = res.body.data.accessToken
})

afterAll(async () => {
  await prisma.auditLog.deleteMany()
  await prisma.task.deleteMany()
  await prisma.board.deleteMany()
  await prisma.user.deleteMany({ where: { email: 'test@flowboard.test' } })
  await prisma.$disconnect()
})
```

**8. Cleanup order in `afterAll` must respect foreign key constraints.**
AuditLog → Task → Board → User. Deleting User first while Task still references it fails.

**9. Use `beforeAll` for setup that is shared across tests in a file.**
`beforeEach` is for state that must be isolated per test. For a seeded task ID used across multiple tests in a `describe` block, `beforeAll` inside that block is correct.

---

## Test Naming and Organization

**10. One `describe` block per endpoint.**
```typescript
describe('POST /tasks', () => { ... })
describe('PATCH /tasks/:id', () => { ... })
```

**11. Test names are full sentences stating the assertion.**
```typescript
it('returns 201 with the created task when body is valid')
it('returns 422 when title is missing')
it('returns 403 when task belongs to a different user')
it('returns 401 when no Bearer token is provided')
```

**12. Positive tests use `✓` thinking, negative tests use `✗` thinking.**
For every endpoint, ask: what makes this succeed? what makes this fail? Write tests for both answers.

---

## Required Cases Per Endpoint Type

**13. Every authenticated endpoint has a `401` test.**
```typescript
it('returns 401 when no token is provided', async () => {
  await request(app).get('/tasks/some-uuid').expect(401)
})
```

**14. Every ownership-protected endpoint has a `403` test with a different user's token.**
```typescript
it('returns 403 when the task belongs to a different user', async () => {
  await request(app)
    .patch(`/tasks/${otherUserTaskId}`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ title: 'Hijack' })
    .expect(403)
})
```

**15. Every body-accepting endpoint has at least one `422` test per required field.**
Test missing fields, wrong types, and invalid enum values separately.

**16. The replay attack test is mandatory — it must be in `auth.test.ts`.**
```typescript
it('returns 401 when the same refresh token is used twice', async () => {
  const { refreshToken } = (await request(app).post('/auth/login').send(...)).body.data
  await request(app).post('/auth/refresh').send({ refreshToken }).expect(200)
  await request(app).post('/auth/refresh').send({ refreshToken }).expect(401)
})
```

**17. The rate limiter test sends N+1 requests and asserts the last is `429`.**
Read `RATE_LIMIT_MAX` from env so the test does not hardcode an assumption.

---

## Test Data

**18. Test data is deterministic — fixed emails, known passwords, no random generation.**
Randomized test data produces flaky tests and makes debugging harder.

**19. Seed test resources via the API, not directly via Prisma.**
```typescript
// CORRECT — tests the full stack
const { id: boardId } = (await request(app).post('/boards')
  .set('Authorization', `Bearer ${accessToken}`)
  .send({ name: 'Test Board' })).body.data

// AVOID in most cases — bypasses validation
await prisma.board.create({ data: { name: 'Test Board', ownerId: userId } })
```
Exception: when testing a condition that the API itself prevents (e.g. inserting a record owned by a third user for a `403` test).

**20. Use a second registered user for ownership conflict tests — never hardcode a UUID.**
```typescript
const otherRes = await request(app).post('/auth/register')
  .send({ email: 'other@flowboard.test', password: 'OtherPass123!' })
otherToken = otherRes.body.data.accessToken
```

---

## Assertions

**21. Always assert both the status code and the response body shape.**
```typescript
const res = await request(app).post('/tasks')...
expect(res.status).toBe(201)
expect(res.body.success).toBe(true)
expect(res.body.data.title).toBe('Test Task')
expect(res.body.data.id).toBeDefined()
```
Asserting only the status code misses bugs where the body is malformed.

**22. For error responses, assert `success: false` and the `code`.**
```typescript
expect(res.status).toBe(422)
expect(res.body.success).toBe(false)
expect(res.body.code).toBe('VALIDATION_ERROR')
```

**23. Do not assert exact `createdAt` or `updatedAt` timestamps.**
These are non-deterministic. Assert they are defined and are valid ISO strings if needed.
