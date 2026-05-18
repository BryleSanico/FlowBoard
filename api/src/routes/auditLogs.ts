import { Request, Response, NextFunction, Router } from 'express'
import { prisma } from '../lib/prisma'
import { authenticate } from '../middleware/authenticate'

export const listAuditLogs = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const logs = await prisma.auditLog.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        action: true,
        entity: true,
        entityId: true,
        createdAt: true,
      },
    })
    res.json({ success: true, data: logs })
  } catch (err) {
    next(err)
  }
}

const router = Router()

router.use(authenticate)
router.get('/', listAuditLogs)

export default router
