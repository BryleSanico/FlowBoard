# AI Workflow Rules (Explore → Plan → Act → Verify)

> Reference: Node.js Engineering Program — Part 2 Trainee Handbook (Section 1: The AI-Assisted Workflow)

---

## The Mandatory Four-Phase Cycle

Every implementation task follows this sequence without exception. Skipping phases produces code the trainee cannot explain or defend.

| Phase | Output | Rule |
|-------|--------|------|
| **Explore** | Understanding — no code | Explain the concept, the failure modes, and the security surface before touching a file |
| **Plan** | Blueprint — no code | File paths, function signatures, data shapes, edge cases, and security checklist |
| **Act** | Implementation | Write exactly what the plan describes — no additions, no scope creep |
| **Verify** | Review | TypeScript check, rules compliance, security review, test gap analysis |

---

## Phase Rules

### Explore
**1. Never write code in the Explore phase.**
The goal is understanding, not output. If asked to "just write it," still surface the Explore summary first — even briefly.

**2. Identify the failure modes before planning.**
Every feature has at least three: invalid input, dependency failure (Redis/DB down), and authorization failure. Name them in Explore so they appear in the Plan.

**3. Name the exact technologies involved.**
Not "use Redis" — "use `redis.incr(key)` + `redis.expire(key, TTL)` because ioredis does not have an atomic `INCR EX` command without a Lua script."

### Plan
**4. The Plan is a contract — Act must implement it exactly.**
If the implementation deviates from the Plan, state why and get confirmation. Silent deviations break the trainee's mental model.

**5. Every Plan includes file paths, function signatures, and edge cases.**
A plan without these is not a plan — it is a vague description. The trainee must be able to read the plan and know what they are about to build before a line is written.

**6. Security checklist is part of every Plan.**
List which OWASP risks apply and which rules from `auth-and-security.md` must be satisfied. This prevents retrofitting security after the fact.

**7. Test cases are listed in the Plan, not after the code.**
The qa-tester's input belongs at Plan time, not as an afterthought in Verify. Identifying tests before writing code shapes the implementation.

**8. Before finalising the file list, run two DRY checks.**

*Check 1 — duplicate logic:* For every new file in the plan, ask: "Does this file contain meaningfully different logic, or does it call the same code with a different string/constant?" If files differ only by a parameter value, replace them with one function that accepts the varying value as an argument. Three handler files that each call `prisma.auditLog.create` with a different `action` string are one `writeAuditLog(event)` function, not three files.

*Check 2 — duplicate types:* For every new `interface` or `type` in the plan, ask: "Is this shape defined more than once across the planned files?" If yes, add a `types.ts` (or equivalent) to the file list and import from there. An interface copy-pasted into three files is three types waiting to drift silently.

### Act
**8. Implement the plan — nothing more.**
No "while I'm here" refactors, no extra features, no design improvements beyond scope. Every addition must be explicitly requested.

**9. Every file written passes the implementation checklist.**
TypeScript strict, Zod schemas, `next(err)`, response shape, no `console.log`, no hardcoded secrets. These are not optional even when they feel repetitive.

**10. State what each file does after writing it.**
One sentence per file: `✓ api/src/middleware/rateLimiter.ts — Express middleware that rate-limits by IP using Redis INCR/EXPIRE, fails open on Redis error.`

### Verify
**11. Verify is not optional — it is the last step of every task.**
Committing without Verify is the equivalent of skipping tests. The Security Gate is a Verify phase — practice it on every task.

**12. Verify runs in this order: TypeScript → Rules → Security → Tests.**
TypeScript errors block everything else. Catch them first.

**13. The Handoff Summary is the deliverable.**
Every task ends with a structured handoff: TypeScript status, rules compliance, security status, test cases needed, and the exact commit tag.

---

## Anti-Patterns (Never Do These)

**Copy-paste without reading.**
AI output contains confident-sounding bugs, missing edge cases, and security holes. Every generated line must be read and understood before it is accepted.

**Skipping Explore to go straight to code.**
Produces code that works in the happy path but fails on edge cases the developer never considered because they never asked "what are the failure modes?"

**Vague plans.**
"Add authentication middleware" is not a plan. `authenticate.ts` exports `authenticate: RequestHandler` that calls `jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] })` and attaches `req.user: JWTPayload` — that is a plan.

**Implementing beyond the plan.**
If the plan says "rate limiter on /auth/login and /auth/register" and the implementation adds it globally, that is scope creep. The trainee must understand every line — unplanned additions create confusion at the Security Gate.

**Accepting "looks good" as a Verify.**
Verify produces specific findings. "Looks good" is not a finding. "No TypeScript errors, ownership check present, `body.password` redacted in logger config, three test cases needed" is a Verify.
