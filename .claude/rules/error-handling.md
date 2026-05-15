# Error Handling Rules

> References: [Express Error Handling Guide](https://expressjs.com/en/guide/error-handling.html) · [Node.js Error Handling Best Practices](https://github.com/goldbergyoni/nodebestpractices#2-error-handling-practices) · [HTTP Status Codes (RFC 9110)](https://www.rfc-editor.org/rfc/rfc9110#name-status-codes)

---

## The Core Pattern

**1. All errors flow through `next(err)` to the global handler.**
No `res.status().json()` inside catch blocks. Ever.
```typescript
// WRONG — bypasses global handler, inconsistent response shape
app.get('/tasks/:id', async (req, res) => {
  try { ... }
  catch (err) { res.status(500).json({ error: err.message }) }
})

// CORRECT
app.get('/tasks/:id', async (req, res, next) => {
  try { ... }
  catch (err) { next(err) }
})
```

**2. Throw `AppError` for all known error conditions.**
```typescript
throw new AppError('Task not found', 404, 'TASK_NOT_FOUND')
throw new AppError('Forbidden', 403, 'FORBIDDEN')
throw new AppError('Invalid credentials', 401, 'INVALID_CREDENTIALS')
```

**3. The global error handler is the last middleware registered in `app.ts`.**
```typescript
app.use(globalErrorHandler)  // must come after all routes
```
Express identifies error handlers by their four-argument signature: `(err, req, res, next)`.

---

## AppError Class

**4. `AppError` carries `statusCode` and `code` — not just a message.**
```typescript
export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message)
    this.name = 'AppError'
    Object.setPrototypeOf(this, AppError.prototype)  // required for instanceof in TS
  }
}
```
`Object.setPrototypeOf` is necessary because TypeScript's `extends Error` can break `instanceof` checks in some transpilation targets.

**5. Use `isAppError` type guard to distinguish known from unknown errors.**
```typescript
export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError
}
```

---

## Global Error Handler

**6. The global handler distinguishes `AppError`, `ZodError`, and unknown errors.**
```typescript
export const globalErrorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (isAppError(err)) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      code: err.code,
    })
    return
  }

  if (err instanceof ZodError) {
    res.status(422).json({
      success: false,
      message: 'Validation failed',
      code: 'VALIDATION_ERROR',
      errors: err.flatten().fieldErrors,
    })
    return
  }

  // Unknown error — log full details, return generic response
  logger.error({ err }, 'Unhandled error')
  res.status(500).json({
    success: false,
    message: process.env.NODE_ENV === 'production'
      ? 'Internal server error'
      : (err instanceof Error ? err.message : 'Unknown error'),
    code: 'INTERNAL_ERROR',
  })
}
```

**7. Never expose stack traces or Prisma error details in production.**
`NODE_ENV=production` → generic message only. Stack traces in error responses are a free information leak for attackers.

**8. Log unknown errors at `error` level with the full error object.**
`logger.error({ err }, 'Unhandled error')` — Pino serializes the error including the stack. Never swallow unknown errors silently.

---

## HTTP Status Code Standards

Use these codes consistently. Deviating causes confusion in tests and for clients.

| Code | When to use |
|------|-------------|
| `200` | Successful GET, PATCH, POST that returns data |
| `201` | Successful POST that creates a resource |
| `204` | Successful DELETE or logout (no response body) |
| `400` | Malformed request (bad JSON syntax, missing required header) |
| `401` | Missing or invalid authentication token |
| `403` | Authenticated but not authorized (wrong owner) |
| `404` | Resource not found |
| `409` | Conflict (duplicate email on register) |
| `413` | Request body too large |
| `422` | Well-formed request but failed validation (Zod error) |
| `429` | Rate limit exceeded |
| `500` | Unexpected server error (never throw this intentionally) |
| `503` | Service dependency unavailable (DB or Redis down on `/ready`) |

**9. `401` vs `403` distinction is strict.**
- `401 Unauthorized` → the request has no valid identity. Missing token, expired token.
- `403 Forbidden` → the identity is valid but lacks permission. Accessing another user's resource.
Conflating these confuses clients and hides authorization logic.

**10. Never return `200` for an error condition.** Not even with `{ success: false }` in the body. HTTP status codes are the contract — clients and load balancers rely on them.

---

## Operational Errors vs Programmer Errors

**11. Operational errors are expected — throw `AppError`.**
Examples: resource not found, invalid credentials, rate limit hit, validation failure. These are not bugs — they are valid states the system handles.

**12. Programmer errors are bugs — let them crash (or be caught by the global handler).**
Examples: `TypeError: Cannot read property of undefined`, failed `JSON.parse` on a hardcoded string. These should never be caught and swallowed. Let the global handler log them and return `500`.

**13. Never catch and swallow errors without logging.**
```typescript
// WRONG — silent failure
try { await redis.set(...) } catch (err) {}

// CORRECT — fail open, but log
try {
  await redis.set(...)
} catch (err) {
  logger.error({ err }, 'Redis set failed')
}
```
