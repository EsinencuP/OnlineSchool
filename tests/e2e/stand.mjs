import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from '../../packages/db/node_modules/pg/lib/index.js';

// The whole academy on this computer: a fresh database, the API, the worker and the cabinets.
// Every person and password is synthetic; only a local server is accepted and nothing is dropped.
const root = fileURLToPath(new URL('../../', import.meta.url));
const NODE = process.execPath;
const ROLES = ['director', 'manager', 'teacher', 'student'];

function localServer() {
  const value = process.env.DATABASE_URL_CI;
  assert.ok(value, 'DATABASE_URL_CI must name a local PostgreSQL server');
  const url = new URL(value);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Only a local server');
  assert.equal(url.pathname, '/postgres');
  return url;
}
const at = (base, name, user) => {
  const url = new URL(base);
  url.pathname = `/${name}`;
  if (user) Object.assign(url, { username: user, password: '' });
  return url.toString();
};

export async function startStand({ port = 5180, apiPort = 3180, dev = false, log = false } = {}) {
  const server = localServer();
  const origin = `http://localhost:${port}`;
  const name = `online_school_test_stand_${randomBytes(4).toString('hex')}`;
  const children = [];
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/DATABASE|DIRECT_URL|^S3_|SMTP|SECRET/.test(key),
    ),
  );
  const start = (args, env, cwd = root) => {
    const child = spawn(NODE, args, {
      cwd,
      env: { ...clean, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.output = '';
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (data) => {
        child.output = (child.output + data).slice(-8000);
        if (log) process.stdout.write(data);
      });
    return child;
  };
  const once = (args, env, cwd) =>
    new Promise((resolve, reject) => {
      const child = start(args, env, cwd);
      child.once('close', (code) =>
        code === 0 ? resolve() : reject(new Error(`${args[0]}: ${child.output}`)),
      );
    });
  const serve = async (args, env, url, cwd) => {
    const child = start(args, env, cwd);
    children.push(child);
    for (let left = 120; url && left; left--) {
      if (child.exitCode !== null) break;
      if (
        await fetch(url).then(
          (r) => r.ok,
          () => false,
        )
      )
        return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (url) throw new Error(`${args[0]} did not start: ${child.output}`);
  };

  const admin = new pg.Client({ connectionString: server.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const direct = at(server, name);
  await once(
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    { DIRECT_URL: direct },
    fileURLToPath(new URL('../../packages/db/', import.meta.url)),
  );
  await once(['packages/db/prisma/seed.mjs'], { DIRECT_URL: direct });

  const { createDirectClient } = await import('../../packages/db/dist/index.js');
  const { qaId, seedQA } = await import('../../packages/db/dist-tools/seed.js');
  const { Passwords } = await import('../../apps/api/dist/modules/identity/passwords.js');
  process.env.APP_ENV ??= 'test';
  const client = createDirectClient({ DIRECT_URL: direct }).value;
  const pool = new pg.Pool({ connectionString: direct });
  assert.equal((await seedQA(client)).ok, true);
  await client.$disconnect();
  await pool.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='task09_runtime') THEN CREATE ROLE task09_runtime LOGIN INHERIT; END IF; END $$",
  );
  await pool.query('GRANT online_school_runtime TO task09_runtime');
  // The synthetic people get one password for the time of this stand; keys are made in the browser.
  const password = `Stand-${randomBytes(9).toString('base64url')}-1`;
  const { value: hash } = await new Passwords().hash(password);
  await pool.query(
    'UPDATE webauthn_credentials SET revoked_at=clock_timestamp() WHERE revoked_at IS NULL',
  );
  const people = {};
  for (const role of ROLES) {
    const { rows } = await pool.query(
      'UPDATE auth_accounts SET password_hash=$1 WHERE id=$2 RETURNING login_id AS email',
      [hash, qaId(`seed-${role}-001/auth`)],
    );
    people[role] = { email: rows[0].email, password };
  }

  const shared = {
    APP_ENV: 'test',
    DATABASE_URL: at(server, name, 'task09_runtime'),
    CSRF_SIGNING_SECRET: randomBytes(48).toString('base64url'),
    WEBAUTHN_RP_ID: 'localhost',
    WEBAUTHN_ALLOWED_ORIGIN: origin,
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => /^(S3_|SMTP_|CLAMAV_)/.test(key)),
    ),
  };
  const api = `http://127.0.0.1:${apiPort}`;
  const stop = async () => {
    for (const child of children.reverse()) child.kill();
    await pool.end();
  };
  try {
    await serve(
      ['apps/api/dist/main.js'],
      { ...shared, PORT: String(apiPort) },
      `${api}/api/health`,
    );
    await serve(['apps/worker/dist/main.js'], shared);
    const web = fileURLToPath(new URL('../../apps/manager-web/', import.meta.url));
    await serve(
      ['node_modules/vite/bin/vite.js', ...(dev ? [] : ['preview']), '--port', String(port)],
      { API_ORIGIN: api },
      origin,
      web,
    );
  } catch (error) {
    await stop();
    throw error;
  }
  return {
    origin,
    api,
    people,
    pool,
    qaId,
    stop,
    problems: () =>
      children.flatMap((x) => x.output.split('\n').filter((line) => /ERROR|WARN|Error/.test(line))),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stand = await startStand({ dev: process.argv.includes('--dev'), log: true });
  console.log(`\nСтенд: ${stand.origin}`);
  for (const [role, { email, password }] of Object.entries(stand.people))
    console.log(`${role}: ${email} ${password}`);
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => void stand.stop().then(() => process.exit(0)));
}
