import bcrypt from 'bcrypt'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main(): Promise<void> {
  const email = process.env.SEED_EMAIL ?? 'dev@flowboard.local'
  const password = process.env.SEED_PASSWORD ?? 'DevPassword123!'
  const passwordHash = await bcrypt.hash(password, 12)

  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, password: passwordHash },
  })

  let boardOne = await prisma.board.findFirst({
    where: { name: 'Engineering', ownerId: user.id },
  })
  if (!boardOne) {
    boardOne = await prisma.board.create({
      data: { name: 'Engineering', ownerId: user.id },
    })
  }

  let boardTwo = await prisma.board.findFirst({
    where: { name: 'Design', ownerId: user.id },
  })
  if (!boardTwo) {
    boardTwo = await prisma.board.create({
      data: { name: 'Design', ownerId: user.id },
    })
  }

  const tasks = [
    {
      title: 'Set up CI pipeline',
      description: 'Configure GitHub Actions for automated testing',
      status: 'IN_PROGRESS' as const,
      priority: 'HIGH' as const,
      boardId: boardOne.id,
    },
    {
      title: 'Write API documentation',
      description: null,
      status: 'TODO' as const,
      priority: 'MEDIUM' as const,
      boardId: boardOne.id,
    },
    {
      title: 'Create wireframes',
      description: 'Dashboard and task board views',
      status: 'REVIEW' as const,
      priority: 'LOW' as const,
      boardId: boardTwo.id,
    },
  ]

  for (const task of tasks) {
    const existing = await prisma.task.findFirst({
      where: { title: task.title, boardId: task.boardId },
    })
    if (!existing) {
      await prisma.task.create({ data: task })
    }
  }
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
