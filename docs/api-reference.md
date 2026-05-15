# FlowBoard — API Reference

All routes are served through Nginx at `http://localhost/api`. Authenticated routes require `Authorization: Bearer <accessToken>`.

---

## Response Envelope

Every response — success or error — uses a standard envelope shape.

```json
// Success
{ "success": true, "data": { ... } }

// Error
{ "success": false, "message": "Human-readable description", "code": "MACHINE_READABLE_CODE" }

// Validation error (422)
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

---

## Auth

### POST /auth/register

Register a new user. Returns an access token and refresh token.

**Auth:** None

**Request body**
```json
{
  "email": "user@example.com",
  "password": "min8chars"
}
```

**Responses**

| Status | Condition |
|--------|-----------|
| `201` | Registered successfully |
| `409` | Email already registered (`EMAIL_CONFLICT`) |
| `422` | Validation failed (`VALIDATION_ERROR`) |
| `429` | Rate limit exceeded (`RATE_LIMIT_EXCEEDED`) |

```json
// 201
{
  "success": true,
  "data": {
    "user": { "id": "<uuid>", "email": "user@example.com" },
    "accessToken": "<jwt>",
    "refreshToken": "<jwt>"
  }
}
```

---

### POST /auth/login

Authenticate with email and password. Returns an access token and refresh token.

**Auth:** None

**Request body**
```json
{
  "email": "user@example.com",
  "password": "your_password"
}
```

**Responses**

| Status | Condition |
|--------|-----------|
| `200` | Authenticated successfully |
| `401` | Wrong email or password — generic message, no user enumeration (`INVALID_CREDENTIALS`) |
| `422` | Validation failed (`VALIDATION_ERROR`) |
| `429` | Rate limit exceeded (`RATE_LIMIT_EXCEEDED`) |

```json
// 200
{
  "success": true,
  "data": {
    "accessToken": "<jwt — expires 15 min>",
    "refreshToken": "<jwt — expires 7 days>"
  }
}
```

---

### POST /auth/refresh

Exchange a valid refresh token for a new token pair. The old refresh token is immediately invalidated (token rotation). Using an already-rotated token returns `401`.

**Auth:** None

**Request body**
```json
{ "refreshToken": "<jwt>" }
```

**Responses**

| Status | Condition |
|--------|-----------|
| `200` | New token pair issued |
| `401` | Token missing from Redis, expired, or already used — replay attack blocked (`INVALID_TOKEN`) |

```json
// 200
{
  "success": true,
  "data": {
    "accessToken": "<new jwt>",
    "refreshToken": "<new jwt — old token is now invalid>"
  }
}
```

---

### POST /auth/logout

Delete the refresh token from Redis. The session is invalidated server-side.

**Auth:** Bearer token required

**Request body:** None

**Responses**

| Status | Condition |
|--------|-----------|
| `204` | Logged out — no response body |
| `401` | Missing or invalid Bearer token (`UNAUTHORIZED`) |

---

## Boards

All board routes require a Bearer token. Boards are scoped to the authenticated user — other users' boards are never visible.

### GET /boards

List all boards owned by the authenticated user.

**Auth:** Bearer

**Responses**

| Status | Condition |
|--------|-----------|
| `200` | Success |
| `401` | No or invalid Bearer token |

```json
// 200
{
  "success": true,
  "data": [
    {
      "id": "<uuid>",
      "name": "My Board",
      "ownerId": "<uuid>",
      "createdAt": "2025-01-01T00:00:00.000Z"
    }
  ]
}
```

---

### POST /boards

Create a new board. `ownerId` is set server-side from the authenticated user — it cannot be supplied in the request body.

**Auth:** Bearer

**Request body**
```json
{ "name": "Sprint Board" }
```

| Field | Type | Constraints |
|-------|------|-------------|
| `name` | string | Required, 1–100 characters |

**Responses**

| Status | Condition |
|--------|-----------|
| `201` | Board created |
| `401` | No or invalid Bearer token |
| `422` | Validation failed |

```json
// 201
{
  "success": true,
  "data": {
    "id": "<uuid>",
    "name": "Sprint Board",
    "ownerId": "<uuid>",
    "createdAt": "2025-01-01T00:00:00.000Z"
  }
}
```

---

### GET /boards/:id

Get a single board with its tasks. Returns `403` (not `404`) when the board exists but belongs to a different user.

**Auth:** Bearer

**Responses**

| Status | Condition |
|--------|-----------|
| `200` | Success |
| `401` | No or invalid Bearer token |
| `403` | Board belongs to a different user (`FORBIDDEN`) |
| `404` | Board not found (`BOARD_NOT_FOUND`) |

```json
// 200
{
  "success": true,
  "data": {
    "id": "<uuid>",
    "name": "Sprint Board",
    "ownerId": "<uuid>",
    "tasks": [ { ... } ],
    "createdAt": "2025-01-01T00:00:00.000Z"
  }
}
```

---

### DELETE /boards/:id

Delete a board. Returns `403` when the board belongs to a different user.

**Auth:** Bearer

**Responses**

| Status | Condition |
|--------|-----------|
| `204` | Deleted — no response body |
| `401` | No or invalid Bearer token |
| `403` | Board belongs to a different user (`FORBIDDEN`) |
| `404` | Board not found (`BOARD_NOT_FOUND`) |

---

## Tasks

All task routes require a Bearer token. Ownership is enforced on every read and mutation.

### GET /tasks/:id

Get a single task. Returns `403` when the task's board belongs to a different user.

**Auth:** Bearer

**Responses**

| Status | Condition |
|--------|-----------|
| `200` | Success |
| `401` | No or invalid Bearer token |
| `403` | Task belongs to a different user (`FORBIDDEN`) |
| `404` | Task not found (`TASK_NOT_FOUND`) |

```json
// 200
{
  "success": true,
  "data": {
    "id": "<uuid>",
    "title": "Implement login route",
    "description": "Handle bcrypt compare and JWT sign",
    "status": "IN_PROGRESS",
    "priority": "HIGH",
    "boardId": "<uuid>",
    "createdAt": "2025-01-01T00:00:00.000Z",
    "updatedAt": "2025-01-02T00:00:00.000Z"
  }
}
```

---

### POST /tasks

Create a task. Publishes a `CREATED` event to the `tasks:events` Redis Stream after the DB write.

**Auth:** Bearer

**Request body**
```json
{
  "title": "Implement login route",
  "description": "Optional description",
  "priority": "HIGH",
  "boardId": "<uuid>"
}
```

| Field | Type | Constraints |
|-------|------|-------------|
| `title` | string | Required, 1–255 characters |
| `description` | string | Optional |
| `priority` | `LOW` \| `MEDIUM` \| `HIGH` | Optional, defaults to `MEDIUM` |
| `boardId` | string (UUID) | Required — must be a board owned by the authenticated user |

Unknown fields (e.g. `ownerId`, `isAdmin`) are rejected with `422`.

**Responses**

| Status | Condition |
|--------|-----------|
| `201` | Task created |
| `401` | No or invalid Bearer token |
| `422` | Validation failed |

---

### PATCH /tasks/:id

Partial update of a task. All fields are optional — at least one must be provided. Publishes an `UPDATED` event to the Redis Stream.

**Auth:** Bearer

**Request body** (all fields optional, at least one required)
```json
{
  "title": "Updated title",
  "description": "Updated description",
  "status": "REVIEW",
  "priority": "LOW"
}
```

| Field | Type | Constraints |
|-------|------|-------------|
| `title` | string | Optional, 1–255 characters |
| `description` | string | Optional |
| `status` | `TODO` \| `IN_PROGRESS` \| `REVIEW` \| `DONE` | Optional |
| `priority` | `LOW` \| `MEDIUM` \| `HIGH` | Optional |

**Responses**

| Status | Condition |
|--------|-----------|
| `200` | Task updated |
| `401` | No or invalid Bearer token |
| `403` | Task belongs to a different user (`FORBIDDEN`) |
| `404` | Task not found (`TASK_NOT_FOUND`) |
| `422` | Validation failed — e.g. invalid `status` value |

---

### DELETE /tasks/:id

Delete a task. Publishes a `DELETED` event to the Redis Stream.

**Auth:** Bearer

**Responses**

| Status | Condition |
|--------|-----------|
| `204` | Deleted — no response body |
| `401` | No or invalid Bearer token |
| `403` | Task belongs to a different user (`FORBIDDEN`) |
| `404` | Task not found (`TASK_NOT_FOUND`) |

---

## Audit Logs

### GET /audit-logs

List audit log entries for the authenticated user's task mutations. Written asynchronously by the Worker service after each `tasks:events` Redis Stream event.

**Auth:** Bearer

**Responses**

| Status | Condition |
|--------|-----------|
| `200` | Success |
| `401` | No or invalid Bearer token |

```json
// 200
{
  "success": true,
  "data": [
    {
      "id": "<uuid>",
      "action": "CREATED",
      "entity": "Task",
      "entityId": "<task uuid>",
      "createdAt": "2025-01-01T00:00:00.000Z"
    }
  ]
}
```

---

## Health

Health endpoints require no authentication and are not proxied through the rate limiter.

### GET /health

Liveness check. Always returns `200` if the process is running, regardless of dependency state.

```json
// 200
{ "status": "ok", "uptime": 123.45 }
```

---

### GET /ready

Readiness check. Runs `SELECT 1` against PostgreSQL and `PING` against Redis. Returns `503` if either dependency is unreachable.

```json
// 200 — all dependencies up
{ "status": "ready", "db": "ok", "redis": "ok" }

// 503 — dependency down
{ "success": false, "message": "Service not ready", "code": "NOT_READY" }
```

---

## Error Codes Reference

| Code | HTTP | Meaning |
|------|------|---------|
| `VALIDATION_ERROR` | 422 | Zod schema failure — see `errors` field for field-level detail |
| `UNAUTHORIZED` | 401 | Missing or invalid Bearer token |
| `INVALID_CREDENTIALS` | 401 | Wrong email or password on login |
| `INVALID_TOKEN` | 401 | Refresh token missing from Redis, expired, or already rotated |
| `FORBIDDEN` | 403 | Authenticated but accessing another user's resource |
| `BOARD_NOT_FOUND` | 404 | Board does not exist |
| `TASK_NOT_FOUND` | 404 | Task does not exist |
| `EMAIL_CONFLICT` | 409 | Email already registered |
| `RATE_LIMIT_EXCEEDED` | 429 | Too many requests from this IP within the window |
| `NOT_READY` | 503 | DB or Redis dependency is unreachable |
| `INTERNAL_ERROR` | 500 | Unexpected server error — no detail in production |
