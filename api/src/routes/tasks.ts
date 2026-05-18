import { Request, Response, NextFunction, Router } from 'express'
import { z } from 'zod'
import { AppError } from '../errors/AppError'
import { prisma } from '../lib/prisma'
import { publishTaskEvent } from '../lib/events'
import { authenticate } from '../middleware/authenticate'

const TaskIdParamSchema = z.object({
  id: z.string().uuid('Invalid task ID'),
})

const CreateTaskSchema = z.object({
  title: z.string().min(1, 'Title is required').max(255, 'Title too long'),
  description: z.string().optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  boardId: z.string().uuid('Invalid board ID'),
}).strict()

const UpdateTaskSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  status: z.enum(['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
}).strict().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field must be provided' }
)

export const getTask = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = TaskIdParamSchema.parse(req.params)
    const task = await prisma.task.findUnique({
      where: { id },
      include: { board: { select: { ownerId: true } } },
    })
    if (!task) throw new AppError('Task not found', 404, 'TASK_NOT_FOUND')
    if (task.board.ownerId !== req.user.id) throw new AppError('Forbidden', 403, 'FORBIDDEN')
    // Exclude the board join from the response — ownership check only
    const { board: _board, ...taskData } = task
    res.json({ success: true, data: taskData })
  } catch (err) {
    next(err)
  }
}

export const createTask = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const data = CreateTaskSchema.parse(req.body)
    const board = await prisma.board.findUnique({
      where: { id: data.boardId },
      select: { ownerId: true },
    })
    if (!board) throw new AppError('Board not found', 404, 'BOARD_NOT_FOUND')
    if (board.ownerId !== req.user.id) throw new AppError('Forbidden', 403, 'FORBIDDEN')
    const task = await prisma.task.create({ data })
    await publishTaskEvent({ action: 'CREATED', taskId: task.id, userId: req.user.id, payload: { title: task.title, boardId: task.boardId } })
    res.status(201).json({ success: true, data: task })
  } catch (err) {
    next(err)
  }
}

export const updateTask = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = TaskIdParamSchema.parse(req.params)
    const data = UpdateTaskSchema.parse(req.body)
    const task = await prisma.task.findUnique({
      where: { id },
      include: { board: { select: { ownerId: true } } },
    })
    if (!task) throw new AppError('Task not found', 404, 'TASK_NOT_FOUND')
    if (task.board.ownerId !== req.user.id) throw new AppError('Forbidden', 403, 'FORBIDDEN')
    const updated = await prisma.task.update({ where: { id }, data })
    await publishTaskEvent({ action: 'UPDATED', taskId: updated.id, userId: req.user.id, payload: data as Record<string, unknown> })
    res.json({ success: true, data: updated })
  } catch (err) {
    next(err)
  }
}

export const deleteTask = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = TaskIdParamSchema.parse(req.params)
    const task = await prisma.task.findUnique({
      where: { id },
      include: { board: { select: { ownerId: true } } },
    })
    if (!task) throw new AppError('Task not found', 404, 'TASK_NOT_FOUND')
    if (task.board.ownerId !== req.user.id) throw new AppError('Forbidden', 403, 'FORBIDDEN')
    await prisma.task.delete({ where: { id } })
    await publishTaskEvent({ action: 'DELETED', taskId: id, userId: req.user.id, payload: {} })
    res.status(204).send()
  } catch (err) {
    next(err)
  }
}

const router = Router()

router.use(authenticate)

router.get('/:id', getTask)
router.post('/', createTask)
router.patch('/:id', updateTask)
router.delete('/:id', deleteTask)

export default router
