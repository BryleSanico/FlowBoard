import crypto from 'crypto'
import { Request, Response, NextFunction, Router } from 'express'
import { z } from 'zod'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { AppError } from '../errors/AppError'
import { prisma } from '../lib/prisma'
import redis from '../lib/redis'
import { authenticate } from '../middleware/authenticate'
import { rateLimiter } from '../middleware/rateLimiter'

const RegisterSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
}).strict()

const LoginSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(1, 'Password is required'),
}).strict()

const RefreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
}).strict()

const BCRYPT_COST = 12
const ACCESS_TOKEN_TTL = '15m'
const REFRESH_TOKEN_TTL = '7d'
const REFRESH_TOKEN_REDIS_TTL = 604800

interface RefreshTokenPayload {
  sub: string
  jti: string
  iat: number
  exp: number
}

async function issueTokenPair(
  userId: string,
  email: string
): Promise<{ accessToken: string; refreshToken: string }> {
  const tokenId = crypto.randomUUID()
  const accessToken = jwt.sign(
    { sub: userId, email },
    process.env.JWT_SECRET!,
    { expiresIn: ACCESS_TOKEN_TTL }
  )
  const refreshToken = jwt.sign(
    { sub: userId, jti: tokenId },
    process.env.JWT_REFRESH_SECRET!,
    { expiresIn: REFRESH_TOKEN_TTL }
  )
  await redis.set(`refresh:${userId}:${tokenId}`, userId, 'EX', REFRESH_TOKEN_REDIS_TTL)
  return { accessToken, refreshToken }
}

export const register = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { email, password } = RegisterSchema.parse(req.body)
    const hash = await bcrypt.hash(password, BCRYPT_COST)

    let user: { id: string; email: string }
    try {
      user = await prisma.user.create({
        data: { email, password: hash },
        select: { id: true, email: true },
      })
    } catch (err) {
      // P2002 = unique constraint violation (duplicate email)
      if (err instanceof Error && 'code' in err && (err as Error & { code: string }).code === 'P2002') {
        throw new AppError('Email already registered', 409, 'EMAIL_CONFLICT')
      }
      throw err
    }

    const { accessToken, refreshToken } = await issueTokenPair(user.id, user.email)

    res.status(201).json({
      success: true,
      data: { user, accessToken, refreshToken },
    })
  } catch (err) {
    next(err)
  }
}

export const login = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { email, password } = LoginSchema.parse(req.body)

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, password: true },
    })

    // Same error for unknown email and wrong password — prevents user enumeration
    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new AppError('Invalid credentials', 401, 'INVALID_CREDENTIALS')
    }

    const { accessToken, refreshToken } = await issueTokenPair(user.id, user.email)

    res.json({
      success: true,
      data: { accessToken, refreshToken },
    })
  } catch (err) {
    next(err)
  }
}

export const refresh = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { refreshToken } = RefreshSchema.parse(req.body)

    let payload: RefreshTokenPayload
    try {
      payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET!, {
        algorithms: ['HS256'],
      }) as RefreshTokenPayload
    } catch {
      throw new AppError('Invalid or expired token', 401, 'INVALID_TOKEN')
    }

    const { sub: userId, jti: tokenId } = payload
    if (!userId || !tokenId) {
      throw new AppError('Invalid or expired token', 401, 'INVALID_TOKEN')
    }

    const stored = await redis.get(`refresh:${userId}:${tokenId}`)
    if (!stored) {
      throw new AppError('Invalid or expired token', 401, 'INVALID_TOKEN')
    }

    // Delete old token before issuing new pair — closes replay attack window
    await redis.del(`refresh:${userId}:${tokenId}`)

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true },
    })
    if (!user) {
      throw new AppError('Invalid or expired token', 401, 'INVALID_TOKEN')
    }

    const { accessToken: newAccessToken, refreshToken: newRefreshToken } = await issueTokenPair(user.id, user.email)

    res.json({
      success: true,
      data: { accessToken: newAccessToken, refreshToken: newRefreshToken },
    })
  } catch (err) {
    next(err)
  }
}

export const logout = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { refreshToken } = RefreshSchema.parse(req.body)

    let tokenId: string | undefined
    try {
      const payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET!, {
        algorithms: ['HS256'],
      }) as RefreshTokenPayload
      tokenId = payload.jti
    } catch {
      // Token invalid or expired — still return 204, session is effectively gone
    }

    if (tokenId) {
      await redis.del(`refresh:${req.user.id}:${tokenId}`)
    }

    res.status(204).send()
  } catch (err) {
    next(err)
  }
}

const router = Router()

router.post('/register', rateLimiter, register)
router.post('/login', rateLimiter, login)
router.post('/refresh', refresh)
router.post('/logout', authenticate, logout)

export default router
