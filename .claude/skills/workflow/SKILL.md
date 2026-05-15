---
name: workflow
description: Runs the full Explore → Plan → Act → Verify engineering workflow for any FlowBoard implementation task. Gated — pauses after the Plan phase and waits for explicit approval before writing code. Orchestrates the backend-engineer, security-auditor, and qa-tester agents at the appropriate phases.
argument-hint: "<task description> (e.g. 'implement refresh token rotation' or 'add rate limiter middleware')"
---

# /workflow — FlowBoard AI Engineering Workflow

Execute the full **Explore → Plan → Act → Verify** cycle for a FlowBoard implementation task.

**Usage:** `/workflow <task description>`

**Mode:** Gated — Phase 2 (Plan) runs inside Claude Code's built-in **plan mode**. No files are written, no tools are executed. Claude exits plan mode only after you explicitly approve the plan.

---

## Load Required Context

@.claude/agents/backend-engineer.md
@.claude/rules/ai-workflow.md

---

## Task

**$ARGUMENTS**

If `$ARGUMENTS` is empty, ask the user: *"What would you like to implement?"* and wait for their response before continuing.

---

## Phase 1 — EXPLORE

**Goal:** Understand the problem completely before planning anything. No code. No file paths. No implementation details yet.

Answer the following for **$ARGUMENTS**:

1. **What is this feature and why does it exist?**
   Explain the concept in plain English. Assume the reader understands Node.js but is new to this specific pattern.

2. **Where does it fit in the FlowBoard request flow?**
   Trace the path: which service (api / worker), which layer (route / middleware / lib), which files it touches.

3. **What technologies and patterns does it use?**
   Name the exact packages, Redis commands, Prisma methods, or JWT operations involved. For any that are non-obvious, explain how they work and why they are used here rather than an alternative.

4. **What are the failure modes?**
   List every way this feature can fail: network errors, invalid input, race conditions, expired tokens, missing resources. These become the edge cases in the Plan.

5. **What security considerations apply?**
   Reference the relevant OWASP risks and rules from `auth-and-security.md` that this feature must satisfy.

---

## Phase 2 — PLAN

> **Call `EnterPlanMode` now.** All output in this phase is planning only — no file writes, no tool executions, no code generation. Plan mode enforces this at the system level.

**Goal:** A concrete, reviewable blueprint. Still no code. The trainee must be able to read this plan and understand exactly what will be built before a single line is written.

Produce the following:

### 2a. Files
List every file to create or modify with its exact path:
```
CREATE  api/src/middleware/rateLimiter.ts
MODIFY  api/src/app.ts          — add rateLimiter to /auth routes
MODIFY  api/src/lib/redis.ts    — confirm client is exported correctly
```

### 2b. Function Signatures
For every new function, write the full TypeScript signature with parameter and return types. No body — signatures only:
```typescript
export const rateLimiter: (req: Request, res: Response, next: NextFunction) => Promise<void>
```

### 2c. Data Shapes
List every Zod schema, interface, or type that will be introduced:
```typescript
// Redis key shape
`rate:${string}`  // rate:{ip}

// No new Zod schema needed — rateLimiter reads from req.ip, not req.body
```

### 2d. Logic Walkthrough
Step-by-step description of what happens at runtime — no code, prose only:
1. Middleware receives the request and extracts `req.ip`
2. Constructs key `rate:{ip}`, calls `redis.incr(key)`
3. If count is 1, sets TTL with `redis.expire(key, 900)`
4. If count exceeds MAX_REQUESTS, throws `AppError('Too many requests', 429, 'RATE_LIMIT_EXCEEDED')`
5. On Redis error: logs with Pino, calls `next()` — fails open

### 2e. Edge Cases
For each failure mode identified in Explore, state exactly how it is handled:

| Failure | Handling |
|---------|---------|
| Redis unreachable | Log error, call `next()` — fail open, never block traffic |
| `req.ip` is undefined | Use `'unknown'` as fallback key |
| Process crash between INCR and EXPIRE | Key has no TTL — race condition. Acceptable for training scope. |

### 2f. Security Checklist
- [ ] Which OWASP risks does this address?
- [ ] Which rules from `auth-and-security.md` apply?
- [ ] Any ownership checks needed?
- [ ] Any sensitive values that must not be logged?

### 2g. Tests Required
List the test cases `qa-tester` will need to write after implementation:
- `returns 429 after N+1 requests to POST /auth/login`
- `does not block traffic when Redis is unreachable (fail-open)`
- `rate limit resets after the window expires`

---

## ⏸ GATE — Waiting for Approval

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  PLAN COMPLETE  [plan mode active — no files written]

  Review the plan above before any code is written.

  Ask yourself:
  ✓ Do the file paths match the repo structure?
  ✓ Are the function signatures typed correctly?
  ✓ Does the logic walkthrough match your understanding?
  ✓ Are all edge cases handled?
  ✓ Are there security considerations missing?

  Type  proceed  to implement.
  Type  revise [what to change]  to update the plan first.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

**Remain in plan mode. Do not write any code, create any files, or call any write tools until the user responds.**

- If the user types `proceed` (or equivalent approval): call `ExitPlanMode`, then continue to Phase 3 — Act.
- If the user types `revise <feedback>`: update the relevant plan sections, remain in plan mode, and show the gate again.
- If the user types `cancel`: call `ExitPlanMode` and stop the workflow.

---

## Phase 3 — ACT

*This phase runs only after the user approves the plan.*

**Goal:** Implement exactly what was planned. No additions, no refactors beyond scope, no creative detours.

You are now acting as `backend-engineer`. Apply every rule loaded in the agent context.

Implementation checklist — verify each item as you write:
- [ ] TypeScript strict — zero implicit `any`, all signatures annotated
- [ ] Every route that accepts input has a Zod schema
- [ ] All errors go through `next(err)` — no `res.json()` in catch blocks
- [ ] Response shape: `{ success: true, data }` / `{ success: false, message, code }`
- [ ] No `console.log` — Pino logger only
- [ ] No hardcoded secrets or connection strings
- [ ] Redis keys follow the naming table in `redis-and-events.md`
- [ ] Ownership checks present on every mutating route
- [ ] `pino-http` or `logger` used for all logging events
- [ ] `Object.setPrototypeOf` set in AppError if extended

Write the files in the order listed in the Plan. After each file, state:
`✓ [filename] — [one sentence on what it does]`

---

## Phase 4 — VERIFY

**Goal:** Catch problems before the trainee commits. Cross-check the implementation against rules, security requirements, and test needs.

### 4a. TypeScript Check
List any type annotations that might fail `npx tsc --noEmit`. If none, confirm:
`✓ No TypeScript issues detected.`

### 4b. Rules Compliance
Check the implementation against each loaded rule file. For any violation, state:
`✗ [rule file] rule [N] — [what's wrong] — [exact fix]`

### 4c. Security Review
You are now acting as `security-auditor`. Run a focused check on the implemented code:
- OWASP risks addressed vs. introduced
- Any new attack surface
- Sensitive data handling
- Rate of: PASS / FAIL / PARTIAL per relevant A0x item

### 4d. Test Gap Analysis
You are now acting as `qa-tester`. Map the implemented code against required test coverage:
- Which happy-path cases need a test?
- Which error-path cases need a test?
- Which Security Gate items does this feature affect?
- Estimated coverage delta

### 4e. Handoff Summary

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  WORKFLOW COMPLETE — $ARGUMENTS

  TypeScript : [PASS / issues listed above]
  Rules      : [PASS / N violations listed above]
  Security   : [CLEAN / N concerns listed above]
  Tests      : [N test cases needed — listed above]
  Commit tag : [exact day-XX commit message]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```
