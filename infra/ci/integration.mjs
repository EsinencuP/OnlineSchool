import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { appendFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from '../../packages/db/node_modules/pg/lib/index.js';

// This runner only creates fresh localhost CI databases; never resets or touches the working DB.
const root = fileURLToPath(new URL('../../', import.meta.url));
const baseEnv = { ...process.env, APP_ENV: 'test', NODE_ENV: 'test' };
delete baseEnv.DATABASE_URL;
delete baseEnv.DIRECT_URL;
delete baseEnv.QA_DATABASE_URL;
const secrets = [process.env.DATABASE_URL_CI, process.env.DATABASE_URL_TEST].filter(Boolean);
function safe(value) {
  let text = String(value);
  for (const secret of secrets) text = text.replaceAll(secret, '[CI connection]');
  return text.replace(/postgres(?:ql)?:\/\/[^\s'"<>]+/gi, '[CI connection]');
}
function run(command, args, env, cwd = root) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...baseEnv, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // Suites run side by side: print each one's output in one piece.
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.once('error', () => reject(new Error('CI child process failed to start')));
    child.once('close', (code) => {
      console.log(safe(output));
      if (code === 0) resolve();
      else reject(new Error(`CI command failed (${code})`));
    });
  });
}
function local(value, maintenance = false) {
  const url = new URL(value);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.searchParams.has('host'), false);
  assert.equal(url.searchParams.has('hostaddr'), false);
  assert.ok(
    maintenance
      ? url.pathname === '/postgres'
      : /^\/online_school_test[a-z0-9_]*$/.test(url.pathname),
  );
  return url;
}
async function main() {
  assert.equal(process.env.CI, 'true', 'Explicit CI=true required');
  assert.notEqual(process.env.APP_ENV, 'production');
  const adminUrl = local(process.env.DATABASE_URL_CI, true);
  const templateUrl = local(process.env.DATABASE_URL_TEST);
  assert.equal(templateUrl.host, adminUrl.host);
  assert.equal(templateUrl.username, adminUrl.username);
  const suffix = randomBytes(4).toString('hex');
  const template = `online_school_test_template_ci_${suffix}`;
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  const connection = (name) => {
    const url = new URL(adminUrl);
    url.pathname = '/' + name;
    return url.toString();
  };
  await admin.connect();
  try {
    const version = Number(
      (await admin.query('SHOW server_version_num')).rows[0].server_version_num,
    );
    assert.equal(Math.floor(version / 10000), 18);
    // Identifiers are generated here, not taken from environment input. No DROP DATABASE anywhere.
    await admin.query(`CREATE DATABASE ${template}`);
    await run(
      process.execPath,
      ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
      { DIRECT_URL: connection(template) },
      fileURLToPath(new URL('../../packages/db/', import.meta.url)),
    );
    await run(process.execPath, ['packages/db/prisma/seed.mjs'], {
      DIRECT_URL: connection(template),
    });
    const apiTests = 'apps/api/test/integration';
    // Every new *-http.test.mjs file runs without being registered; these four have their own database variable.
    const named = ['core', 'identity', 'finance', 'schedule'].map(
      (name) => `${name}-http.test.mjs`,
    );
    const otherFiles = (await readdir(new URL(`../../${apiTests}/`, import.meta.url)))
      .filter((file) => file.endsWith('-http.test.mjs') && !named.includes(file))
      .sort();
    const specs = [
      ['db', 'online_school_test_db', 'packages/db/test/integration', 'TEST_DATABASE_URL'],
      ['core', 'online_school_test_api', apiTests, 'TEST_DATABASE_URL', 'core-http.test.mjs'],
      [
        'identity',
        'online_school_test_identity',
        apiTests,
        'IDENTITY_TEST_DATABASE_URL',
        'identity-http.test.mjs',
      ],
      [
        'finance',
        'online_school_test_finance',
        apiTests,
        'FINANCE_TEST_DATABASE_URL',
        'finance-http.test.mjs',
      ],
      [
        'schedule',
        'online_school_test_schedule',
        apiTests,
        'SCHEDULE_TEST_DATABASE_URL',
        'schedule-http.test.mjs',
      ],
      [
        'worker',
        'online_school_test_task11',
        'apps/worker/test/integration',
        'WORKER_TEST_DATABASE_URL',
      ],
      ['seed-guards', 'online_school_test_qa', 'packages/db/test/qa', 'QA_DATABASE_URL'],
      ['races', 'online_school_test_races', 'tests/concurrent', 'TEST_DATABASE_URL'],
      [
        'file-access',
        'online_school_test_files',
        'tests/api',
        'TEST_DATABASE_URL',
        'file-permissions.test.mjs',
      ],
      ...otherFiles.map((file, index) => [
        file.replace('-http.test.mjs', ''),
        `online_school_test_cabinet_${index}`,
        apiTests,
        'TEACHER_TEST_DATABASE_URL',
        file,
      ]),
    ];
    const only = process.env.CI_INTEGRATION_SUITES?.split(',');
    const selected = specs.filter(([label]) => !only || only.includes(label));
    assert.ok(selected.length, 'No integration suite selected');
    for (const [, prefix] of selected)
      await admin.query(`CREATE DATABASE ${prefix}_ci_${suffix} TEMPLATE ${template}`);
    const results = [];
    const suite = async ([label, prefix, directory, variable, filename]) => {
      const name = `${prefix}_ci_${suffix}`;
      const files = filename
        ? [filename]
        : (await readdir(new URL('../../' + directory, import.meta.url)))
            .filter((f) => f.endsWith('.test.mjs'))
            .sort();
      try {
        const paths = files.map((f) => `${directory}/${f}`);
        const runner = directory.startsWith('tests/')
          ? [
              '--experimental-vm-modules',
              'node_modules/jest/bin/jest.js',
              ...paths,
              '--roots=tests',
            ]
          : ['--test', '--test-concurrency=1', ...paths];
        await run(process.execPath, runner, {
          [variable]: connection(name),
          FND_ALLOW_EPHEMERAL_DATABASES: '1',
        });
        results.push({ label, status: 'Passed' });
      } catch (error) {
        results.push({ label, status: 'Failed' });
        console.error(`${label}: ${safe(error.message)}`);
      }
    };
    // Every suite owns its database, so suites are independent of each other.
    const queue = [...selected];
    const lanes = Math.min(4, availableParallelism());
    await Promise.all(
      Array.from({ length: lanes }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) await suite(next);
      }),
    );
    const summary = [
      '### PostgreSQL 18 integration',
      '',
      'Applied migrations to an empty database and loaded the reference roles before cloning.',
      '',
      '| Suite | Result |',
      '| --- | --- |',
      ...results.map(({ label, status }) => `| ${label} | ${status} |`),
      '',
    ].join('\n');
    if (process.env.GITHUB_STEP_SUMMARY)
      await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
    const failed = results.filter(({ status }) => status === 'Failed').map(({ label }) => label);
    if (failed.length) throw new Error(`PostgreSQL 18 integration failed: ${failed.join(', ')}`);
  } finally {
    await admin.end();
  }
}
void main().catch((error) => {
  console.error(safe(error.message));
  process.exitCode = 1;
});
