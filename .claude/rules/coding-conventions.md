# Coding Conventions

> References: [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html) · [TypeScript tsconfig reference](https://www.typescriptlang.org/tsconfig) · [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html) · [Node.js Best Practices](https://github.com/goldbergyoni/nodebestpractices)

---

## TypeScript

**1. Strict mode is always on.**
`"strict": true` in `tsconfig.json`. This enables `noImplicitAny`, `strictNullChecks`, `strictFunctionTypes`, and more. Zero implicit `any` anywhere.

**2. All function signatures are fully annotated.**
```typescript
// WRONG
const getTask = async (req, res, next) => { ... }

// CORRECT
const getTask = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => { ... }
```

**3. Derive types from Zod schemas — never duplicate.**
```typescript
const CreateTaskSchema = z.object({ title: z.string().min(1), priority: z.enum(['LOW','MEDIUM','HIGH']) })
type CreateTaskInput = z.infer<typeof CreateTaskSchema>  // free type — no duplication
```

**4. Use `interface` for object shapes, `type` for unions and intersections.**
```typescript
interface JWTPayload { sub: string; email: string }          // object shape → interface
type TaskAction = 'CREATED' | 'UPDATED' | 'DELETED'          // union → type
type AuthRequest = Request & { user: JWTPayload }            // intersection → type
```

**5. Never use `any` — fix the root cause.**
`any` defeats the type system. If a third-party type is wrong, use `unknown` and narrow it, or augment the type definition.

**6. Never use `@ts-ignore` or `@ts-expect-error` to silence real errors.**
These are escape hatches, not solutions. Fix the type.

**7. `npx tsc --noEmit` passes with zero errors before every commit.**

---

## Naming

**8. Files: `kebab-case.ts`**
```
authenticate.ts    rateLimiter.ts    AppError.ts    taskCreated.ts
```

**9. Variables and functions: `camelCase`**
```typescript
const accessToken = ...
const publishTaskEvent = async () => { ... }
```

**10. Types, interfaces, classes, enums: `PascalCase`**
```typescript
interface JWTPayload { ... }
class AppError extends Error { ... }
enum TaskStatus { TODO, IN_PROGRESS, REVIEW, DONE }
```

**11. Constants and env-var-derived values: `SCREAMING_SNAKE_CASE`**
```typescript
const WINDOW_SECONDS = 15 * 60
const MAX_REQUESTS = 100
```

**12. Error codes: `SCREAMING_SNAKE_CASE` strings**
```typescript
throw new AppError('Task not found', 404, 'TASK_NOT_FOUND')
```

**13. Zod schemas: `PascalCase` + `Schema` suffix**
```typescript
const CreateTaskSchema = z.object({ ... })
const TaskIdParamSchema = z.object({ ... })
```

**14. Boolean variables and functions: prefix with `is`, `has`, `can`, `should`**
```typescript
const isOwner = task.userId === req.user.id
const hasExpired = Date.now() > expiresAt
```

---

## Zod Schemas

**Co-locate Zod schemas with the route file that owns them.**
`routes/tasks.ts` defines `CreateTaskSchema`, `UpdateTaskSchema`, and `TaskIdParamSchema` — not in a separate `src/schemas/` folder. Extract to a shared location only when a schema is imported by two or more route files. Premature extraction adds an indirection layer with no benefit when there is no reuse.
```typescript
// WRONG — separate folder when schema is used in exactly one place
// src/schemas/task.ts  →  imported only by routes/tasks.ts

// CORRECT — co-located with its route
// src/routes/tasks.ts  defines and uses CreateTaskSchema in the same file
```

---

## Imports

**15. Import order (enforced mentally, automated if ESLint is added):**
```typescript
// 1. Node built-ins
import crypto from 'crypto'

// 2. Third-party packages
import { Request, Response, NextFunction } from 'express'
import { z } from 'zod'

// 3. Internal modules (absolute or relative)
import { AppError } from '../errors/AppError'
import { prisma } from '../lib/prisma'
```

**16. Use named exports over default exports for utilities and helpers.**
Default exports make refactoring harder and tree-shaking less effective.

**17. The Prisma client, Redis client, and logger are singletons.**
Import from `../lib/prisma`, `../lib/redis`, `../lib/logger` — never instantiate inline.

---

## Functions and Handlers

**18. Route handlers are named functions, not inline arrow functions on the router.**
```typescript
// WRONG
router.get('/tasks/:id', async (req, res, next) => { ... })

// CORRECT — testable, stacktrace-readable
export const getTask = async (req: Request<...>, res: Response, next: NextFunction): Promise<void> => { ... }
router.get('/tasks/:id', getTask)
```

**19. All async route handlers use try/catch and pass to `next(err)`.**
```typescript
try {
  // logic
} catch (err) {
  next(err)   // never res.status().json() in catch
}
```

**20. Keep handlers thin.** Route handlers validate, call a service or Prisma directly, and return. Business logic that grows beyond ~30 lines belongs in a separate function.

**21. Return `void` from handlers, not `Response`.**
Express handlers do not need to return the response object. `return res.json(...)` is fine to short-circuit, but the return type is `Promise<void>`.

---

## Comments

**22. No comments that explain what the code does.**
Well-named identifiers are self-documenting. A comment is only warranted when it explains WHY — a non-obvious constraint, a security invariant, a known upstream bug.

```typescript
// WRONG — explains what
// Get the user by ID and check if the task belongs to them
const task = await prisma.task.findUnique(...)

// CORRECT — explains why
// Check ownership before the update — prevents 404-based resource enumeration
if (task.userId !== req.user.id) throw new AppError('Forbidden', 403, 'FORBIDDEN')
```

**23. No TODO comments in committed code.** Resolve or track in a ticket before committing.

---

## General

**24. No `console.log` anywhere in `src/`.** Use the Pino logger.

**25. No hardcoded strings for repeated values.** Status codes, Redis key prefixes, stream names — use constants.

**26. Fail fast on invalid state.** Check preconditions at the top of a function and throw/return early. Avoid deeply nested conditionals.
