import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { bootstrapSecretsEnv } from '../src/common/config/secrets';

async function main() {
  bootstrapSecretsEnv();
  const adminEmail = process.env.SEED_ADMIN_EMAIL;
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    throw new Error('Missing SEED_ADMIN_EMAIL or SEED_ADMIN_PASSWORD');
  }

  const prisma = new PrismaClient();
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

  const passwordHash = await bcrypt.hash(adminPassword, 10);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: { passwordHash, displayName: 'System Admin' },
    create: {
      email: adminEmail,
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

  await prisma.$disconnect();
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
