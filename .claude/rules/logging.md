# Logging Rules

> References: [Pino Documentation](https://getpino.io/#/) · [pino-http](https://github.com/pinojs/pino-http) · [12-Factor App: Logs](https://12factor.net/logs) · [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)

---

## Core Principles

**1. No `console.log`, `console.error`, or `console.warn` anywhere in `src/`.**
The Pino logger is the only logging mechanism. Console output is unstructured and cannot be parsed, filtered, or aggregated by log management systems.

**2. Logs are structured JSON — not human-readable strings.**
```typescript
// WRONG
logger.info(`Task ${taskId} created by user ${userId}`)

// CORRECT
logger.info({ taskId, userId }, 'Task created')
```
Structured logs can be queried: `jq '.taskId == "abc"'`. String interpolation cannot.

**3. The logger is a singleton — instantiated in `src/lib/logger.ts`, imported everywhere.**
Never call `pino()` outside that file.

---

## Logger Configuration

**4. Standard logger setup:**
```typescript
import pino from 'pino'

const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: [
    'req.headers.authorization',
    'body.password',
    'body.token',
    'body.refreshToken',
  ],
  transport: process.env.NODE_ENV === 'development'
    ? { target: 'pino-pretty' }
    : undefined,
})

export default logger
```

**5. Log level is controlled by `LOG_LEVEL` env var — never hardcoded.**
Default to `info` in production. Use `debug` in development for verbose output.

**6. `pino-pretty` transport is for development only.**
In production, Pino outputs raw JSON. Piping JSON to `pino-pretty` is fine for debugging in dev, but the transport adds overhead and is not suitable for production log aggregation.

---

## HTTP Request Logging

**7. Use `pino-http` middleware to log every HTTP request automatically.**
```typescript
import pinoHttp from 'pino-http'
app.use(pinoHttp({ logger }))
```
This logs every request with: method, URL, status code, response time, and request ID. Do not manually log requests in route handlers.

**8. Every request log includes: method, path, status code, and response time.**
`pino-http` provides these automatically. Do not duplicate them with manual `logger.info` in handlers.

**9. Request IDs enable log correlation across a single request lifecycle.**
`pino-http` generates a request ID by default. Reference `req.id` in handler logs to correlate all log entries for a single request.

---

## Sensitive Data Redaction

**10. These fields must be redacted — confirm in the Pino config:**

| Field | Why |
|-------|-----|
| `req.headers.authorization` | Contains the Bearer token |
| `body.password` | Cleartext password on register/login |
| `body.token` | Generic token field |
| `body.refreshToken` | Refresh token |

**11. Redact paths are case-sensitive — match the exact field name.**
`req.headers.authorization` is lowercase. `req.headers.Authorization` is a different key. Verify the actual field name that Express/Node normalizes to (lowercase).

**12. Never log a full request body that could contain credentials.**
```typescript
// WRONG — logs password on login
logger.info({ body: req.body }, 'Login attempt')

// CORRECT — log only non-sensitive identifiers
logger.info({ email: req.body.email }, 'Login attempt')
```

**13. Never log JWT payload contents.**
The payload contains `sub` (user ID) and `email`. Logging these on every request creates a privacy audit trail and inflates log volume.

---

## Log Levels

**14. Use the correct log level for the severity:**

| Level | When to use |
|-------|-------------|
| `trace` | Extremely verbose — Redis commands, DB query details (dev only) |
| `debug` | Diagnostic info useful during development |
| `info` | Normal operational events — request handled, worker consumed event |
| `warn` | Unexpected but recoverable — rate limit hit, Redis fail-open, validation error |
| `error` | Failures that need attention — unhandled errors, DB connection failures |
| `fatal` | Process about to crash — unrecoverable state |

**15. `4xx` responses log at `warn`. `5xx` responses log at `error`.**
`pino-http` does this automatically via its `customLogLevel` option if configured:
```typescript
pinoHttp({
  logger,
  customLogLevel: (req, res, err) => {
    if (res.statusCode >= 500 || err) return 'error'
    if (res.statusCode >= 400) return 'warn'
    return 'info'
  },
})
```

---

## Worker Logging

**16. Worker log entries include the stream ID, action, and taskId for every event.**
```typescript
logger.info({ streamId, action: event.action, taskId: event.taskId }, 'Processing event')
logger.error({ streamId, err }, 'Event processing failed — retrying')
logger.warn({ streamId, retries: 3 }, 'Event moved to DLQ after max retries')
```

**17. The worker logs at `info` when it starts and when it connects to the consumer group.**
Silence on startup makes it hard to confirm the worker is running.
