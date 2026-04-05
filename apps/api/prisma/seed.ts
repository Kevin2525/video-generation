import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const adminRole = await prisma.role.upsert({
    where: { code: 'admin' },
    update: { name: 'Administrator' },
    create: { code: 'admin', name: 'Administrator' },
  });

  await prisma.role.upsert({
    where: { code: 'editor' },
    update: { name: 'Editor' },
    create: { code: 'editor', name: 'Editor' },
  });

  const passwordHash = await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD ?? 'Admin@123456', 10);

  const admin = await prisma.user.upsert({
    where: { email: process.env.SEED_ADMIN_EMAIL ?? 'admin@video.local' },
    update: { passwordHash, displayName: 'System Admin' },
    create: {
      email: process.env.SEED_ADMIN_EMAIL ?? 'admin@video.local',
      passwordHash,
      displayName: 'System Admin',
    },
  });

  await prisma.userRole.upsert({
    where: {
      userId_roleId: {
        userId: admin.id,
        roleId: adminRole.id,
      },
    },
    update: {},
    create: {
      userId: admin.id,
      roleId: adminRole.id,
    },
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
