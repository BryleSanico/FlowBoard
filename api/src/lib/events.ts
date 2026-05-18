import redis from './redis'
import logger from './logger'

interface TaskEvent {
  action: 'CREATED' | 'UPDATED' | 'DELETED'
  taskId: string
  userId: string
  payload: Record<string, unknown>
}

export async function publishTaskEvent(event: TaskEvent): Promise<void> {
  try {
    await redis.xadd(
      'tasks:events',
      '*',
      'action',  event.action,
      'taskId',  event.taskId,
      'userId',  event.userId,
      'payload', JSON.stringify(event.payload),
      'ts',      String(Date.now())
    )
  } catch (err) {
    // DB write already succeeded — swallow Redis errors so the HTTP response is unaffected
    logger.warn({ err, action: event.action, taskId: event.taskId }, 'Failed to publish task event — Redis error')
  }
}
