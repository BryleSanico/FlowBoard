---
name: docs
description: Fetches official documentation for any technology in the FlowBoard stack. Use when you need the current API reference, a specific guide section, or want to verify a behavior against official docs. Returns the relevant excerpt with source URL.
argument-hint: "<technology> [optional topic] (e.g. 'prisma transactions' or 'redis xreadgroup' or 'zod object')"
---

# /docs — Official Documentation Fetcher

Fetch current official documentation for any technology in the FlowBoard stack.

**Usage:**
- `/docs prisma transactions` — Prisma transaction guide
- `/docs redis xreadgroup` — Redis XREADGROUP command reference
- `/docs zod object` — Zod object schema API
- `/docs jwt` — JWT introduction and best practices
- `/docs express error-handling` — Express error handling guide
- `/docs owasp api` — OWASP API Security Top 10

---

## Instructions

**Input:** $ARGUMENTS — a technology name and optional topic.

Parse `$ARGUMENTS` to identify the technology and topic, then fetch the most relevant official documentation URL from the table below. Return the fetched content with the source URL clearly labelled.

---

## Official Documentation URLs by Technology

### Node.js
- Overview: https://nodejs.org/en/learn/getting-started/introduction-to-nodejs
- Production best practices: https://github.com/goldbergyoni/nodebestpractices

### TypeScript
- Handbook (Everyday Types): https://www.typescriptlang.org/docs/handbook/2/everyday-types.html
- Handbook (Narrowing): https://www.typescriptlang.org/docs/handbook/2/narrowing.html
- tsconfig reference: https://www.typescriptlang.org/tsconfig
- Utility types: https://www.typescriptlang.org/docs/handbook/utility-types.html

### Express
- Routing: https://expressjs.com/en/guide/routing.html
- Middleware: https://expressjs.com/en/guide/using-middleware.html
- Error handling: https://expressjs.com/en/guide/error-handling.html
- Production best practices (performance): https://expressjs.com/en/advanced/best-practice-performance.html
- Production best practices (security): https://expressjs.com/en/advanced/best-practice-security.html

### Prisma
- Getting started: https://www.prisma.io/docs/getting-started
- Schema reference: https://www.prisma.io/docs/orm/reference/prisma-schema-reference
- CRUD operations: https://www.prisma.io/docs/orm/prisma-client/queries/crud
- Transactions: https://www.prisma.io/docs/orm/prisma-client/queries/transactions
- Migrations: https://www.prisma.io/docs/orm/prisma-migrate/getting-started
- Best practices: https://www.prisma.io/docs/orm/prisma-client/queries/best-practices
- Select fields: https://www.prisma.io/docs/orm/prisma-client/queries/select-fields

### Zod
- Basic usage: https://zod.dev/?id=basic-usage
- Objects: https://zod.dev/?id=objects
- Strings: https://zod.dev/?id=strings
- Enums: https://zod.dev/?id=zod-enums
- Error handling / ZodError: https://zod.dev/?id=error-handling

### Redis
- Streams tutorial: https://redis.io/docs/data-types/streams-tutorial/
- Streams reference: https://redis.io/docs/data-types/streams/
- XADD: https://redis.io/commands/xadd/
- XREADGROUP: https://redis.io/commands/xreadgroup/
- XACK: https://redis.io/commands/xack/
- XGROUP CREATE: https://redis.io/commands/xgroup-create/
- XPENDING: https://redis.io/commands/xpending/
- SET (with EX): https://redis.io/commands/set/
- INCR: https://redis.io/commands/incr/
- Security: https://redis.io/docs/management/security/

### ioredis
- README / API: https://github.com/redis/ioredis

### JWT
- Introduction: https://jwt.io/introduction
- RFC 7519 (spec): https://datatracker.ietf.org/doc/html/rfc7519
- RFC 8725 (best practices): https://datatracker.ietf.org/doc/html/rfc8725
- OWASP JWT cheat sheet: https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_for_Java_Cheat_Sheet.html

### bcrypt
- npm README: https://www.npmjs.com/package/bcrypt
- OWASP password storage cheat sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

### Pino
- Getting started: https://getpino.io/#/docs/getting-started
- API: https://getpino.io/#/docs/api
- Redaction: https://getpino.io/#/docs/redaction
- pino-http: https://github.com/pinojs/pino-http
- pino-pretty: https://github.com/pinojs/pino-pretty

### Jest
- Getting started: https://jestjs.io/docs/getting-started
- Configuration: https://jestjs.io/docs/configuration
- Expect API: https://jestjs.io/docs/expect
- Setup and teardown: https://jestjs.io/docs/setup-teardown
- Coverage: https://jestjs.io/docs/configuration#collectcoverage-boolean

### Supertest
- README: https://github.com/visionmedia/supertest

### Helmet
- README: https://helmetjs.github.io/
- npm package: https://www.npmjs.com/package/helmet

### Docker
- Dockerfile best practices: https://docs.docker.com/develop/develop-images/dockerfile_best-practices/
- Compose file reference: https://docs.docker.com/compose/compose-file/
- Node.js Docker best practices: https://github.com/nodejs/docker-node/blob/main/docs/BestPractices.md

### OWASP
- API Security Top 10 (2023): https://owasp.org/API-Security/editions/2023/en/0x00-header/
- Authentication cheat sheet: https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- Input validation cheat sheet: https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html
- SQL injection prevention: https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html
- Logging cheat sheet: https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html

### HTTP
- Status codes (RFC 9110): https://www.rfc-editor.org/rfc/rfc9110#name-status-codes
- Microsoft REST API Guidelines: https://github.com/microsoft/api-guidelines/blob/vNext/azure/Guidelines.md

---

## Fetch Instructions

1. Identify the best-matching URL from the table above for `$ARGUMENTS`.
2. Fetch that URL using the WebFetch tool.
3. Extract the most relevant section(s) — do not return the entire page unless it is short.
4. Return the content with:
   - The source URL clearly labelled at the top
   - The specific section title if applicable
   - A 1-line summary of what you fetched and why it's relevant to the question

If the topic is not in the table, search for the official documentation URL using WebSearch before fetching.
