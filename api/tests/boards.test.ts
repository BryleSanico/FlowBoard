import request from 'supertest'
import app from '../src/app'
import { prisma } from '../src/lib/prisma'
import redis from '../src/lib/redis'

async function clearRateLimitKeys(): Promise<void> {
  const keys = await redis.keys('rate:*')
  if (keys.length > 0) await redis.del(...(keys as [string, ...string[]]))
}

const PRIMARY_EMAIL = 'test-boards@flowboard.test'
const OTHER_EMAIL = 'other-boards@flowboard.test'
const TEST_PASSWORD = 'TestPass123!'

let primaryToken: string
let primaryUserId: string
let otherToken: string
let otherUserId: string
let boardId: string
let otherBoardId: string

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
    .send({ name: 'Primary Board' })
  boardId = boardRes.body.data.id

  const otherBoardRes = await request(app)
    .post('/boards')
    .set('Authorization', `Bearer ${otherToken}`)
    .send({ name: 'Other Board' })
  otherBoardId = otherBoardRes.body.data.id
})

afterAll(async () => {
  const userIds = [primaryUserId, otherUserId].filter(Boolean)
  await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } })
  await prisma.task.deleteMany({ where: { board: { ownerId: { in: userIds } } } })
  await prisma.board.deleteMany({ where: { ownerId: { in: userIds } } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.$disconnect()
})

describe('GET /boards', () => {
  it('returns 200 with array of boards for authenticated user', async () => {
    const res = await request(app)
      .get('/boards')
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.data.some((b: { id: string }) => b.id === boardId)).toBe(true)
  })

  it('returns 401 UNAUTHORIZED when no token is provided', async () => {
    const res = await request(app).get('/boards')

    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHORIZED')
  })
})

describe('POST /boards', () => {
  it('returns 201 with created board when name is valid', async () => {
    const res = await request(app)
      .post('/boards')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ name: 'New Board' })

    expect(res.status).toBe(201)
    expect(res.body.success).toBe(true)
    expect(res.body.data.name).toBe('New Board')
    expect(res.body.data.ownerId).toBe(primaryUserId)

    // Clean up created board
    await prisma.board.delete({ where: { id: res.body.data.id } })
  })

  it('returns 422 VALIDATION_ERROR when name is empty', async () => {
    const res = await request(app)
      .post('/boards')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ name: '' })

    expect(res.status).toBe(422)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('VALIDATION_ERROR')
  })

  it('returns 401 UNAUTHORIZED when no token is provided', async () => {
    const res = await request(app)
      .post('/boards')
      .send({ name: 'Unauthorized Board' })

    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHORIZED')
  })
})

describe('GET /boards/:id', () => {
  it('returns 200 with board when it belongs to authenticated user', async () => {
    const res = await request(app)
      .get(`/boards/${boardId}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.id).toBe(boardId)
  })

  it('returns 403 FORBIDDEN when board belongs to another user', async () => {
    const res = await request(app)
      .get(`/boards/${otherBoardId}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(403)
    expect(res.body.code).toBe('FORBIDDEN')
  })

  it('returns 404 BOARD_NOT_FOUND when board does not exist', async () => {
    const res = await request(app)
      .get(`/boards/${NON_EXISTENT_UUID}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(404)
    expect(res.body.code).toBe('BOARD_NOT_FOUND')
  })

  it('returns 401 UNAUTHORIZED when no token is provided', async () => {
    const res = await request(app).get(`/boards/${boardId}`)

    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHORIZED')
  })
})

describe('DELETE /boards/:id', () => {
  it('returns 204 when board belongs to authenticated user', async () => {
    const createRes = await request(app)
      .post('/boards')
      .set('Authorization', `Bearer ${primaryToken}`)
      .send({ name: 'Board To Delete' })

    const res = await request(app)
      .delete(`/boards/${createRes.body.data.id}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(204)
  })

  it('returns 403 FORBIDDEN when board belongs to another user', async () => {
    const res = await request(app)
      .delete(`/boards/${otherBoardId}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(403)
    expect(res.body.code).toBe('FORBIDDEN')
  })

  it('returns 404 BOARD_NOT_FOUND when board does not exist', async () => {
    const res = await request(app)
      .delete(`/boards/${NON_EXISTENT_UUID}`)
      .set('Authorization', `Bearer ${primaryToken}`)

    expect(res.status).toBe(404)
    expect(res.body.code).toBe('BOARD_NOT_FOUND')
  })

  it('returns 401 UNAUTHORIZED when no token is provided', async () => {
    const res = await request(app).delete(`/boards/${boardId}`)

    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHORIZED')
  })
})
