import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { AppError } from '../errors/AppError'

// Augments Express.Request globally — every file that imports this middleware
// gains access to req.user without type assertions.
declare global {
  namespace Express {
    interface Request {
      user: { id: string; email: string }
    }
  }
}

interface JWTPayload {
  sub: string
  email: string
  iat: number
  exp: number
}

export const authenticate = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  try {
    const header = req.headers.authorization
    if (!header || !header.startsWith('Bearer ')) {
      next(new AppError('Unauthorized', 401, 'UNAUTHORIZED'))
      return
    }

    const token = header.split(' ')[1]
    // Algorithm pinning prevents the alg:none attack (OWASP A07)
    const payload = jwt.verify(token, process.env.JWT_SECRET!, {
      algorithms: ['HS256'],
    }) as JWTPayload

    req.user = { id: payload.sub, email: payload.email }
    next()
  } catch {
    // Any jwt error (expired, invalid signature, tampered) → generic 401
    next(new AppError('Unauthorized', 401, 'UNAUTHORIZED'))
  }
}
