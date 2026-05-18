import Redis from 'ioredis'
import logger from './logger'

const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'redis',
  // Number(undefined) returns 0 (falsy) — must use || not ?? here
  port: Number(process.env.REDIS_PORT) || 6379,
})

redis.on('error', (err) => logger.error({ err }, 'Redis client error'))

export default redis
