import logger from './lib/logger'
import { redis } from './lib/redis'
import { prisma } from './lib/prisma'

interface TaskEvent {
  action: string
  taskId: string
  userId: string
  payload: string
  ts: string
}

const STREAM_NAME = 'tasks:events'
const GROUP_NAME = 'audit-group'
const CONSUMER_NAME = 'worker-1'
const DLQ_KEY = 'tasks:events:dlq'
const MAX_RETRIES = 3
const BLOCK_MS = 5000
const READ_COUNT = 10

const KNOWN_ACTIONS = new Set(['CREATED', 'UPDATED', 'DELETED'])

const retryCounts = new Map<string, number>()

let running = true

process.on('SIGTERM', () => {
  logger.info('SIGTERM received — worker shutting down')
  running = false
})

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection')
  process.exit(1)
})

function parseFields(fields: string[]): TaskEvent {
  const obj: Record<string, string> = {}
  for (let i = 0; i < fields.length; i += 2) {
    obj[fields[i]] = fields[i + 1]
  }
  return {
    action: obj['action'] ?? '',
    taskId: obj['taskId'] ?? '',
    userId: obj['userId'] ?? '',
    payload: obj['payload'] ?? '{}',
    ts: obj['ts'] ?? '',
  }
}

async function writeAuditLog(event: TaskEvent): Promise<void> {
  await prisma.auditLog.create({
    data: {
      userId: event.userId,
      action: event.action,
      entity: 'Task',
      entityId: event.taskId,
    },
  })
}

async function processMessage(streamId: string, fields: string[]): Promise<void> {
  let event: TaskEvent
  try {
    event = parseFields(fields)
  } catch (err) {
    logger.warn({ streamId, err }, 'Failed to parse stream message — XACK and skip')
    await redis.xack(STREAM_NAME, GROUP_NAME, streamId)
    return
  }

  if (!KNOWN_ACTIONS.has(event.action)) {
    logger.warn({ streamId, action: event.action }, 'Unknown event action — XACK and skip')
    await redis.xack(STREAM_NAME, GROUP_NAME, streamId)
    return
  }

  const retries = retryCounts.get(streamId) ?? 0

  try {
    logger.info({ streamId, action: event.action, taskId: event.taskId }, 'Processing event')
    await writeAuditLog(event)
    await redis.xack(STREAM_NAME, GROUP_NAME, streamId)
    retryCounts.delete(streamId)
    logger.info({ streamId, action: event.action, taskId: event.taskId }, 'Event processed and acknowledged')
  } catch (err) {
    const newRetryCount = retries + 1
    retryCounts.set(streamId, newRetryCount)
    logger.error({ streamId, action: event.action, taskId: event.taskId, retries: newRetryCount, err }, 'Event processing failed')

    if (newRetryCount >= MAX_RETRIES) {
      try {
        await redis.lpush(DLQ_KEY, JSON.stringify({
          streamId,
          action: event.action,
          taskId: event.taskId,
          userId: event.userId,
          payload: event.payload,
          ts: event.ts,
          failedAt: new Date().toISOString(),
          retries: MAX_RETRIES,
          lastError: err instanceof Error ? err.message : String(err),
        }))
      } catch (dlqErr) {
        // DLQ push failed — still XACK to prevent unbounded PEL growth
        logger.error({ streamId, dlqErr }, 'CRITICAL: Failed to push to DLQ — XACK anyway to prevent PEL growth')
      }
      await redis.xack(STREAM_NAME, GROUP_NAME, streamId)
      retryCounts.delete(streamId)
      logger.warn({ streamId, action: event.action, taskId: event.taskId }, 'Event moved to DLQ after max retries')
    }
    // retries < MAX_RETRIES: do not XACK — message will be re-delivered on next poll
  }
}

async function runConsumerLoop(): Promise<void> {
  while (running) {
    const results = (await redis.xreadgroup(
      'GROUP', GROUP_NAME,
      CONSUMER_NAME,
      'COUNT', String(READ_COUNT),
      'BLOCK', String(BLOCK_MS),
      'STREAMS', STREAM_NAME,
      '>'
    )) as Array<[string, Array<[string, string[]]>]> | null

    if (!results) continue

    for (const [, messages] of results) {
      for (const [streamId, fields] of messages) {
        await processMessage(streamId, fields)
      }
    }
  }
}

async function main(): Promise<void> {
  try {
    await redis.xgroup('CREATE', STREAM_NAME, GROUP_NAME, '$', 'MKSTREAM')
    logger.info({ group: GROUP_NAME, stream: STREAM_NAME }, 'Consumer group created')
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('BUSYGROUP')) {
      logger.info({ group: GROUP_NAME }, 'Consumer group already exists — continuing')
    } else {
      throw err
    }
  }

  logger.info({ consumer: CONSUMER_NAME }, 'Entering consumer loop')
  await runConsumerLoop()

  await prisma.$disconnect()
  redis.disconnect()
  process.exit(0)
}

main().catch((err) => {
  logger.error({ err }, 'Worker startup failed')
  process.exit(1)
})
