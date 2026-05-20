import request from 'supertest'
import app from '../src/app'
import { prisma } from '../src/lib/prisma'

afterAll(async () => {
  await prisma.$disconnect()
})

describe('GET /health', () => {
  it('returns 200 with status ok and a numeric uptime', async () => {
    const res = await request(app).get('/health')
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('ok')
    expect(typeof res.body.uptime).toBe('number')
    expect(res.body.uptime).toBeGreaterThanOrEqual(0)
  })

  it('returns 200 without a Bearer token', async () => {
    const res = await request(app).get('/health')
    expect(res.status).toBe(200)
  })
})

describe('GET /ready', () => {
  it('returns 200 with db ok and redis ok when all dependencies are healthy', async () => {
    const res = await request(app).get('/ready')
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('ready')
    expect(res.body.db).toBe('ok')
    expect(res.body.redis).toBe('ok')
  })

  it('returns 200 without a Bearer token', async () => {
    const res = await request(app).get('/ready')
    expect(res.status).toBe(200)
  })
})
