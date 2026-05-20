import { Request, Response, NextFunction, Router } from 'express'
import { AppError } from '../errors/AppError'
import { prisma } from '../lib/prisma'
import redis from '../lib/redis'

export const getHealth = (req: Request, res: Response): void => {
  res.json({ status: 'ok', uptime: process.uptime() })
}

export const getReady = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  let db: 'ok' | 'error' = 'ok'
  let redisStatus: 'ok' | 'error' = 'ok'

  try {
    await prisma.$queryRaw`SELECT 1`
  } catch {
    db = 'error'
  }

  try {
    await redis.ping()
  } catch {
    redisStatus = 'error'
  }

  if (db === 'error' || redisStatus === 'error') {
    next(new AppError('Service not ready', 503, 'NOT_READY'))
    return
  }

  res.json({ status: 'ready', db, redis: redisStatus })
}

const router = Router()

router.get('/health', getHealth)
router.get('/ready', getReady)

export default router
