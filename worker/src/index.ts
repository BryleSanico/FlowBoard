import pino from 'pino'

const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  transport:
    process.env.NODE_ENV === 'development'
      ? { target: 'pino-pretty' }
      : undefined,
})

logger.info('Worker started — consumer loop will be implemented on Day 8')

// Keep the event loop alive until SIGTERM; replaced on Day 8 with the Redis Stream consumer loop
const keepAlive = setInterval(() => {}, 2_147_483_647)

process.on('SIGTERM', () => {
  logger.info('SIGTERM received — worker shutting down')
  clearInterval(keepAlive)
  process.exit(0)
})

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection')
  process.exit(1)
})
