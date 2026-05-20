import request from 'supertest'
import jwt from 'jsonwebtoken'
import app from '../src/app'
import { prisma } from '../src/lib/prisma'
import redis from '../src/lib/redis'

const TEST_REFRESH_SECRET = 'test-refresh-secret-minimum-32-chars-long'

const TEST_EMAIL = 'test-auth@flowboard.test'
const TEST_PASSWORD = 'TestPass123!'

let userId: string
let accessToken: string
let refreshToken: string

async function clearRateLimitKeys(): Promise<void> {
  const keys = await redis.keys('rate:*')
  if (keys.length > 0) await redis.del(...(keys as [string, ...string[]]))
}

beforeAll(async () => {
  await clearRateLimitKeys()
  await prisma.user.deleteMany({ where: { email: { in: [TEST_EMAIL, 'fresh-register@flowboard.test'] } } })

  const res = await request(app)
    .post('/auth/register')
    .send({ email: TEST_EMAIL, password: TEST_PASSWORD })

  userId = res.body.data.user.id
  accessToken = res.body.data.accessToken
  refreshToken = res.body.data.refreshToken
})

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { userId } })
  await prisma.user.deleteMany({ where: { email: { in: [TEST_EMAIL, 'fresh-register@flowboard.test'] } } })
  await prisma.$disconnect()
})

describe('POST /auth/register', () => {
  it('returns 201 with user and tokens when body is valid', async () => {
    const res = await request(app)
      .post('/auth/register')
      .send({ email: 'fresh-register@flowboard.test', password: TEST_PASSWORD })

    expect(res.status).toBe(201)
    expect(res.body.success).toBe(true)
    expect(res.body.data.user.email).toBe('fresh-register@flowboard.test')
    expect(res.body.data.accessToken).toBeDefined()
    expect(res.body.data.refreshToken).toBeDefined()

    await prisma.user.delete({ where: { email: 'fresh-register@flowboard.test' } })
  })

  it('returns 409 EMAIL_CONFLICT when email is already registered', async () => {
    const res = await request(app)
      .post('/auth/register')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD })

    expect(res.status).toBe(409)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('EMAIL_CONFLICT')
  })

  it('returns 422 VALIDATION_ERROR when email format is invalid', async () => {
    const res = await request(app)
      .post('/auth/register')
      .send({ email: 'not-an-email', password: TEST_PASSWORD })

    expect(res.status).toBe(422)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('VALIDATION_ERROR')
  })
})

describe('POST /auth/login', () => {
  it('returns 200 with tokens when credentials are valid', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD })

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.accessToken).toBeDefined()
    expect(res.body.data.refreshToken).toBeDefined()
  })

  it('returns 401 INVALID_CREDENTIALS when password is wrong', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: TEST_EMAIL, password: 'WrongPassword!' })

    expect(res.status).toBe(401)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('INVALID_CREDENTIALS')
  })

  it('returns 401 INVALID_CREDENTIALS when email does not exist', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'nobody@flowboard.test', password: TEST_PASSWORD })

    expect(res.status).toBe(401)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('INVALID_CREDENTIALS')
  })
})

describe('POST /auth/refresh', () => {
  beforeAll(async () => {
    await clearRateLimitKeys()
  })

  it('returns 200 with new token pair when refresh token is valid', async () => {
    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD })

    const res = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: loginRes.body.data.refreshToken })

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.accessToken).toBeDefined()
    expect(res.body.data.refreshToken).toBeDefined()
  })

  it('returns 401 INVALID_TOKEN when the refresh token payload is missing the jti claim', async () => {
    const tokenWithoutJti = jwt.sign(
      { sub: 'some-user-id' },
      TEST_REFRESH_SECRET,
      { algorithm: 'HS256' }
    )

    const res = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: tokenWithoutJti })

    expect(res.status).toBe(401)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('INVALID_TOKEN')
  })

  it('returns 401 INVALID_TOKEN when the user no longer exists in the database', async () => {
    await prisma.user.deleteMany({ where: { email: 'deleted-user@flowboard.test' } })
    const regRes = await request(app)
      .post('/auth/register')
      .send({ email: 'deleted-user@flowboard.test', password: TEST_PASSWORD })

    const deletedUserId = regRes.body.data.user.id
    const tokenForDeletedUser = regRes.body.data.refreshToken

    await prisma.user.delete({ where: { id: deletedUserId } })

    const res = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: tokenForDeletedUser })

    expect(res.status).toBe(401)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('INVALID_TOKEN')
  })

  it('returns 401 INVALID_TOKEN when the refresh token is a malformed string', async () => {
    const res = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: 'not-a-valid-jwt' })

    expect(res.status).toBe(401)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('INVALID_TOKEN')
  })

  it('returns 401 INVALID_TOKEN when the same refresh token is used twice (replay attack)', async () => {
    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD })

    const firstRefreshToken = loginRes.body.data.refreshToken

    // First use — succeeds
    await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: firstRefreshToken })
      .expect(200)

    // Second use — replay attack, must be rejected
    const replayRes = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: firstRefreshToken })

    expect(replayRes.status).toBe(401)
    expect(replayRes.body.code).toBe('INVALID_TOKEN')
  })
})

describe('POST /auth/logout', () => {
  beforeAll(async () => {
    await clearRateLimitKeys()
  })

  it('returns 204 when valid Bearer token and refreshToken body are provided', async () => {
    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD })

    const logoutToken = loginRes.body.data.refreshToken

    const res = await request(app)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
      .send({ refreshToken: logoutToken })

    expect(res.status).toBe(204)
  })

  it('returns 422 VALIDATION_ERROR when refreshToken is missing from body', async () => {
    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD })

    const res = await request(app)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
      .send({})

    expect(res.status).toBe(422)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('VALIDATION_ERROR')
  })

  it('returns 401 UNAUTHORIZED when no Bearer token is provided', async () => {
    const res = await request(app)
      .post('/auth/logout')
      .send({ refreshToken })

    expect(res.status).toBe(401)
    expect(res.body.code).toBe('UNAUTHORIZED')
  })

  it('returns 401 after logout when the rotated refresh token is used', async () => {
    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD })

    const logoutRefresh = loginRes.body.data.refreshToken
    const logoutAccess = loginRes.body.data.accessToken

    // Logout — deletes the refresh token from Redis
    await request(app)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${logoutAccess}`)
      .send({ refreshToken: logoutRefresh })
      .expect(204)

    // Refresh with now-invalidated token — must fail
    const refreshRes = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: logoutRefresh })

    expect(refreshRes.status).toBe(401)
    expect(refreshRes.body.code).toBe('INVALID_TOKEN')
  })
})

describe('Rate limiter on POST /auth/login', () => {
  const MAX_REQUESTS = 10

  beforeAll(async () => {
    await clearRateLimitKeys()
  })

  afterAll(async () => {
    await clearRateLimitKeys()
  })

  it(`returns 429 RATE_LIMIT_EXCEEDED after ${MAX_REQUESTS} requests`, async () => {
    for (let i = 0; i < MAX_REQUESTS; i++) {
      await request(app)
        .post('/auth/login')
        .send({ email: TEST_EMAIL, password: 'wrong-password' })
    }

    const res = await request(app)
      .post('/auth/login')
      .send({ email: TEST_EMAIL, password: 'wrong-password' })

    expect(res.status).toBe(429)
    expect(res.body.success).toBe(false)
    expect(res.body.code).toBe('RATE_LIMIT_EXCEEDED')
  })
})
