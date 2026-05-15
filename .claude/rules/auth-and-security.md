# Auth & Security Rules

> References: [OWASP API Security Top 10](https://owasp.org/API-Security/editions/2023/en/0x00-header/) · [OWASP Auth Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) · [JWT Best Practices (RFC 8725)](https://datatracker.ietf.org/doc/html/rfc8725) · [OWASP JWT Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_for_Java_Cheat_Sheet.html)

---

## JWT

**1. Always specify the algorithm explicitly.**
```typescript
// WRONG — susceptible to alg:none attack
jwt.verify(token, secret)

// CORRECT
jwt.verify(token, secret, { algorithms: ['HS256'] })
```

**2. Keep access token TTL short — 15 minutes maximum.**
Long-lived access tokens cannot be revoked without a blocklist. 15 minutes limits the blast radius of a stolen token.

**3. Use separate secrets for access and refresh tokens.**
```typescript
jwt.sign(payload, process.env.JWT_SECRET,         { expiresIn: '15m' })
jwt.sign(payload, process.env.JWT_REFRESH_SECRET,  { expiresIn: '7d'  })
```

**4. Include only the minimum payload in the JWT.**
Never put passwords, full user objects, or sensitive fields in the token body. `{ sub: userId, email }` is sufficient.

**5. Implement token rotation on every refresh.**
When `POST /auth/refresh` is called: delete the old token from Redis first, then issue the new pair. A reused (rotated) token must return `401` immediately — this is replay attack prevention.

**6. Logout must invalidate the server-side session.**
`POST /auth/logout` deletes the refresh token key from Redis. A client-side delete alone is not sufficient.

---

## Passwords

**7. Hash with bcrypt, cost factor 12 minimum.**
```typescript
const hash = await bcrypt.hash(password, 12)
```
Cost factor 12 takes ~300ms on modern hardware — slow enough to deter brute force, fast enough for UX. Never go below 12.

**8. Use `bcrypt.compare` for verification — never `===`.**
`bcrypt.compare` is constant-time. String comparison leaks timing information.

**9. Never log passwords.** Configure Pino redact to strip `body.password` at the logger level, not in individual handlers.

**10. Return a generic error on login failure.**
```typescript
// WRONG — user enumeration
throw new AppError('Email not found', 401)
throw new AppError('Wrong password', 401)

// CORRECT
throw new AppError('Invalid credentials', 401, 'INVALID_CREDENTIALS')
```

---

## Access Control (OWASP A01)

**11. Ownership checks are mandatory on every mutating route.**
Every `PATCH`, `DELETE`, and owner-scoped `GET` must verify `req.user.id === resource.ownerId` before executing the operation. Mismatch → `403 Forbidden`.

**12. Perform the ownership check before the DB write.**
Check first, mutate second. Never update and then check.
```typescript
// WRONG
await prisma.task.update({ where: { id }, data })
if (task.userId !== req.user.id) throw new AppError('Forbidden', 403)

// CORRECT
const task = await prisma.task.findUnique({ where: { id } })
if (!task) throw new AppError('Not found', 404, 'TASK_NOT_FOUND')
if (task.userId !== req.user.id) throw new AppError('Forbidden', 403, 'FORBIDDEN')
await prisma.task.update({ where: { id }, data })
```

**13. Return `403`, not `404`, for ownership failures.**
`404` on a resource the user doesn't own leaks the fact that the resource exists. Use `403` consistently.

**14. Never trust `req.body` for ownership fields.**
`ownerId`, `userId`, `isAdmin` — all server-side assigned. Strip via Zod `.strict()`.

---

## Input Validation (OWASP A08)

**15. Every route that accepts body input has a Zod schema. No exceptions.**

**16. Use `.strict()` on request body schemas.**
Unknown fields are stripped silently. A body containing `{ isAdmin: true }` must not reach Prisma.

**17. Never spread `req.body` into a Prisma call.**
```typescript
// WRONG
prisma.task.create({ data: req.body })

// CORRECT
const data = CreateTaskSchema.parse(req.body)
prisma.task.create({ data: { ...data, userId: req.user.id } })
```

**18. Validate path params as UUIDs.**
```typescript
const ParamSchema = z.object({ id: z.string().uuid() })
```

---

## Security Middleware (OWASP A05)

**19. Apply middleware in this exact order in `app.ts`:**
```
helmet()  →  cors()  →  express.json({ limit: '10kb' })  →  app.set('trust proxy', 1)  →  pino-http  →  routes
```
Helmet must be first — headers on every response including errors.

**20. CORS must not allow all origins.**
```typescript
cors({ origin: process.env.ALLOWED_ORIGINS?.split(','), credentials: true })
```

**21. Body size limit prevents payload-based DoS.**
`express.json({ limit: '10kb' })` — a 15kb payload returns `413`.

**22. Rate limiter must fail open.**
If Redis is unreachable, log the error and call `next()`. Never block traffic because the rate limit store is down.

---

## Secrets

**23. No secrets in source code.** JWT secrets, DB URLs, Redis passwords — all from environment variables.

**24. `.env` is in `.gitignore`. `.env.example` contains only placeholder values.**

**25. Validate required env vars at process startup.**
If `JWT_SECRET` is missing, exit with a clear error before the first request arrives.
