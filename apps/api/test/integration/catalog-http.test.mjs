import 'reflect-metadata';
import { http as fetch } from '../../../../tests/support/http.mjs';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { before, after, test } from '../../../../tests/support/test-harness.mjs';
import pg from '../../../../packages/db/node_modules/pg/lib/index.js';
import { NestFactory } from '@nestjs/core';
import { createDirectClient } from '@online-school/db';
import { AppModule } from '../../dist/app.module.js';
import { SessionStore } from '../../dist/core/session/session.store.js';
import { QA, qaId, seedQA } from '../../../../packages/db/dist-tools/seed.js';

const url = process.env.TEACHER_TEST_DATABASE_URL;
assert.ok(url);
const target = new URL(url);
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname));
assert.match(target.pathname, /^\/online_school_test[a-z0-9_]*$/);
const client = createDirectClient({ DIRECT_URL: url }).value,
  pool = new pg.Pool({ connectionString: url });
const HOUR = 3600000;
const actors = {},
  state = {};
let app, base;

before(async () => {
  assert.equal((await seedQA(client)).ok, true);
  await pool.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='catalog_runtime') THEN CREATE ROLE catalog_runtime LOGIN INHERIT; END IF; END $$",
  );
  await pool.query('GRANT online_school_runtime TO catalog_runtime');
  const runtime = new URL(url);
  runtime.username = 'catalog_runtime';
  runtime.password = '';
  process.env.DATABASE_URL = runtime.toString();
  process.env.CSRF_SIGNING_SECRET = randomBytes(48).toString('base64url');
  app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  const store = app.get(SessionStore);
  for (const [name, label] of [
    ['director', 'seed-director-001'],
    ['manager', 'seed-manager-001'],
    ['teacher', 'seed-teacher-002'],
  ])
    actors[name] = await client.$transaction(async (tx) =>
      store.issue(
        tx,
        qaId(label + '/auth'),
        (await tx.$queryRaw`SELECT clock_timestamp() AS now`)[0].now,
      ),
    );
  await client.assignedManager.create({
    data: {
      manager_id: QA.managers[0],
      student_id: QA.students[0],
      assigned_at: new Date('2026-10-01Z'),
    },
  });
});
after(async () => {
  await app?.close();
  await client.$disconnect();
  await pool.end();
});

async function call(path, { actor = 'manager', body = {}, method = 'POST' } = {}) {
  const session = actors[actor];
  const r = await fetch(base + '/api/v1/' + path, {
    method,
    headers: {
      'content-type': 'application/json',
      'idempotency-key': randomUUID(),
      'x-csrf-token': session.csrfToken,
      cookie: `__Host-school_session=${session.token}; __Host-school_csrf=${session.csrfToken}`,
    },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: await r.json() };
}
const good = (r) => {
  assert.ok(r.status < 300, JSON.stringify(r.body));
  return r.body;
};
const refused = (r, status, code) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.code, code);
  return r.body;
};
const publish = (code, category, lessonPrice, expectedVersion = 0) =>
  call('director/sale-conditions/publish', {
    actor: 'director',
    body: {
      code,
      expectedVersion,
      category,
      lessonCount: 8,
      durationDays: 31,
      priceBeforeDiscount: String(lessonPrice * 8),
      discount: '0',
      basis: 'Synthetic category tariff',
    },
  });
const enroll = async (code) => {
  const subject = await client.subject.findUniqueOrThrow({ where: { code } });
  return good(
    await call('enrollments', { body: { studentId: QA.students[0], subjectId: subject.id } }),
  );
};

test('the reference catalogue holds sixteen subjects: ten school ones and six Future Skills courses', async () => {
  const rows = await client.subject.groupBy({ by: ['category'], _count: true });
  const count = Object.fromEntries(rows.map((row) => [row.category, row._count]));
  assert.equal(count.SCHOOL_EDUCATION, 10);
  assert.equal(count.FUTURE_SKILLS, 6);
});

test('a new subject needs a category and never changes it', async () => {
  refused(
    await call('subjects', { body: { code: 'NO-CATEGORY', name: 'Synthetic subject' } }),
    400,
    'INVALID_INPUT',
  );
  await assert.rejects(
    pool.query("UPDATE subjects SET category='FUTURE_SKILLS' WHERE code='MATHEMATICS'"),
    { constraint: 'ck_subject_category_final' },
  );
});

test('the director publishes a price per category and the lesson length follows it', async () => {
  const school = good(await publish('SCHOOL-8', 'SCHOOL_EDUCATION', 350));
  const future = good(await publish('FUTURE-8', 'FUTURE_SKILLS', 400));
  assert.deepEqual([school.unitPrice, school.lessonMinutes], ['350.0000', 60]);
  assert.deepEqual([future.unitPrice, future.lessonMinutes], ['400.0000', 90]);
  Object.assign(state, { school, future });
  refused(
    await publish('SCHOOL-8', 'FUTURE_SKILLS', 400, school.version),
    409,
    'SALE_CATEGORY_IS_FINAL',
  );
  const options = good(await call('manager/options', { method: 'GET' }));
  assert.equal(options.plans.find((p) => p.id === future.id).category, 'FUTURE_SKILLS');
});

test('a subject is sold only at the price of its own category, also past the API', async () => {
  state.maths = await enroll('MATHEMATICS');
  state.python = await enroll('PYTHON');
  const buy = (enrollment, sale) =>
    call('subscriptions', { body: { enrollmentId: enrollment.id, saleConditionId: sale.id } });
  refused(await buy(state.maths, state.future), 422, 'SALE_CATEGORY_MISMATCH');
  refused(await buy(state.python, state.school), 422, 'SALE_CATEGORY_MISMATCH');
  state.sold = good(await buy(state.maths, state.school));
  good(await buy(state.python, state.future));
  await assert.rejects(
    pool.query('UPDATE subscriptions SET sale_condition_id=$1 WHERE id=$2', [
      state.future.id,
      state.sold.id,
    ]),
  );
  await assert.rejects(
    pool.query(
      `INSERT INTO subscriptions (id,enrollment_id,sale_condition_id,lesson_count,full_price,initial_discount_amount,
        original_paid_unit_price,currency,valid_from,source_operation_id,updated_at)
       VALUES ($1,$2,$3,8,3200,0,400,'MDL',now(),$4,now())`,
      [randomUUID(), state.maths.id, state.future.id, randomUUID()],
    ),
    { constraint: 'ck_subscription_category' },
  );
});

test('a price change does not touch what is already sold', async () => {
  const next = good(await publish('SCHOOL-8', 'SCHOOL_EDUCATION', 360, 1));
  assert.equal(next.version, 2);
  const closed = await client.saleCondition.findUniqueOrThrow({ where: { id: state.school.id } });
  assert.equal(closed.valid_to.toISOString(), next.validFrom);
  assert.equal(closed.price.toFixed(4), '2800.0000');
  await assert.rejects(
    pool.query('UPDATE sale_conditions SET price=1, lesson_unit_price=0.125 WHERE id=$1', [
      closed.id,
    ]),
  );
  await assert.rejects(pool.query('DELETE FROM sale_conditions WHERE id=$1', [closed.id]));
  const sold = await client.subscription.findUniqueOrThrow({ where: { id: state.sold.id } });
  assert.equal(sold.full_price.toFixed(4), '2800.0000');
  assert.equal(sold.original_paid_unit_price.toFixed(4), '350.0000');
  refused(
    await call('subscriptions', {
      body: { enrollmentId: state.maths.id, saleConditionId: state.school.id },
    }),
    422,
    'SALE_CONDITION_INACTIVE',
  );
});

test('a school lesson lasts 60 minutes and a Future Skills lesson 90, one by one and in a series', async () => {
  const day = new Date(Math.ceil((Date.now() + 7 * 24 * HOUR) / (24 * HOUR)) * 24 * HOUR);
  const at = (hours) => new Date(+day + hours * HOUR).toISOString();
  good(
    await call('teacher-availability', {
      actor: 'teacher',
      body: { startsAt: at(0), endsAt: at(24 * 9), timezone: 'Europe/Chisinau' },
    }),
  );
  const assign = async (enrollment) =>
    good(
      await call('teaching-assignments', {
        body: {
          enrollmentId: enrollment.id,
          teacherId: QA.teachers[1],
          validFrom: new Date().toISOString(),
          basis: 'Synthetic catalogue assignment',
        },
      }),
    );
  const book = (assignment, from, to) =>
    call('lessons', {
      actor: 'director',
      body: {
        teachingAssignmentId: assignment.id,
        startsAt: at(from),
        endsAt: at(to),
        basis: 'Synthetic length check',
      },
    });
  const maths = await assign(state.maths);
  const python = await assign(state.python);
  assert.equal(
    refused(await book(maths, 8, 9.5), 422, 'LESSON_LENGTH_MISMATCH').details.expectedMinutes,
    60,
  );
  assert.equal(
    refused(await book(python, 10, 11), 422, 'LESSON_LENGTH_MISMATCH').details.expectedMinutes,
    90,
  );
  good(await book(maths, 8, 9));
  good(await book(python, 10, 11.5));

  const series = (assignment, durationMin) =>
    call('recurring-slots', {
      body: {
        teachingAssignmentId: assignment.id,
        rule: `FREQ=WEEKLY;BYDAY=${['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][day.getUTCDay()]};BYHOUR=18;BYMINUTE=0`,
        timezone: 'Europe/Chisinau',
        activeFrom: at(1),
        activeUntil: at(24 * 8),
        durationMin,
        basis: 'Synthetic weekly series',
      },
    });
  refused(await series(python, 60), 422, 'LESSON_LENGTH_MISMATCH');
  const slot = good(await series(python, 90));
  assert.ok(slot.occurrences.length > 0);
  refused(
    await call(`recurring-slots/${slot.id}`, {
      method: 'PATCH',
      body: { durationMin: 60, effectiveFrom: at(2), reason: 'Synthetic shorter series' },
    }),
    422,
    'LESSON_LENGTH_MISMATCH',
  );
});
