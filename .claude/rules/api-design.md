# API Design Rules

> References: [REST Dissertation (Fielding)](https://ics.uci.edu/~fielding/pubs/dissertation/rest_arch_style.htm) · [Microsoft REST API Guidelines](https://github.com/microsoft/api-guidelines/blob/vNext/azure/Guidelines.md) · [HTTP Semantics (RFC 9110)](https://www.rfc-editor.org/rfc/rfc9110) · [Express Routing Guide](https://expressjs.com/en/guide/routing.html)

---

## Resource Naming

**1. Resource names are plural nouns, never verbs.**
```
/tasks        ✓
/boards       ✓
/auth         ✓  (auth is a process domain — acceptable exception)
/getTask      ✗
/createBoard  ✗
```

**2. Nested resources use parent ID in the path only when the child cannot exist independently.**
```
GET /boards/:boardId/tasks    ✓  tasks scoped to a board
GET /tasks/:taskId            ✓  task by its own ID
```
Avoid deep nesting beyond one level. `/boards/:id/tasks/:taskId/comments` is hard to reason about.

**3. Use UUIDs for all resource IDs.**
Sequential integer IDs leak record counts and enable enumeration attacks. All Prisma models use `@id @default(uuid())`.

---

## HTTP Method Semantics

**4. Use the correct HTTP method for the operation.**

| Method | Use for | Idempotent |
|--------|---------|-----------|
| `GET` | Read a resource or list | Yes |
| `POST` | Create a resource | No |
| `PATCH` | Partial update of a resource | No (but should be designed to be) |
| `PUT` | Full replacement of a resource | Yes |
| `DELETE` | Remove a resource | Yes |

FlowBoard uses `PATCH` for updates, not `PUT` — partial updates are the norm.

**5. `GET` requests never modify state.** No side effects on read. Audit logging from reads is done via the Worker, not directly.

**6. `DELETE` returns `204 No Content` — no response body.**
```typescript
res.status(204).send()
```

---

## Response Envelope

**7. Every response uses the standard envelope — no exceptions.**
```typescript
// Success
{ "success": true, "data": <payload> }

// Error
{ "success": false, "message": "<human readable>", "code": "<SCREAMING_SNAKE_CASE>" }
```

**8. The `data` field is always an object or array — never a primitive.**
```typescript
// WRONG
{ "success": true, "data": "Task deleted" }

// CORRECT — 204 No Content for delete, or wrap if needed
res.status(204).send()
```

**9. Lists return an array directly in `data`.**
```typescript
{ "success": true, "data": [ ...tasks ] }
```
Do not wrap the array: `{ "success": true, "data": { "tasks": [...], "count": N } }` is over-engineered for this scope.

**10. Error `code` is machine-readable. `message` is human-readable.**
Clients branch on `code`, not `message`. `message` can change without breaking clients. `code` is a stable contract.

---

## Validation Responses

**11. Validation failures return `422 Unprocessable Entity` with field-level errors.**
```json
{
  "success": false,
  "message": "Validation failed",
  "code": "VALIDATION_ERROR",
  "errors": {
    "title": ["Required"],
    "boardId": ["Invalid UUID"]
  }
}
```

**12. The `errors` field in validation responses maps field names to arrays of messages.**
This matches Zod's `flatten().fieldErrors` output — use it directly.

---

## Route Organization

**13. One route file per resource.**
```
src/routes/auth.ts      → /auth/*
src/routes/boards.ts    → /boards, /boards/:id
src/routes/tasks.ts     → /tasks, /tasks/:id
src/routes/health.ts    → /health, /ready
```

**14. Routes are mounted in `app.ts` with a prefix.**
```typescript
app.use('/auth',   authRouter)
app.use('/boards', boardsRouter)
app.use('/tasks',  tasksRouter)
```

**15. Middleware applied at the router level, not individually per route.**
```typescript
// WRONG — easy to forget a route
router.get('/tasks/:id',    authenticate, getTask)
router.post('/tasks',       authenticate, createTask)
router.patch('/tasks/:id',  authenticate, updateTask)

// CORRECT — one line, cannot miss a route
router.use(authenticate)
router.get('/:id',  getTask)
router.post('/',    createTask)
router.patch('/:id', updateTask)
```

---

## Pagination and Filtering

**16. Lists that could grow large must be paginated.**
For FlowBoard's scope, limit results to a reasonable default (e.g. 50) and accept `?limit` and `?offset` query params. This is not required by the Security Gate but is expected in production-grade APIs.

**17. Query params for filtering are validated with Zod just like body params.**
```typescript
const QuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})
```

---

## Versioning

**18. API versioning is not required for FlowBoard's scope.**
When versioning is needed: URL prefix (`/v1/`) is the most explicit and widely supported strategy. Avoid header-based versioning for public APIs — it is invisible in URLs and harder to test.

---

## Postman Collection

**19. Every new route must have a corresponding request in the Postman collection.**
The collection lives at `postman/collections/FlowBoard-Capstone.postman_collection.json`. Add the request to the folder that matches its resource (`Boards Endpoints`, `Tasks Endpoints`, etc.).

**20. Request naming follows `/path - Action` — no HTTP method prefix.**
```
/boards          - List All Boards
/boards          - Create Board
/boards/:id      - Get Board
/boards/:id      - Delete Board
```
The HTTP method is already visible from the request icon in Postman. The name should convey what the endpoint does, not repeat the method.

**21. Environment variables are used for all dynamic values — never hardcoded IDs.**
Use `{{baseUrl}}`, `{{boardId}}`, `{{taskId}}`, `{{accessToken}}` from the `FlowBoard-Local` environment (`postman/environments/FlowBoard-Local.postman_environment.json`). Add a `pm.environment.set()` test script on any request that creates a resource.
