import request from 'supertest'
import app from '../src/app'
import { prisma } from '../src/lib/prisma'
import redis from '../src/lib/redis'

async function clearRateLimitKeys(): Promise<void> {
  const keys = await redis.keys('rate:*')
  if (keys.length > 0) await redis.del(...(keys as [string, ...string[]]))
}

const PRIMARY_EMAIL = 'test-tasks@flowboard.test'
const OTHER_EMAIL = 'other-tasks@flowboard.test'
const TEST_PASSWORD = 'TestPass123!'

let primaryToken: string
let primaryUserId: string
let otherToken: string
let otherUserId: string
let boardId: string
let otherBoardId: string
let taskId: string
let otherTaskId: string

const NON_EXISTENT_UUID = '00000000-0000-0000-0000-000000000000'

beforeAll(async () => {
  await clearRateLimitKeys()
  await prisma.user.deleteMany({ where: { email: { in: [PRIMARY_EMAIL, OTHER_EMAIL] } } })

  const primaryRes = await request(app)
    .post('/auth/register')
    .send({ email: PRIMARY_EMAIL, password: TEST_PASSWORD })
  primaryToken = primaryRes.body.data.accessToken
  primaryUserId = primaryRes.body.data.user.id

  const otherRes = await request(app)
    .post('/auth/register')
    .send({ email: OTHER_EMAIL, password: TEST_PASSWORD })
  otherToken = otherRes.body.data.accessToken
  otherUserId = otherRes.body.data.user.id

  const boardRes = await request(app)
    .post('/boards')
    .set('Authorization', `Bearer ${primaryToken}`)
    .send({ name: 'Tasks Board' })
  boardId = boardRes.body.data.id

  const otherBoardRes = await request(app)
    .post('/boards')
    .set('Authorization', `Bearer ${otherToken}`)
    .send({ name: 'Other Tasks Board' })
  otherBoardId = otherBoardRes.body.data.id

  const taskRes = await request(app)
    .post('/tasks')
    .set('Authorization', `Bearer ${primaryToken}`)
    .send({ title: 'Primary Task', boardId })
  taskId = taskRes.body.data.id

  const otherTaskRes = await request(app)
    .post('/tasks')
    .set('Authorization', `Bearer ${otherToken}`)
    .send({ title: 'Other Task', boardId: otherBoardId })
  otherTaskId = otherTaskRes.body.data.id
})

afterAll(async () => {
  const userIds = [primaryUserId, otherUserId].filter(Boolean)
  await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } })
  await prisma.task.deleteMany({ where: { board: { ownerId: { in: userIds } } } })
  await prisma.board.deleteMany({ where: { ownerId: { in: userIds } } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.$disconnect()
})

describe('POST /tasks', () => {
  it('returns 201 with created task when body is valid', async () => {
    const res = await request(app)
      .post('/tasks')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ title: 'New Task', boardId, priority: 'HIGH' })

    expect(res.status).toBe(201)
    expect(res.body.success).toBe(true)
    expect(res.body.data.title).toBe('New Task')
    expect(res.body.data.priority).toBe('HIGH')
    expect(res.body.data.boardId).toBe(boardId)

    await prisma.task.delete({ where: { id: res.body.data.id } })
  })

  it('returns 422 VALIDATION_ERROR when title is missing', async () => {
    const res = await request(app)
      .post('/tasks')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ boardId })

    expect(res.status).toBe(422)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('VALIDATION_ERROR')
  })

  it('returns 422 VALIDATION_ERROR when priority enum value is invalid', async () => {
    const res = await request(app)
      .post('/tasks')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ title: 'Test', boardId, priority: 'CRITICAL' })

    expect(res.status).toBe(422)
    expect(res.body.code).toBe('VALIDATION_ERROR')
  })

  it('returns 404 BOARD_NOT_FOUND when boardId does not exist', async () => {
    const res = await request(app)
      .post('/tasks')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ title: 'Orphan Task', boardId: NON_EXISTENT_UUID })

    expect(res.status).toBe(404)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('BOARD_NOT_FOUND')
  })

  it('returns 403 FORBIDDEN when boardId belongs to another user', async () => {
    const res = await request(app)
      .post('/tasks')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ title: 'Hijacked Task', boardId: otherBoardId })

    expect(res.status).toBe(403)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('FORBIDDEN')
  })

  it('returns 401 UNAUTHORIZED when no token is provided', async () => {
    const res = await request(app)
      .post('/tasks')
      .send({ title: 'Unauth Task', boardId })

    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHORIZED')
  })
})

describe('GET /tasks/:id', () => {
  it('returns 200 with task when it belongs to authenticated user', async () => {
    const res = await request(app)
      .get(`/tasks/${taskId}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.id).toBe(taskId)
    expect(res.body.data.title).toBe('Primary Task')
  })

  it('returns 403 FORBIDDEN when task belongs to another user', async () => {
    const res = await request(app)
      .get(`/tasks/${otherTaskId}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(403)
    expect(res.body.code).toBe('FORBIDDEN')
  })

  it('returns 404 TASK_NOT_FOUND when task does not exist', async () => {
    const res = await request(app)
      .get(`/tasks/${NON_EXISTENT_UUID}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(404)
    expect(res.body.code).toBe('TASK_NOT_FOUND')
  })

  it('returns 401 UNAUTHORIZED when no token is provided', async () => {
    const res = await request(app).get(`/tasks/${taskId}`)

    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHORIZED')
  })
})

describe('PATCH /tasks/:id', () => {
  it('returns 200 with updated task when status is valid', async () => {
    const res = await request(app)
      .patch(`/tasks/${taskId}`)
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ status: 'IN_PROGRESS' })

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.status).toBe('IN_PROGRESS')
  })

  it('returns 422 VALIDATION_ERROR when status enum value is invalid', async () => {
    const res = await request(app)
      .patch(`/tasks/${taskId}`)
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ status: 'INVALID_STATUS' })

    expect(res.status).toBe(422)
    expect(res.body.code).toBe('VALIDATION_ERROR')
  })

  it('returns 403 FORBIDDEN when task belongs to another user', async () => {
    const res = await request(app)
      .patch(`/tasks/${otherTaskId}`)
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ status: 'DONE' })

    expect(res.status).toBe(403)
    expect(res.body.code).toBe('FORBIDDEN')
  })

  it('returns 404 TASK_NOT_FOUND when task does not exist', async () => {
    const res = await request(app)
      .patch(`/tasks/${NON_EXISTENT_UUID}`)
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ status: 'DONE' })

    expect(res.status).toBe(404)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('TASK_NOT_FOUND')
  })

  it('returns 401 UNAUTHORIZED when no token is provided', async () => {
    const res = await request(app)
      .patch(`/tasks/${taskId}`)
      .send({ status: 'DONE' })

    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHORIZED')
  })
})

describe('DELETE /tasks/:id', () => {
  it('returns 204 when task belongs to authenticated user', async () => {
    const createRes = await request(app)
      .post('/tasks')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ title: 'Task To Delete', boardId })

    const res = await request(app)
      .delete(`/tasks/${createRes.body.data.id}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(204)
  })

  it('returns 403 FORBIDDEN when task belongs to another user', async () => {
    const res = await request(app)
      .delete(`/tasks/${otherTaskId}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(403)
    expect(res.body.code).toBe('FORBIDDEN')
  })

  it('returns 404 TASK_NOT_FOUND when task does not exist', async () => {
    const res = await request(app)
      .delete(`/tasks/${NON_EXISTENT_UUID}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(404)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('TASK_NOT_FOUND')
  })

  it('returns 401 UNAUTHORIZED when no token is provided', async () => {
    const res = await request(app).delete(`/tasks/${taskId}`)

    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHORIZED')
  })
})
