import { Request, Response, NextFunction } from 'express'
import { AppError } from '../errors/AppError'
import redis from '../lib/redis'
import logger from '../lib/logger'

const WINDOW_SECONDS = 900
const MAX_REQUESTS = 10
const KEY_PREFIX = 'rate'

export const rateLimiter = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const ip = req.ip ?? 'unknown'
  const key = `${KEY_PREFIX}:${ip}`

  try {
    const count = await redis.incr(key)
    // Set TTL only on the first request — subsequent increments must not reset the window
    // Known race: if process crashes between INCR and EXPIRE the key has no TTL (acceptable for training scope)
    if (count === 1) await redis.expire(key, WINDOW_SECONDS)
    if (count > MAX_REQUESTS) throw new AppError('Too many requests', 429, 'RATE_LIMIT_EXCEEDED')
    next()
  } catch (err) {
    if (err instanceof AppError) {
      next(err)
      return
    }
    // Redis is down — fail open, never block legitimate traffic
    logger.warn({ err }, 'Rate limiter Redis error — failing open')
    next()
  }
}
