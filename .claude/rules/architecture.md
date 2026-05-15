# Architecture Rules

> References: [Express Production Best Practices](https://expressjs.com/en/advanced/best-practice-performance.html) · [Node.js Production Checklist](https://github.com/goldbergyoni/nodebestpractices) · [12-Factor App](https://12factor.net/) · [Redis Streams Introduction](https://redis.io/docs/data-types/streams-tutorial/)

---

## Service Boundaries

**1. Each service has one responsibility — never cross-contaminate.**

| Service | Does | Does NOT |
|---------|------|----------|
| `api` | Handle HTTP, validate input, run business logic, publish events | Write AuditLog directly, perform long-running work |
| `worker` | Consume Redis Stream events, write AuditLog | Expose HTTP endpoints, handle user requests |
| `db` (PostgreSQL) | Persist relational data | Cache, messaging, session storage |
| `redis` | Rate limiting, session store, event stream | Permanent storage, complex queries |
| `nginx` | Reverse proxy, TLS termination | Business logic, authentication |

**2. The worker has no HTTP server.**
It is a pure consumer loop. Adding an HTTP endpoint to the worker violates service boundary and creates operational complexity.

**3. Services communicate via Redis Streams, not direct calls.**
The `api` never imports from `worker/` and vice versa. The only shared contract is the event schema in `tasks:events`.

---

## Layering Within the API

**4. Request flow is one direction: Route → Handler → Lib → DB/Redis.**
No circular dependencies. A Prisma lib file never imports a route. A middleware never imports a handler.

**5. Layer responsibilities:**

| Layer | Location | Responsibility |
|-------|----------|----------------|
| Routes | `src/routes/*.ts` | Mount handlers, apply middleware |
| Handlers | `src/routes/*.ts` (or `src/controllers/`) | Validate input (Zod), call data layer, return response |
| Middleware | `src/middleware/*.ts` | Cross-cutting concerns: auth, rate limiting, logging |
| Lib | `src/lib/*.ts` | Infrastructure clients: Prisma, Redis, Pino, events |
| Errors | `src/errors/AppError.ts` | Error class, type guard, global handler |

**6. Handlers call Prisma directly for this project scope.**
A separate repository/service layer is justified when business logic spans multiple entities or reuse is needed. For FlowBoard, direct Prisma calls in handlers are appropriate — do not add abstraction for its own sake.

---

## Event-Driven Pattern

**7. API publishes and returns immediately — never waits for the worker.**
```typescript
await publishTaskEvent({ action: 'UPDATED', taskId, userId, payload })
res.json({ success: true, data: updatedTask })   // returns before AuditLog is written
```
The user never waits for background work. This is the point of async event processing.

**8. Events are the only side effect the API produces for audit logging.**
The API does not write `AuditLog` rows directly. All audit writing goes through the Redis Stream → Worker path.

**9. The event schema is a stable contract.**
The fields in `tasks:events` (`action`, `taskId`, `userId`, `payload`, `ts`) must not change without updating the worker's handlers. Treat this as an internal API.

**10. Design for at-least-once delivery.**
Redis Streams with consumer groups guarantee at-least-once delivery. Worker handlers must be idempotent — processing the same event twice must not create duplicate AuditLog rows or crash the worker.

---

## Async and Concurrency

**11. Never block the event loop.**
Node.js is single-threaded. CPU-bound operations (image processing, crypto beyond bcrypt) go in worker threads or external services. For FlowBoard, no CPU-blocking work exists — bcrypt is async, Prisma is async, Redis is async.

**12. Every I/O operation is `async/await`.**
No callbacks. No `.then()` chains in new code. Consistent `async/await` makes error propagation predictable.

**13. Handle unhandled promise rejections at the process level.**
```typescript
process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection')
  process.exit(1)
})
```
Silent promise failures are worse than crashes.

---

## Configuration (12-Factor III)

**14. All configuration comes from environment variables.**
No config files that vary by environment. One `docker-compose.yml` with an `env_file` or inline `environment` block per service.

**15. Required env vars are validated at startup.**
```typescript
const requiredEnvVars = ['DATABASE_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET', 'REDIS_HOST']
for (const key of requiredEnvVars) {
  if (!process.env[key]) {
    console.error(`Missing required env var: ${key}`)
    process.exit(1)
  }
}
```
Fail at startup, not at the first request that needs the missing var.

**16. No environment-specific logic in application code.**
`if (process.env.NODE_ENV === 'development')` is only acceptable for logger transport config. Feature behavior must not differ by environment.

---

## Dependency Management

**17. Infrastructure clients are singletons.**
Prisma Client, ioredis, and Pino are instantiated once in `src/lib/` and imported everywhere. Re-instantiating on every request leaks connections.

**18. Graceful shutdown handles in-flight requests.**
```typescript
process.on('SIGTERM', async () => {
  await prisma.$disconnect()
  redis.disconnect()
  process.exit(0)
})
```
Docker sends `SIGTERM` before `SIGKILL`. Handle it.

---

## Nginx and Proxying

**19. `app.set('trust proxy', 1)` is required.**
Without it, `req.ip` returns the Nginx container IP, not the client IP. Rate limiting keyed on IP becomes useless.

**20. The API never handles TLS directly.**
TLS terminates at Nginx. The `api` container listens on HTTP port 3000 internally.
