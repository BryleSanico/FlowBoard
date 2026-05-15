# FlowBoard — Error Handling

This document covers the error response format, the internal error handling architecture, and how to interpret every error condition the API can return.

---

## Response Shape

Every error response — regardless of cause — uses the same envelope:

```json
{
  "success": false,
  "message": "Human-readable description",
  "code": "MACHINE_READABLE_CODE"
}
```

Clients should branch on `code`, not `message`. The `message` may change; `code` is a stable contract.

Validation errors add a fourth field:

```json
{
  "success": false,
  "message": "Validation failed",
  "code": "VALIDATION_ERROR",
  "errors": {
    "title": ["Required"],
    "boardId": ["Invalid UUID"],
    "status": ["Invalid enum value. Expected 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE', received 'CLOSED'"]
  }
}
```

`errors` maps field names to arrays of message strings. This is the direct output of Zod's `err.flatten().fieldErrors`.

---

## Internal Architecture

### The Three-Layer Pipeline

Every error in the API follows one path to the client:

```
Handler / Middleware
  └─ throw new AppError(...)    ← known, intentional error
  └─ ZodSchema.parse(...)       ← throws ZodError on validation failure
  └─ unhandled throw            ← programmer error or unexpected failure
  └─ next(err)
        │
        ▼
  globalErrorHandler            ← last middleware in app.ts
        │
        ├─ isAppError(err) → res.status(err.statusCode).json(...)
        ├─ err instanceof ZodError → res.status(422).json(...)
        └─ unknown → logger.error + res.status(500).json(...)
```

No `catch` block in any handler calls `res.json()` directly. All errors are forwarded to `next(err)` and handled in one place.

---

### AppError

`api/src/errors/AppError.ts` — the custom error class for all known, intentional error conditions.

```typescript
export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,  // HTTP status code
    public readonly code: string         // machine-readable string
  ) {
    super(message)
    this.name = 'AppError'
    Object.setPrototypeOf(this, AppError.prototype)
  }
}
```

`Object.setPrototypeOf` is required because TypeScript's `extends Error` breaks `instanceof` checks in some transpilation targets. Without it, `isAppError(err)` would always return `false`.

**Usage in handlers:**

```typescript
// Resource not found
if (!task) throw new AppError('Task not found', 404, 'TASK_NOT_FOUND')

// Ownership check
if (task.boardId !== req.user.id) throw new AppError('Forbidden', 403, 'FORBIDDEN')

// Duplicate registration
throw new AppError('Email already registered', 409, 'EMAIL_CONFLICT')
```

---

### globalErrorHandler

`api/src/errors/AppError.ts` — registered as the last middleware in `app.ts`.

The handler checks error type in priority order:

**1. AppError** — known operational error. Status code and code come directly from the thrown instance.

```typescript
if (isAppError(err)) {
  res.status(err.statusCode).json({
    success: false,
    message: err.message,
    code: err.code,
  })
  return
}
```

**2. ZodError** — thrown by `Schema.parse()` when input fails validation. Always maps to `422`.

```typescript
if (err instanceof ZodError) {
  res.status(422).json({
    success: false,
    message: 'Validation failed',
    code: 'VALIDATION_ERROR',
    errors: err.flatten().fieldErrors,
  })
  return
}
```

**3. Unknown error** — anything else. Logged at `error` level. Response detail depends on `NODE_ENV`.

```typescript
logger.error({ err }, 'Unhandled error')
res.status(500).json({
  success: false,
  message: process.env.NODE_ENV === 'production'
    ? 'Internal server error'
    : err instanceof Error ? err.message : 'Unknown error',
  code: 'INTERNAL_ERROR',
})
```

In production, the internal error message is never exposed — only `"Internal server error"`. Stack traces are never included.

---

### Zod Validation

Zod schemas are defined and parsed inside each route handler. Unknown fields are blocked with `.strict()`:

```typescript
const CreateTaskSchema = z.object({
  title: z.string().min(1, 'Title is required').max(255, 'Title too long'),
  description: z.string().optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  boardId: z.string().uuid('Invalid board ID'),
}).strict()
```

`.strict()` causes Zod to throw a `ZodError` for any field not in the schema — this is how mass assignment is prevented. Sending `{ "title": "x", "ownerId": "injected" }` returns `422`, not a silently stripped insert.

Path params are also validated:

```typescript
const TaskIdParamSchema = z.object({
  id: z.string().uuid('Invalid task ID'),
})

// In handler:
TaskIdParamSchema.parse(req.params)
```

A non-UUID `:id` in the URL returns `422` before any database call is made.

---

## Error Code Reference

| Code | HTTP | When it's thrown |
|------|------|-----------------|
| `VALIDATION_ERROR` | 422 | Zod schema parse fails — body field is wrong type, missing, invalid enum, or unknown field present |
| `UNAUTHORIZED` | 401 | No `Authorization` header, or JWT is malformed, expired, or signed with wrong secret |
| `INVALID_CREDENTIALS` | 401 | `POST /auth/login` — email not found or `bcrypt.compare` returns false |
| `INVALID_TOKEN` | 401 | `POST /auth/refresh` — token not in Redis (expired, already rotated, or logged out) |
| `FORBIDDEN` | 403 | Valid token, but the requested resource belongs to a different user |
| `NOT_FOUND` | 404 | Route path does not exist (404 catch-all in `app.ts`) |
| `BOARD_NOT_FOUND` | 404 | Board ID does not exist in the database |
| `TASK_NOT_FOUND` | 404 | Task ID does not exist in the database |
| `EMAIL_CONFLICT` | 409 | `POST /auth/register` — email already in the `User` table |
| `RATE_LIMIT_EXCEEDED` | 429 | IP exceeded the request limit on `/auth/login` or `/auth/register` within the 15-minute window |
| `NOT_READY` | 503 | `GET /ready` — PostgreSQL `SELECT 1` or Redis `PING` failed |
| `INTERNAL_ERROR` | 500 | Unhandled exception — programmer error or unexpected infrastructure failure |

---

## HTTP Status Code Semantics

### 401 vs 403

These are strictly distinguished in FlowBoard:

| Code | Meaning | Example |
|------|---------|---------|
| `401 Unauthorized` | Request has no valid identity | Missing Bearer token, expired JWT |
| `403 Forbidden` | Identity is valid but lacks permission | Accessing another user's board with a valid token |

Returning `404` for a resource that exists but belongs to another user would leak the fact that it exists. FlowBoard always returns `403` in this case.

### 404 vs 403 on Ownership Checks

```
GET /boards/:id

→ board does not exist            → 404 BOARD_NOT_FOUND
→ board exists, belongs to you    → 200
→ board exists, belongs to other  → 403 FORBIDDEN  (not 404)
```

### 422 vs 400

| Code | When |
|------|------|
| `422 Unprocessable Entity` | JSON was parsed successfully, but field values failed Zod validation |
| `400 Bad Request` | Request body is not valid JSON (Express `json()` parser rejects it before Zod runs) |

---

## Production vs Development

Error responses change based on `NODE_ENV`:

| Condition | Development | Production |
|-----------|-------------|------------|
| Unhandled error message | Actual `err.message` | `"Internal server error"` |
| Stack trace in response | Never included | Never included |
| Pino log detail | Full `err` object including stack | Full `err` object including stack (logs only — not in response) |
| `pino-pretty` transport | Active | Disabled — raw JSON output |

Stack traces are **never** included in HTTP responses in any environment. They appear only in server logs (Pino `error` level), where they are inaccessible to API consumers.

---

## Reading Error Logs

When an unhandled error is caught by `globalErrorHandler`, Pino logs it at `error` level:

```json
{
  "level": 50,
  "time": 1700000000000,
  "msg": "Unhandled error",
  "err": {
    "type": "Error",
    "message": "connect ECONNREFUSED 127.0.0.1:5432",
    "stack": "Error: connect ECONNREFUSED ...\n    at ..."
  }
}
```

For `AppError` instances, no log is written — they are expected operational states. Only `INTERNAL_ERROR` (500) responses trigger a log entry.

To stream logs in development:

```bash
docker compose logs -f api
```

To filter for errors only:

```bash
docker compose logs -f api | grep '"level":50'
```

---

## Common Error Flows

### Auth token missing or expired

```
Request: GET /boards  (no Authorization header)
  → authenticate middleware
  → jwt.verify throws JsonWebTokenError
  → next(new AppError('Unauthorized', 401, 'UNAUTHORIZED'))
  → globalErrorHandler
  → 401 { success: false, message: 'Unauthorized', code: 'UNAUTHORIZED' }
```

### Validation failure

```
Request: POST /tasks  { "title": "", "boardId": "not-a-uuid" }
  → createTask handler
  → CreateTaskSchema.parse(req.body) throws ZodError
  → next(ZodError)
  → globalErrorHandler
  → 422 {
      success: false,
      message: 'Validation failed',
      code: 'VALIDATION_ERROR',
      errors: {
        title: ['String must contain at least 1 character(s)'],
        boardId: ['Invalid UUID']
      }
    }
```

### Ownership conflict

```
Request: DELETE /tasks/:id  (task belongs to another user)
  → authenticate → req.user attached
  → deleteTask handler
  → prisma.task.findUnique(id) → task found
  → task.board.ownerId !== req.user.id
  → throw new AppError('Forbidden', 403, 'FORBIDDEN')
  → globalErrorHandler
  → 403 { success: false, message: 'Forbidden', code: 'FORBIDDEN' }
```

### Rate limit exceeded

```
Request: POST /auth/login  (11th request within 15-minute window)
  → rateLimiter middleware
  → redis.incr('rate:192.168.1.1') → 11
  → count > MAX_REQUESTS
  → throw new AppError('Too many requests', 429, 'RATE_LIMIT_EXCEEDED')
  → globalErrorHandler
  → 429 { success: false, message: 'Too many requests', code: 'RATE_LIMIT_EXCEEDED' }
```
