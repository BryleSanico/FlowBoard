import express, { Request, Response, NextFunction } from 'express'
import { AppError, globalErrorHandler } from './errors/AppError'
import logger from './lib/logger'
import { prisma } from './lib/prisma'
import tasksRouter from './routes/tasks'

const app = express()

app.set('trust proxy', 1)

app.use(express.json())

app.use('/tasks', tasksRouter)

// 404 catch-all — must come after all route mounts
app.use((req: Request, res: Response, next: NextFunction) => {
  next(new AppError(`Cannot ${req.method} ${req.path}`, 404, 'NOT_FOUND'))
})

// Global error handler — must be last middleware
app.use(globalErrorHandler)

const PORT = Number(process.env.PORT) || 3000

const server = app.listen(PORT, () => {
  logger.info({ port: PORT }, 'API server started')
})

process.on('SIGTERM', () => {
  logger.info('SIGTERM received — shutting down')
  server.close(async () => {
    await prisma.$disconnect()
    process.exit(0)
  })
})

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection')
  process.exit(1)
})

export default app
