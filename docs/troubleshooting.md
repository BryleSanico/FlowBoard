# FlowBoard — Troubleshooting

Practical fixes for common issues encountered during development, testing, and the Security Gate review.

---

## Quick Diagnostics

Run these first before digging into a specific issue:

```bash
# Are all five services running and healthy?
docker compose ps

# Recent logs from a specific service
docker compose logs --tail=50 api
docker compose logs --tail=50 worker
docker compose logs --tail=50 db

# Is the API reachable?
curl http://localhost/api/health

# Are DB and Redis reachable from the API?
curl http://localhost/api/ready
```

---

## Docker & Startup

### Services fail to start — port 80 already in use

**Symptom:** `Error starting userland proxy: listen tcp4 0.0.0.0:80: bind: address already in use`

**Cause:** Something else (Apache, another Nginx instance, another Compose stack) is using port 80.

**Fix:**
```bash
# Find what's using port 80
sudo lsof -i :80

# Stop the conflicting process, or change the host port in docker-compose.yml
ports:
  - "8080:80"   # use 8080 instead
```

---

### `api` or `worker` container exits immediately

**Symptom:** Container shows `Exited (1)` in `docker compose ps`.

**Cause:** Usually a missing or malformed environment variable. The API and Worker validate required env vars at startup and call `process.exit(1)` if any are missing.

**Fix:**
```bash
# Check what the container printed before exiting
docker compose logs api

# Confirm .env exists and has no CHANGE_ME placeholders
cat .env | grep CHANGE_ME
```

Make sure `.env` has all variables from `.env.example` set to real values, especially `JWT_SECRET`, `JWT_REFRESH_SECRET`, and `DATABASE_URL`.

---

### `db` health check never passes — `api` never starts

**Symptom:** `api` stays in `waiting` state. `docker compose logs db` shows PostgreSQL still initializing.

**Cause:** PostgreSQL takes a few seconds on first boot (initializing data directory). The health check retries up to 5 times with 5-second intervals — wait 30 seconds before investigating.

**Fix:**
```bash
# Watch health status in real time
watch docker compose ps

# If db is healthy but api still won't start, check api logs
docker compose logs api
```

If PostgreSQL keeps failing, the data directory may be corrupted:
```bash
npm run down:clean   # removes named volumes — destroys all data
npm run build
```

---

### Changes to source files are not reflected in the running container

**Cause:** Docker uses cached layers. Source file changes require a rebuild.

**Fix:**
```bash
npm run build
```

For faster iteration in development, consider using a bind-mount volume in `docker-compose.yml` and running `tsc --watch` inside the container. That is not the default setup and is not needed for the Security Gate.

---

### `docker compose up` works but `curl http://localhost/api/health` times out

**Cause:** Nginx is not running or the proxy config points to the wrong upstream.

**Fix:**
```bash
docker compose logs nginx

# Confirm Nginx is healthy
docker compose ps nginx

# Test the API directly (bypassing Nginx)
docker compose exec api curl http://localhost:3000/health
```

If the direct call works, the issue is in `nginx/nginx.conf` — confirm the `proxy_pass` target matches the api service name and port.

---

## Database

### Migration fails — `relation already exists`

**Symptom:** `npx prisma migrate dev` fails with `ERROR: relation "User" already exists`.

**Cause:** Migrations were applied before but the `_prisma_migrations` tracking table is out of sync, or you manually ran SQL against the database.

**Fix:** Reset the database (destroys all data):
```bash
docker compose exec api npx prisma migrate reset
```

This drops the database, recreates it, and re-applies all migrations from scratch. Run `npx prisma db seed` again afterwards.

---

### Seed fails — `Unique constraint failed on field: email`

**Cause:** The seed user already exists and `upsert` was not used, or an older version of `seed.ts` used `create` instead of `upsert`.

**Fix:** The seed script uses `upsert` — running it a second time should be safe. If it still fails, the data was inserted manually. Delete the conflicting row:
```bash
docker compose exec db psql -U postgres -d flowboard \
  -c "DELETE FROM \"User\" WHERE email = 'dev@flowboard.local';"

npm run seed
```

---

### Prisma Studio shows no tables

**Cause:** Migrations have not been applied yet.

**Fix:**
```bash
npm run migrate
npm run seed
```

Then reopen Studio:
```bash
npm run studio
```

---

### `npm run typecheck` fails with `Cannot find module '@prisma/client'`

**Cause:** Prisma Client has not been generated yet, or the container was rebuilt without running `prisma generate`.

**Fix:**
```bash
docker compose exec api npx prisma generate
npm run typecheck
```

`prisma generate` is typically run automatically as a `postinstall` script — confirm `package.json` has this:
```json
"scripts": {
  "postinstall": "prisma generate"
}
```

---

## Redis

### Rate limit key never appears after login requests

**Symptom:** `docker compose exec redis redis-cli KEYS "rate:*"` returns empty.

**Cause 1:** `app.set('trust proxy', 1)` is missing from `app.ts`. Without it, `req.ip` is the Nginx container IP, not the client IP. All requests use the same IP string.

**Cause 2:** The rate limiter is not applied to the auth route. Confirm `rateLimiter` middleware is attached to `POST /auth/login` and `POST /auth/register`.

**Fix:** Add `app.set('trust proxy', 1)` before routes are mounted in `app.ts`, and verify the middleware is applied at the route level.

---

### Refresh token `401` immediately after login

**Symptom:** Login returns a refresh token, but using it immediately returns `401 INVALID_TOKEN`.

**Cause:** The token was not stored in Redis on login. The `POST /auth/login` handler must call `redis.set('refresh:{userId}:{tokenId}', userId, 'EX', 604800)` after signing the refresh token.

**Diagnosis:**
```bash
docker compose exec redis redis-cli KEYS "refresh:*"
```

If this returns empty after a fresh login, the storage step is missing from the login handler.

---

### `POST /auth/refresh` always returns `401` even with a fresh token

**Symptom:** A token that was just issued returns `INVALID_TOKEN` when used immediately.

**Cause:** The Redis key format in the storage step does not match the lookup step. The key must be `refresh:{userId}:{tokenId}` in both places.

**Diagnosis:**
```bash
# After login, check what keys exist
docker compose exec redis redis-cli KEYS "refresh:*"

# Decode the refresh token payload to get userId and tokenId
# (base64-decode the middle segment of the JWT)
echo "<middle_segment>" | base64 -d
```

Confirm the `sub` (userId) and `jti` (or whatever field carries `tokenId`) in the token payload match the key pattern in Redis.

---

### Redis `PING` command fails in the `api` container

**Symptom:** `GET /ready` returns `503` with `redis: "error"` but the redis container is running.

**Fix:**
```bash
# Test Redis connectivity from inside the api container
docker compose exec api sh -c 'redis-cli -h redis ping'

# Check the REDIS_HOST env var — must be the container name, not localhost
docker compose exec api sh -c 'echo $REDIS_HOST'
```

`REDIS_HOST` must be `redis` (the Docker service name), not `localhost` or `127.0.0.1`.

---

## Authentication

### All protected routes return `401` with a valid-looking token

**Cause 1:** `JWT_SECRET` in the container does not match the secret used to sign the token. This happens when `.env` is changed after containers were built.

**Fix:** Rebuild containers after changing secrets:
```bash
npm run down
npm run build
```

**Cause 2:** The `Authorization` header format is wrong. It must be `Bearer <token>` — the word `Bearer` followed by a space, then the token. No quotes.

**Cause 3:** `authenticate` middleware is not applied to the router. Confirm `router.use(authenticate)` is at the top of the boards and tasks routers.

---

### `POST /auth/login` returns `401` with correct credentials

**Symptom:** You know the password is right but login still fails.

**Cause:** The password in the database was hashed with a different plaintext value, or the seed ran before the `SEED_PASSWORD` env var was set.

**Fix:** Re-run the seed after setting `SEED_PASSWORD` in `.env`:
```bash
# Delete the existing seed user first (if using upsert, this may not be needed)
docker compose exec db psql -U postgres -d flowboard \
  -c "DELETE FROM \"User\" WHERE email = 'dev@flowboard.local';"

npm run seed
```

Or register a new user directly via the API:
```bash
curl -X POST http://localhost/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"TestPass123!"}'
```

---

### Replay attack test does not return `401` on second refresh

**Symptom:** Using the same refresh token twice both succeed.

**Cause:** The refresh handler is not deleting the old token before issuing the new one. The `redis.del(...)` call must happen before `redis.set(...)` for the new token.

**Diagnosis:** Check the handler step order in `routes/auth.ts`:
1. Verify JWT signature
2. Extract `userId` and `tokenId`
3. `redis.get(...)` — check existence
4. `redis.del(...)` — delete old key ← must happen here
5. `redis.set(...)` — store new token
6. Return new token pair

---

## Worker & Audit Logs

### AuditLog rows are not being written after task mutations

**Cause 1:** The worker container is not running.
```bash
docker compose ps worker
docker compose logs worker
```

**Cause 2:** `publishTaskEvent` is not being called in the task route handlers. Confirm there is an `await publishTaskEvent(...)` call after every `prisma.task.create / update / delete` in `routes/tasks.ts`.

**Cause 3:** The consumer group does not exist. The worker creates it on startup — if startup failed, the group may be missing.
```bash
docker compose exec redis redis-cli XINFO GROUPS tasks:events
```

If the group is missing, restart the worker:
```bash
docker compose restart worker
```

---

### Worker is running but the stream has no entries

**Symptom:** `XINFO GROUPS tasks:events` fails with `ERR no such key`.

**Cause:** No task mutations have been made yet (stream is created lazily by `MKSTREAM` on the first `XREADGROUP` call), or `publishTaskEvent` is never calling `redis.xadd`.

**Fix:** Make a task mutation and re-check:
```bash
# Create a task via the API, then:
docker compose exec redis redis-cli XLEN tasks:events
```

If `XLEN` returns 0 after a task create, `publishTaskEvent` is not running correctly. Add a `logger.info` call inside `events.ts` to confirm it is being reached.

---

### Messages accumulate in the pending entries list (PEL)

**Symptom:** `XINFO GROUPS tasks:events` shows a growing `pending` count.

**Cause:** The worker is processing messages but `XACK` is never called, or the worker crashes before `XACK`.

**Fix:** Confirm `XACK` is called **after** the `prisma.auditLog.create` call, not before or in a `finally` block that runs regardless of success:
```typescript
await writeAuditLog(event)           // DB write
await redis.xack('tasks:events', 'audit-group', streamId)  // ACK after success
```

---

### DLQ entries are appearing unexpectedly

**Symptom:** `tasks:events:dlq` is non-empty but no intentional failures were introduced.

**Fix:**
```bash
# Inspect the DLQ entry
docker compose exec redis redis-cli LRANGE tasks:events:dlq 0 -1
```

The JSON entry includes `lastError` — read it to identify the failure. Common causes:
- Prisma connection error (DB was restarting)
- `userId` or `taskId` in the event does not reference an existing row (FK constraint)
- Malformed event payload (JSON parse error)

---

## TypeScript

### `npm run typecheck` prints the tsc help screen instead of checking types

**Symptom:** Running `npm run typecheck` outputs the TypeScript compiler help page and exits with code 1.

**Cause:** The production image (`target: production` in the Dockerfile) only contains `dist/`, `node_modules/`, and `prisma/` — no TypeScript source files and no `tsconfig.json`. When `tsc --noEmit` finds no project, it prints help instead of erroring.

**Fix:** The `typecheck` script uses `docker-compose.test.yml` which builds from `target: builder` (has all source files). No services need to be running — `--no-deps` skips starting db and redis:

```bash
npm run typecheck
# Correct output: (no output) = zero errors
```

If you previously ran a version of the script with `docker compose exec api npx tsc --noEmit`, that exec'd into the production container which has no source files — always use the npm script.

---

### `npm run typecheck` reports `error TS2307: Cannot find module`

**Cause 1:** A new dependency was added to `package.json` but not installed inside the container.

**Fix:**
```bash
docker compose exec api npm install
npm run typecheck
```

**Cause 2:** A `@types/` package is missing.

**Fix:** Install the types package and rebuild:
```bash
docker compose exec api npm install --save-dev @types/<package-name>
```

---

### `error TS7006: Parameter 'req' implicitly has an 'any' type`

**Cause:** A route handler is defined as an inline arrow function without type annotations.

**Fix:** Use named functions with explicit Express types:
```typescript
// WRONG — no types, triggers noImplicitAny
router.get('/:id', async (req, res, next) => { ... })

// CORRECT
export const getTask = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => { ... }

router.get('/:id', getTask)
```

---

### `error TS2345` on Prisma query results

**Cause:** The Prisma Client types are out of sync with the schema. This happens when `schema.prisma` is modified but `prisma generate` was not re-run.

**Fix:**
```bash
docker compose exec api npx prisma generate
npm run typecheck
```

---

## Tests

### Tests fail with `ECONNREFUSED` on database or Redis

**Cause:** Tests are running against `docker-compose.yml` instead of `docker-compose.test.yml`, or the test stack is not running.

**Fix:**
```bash
# Simplest — uses the npm script (builds + runs in one command)
npm test
```

Never run `npx jest` from the host — it will try to connect to a database on `localhost` instead of the Docker network.

---

### `exec` fails with "service api is not running" after `npm test`

**Cause:** This is expected. The test api container is not a server — its command is `npx jest --forceExit`, which exits immediately when tests finish. After `npm test` completes, the api container is in `Exited` state. `exec` only works on running containers.

**Fix:** Use `run` instead of `exec` to spin up a new one-shot container from the same test image:

```bash
# Run a specific test file (db and redis from the previous run are still up)
docker compose -f docker-compose.test.yml run --rm api \
  sh -c "npx jest --runInBand --forceExit tests/auth.test.ts"

# Run the full suite again without rebuilding (source hasn't changed)
docker compose -f docker-compose.test.yml run --rm api \
  sh -c "npx prisma migrate deploy && npx jest --runInBand --forceExit"
```

`run --rm` creates a fresh container from the test image, runs the command, then removes the container. Omit `npx prisma migrate deploy` on re-runs when you haven't added new migrations — the schema is already applied.

---

### Tests pass individually but fail when run together

**Cause:** Test files are sharing state — a record created by one test is interfering with another.

**Fix:** Each test file's `afterAll` must clean up in FK-safe order:
```typescript
afterAll(async () => {
  await prisma.auditLog.deleteMany()
  await prisma.task.deleteMany()
  await prisma.board.deleteMany()
  await prisma.user.deleteMany({ where: { email: 'test@flowboard.test' } })
  await prisma.$disconnect()
})
```

Deleting in any other order triggers foreign key constraint errors.

---

### Coverage is below 80%

**Cause:** Error paths and ownership-conflict cases are not covered.

**Checklist of commonly missed cases:**

| Endpoint | Missing test |
|----------|-------------|
| Any protected route | `401` — no Bearer token |
| Any ownership route | `403` — valid token but different user's resource |
| Any body-accepting route | `422` — missing required field |
| `POST /auth/refresh` | `401` — same token used twice (replay attack) |
| `POST /auth/login` | `429` — rate limit exceeded |
| `GET /ready` | `503` — with DB or Redis stopped |

Run coverage to see exactly which branches are missing:
```bash
npm run test:coverage
# or
docker compose -f docker-compose.test.yml run --rm api \
  sh -c 'npx prisma migrate deploy && npx jest --runInBand --forceExit --coverage'
```

Look at the `Branch` column — a branch below 80% means a conditional path has no test covering it.

---

### `afterAll` timeout — Jest hangs after tests complete

**Cause:** `prisma.$disconnect()` was not called, leaving the connection pool open.

**Fix:** Ensure every test file calls `await prisma.$disconnect()` as the last line of `afterAll`. Jest waits for all async handles to close before exiting.

---

## Security Gate Checklist Failures

### Helmet headers missing from response

**Fix:** Confirm `helmet()` is the **first** middleware registered in `app.ts`, before `express.json()` and routes:
```typescript
app.use(helmet())
app.use(cors({ ... }))
app.use(express.json({ limit: '10kb' }))
```

Test with:
```bash
curl -I http://localhost/api/health | grep -E "X-Content-Type|X-Frame|Strict-Transport"
```

---

### Body > 10kb returns `500` instead of `413`

**Cause:** `express.json({ limit: '10kb' })` is in place but `globalErrorHandler` is not handling the `PayloadTooLargeError` Express throws.

**Fix:** Express handles `413` automatically when `limit` is set — it sends the response before the body reaches your route. If you are seeing `500`, another middleware is running before `express.json()` and consuming the body. Verify middleware order.

---

### Stack trace appears in production error response

**Cause:** `NODE_ENV` is not set to `production` in the container, or the `globalErrorHandler` check is missing.

**Fix:**
```bash
# Confirm NODE_ENV in the running container
docker compose exec api sh -c 'echo $NODE_ENV'
```

It must print `production`. If it prints `development` or is empty, set `NODE_ENV=production` in `docker-compose.yml` under the api service's `environment` block.
