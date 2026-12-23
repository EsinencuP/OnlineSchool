import assert from 'node:assert/strict';
import { test } from '../../../../tests/support/test-harness.mjs';
import { createDirectClient, createPoolClient } from '../../dist/index.js';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL;

test('every connection runs in UTC whatever the server default is', async () => {
  assert.ok(url, 'TEST_DATABASE_URL is required');
  const name = new URL(url).pathname.slice(1);
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  const clients = [];
  try {
    await admin.query(`ALTER DATABASE "${name}" SET timezone TO 'Europe/Chisinau'`);
    for (const result of [
      createPoolClient({ DATABASE_URL: url }),
      createDirectClient({ DIRECT_URL: url }),
    ]) {
      assert.equal(result.ok, true);
      clients.push(result.value);
      const rows = await Promise.all(
        Array.from(
          { length: 5 },
          () => result.value.$queryRaw`
          SELECT current_setting('TimeZone') AS zone,
                 ('2026-07-01T12:00:00Z'::timestamptz)::timestamp::text AS local`,
        ),
      );
      for (const [row] of rows)
        assert.deepEqual(row, { zone: 'UTC', local: '2026-07-01 12:00:00' });
    }
  } finally {
    await Promise.all(clients.map((client) => client.$disconnect()));
    await admin.query(`ALTER DATABASE "${name}" RESET timezone`);
    await admin.end();
  }
});
