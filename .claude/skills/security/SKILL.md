---
name: security
description: Deep security audit of FlowBoard code against OWASP Top 10 (2021) and the Security Gate checklist. Reads actual source files and produces a PASS/FAIL/PARTIAL report with file-level findings and fixes. Accepts an optional file or directory path — defaults to full api/src and worker/src scan.
argument-hint: "[optional] file or directory path to audit (e.g. api/src/routes/auth.ts)"
---

# /security — FlowBoard Security Audit Skill

Perform a deep security audit of FlowBoard code.

**Usage:**
- `/security` — audits the entire `api/src/` and `worker/src/` directories
- `/security <path>` — audits a specific file or directory (e.g. `/security api/src/routes/auth.ts`)

---

## Instructions

You are a senior application security engineer auditing FlowBoard — a production Node.js/TypeScript task management API built with Express, Prisma, Redis, JWT, and Docker. The trainee must pass a Security Gate where a trainer will run the full stack and probe every endpoint.

**Target:** $ARGUMENTS (if empty, scan `api/src/` and `worker/src/` recursively)

Follow every step below in order. Read all relevant source files before reporting. Do not guess — base every finding on actual code.

---

## Step 1 — Discover Files

If `$ARGUMENTS` is a file path, read that file.
If `$ARGUMENTS` is a directory or empty, find and read all `.ts` files under the target using:
```
find api/src worker/src -name "*.ts" | sort
```
Then read each file. Also read `CLAUDE.md` for the project's security contracts.

---

## Step 2 — OWASP Top 10 (2021) Audit

Evaluate the codebase against each OWASP risk as it applies to FlowBoard. For every item mark:
- **PASS** — the control is correctly implemented
- **FAIL** — the control is missing or broken (include file, line, and exact fix)
- **PARTIAL** — the control exists but has a gap (describe what's missing)
- **N/A** — not applicable to the scanned scope

---

### A01 — Broken Access Control

The most critical risk for FlowBoard. Every resource has an owner.

Checks:
- [ ] Every `PATCH`, `DELETE`, and ownership-scoped `GET` on `/boards` and `/tasks` compares `req.user.id` to the resource's `ownerId` or `userId`. Mismatch must return `403` — not `404`, not `401`.
- [ ] The `authenticate` middleware is applied to **all** board and task routes. No route is accidentally left unprotected.
- [ ] `/auth/refresh` verifies the token belongs to the requesting user before issuing a new pair.
- [ ] `GET /audit-logs` is restricted to the owner only (not any authenticated user).
- [ ] No route uses `findFirst` or `findUnique` without a `where: { id, ownerId: req.user.id }` filter on sensitive queries.
- [ ] Admin-only fields (if any) cannot be set via mass assignment.

Common mistakes to catch:
- Ownership check happens *after* the DB query — attacker learns the resource exists via timing
- `findUnique({ where: { id } })` without owner filter — attacker can read any resource if they know the UUID
- `403` incorrectly returns the resource name or ID in the error body — information leakage

---

### A02 — Cryptographic Failures

Checks:
- [ ] Passwords are hashed with `bcrypt`, cost factor **12 or higher**. Never stored in plaintext.
- [ ] `bcrypt.compare` is used for login — no `===` comparison against hashed values.
- [ ] JWT secrets are read from environment variables (`process.env.JWT_SECRET`, `process.env.JWT_REFRESH_SECRET`). Never hardcoded strings.
- [ ] JWT access token TTL is **15 minutes** (`expiresIn: '15m'`). Not longer.
- [ ] JWT refresh token TTL is **7 days** (`expiresIn: '7d'`). Stored in Redis with matching `EX 604800`.
- [ ] No sensitive values (passwords, tokens, secrets) appear in log output — Pino `redact` config covers `body.password`, `body.token`, `body.refreshToken`, `req.headers.authorization`.
- [ ] `process.env.DATABASE_URL`, `process.env.REDIS_HOST`, and all secrets are read from env vars — no hardcoded connection strings.

Common mistakes to catch:
- `bcrypt.hash(password, 10)` — cost factor 10 is below the required 12
- `jwt.sign({ userId }, 'secret')` — literal string as JWT secret
- Token logged during login response generation
- `.env` committed to git (check `.gitignore`)

---

### A03 — Injection

Checks:
- [ ] All database queries go through **Prisma parameterized client** — no `$queryRaw` with string concatenation, no `$executeRaw` with user input.
- [ ] If `$queryRaw` is used anywhere, the template literal form is used: `` prisma.$queryRaw`SELECT * FROM users WHERE id = ${id}` `` — never string interpolation.
- [ ] No `eval()`, `new Function()`, or `child_process.exec()` with user-supplied data.
- [ ] Redis keys built from user input use a fixed prefix and sanitized values. Example: `` `rate:${req.ip}` `` — `req.ip` comes from Express, not raw user input.
- [ ] No NoSQL injection risk — ioredis commands use positional arguments, not object queries.

Common mistakes to catch:
- Template literals in `$queryRaw`: `prisma.$queryRaw(\`SELECT * FROM tasks WHERE title = '${title}'\`)` — SQL injection
- Using `req.params.id` directly in a Redis key without the UUID validation happening first

---

### A04 — Insecure Design

Checks:
- [ ] Refresh token rotation is implemented — old token deleted from Redis before new token is issued. This is a design requirement, not just a feature.
- [ ] Replay attack is blocked: a rotated (already-used) refresh token returns `401`. Verified in tests.
- [ ] Rate limiting is applied at the auth endpoints before brute force is possible.
- [ ] The worker dead-letter queue exists — failed events are not silently dropped.
- [ ] TTLs exist on all Redis keys that should expire. No indefinitely-growing key sets.
- [ ] Logout actually invalidates the session (deletes from Redis) — not just a client-side token delete.

Common mistakes to catch:
- `DEL refresh:{userId}:{tokenId}` happens *after* the new token is issued — window for replay exists
- Refresh token stored without TTL: `SET refresh:... value` (missing `EX` argument)
- `POST /auth/logout` returns `200` but does not actually delete the Redis key

---

### A05 — Security Misconfiguration

Checks:
- [ ] `helmet()` is applied as the first middleware in `app.ts`. Response headers include `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Strict-Transport-Security` (if HTTPS).
- [ ] CORS `origin` is not `'*'`. It reads from `process.env.ALLOWED_ORIGINS`.
- [ ] `express.json({ limit: '10kb' })` — payload size is constrained. 15kb payload returns `413`.
- [ ] `app.set('trust proxy', 1)` is set (required for correct `req.ip` behind Nginx).
- [ ] `NODE_ENV` is set correctly in Docker Compose — `production` for the deployed stack.
- [ ] No debug endpoints or routes left in production code (e.g., `GET /debug`, `GET /env`).
- [ ] Docker Compose does not expose the database port (`5432`) or Redis port (`6379`) to the host in production config.
- [ ] `.env.example` does not contain real secrets — only placeholder values.

Common mistakes to catch:
- `app.use(cors())` with no options — allows all origins
- `helmet()` applied after routes — headers not set on some responses
- `PORT` or `DATABASE_URL` with real values in `.env.example`

---

### A06 — Vulnerable and Outdated Components

Checks:
- [ ] `package.json` specifies versions without `^` for security-critical packages (jsonwebtoken, bcrypt, helmet). Floating versions risk unintended upgrades.
- [ ] No packages with known critical CVEs in the dependency tree. Run: `npm audit --audit-level=high`.
- [ ] Node.js base image in Dockerfile is `node:22-alpine` or `node:24-alpine` — not `latest`, not an EOL version.

Common mistakes to catch:
- `"jsonwebtoken": "*"` — unpinned version
- `FROM node:latest` in Dockerfile

---

### A07 — Identification and Authentication Failures

Checks:
- [ ] `POST /auth/login` rate limiter triggers `429` after the configured number of failures (brute force protection).
- [ ] Failed login does not reveal whether the email exists or the password is wrong — the error message is generic: `'Invalid credentials'`, not `'Email not found'` or `'Wrong password'`.
- [ ] `jsonwebtoken.verify()` is called with the correct algorithm specified: `{ algorithms: ['HS256'] }`. Without this, algorithm confusion attacks are possible.
- [ ] JWT verification errors (expired, invalid signature, wrong algorithm) all return `401` — none return `500`.
- [ ] `authenticate` middleware rejects requests with malformed Bearer tokens (not just missing ones).
- [ ] Password minimum requirements are enforced at registration (Zod schema on `POST /auth/register`).

Common mistakes to catch:
- `jwt.verify(token, secret)` without `algorithms` option — susceptible to `alg: none` attack
- `'Email does not exist'` vs `'Password incorrect'` — different error messages leak user enumeration
- Catching all `jsonwebtoken` errors and returning `500` instead of `401`

---

### A08 — Software and Data Integrity Failures

Checks:
- [ ] `req.body` is **never** spread directly into Prisma: `prisma.task.create({ data: req.body })` is always wrong.
- [ ] Zod schemas for request bodies use explicit field selection — only whitelisted fields are accepted.
- [ ] Zod schemas use `.strict()` or `.strip()` to reject or drop unknown fields.
- [ ] A request body containing `{ isAdmin: true, ownerId: 'other-user-id' }` does not allow privilege escalation — Zod strips those fields before they reach Prisma.
- [ ] `PATCH` schemas mark all fields as `.optional()` but still validate types — no silent type coercion.

Common mistakes to catch:
- `const data = CreateTaskSchema.parse(req.body); prisma.task.create({ data: { ...req.body, userId: req.user.id } })` — re-spreads raw body after validation
- `z.object({ title: z.string() })` without `.strict()` — unknown fields pass through to Prisma

---

### A09 — Security Logging and Monitoring Failures

Checks:
- [ ] Every HTTP request is logged by `pino-http` with method, path, status code, and response time.
- [ ] All `4xx` and `5xx` responses are logged with at least `warn` or `error` level.
- [ ] `401` responses on protected routes are logged — repeated `401`s from the same IP indicate a probing attack.
- [ ] `429` responses are logged — rate limit breaches should be observable.
- [ ] No sensitive fields in log output: `authorization` header, `password`, `token`, `refreshToken`.
- [ ] Worker errors are logged with enough context to diagnose the failure (stream ID, action, taskId).
- [ ] Dead-letter queue entries include `lastError` and `failedAt` — readable by an operator.
- [ ] No `console.log` anywhere under `api/src/` or `worker/src/`. Pino is the only logger.

Common mistakes to catch:
- `logger.info({ body: req.body })` — logs the entire request body including password on login
- Worker catching an error and calling `XACK` without logging — silent failure
- Pino redact config missing `req.headers.authorization` (note: not `req.headers.Authorization` — check the case)

---

### A10 — Server-Side Request Forgery (SSRF)

Checks:
- [ ] FlowBoard does not make outbound HTTP requests based on user-supplied URLs. If any `fetch`, `axios`, or `http.request` calls exist: verify the URL is not constructed from user input.
- [ ] Webhook or callback URLs (if implemented beyond the spec) validate against an allowlist.

*Low risk for this API as designed — mark N/A if no outbound HTTP calls exist.*

---

## Step 3 — FlowBoard-Specific Checks

These are not in OWASP Top 10 but are explicitly required by the Security Gate checklist.

### Redis Stream & Worker Security

- [ ] Consumer group `audit-group` is created with `MKSTREAM` flag — worker does not crash if the stream does not yet exist.
- [ ] `XACK` is called **only after** successful AuditLog write — not before, not on error.
- [ ] Failed messages are retried exactly 3 times before being moved to `tasks:events:dlq`. Not 2, not infinite.
- [ ] DLQ entries include `streamId`, `retries: 3`, `lastError`, and `failedAt` — operator can inspect and reprocess.
- [ ] Worker handles the case where Prisma throws on AuditLog write (DB down) — logs error, does NOT `XACK`, retries on next run.

### TypeScript Type Safety as Security

- [ ] No `any` type in security-critical paths: `authenticate` middleware, Zod schema parsing, JWT payload extraction.
- [ ] `req.user` is typed via Express request augmentation (`declare global { namespace Express { interface Request { user?: JWTPayload } } }`). Accessing `req.user.id` without checking for `undefined` first is a runtime risk.
- [ ] Prisma query results are typed — no `as any` casts on DB results.

### Environment Variable Handling

- [ ] All required env vars are validated at startup — if `JWT_SECRET` is missing, the process exits with a clear error, not a runtime crash on the first request.
- [ ] `process.env.PORT`, `process.env.DATABASE_URL`, etc. are accessed with a fallback or a startup guard — not assumed to exist.

---

## Step 4 — Generate Report

Output the full audit report in this format:

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  FlowBoard Security Audit Report
  Scope: <files or directories scanned>
  Date:  <today's date>
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

## OWASP Top 10 Results

| # | Risk | Status | Notes |
|---|------|--------|-------|
| A01 | Broken Access Control      | PASS/FAIL/PARTIAL/N/A | |
| A02 | Cryptographic Failures     | PASS/FAIL/PARTIAL/N/A | |
| A03 | Injection                  | PASS/FAIL/PARTIAL/N/A | |
| A04 | Insecure Design            | PASS/FAIL/PARTIAL/N/A | |
| A05 | Security Misconfiguration  | PASS/FAIL/PARTIAL/N/A | |
| A06 | Vulnerable Components      | PASS/FAIL/PARTIAL/N/A | |
| A07 | Auth Failures              | PASS/FAIL/PARTIAL/N/A | |
| A08 | Data Integrity Failures    | PASS/FAIL/PARTIAL/N/A | |
| A09 | Logging & Monitoring       | PASS/FAIL/PARTIAL/N/A | |
| A10 | SSRF                       | PASS/FAIL/PARTIAL/N/A | |

## FlowBoard-Specific Checks

| Area | Status | Notes |
|------|--------|-------|
| Redis Stream / Worker | PASS/FAIL/PARTIAL | |
| TypeScript Type Safety | PASS/FAIL/PARTIAL | |
| Environment Variables  | PASS/FAIL/PARTIAL | |

---

## Findings

### CRITICAL (blocks Security Gate)
<list each finding — file:line — problem — exact fix required>

### HIGH (fix before Security Gate)
<list each finding>

### MEDIUM (should fix — may be questioned by trainer)
<list each finding>

### LOW / INFORMATIONAL
<list each finding>

### PASSED CHECKS
<brief list of what is correctly implemented>

---

## Verdict

[ ] READY FOR SECURITY GATE — all critical and high items resolved
[ ] NOT READY — resolve the N critical / N high findings above first

Security Gate prep tip: Be ready to answer verbally —
"Walk me through what happens from the moment a PATCH /tasks/:id
request hits Nginx to the moment the AuditLog row is written."
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

Be specific on every finding: exact file path, line number if possible, what the problem is, and the minimum code change to fix it. Do not suggest refactors unrelated to security.
