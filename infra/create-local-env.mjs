import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

// `--test` prepares the separate test environment: other passwords, keys, base name and ports.
const test = process.argv.includes('--test');
const file = test ? '.env.test' : '.env';
const hex = () => randomBytes(32).toString('hex');
try {
  await writeFile(
    new URL(`../${file}`, import.meta.url),
    [
      `APP_ENV=${test ? 'test' : ''}`,
      `DATABASE_NAME=online_school${test ? '_test' : ''}`,
      'PG_USER=school_bootstrap',
      `PG_PASSWORD=${hex()}`,
      `APP_RUNTIME_PASSWORD=${hex()}`,
      `APP_MIGRATE_PASSWORD=${hex()}`,
      `CSRF_SIGNING_SECRET=${randomBytes(48).toString('base64url')}`,
      'WEBAUTHN_RP_ID=',
      'WEBAUTHN_ALLOWED_ORIGIN=',
      `STUDENT_EMAIL_OTP_SECRET=${randomBytes(32).toString('base64')}`,
      `S3_ACCESS_KEY=${randomBytes(16).toString('hex')}`,
      `S3_SECRET_KEY=${hex()}`,
      `API_PORT=${test ? 3100 : 3000}`,
      `HTTP_PORT=${test ? 8080 : 80}`,
      `FILES_PORT=${test ? 8543 : 8443}`,
      'WORKER_MAX_ATTEMPTS=10',
      'WORKER_RECOVERY_MAX_ATTEMPTS=10',
      '',
    ].join('\n'),
    { flag: 'wx', mode: 0o600 },
  );
  console.log(
    `Created private ${file} with local-only credentials. Set the HTTPS RP ID/origin before browser authentication.`,
  );
} catch (error) {
  console.error(
    error.code === 'EEXIST'
      ? `${file} already exists; preserved without changes.`
      : 'LOCAL_ENV_CREATION_FAILED',
  );
  process.exitCode = 1;
}
