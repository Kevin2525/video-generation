import { encryptWithMasterKey } from '../src/common/config/secrets';

function usage() {
  console.log('Usage: npm run secrets:encrypt -w apps/api -- <ENV_KEY> <plain_secret>');
}

async function main() {
  const envKey = process.argv[2];
  const plainSecret = process.argv[3];
  const masterKey = process.env.SECRETS_MASTER_KEY;

  if (!envKey || !plainSecret) {
    usage();
    process.exit(1);
  }
  if (!masterKey) {
    console.error('Missing SECRETS_MASTER_KEY');
    process.exit(1);
  }

  const encrypted = encryptWithMasterKey(plainSecret, masterKey);
  console.log(`${envKey}_ENC=${encrypted}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
