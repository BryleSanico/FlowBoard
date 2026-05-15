# Redis & Events Rules

> References: [Redis Streams Tutorial](https://redis.io/docs/data-types/streams-tutorial/) · [Redis Commands Reference](https://redis.io/commands/) · [ioredis Documentation](https://github.com/redis/ioredis) · [Redis Security Guide](https://redis.io/docs/management/security/)

---

## Client Setup

**1. The Redis client is a singleton, instantiated in `src/lib/redis.ts`.**
```typescript
import Redis from 'ioredis'

const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'redis',
  port: Number(process.env.REDIS_PORT) || 6379,
})

redis.on('error', (err) => logger.error({ err }, 'Redis client error'))

export default redis
```
Note: `Number(process.env.REDIS_PORT) || 6379` — use `||`, not `??`. `Number(undefined)` returns `0` (falsy), not `undefined`, so `??` never fires.

**2. Redis errors are logged — they never crash the process.**
`redis.on('error', ...)` is required. An unhandled Redis error event crashes Node.js.

**3. Redis failures in rate limiting fail open.**
```typescript
try {
  const count = await redis.incr(key)
  if (count === 1) await redis.expire(key, WINDOW_SECONDS)
  if (count > MAX_REQUESTS) throw new AppError('Too many requests', 429, 'RATE_LIMIT_EXCEEDED')
} catch (err) {
  if (err instanceof AppError) throw err   // re-throw rate limit errors
  logger.error({ err }, 'Rate limiter Redis error — failing open')
  // continue — do not block traffic because Redis is down
}
```

---

## Key Naming Conventions

**4. All Redis keys follow a structured `namespace:identifier` pattern.**

| Purpose | Pattern | TTL |
|---------|---------|-----|
| Rate limiting | `rate:{ip}` | `900` (15 min) |
| Refresh token | `refresh:{userId}:{tokenId}` | `604800` (7 days) |
| Event stream | `tasks:events` | None (stream) |
| Dead-letter queue | `tasks:events:dlq` | None (list) |

**5. Never use bare keys without a namespace prefix.**
`rate:{ip}` is namespaced. `{ip}` alone collides with anything else using that key.

**6. Redis keys are deterministic and predictable — never random except for token IDs.**
Token IDs use UUIDs: `refresh:{userId}:{crypto.randomUUID()}`.

---

## TTLs

**7. Every key that should expire has a TTL set at creation.**
```typescript
// WRONG — key lives forever if process crashes between SET and EXPIRE
await redis.set(key, value)
await redis.expire(key, TTL)

// CORRECT — atomic, single command
await redis.set(key, value, 'EX', TTL)
```
The two-command pattern has a race condition. If the process crashes between `SET` and `EXPIRE`, the key never expires.

**8. Refresh tokens use `SET ... EX 604800` — never `SET` without `EX`.**
A refresh token without a TTL is effectively permanent. This is an insecure design failure.

**9. Rate limiting uses `INCR` + `EXPIRE` — acceptable for learning, but understand the race.**
The `INCR` + `EXPIRE` pattern has a race: if the process crashes after `INCR` but before `EXPIRE`, the key lives forever. The production fix is an atomic Lua script. Know the trade-off.

---

## Token Rotation

**10. Refresh token rotation: delete first, then issue.**
```typescript
// Step 1 — check existence
const stored = await redis.get(`refresh:${userId}:${tokenId}`)
if (!stored) throw new AppError('Invalid token', 401, 'INVALID_TOKEN')

// Step 2 — delete the old token BEFORE issuing the new one
await redis.del(`refresh:${userId}:${tokenId}`)

// Step 3 — issue and store the new token pair
const newTokenId = crypto.randomUUID()
await redis.set(`refresh:${userId}:${newTokenId}`, userId, 'EX', 604800)
```
If you issue the new token before deleting the old one, there is a window where both are valid — a replay attack can succeed.

---

## Redis Streams

**11. The stream name is `tasks:events`. Do not change it without updating the worker.**

**12. Create the consumer group with `MKSTREAM` — do not assume the stream exists.**
```typescript
try {
  await redis.xgroup('CREATE', 'tasks:events', 'audit-group', '$', 'MKSTREAM')
} catch (err: any) {
  if (!err.message.includes('BUSYGROUP')) throw err  // BUSYGROUP = group already exists, safe to ignore
}
```

**13. Use `XREADGROUP` for consumer reads — never `XREAD`.**
`XREAD` delivers messages to any listener. `XREADGROUP` delivers to a named consumer group, ensuring each message is processed by exactly one worker instance.
```typescript
const results = await redis.xreadgroup(
  'GROUP', 'audit-group', 'worker-1',
  'COUNT', '10',
  'BLOCK', '5000',
  'STREAMS', 'tasks:events', '>'
)
```
The `>` means "deliver only new, unacknowledged messages."

**14. `XACK` is called only after successful processing.**
```typescript
// Process first
await writeAuditLog(event)

// Acknowledge after — not before, not in finally
await redis.xack('tasks:events', 'audit-group', streamId)
```
`XACK` before processing means a crash between the two leaves no record of what was lost.

**15. Events published to the stream include the minimum required fields.**
```
action  : 'CREATED' | 'UPDATED' | 'DELETED'
taskId  : string (UUID)
userId  : string (UUID)
payload : JSON string of changed fields
ts      : Unix timestamp in ms (string)
```

---

## Dead-Letter Queue

**16. Failed messages are retried exactly 3 times before going to the DLQ.**
Track retry count in memory or via `XPENDING` — after 3 failures, push to `tasks:events:dlq` and `XACK`.

**17. DLQ entries are JSON — full context for operator inspection.**
```typescript
await redis.lpush('tasks:events:dlq', JSON.stringify({
  streamId,
  action: event.action,
  taskId: event.taskId,
  userId: event.userId,
  payload: event.payload,
  ts: event.ts,
  failedAt: new Date().toISOString(),
  retries: 3,
  lastError: err instanceof Error ? err.message : String(err),
}))
```

**18. `XACK` is always called after DLQ push — even for failed messages.**
Unacknowledged messages stay in the pending entries list (PEL) and will be re-delivered on restart. After moving to DLQ, acknowledge so the stream does not grow unbounded.

**19. Messages are never silently dropped.**
If an event cannot be processed and cannot be pushed to the DLQ, log a `CRITICAL` level error. Dropping silently means an AuditLog row is permanently missing — a data integrity failure.
