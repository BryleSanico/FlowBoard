import { Request, Response, NextFunction, Router } from 'express'
import { z } from 'zod'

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

type CreateTaskInput = z.infer<typeof CreateTaskSchema>
type UpdateTaskInput = z.infer<typeof UpdateTaskSchema>

const STUB_TASK = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  title: 'Stub Task',
  description: null,
  status: 'TODO',
  priority: 'MEDIUM',
  boardId: '550e8400-e29b-41d4-a716-446655440001',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
}

export const getTask = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    TaskIdParamSchema.parse(req.params)
    res.json({ success: true, data: STUB_TASK })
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
    const data: CreateTaskInput = CreateTaskSchema.parse(req.body)
    res.status(201).json({
      success: true,
      data: { ...STUB_TASK, ...data },
    })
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
    TaskIdParamSchema.parse(req.params)
    const data: UpdateTaskInput = UpdateTaskSchema.parse(req.body)
    res.json({
      success: true,
      data: { ...STUB_TASK, ...data },
    })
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
    TaskIdParamSchema.parse(req.params)
    res.status(204).send()
  } catch (err) {
    next(err)
  }
}

const router = Router()

router.get('/:id', getTask)
router.post('/', createTask)
router.patch('/:id', updateTask)
router.delete('/:id', deleteTask)

export default router
