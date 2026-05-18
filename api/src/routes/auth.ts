import { Request, Response, NextFunction, Router } from 'express'
import { z } from 'zod'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { AppError } from '../errors/AppError'
import { prisma } from '../lib/prisma'
import { rateLimiter } from '../middleware/rateLimiter'

const RegisterSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
}).strict()

const LoginSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(1, 'Password is required'),
}).strict()

const BCRYPT_COST = 12
const ACCESS_TOKEN_TTL = '15m'
const REFRESH_TOKEN_TTL = '7d'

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

    const accessToken = jwt.sign(
      { sub: user.id, email: user.email },
      process.env.JWT_SECRET!,
      { expiresIn: ACCESS_TOKEN_TTL }
    )
    const refreshToken = jwt.sign(
      { sub: user.id },
      process.env.JWT_REFRESH_SECRET!,
      { expiresIn: REFRESH_TOKEN_TTL }
    )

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

    const accessToken = jwt.sign(
      { sub: user.id, email: user.email },
      process.env.JWT_SECRET!,
      { expiresIn: ACCESS_TOKEN_TTL }
    )
    const refreshToken = jwt.sign(
      { sub: user.id },
      process.env.JWT_REFRESH_SECRET!,
      { expiresIn: REFRESH_TOKEN_TTL }
    )

    res.json({
      success: true,
      data: { accessToken, refreshToken },
    })
  } catch (err) {
    next(err)
  }
}

const router = Router()

router.post('/register', rateLimiter, register)
router.post('/login', rateLimiter, login)

export default router
