# Docker & Infrastructure Rules

> References: [Dockerfile Best Practices](https://docs.docker.com/develop/develop-images/dockerfile_best-practices/) · [Docker Compose Reference](https://docs.docker.com/compose/compose-file/) · [Node.js Docker Best Practices](https://github.com/nodejs/docker-node/blob/main/docs/BestPractices.md) · [12-Factor App](https://12factor.net/)

---

## General Container Rules

**1. Nothing runs outside Docker. Ever.**
The API, Worker, DB, Redis, and Nginx all run as containers. The only commands run on the host machine are `docker compose` commands.

**2. All services communicate on the internal Docker network — never via `localhost`.**
```yaml
# docker-compose.yml
services:
  api:
    environment:
      REDIS_HOST: redis      # container name, not localhost
      DATABASE_URL: postgresql://postgres:password@db:5432/flowboard
```
`localhost` inside a container refers to that container, not the host or sibling containers.

**3. Only Nginx exposes a port to the host (`80`). Internal service ports stay internal.**
```yaml
nginx:
  ports:
    - "80:80"     # exposed to host

api:
  expose:
    - "3000"      # internal only — not ports:
```
Exposing PostgreSQL (`5432`) or Redis (`6379`) to the host in production is a security misconfiguration.

---

## Dockerfile

**4. Use a specific Node.js Alpine image — never `node:latest`.**
```dockerfile
FROM node:22-alpine
```
`latest` is non-deterministic — it changes without warning. Alpine images are smaller and have fewer vulnerabilities than Debian-based images.

**5. Use multi-stage builds to keep the production image small.**
```dockerfile
# Build stage
FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx tsc

# Production stage — no devDependencies, no source files
FROM node:22-alpine AS production
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY package*.json ./
CMD ["node", "dist/app.js"]
```

**6. Copy `package.json` and install dependencies before copying source files.**
Docker layer caching: if `package.json` hasn't changed, the `npm ci` layer is reused. Copying source first invalidates the cache on every code change.

**7. Use `npm ci` in Dockerfiles — not `npm install`.**
`npm ci` installs exactly what is in `package-lock.json`, skips optional deps check, and is faster in CI/CD.

**8. Run as a non-root user inside containers.**
```dockerfile
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
USER appuser
```
Running as root inside a container elevates the blast radius of a container escape.

**9. Set `NODE_ENV=production` in production containers.**
```yaml
api:
  environment:
    NODE_ENV: production
```
This disables `pino-pretty`, enables production error handling, and affects Express's behavior.

---

## Docker Compose

**10. `docker compose up` starts all services without manual intervention.**
No manual migrations, no manual seed runs, no manual container restarts. If a service depends on the DB being ready, use a health check + `depends_on` condition.

**11. Use `depends_on` with health checks for service startup order.**
```yaml
api:
  depends_on:
    db:
      condition: service_healthy
    redis:
      condition: service_healthy

db:
  healthcheck:
    test: ["CMD-SHELL", "pg_isready -U postgres"]
    interval: 5s
    timeout: 5s
    retries: 5
```
Without health checks, `depends_on` only waits for the container to start — not for the service inside it to be ready.

**12. Volumes are named — not path-mounted for data persistence.**
```yaml
volumes:
  postgres_data:
  redis_data:

services:
  db:
    volumes:
      - postgres_data:/var/lib/postgresql/data
```
Named volumes persist across `docker compose down`. `docker compose down -v` removes them.

**13. Separate test override file prevents test data from contaminating the dev database.**
`docker-compose.test.yml` overrides the `DATABASE_URL` to point to a separate test database. Tests never run against the development database.

---

## Environment Variables

**14. All secrets and configuration come from environment variables.**
No hardcoded connection strings, passwords, or JWT secrets in `docker-compose.yml` or source code.

**15. `.env` is gitignored. `.env.example` documents every required variable with placeholder values.**
```bash
# .env.example
DATABASE_URL=postgresql://postgres:CHANGE_ME@db:5432/flowboard
JWT_SECRET=CHANGE_ME_MINIMUM_32_CHARS
JWT_REFRESH_SECRET=CHANGE_ME_MINIMUM_32_CHARS
REDIS_HOST=redis
REDIS_PORT=6379
ALLOWED_ORIGINS=http://localhost:3000
LOG_LEVEL=info
NODE_ENV=development
```

**16. JWT secrets must be at least 32 characters — document this in `.env.example`.**
Short secrets are brute-forceable. Use a random 64-character hex string in production.

---

## Nginx

**17. Nginx only proxies — no business logic, no auth, no app-level routing.**
```nginx
location /api/ {
  proxy_pass http://api:3000/;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

**18. `X-Forwarded-For` header is set by Nginx so `req.ip` works in Express.**
Combined with `app.set('trust proxy', 1)` in the API, this makes rate limiting by IP work correctly.
