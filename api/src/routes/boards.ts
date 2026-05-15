import { Request, Response, NextFunction, Router } from 'express'
import { z } from 'zod'
import { AppError } from '../errors/AppError'
import { prisma } from '../lib/prisma'
import { authenticate } from '../middleware/authenticate'

const BoardIdParamSchema = z.object({
  id: z.string().uuid('Invalid board ID'),
})

const CreateBoardSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100, 'Name too long'),
}).strict()

export const listBoards = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const boards = await prisma.board.findMany({
      where: { ownerId: req.user.id },
    })
    res.json({ success: true, data: boards })
  } catch (err) {
    next(err)
  }
}

export const createBoard = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { name } = CreateBoardSchema.parse(req.body)
    const board = await prisma.board.create({
      data: { name, ownerId: req.user.id },
    })
    res.status(201).json({ success: true, data: board })
  } catch (err) {
    next(err)
  }
}

export const getBoard = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = BoardIdParamSchema.parse(req.params)
    const board = await prisma.board.findUnique({
      where: { id },
      include: { tasks: true },
    })
    if (!board) throw new AppError('Board not found', 404, 'BOARD_NOT_FOUND')
    // Return 403, not 404 — 404 would reveal the board exists
    if (board.ownerId !== req.user.id) throw new AppError('Forbidden', 403, 'FORBIDDEN')
    res.json({ success: true, data: board })
  } catch (err) {
    next(err)
  }
}

export const deleteBoard = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { id } = BoardIdParamSchema.parse(req.params)
    const board = await prisma.board.findUnique({ where: { id } })
    if (!board) throw new AppError('Board not found', 404, 'BOARD_NOT_FOUND')
    if (board.ownerId !== req.user.id) throw new AppError('Forbidden', 403, 'FORBIDDEN')
    await prisma.$transaction([
      prisma.task.deleteMany({ where: { boardId: id } }),
      prisma.board.delete({ where: { id } }),
    ])
    res.status(204).send()
  } catch (err) {
    next(err)
  }
}

const router = Router()

router.use(authenticate)

router.get('/', listBoards)
router.post('/', createBoard)
router.get('/:id', getBoard)
router.delete('/:id', deleteBoard)

export default router
