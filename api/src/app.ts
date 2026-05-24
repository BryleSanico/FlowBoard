import express, { Request, Response, NextFunction } from 'express'
import helmet from 'helmet'
import cors from 'cors'
import pinoHttp from 'pino-http'
import { AppError, globalErrorHandler } from './errors/AppError'
import logger from './lib/logger'
import { prisma } from './lib/prisma'
import redis from './lib/redis'
import authRouter from './routes/auth'
import boardsRouter from './routes/boards'
import tasksRouter from './routes/tasks'
import auditLogsRouter from './routes/auditLogs'
import healthRouter from './routes/health'
import docsRouter from './routes/docs'

const REQUIRED_ENV_VARS = ['DATABASE_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET', 'REDIS_HOST']

for (const key of REQUIRED_ENV_VARS) {
  if (!process.env[key]) {
    logger.error({ key }, 'Missing required environment variable')
    process.exit(1)
  }
}

const app = express()

// Security middleware — order matters (auth-and-security.md Rule 19)
app.use(helmet())
app.use(cors({ origin: process.env.ALLOWED_ORIGINS?.split(',') ?? false, credentials: true }))
app.use(express.json({ limit: '10kb' }))
app.set('trust proxy', 1)
app.use(
  pinoHttp({
    logger,
    customLogLevel: (_req, res, err) => {
      if (res.statusCode >= 500 || err) return 'error'
      if (res.statusCode >= 400) return 'warn'
      return 'info'
    },
  })
)

app.use('/',           healthRouter)
app.use('/api-docs',   docsRouter)
app.use('/auth',        authRouter)
app.use('/boards',     boardsRouter)
app.use('/tasks',      tasksRouter)
app.use('/audit-logs', auditLogsRouter)

// 404 catch-all — must come after all route mounts
app.use((req: Request, res: Response, next: NextFunction) => {
  next(new AppError(`Cannot ${req.method} ${req.path}`, 404, 'NOT_FOUND'))
})

// Global error handler — must be last middleware
app.use(globalErrorHandler)

const PORT = Number(process.env.PORT) || 3000

if (process.env.NODE_ENV !== 'test') {
  const server = app.listen(PORT, () => {
    logger.info({ port: PORT }, 'API server started')
  })

  process.on('SIGTERM', () => {
    logger.info('SIGTERM received — shutting down')
    server.close(async () => {
      await prisma.$disconnect()
      redis.disconnect()
      process.exit(0)
    })
  })
}

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection')
  process.exit(1)
})

export default app
