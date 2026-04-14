import { spawn } from 'child_process';
import { bootstrapSecretsEnv } from '../src/common/config/secrets';

async function main() {
  bootstrapSecretsEnv();

  const prismaArgs = process.argv.slice(2);
  if (prismaArgs.length === 0) {
    console.error('Usage: npm run prisma:push -w apps/api -- <prisma-args>');
    process.exit(1);
  }

  const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const child = spawn(command, ['prisma', ...prismaArgs], {
    stdio: 'inherit',
    env: process.env,
  });

  child.on('exit', (code) => {
    process.exit(code ?? 1);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
