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
const HOUR = 3600000,
  DAY = 24 * HOUR;
const actors = {},
  state = {};
let app, base, runtimePool;

before(async () => {
  assert.equal((await seedQA(client)).ok, true);
  await pool.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='groups_runtime') THEN CREATE ROLE groups_runtime LOGIN INHERIT; END IF; END $$",
  );
  await pool.query('GRANT online_school_runtime TO groups_runtime');
  const runtime = new URL(url);
  runtime.username = 'groups_runtime';
  runtime.password = '';
  process.env.DATABASE_URL = runtime.toString();
  runtimePool = new pg.Pool({ connectionString: runtime.toString() });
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
  state.subject = await client.subject.findUniqueOrThrow({ where: { code: 'PYTHON' } });
  state.teacher = QA.teachers[1];
  state.staff = QA.managers[0];
});
after(async () => {
  await app?.close();
  await client.$disconnect();
  await runtimePool?.end();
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

const now = Date.now();
/** Whole days from today at noon UTC: far enough for the free reschedule window. */
const day = (n, hours = 0) => new Date(Math.floor(now / DAY) * DAY + n * DAY + (12 + hours) * HOUR);
const operation = () => ({ source_operation_id: randomUUID() });
/** Prisma passes on the text of a database rule, not the constraint name. */
const violates = (promise, reason) =>
  assert.rejects(promise, (error) => {
    assert.match(JSON.stringify([error.message, error.meta, error.cause]), new RegExp(reason));
    return true;
  });
async function child(subjectId = state.subject.id) {
  const student = await client.student.create({ data: { full_name: 'Synthetic child' } });
  const enrollment = await client.studentSubjectEnrollment.create({
    data: {
      student_id: student.id,
      subject_id: subjectId,
      valid_from: day(-30),
      ...operation(),
    },
  });
  await client.assignedManager.create({
    data: { manager_id: state.staff, student_id: student.id, assigned_at: day(-30) },
  });
  const assignment = await client.teachingAssignment.create({
    data: {
      enrollment_id: enrollment.id,
      teacher_id: state.teacher,
      valid_from: day(-30),
      basis: 'Synthetic group assignment',
      assigned_by_id: state.staff,
      ...operation(),
    },
  });
  return { student, enrollment, assignment };
}
const course = (data = {}) =>
  client.course.create({ data: { subject_id: state.subject.id, ...operation(), ...data } });
const group = (courseId) =>
  client.courseGroup.create({
    data: { course_id: courseId, teacher_id: state.teacher, ...operation() },
  });
const join = (groupId, kid, joinedAt = day(-1)) =>
  client.groupMembership.create({
    data: {
      group_id: groupId,
      enrollment_id: kid.enrollment.id,
      joined_at: joinedAt,
      ...operation(),
    },
  });
const start = (groupId, at = day(0)) =>
  client.courseGroup.update({ where: { id: groupId }, data: { status: 'ACTIVE', started_at: at } });
const lessonData = (kid, from, to, sessionId) => ({
  enrollment_id: kid.enrollment.id,
  teaching_assignment_id: kid.assignment.id,
  scheduled_teacher_id: state.teacher,
  original_scheduled_at: from,
  scheduled_at: from,
  scheduled_end_at: to,
  group_session_id: sessionId,
  ...operation(),
});
const plan = (groupId, number, kids, from = day(number * 3)) =>
  client.$transaction(async (tx) => {
    const to = new Date(+from + 1.5 * HOUR);
    const session = await tx.groupSession.create({
      data: {
        group_id: groupId,
        number,
        teacher_id: state.teacher,
        scheduled_at: from,
        scheduled_end_at: to,
        ...operation(),
      },
    });
    const lessons = [];
    for (const kid of kids)
      lessons.push(
        await tx.lessonOccurrence.create({ data: lessonData(kid, from, to, session.id) }),
      );
    return { session, lessons };
  });

test('only Future Skills subjects have a group course and its terms are final', async () => {
  const maths = await client.subject.findUniqueOrThrow({ where: { code: 'MATHEMATICS' } });
  await violates(course({ subject_id: maths.id }), 'Only Future Skills subjects are taught');
  await violates(course({ min_start_size: 6 }), 'ck_course_terms');
  state.course = await course();
  assert.deepEqual(
    [
      state.course.lesson_count,
      state.course.lessons_per_month,
      state.course.lesson_duration_min,
      state.course.min_start_size,
      state.course.max_size,
      state.course.join_days,
    ],
    [24, 8, 90, 3, 5, 14],
  );
  await violates(
    client.course.update({ where: { id: state.course.id }, data: { max_size: 9 } }),
    'Course terms are final',
  );
});

test('a group starts with three children, takes five and closes joining after two weeks', async () => {
  state.group = await group(state.course.id);
  state.kids = [];
  for (let i = 0; i < 6; i++) state.kids.push(await child());
  const [a, b, c, d, e, f] = state.kids;
  await violates(plan(state.group.id, 1, []), 'Sessions are planned for a started group');
  state.members = [await join(state.group.id, a), await join(state.group.id, b)];
  await violates(start(state.group.id), 'Group is not full enough');
  state.members.push(await join(state.group.id, c));
  await start(state.group.id);
  await violates(join(state.group.id, d, day(14)), 'Joining is closed');
  const other = await group(state.course.id);
  await violates(join(other.id, a), 'enrollment_id|uq_current_group_membership');
  const maths = await client.subject.findUniqueOrThrow({ where: { code: 'MATHEMATICS' } });
  await violates(join(state.group.id, await child(maths.id)), 'Enrollment is for another subject');

  // Two children ask for the last place at the same moment.
  state.members.push(await join(state.group.id, d));
  const last = await Promise.allSettled([join(state.group.id, e), join(state.group.id, f)]);
  assert.deepEqual(last.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  await violates(Promise.reject(last.find((r) => r.status === 'rejected').reason), 'Group is full');
  state.fifth = last[0].status === 'fulfilled' ? e : f;
  state.members.push(last.find((r) => r.status === 'fulfilled').value);
  await violates(
    client.courseGroup.update({ where: { id: state.group.id }, data: { status: 'RECRUITING' } }),
    'ck_group_dates|Group status cannot go back',
  );
});

test('a group holds its 24 lessons at one time for one teacher', async () => {
  const kids = [...state.kids.slice(0, 4), state.fifth];
  state.planned = [];
  for (let number = 1; number <= 24; number++)
    state.planned.push(await plan(state.group.id, number, kids));
  await violates(plan(state.group.id, 25, kids), 'The course has fewer lessons');
  assert.equal(
    await client.lessonOccurrence.count({
      where: { group_session: { group_id: state.group.id }, status: 'SCHEDULED' },
    }),
    24 * 5,
  );
  const { session, lessons } = state.planned[0];
  await violates(
    client.groupSession.update({
      where: { id: session.id },
      data: { scheduled_end_at: new Date(+session.scheduled_at + HOUR) },
    }),
    'Session length differs',
  );
  await violates(
    client.lessonOccurrence.update({
      where: { id: lessons[0].id },
      data: { group_session_id: null },
    }),
    'never joins or leaves a group session',
  );
  // Past the API one child still cannot drift away from the others.
  await violates(
    client.lessonOccurrence.update({
      where: { id: lessons[0].id },
      data: { scheduled_at: day(100), scheduled_end_at: day(100, 1.5) },
    }),
    'Lesson differs from its group session',
  );
  // The teacher is busy for a one-to-one lesson and for another group.
  const outsider = await child();
  await violates(
    client.lessonOccurrence.create({
      data: lessonData(outsider, day(3, 1), day(3, 2.5), null),
    }),
    'no_overlapping_confirmed_lessons',
  );
  const busy = await group(state.course.id);
  const rivals = [outsider, await child(), await child()];
  for (const kid of rivals) await join(busy.id, kid);
  await start(busy.id);
  await violates(plan(busy.id, 1, rivals), 'no_overlapping_confirmed_lessons');
  state.outsider = outsider;
});

test('the whole session moves together, one child does not', async () => {
  const { session, lessons } = state.planned[1];
  const code = 'GROUP_LESSON_TIME_IS_SHARED';
  refused(
    await call(`manager/lessons/${lessons[0].id}/reschedule`, {
      body: { newStartsAt: day(110).toISOString(), reason: 'Synthetic child request' },
    }),
    409,
    code,
  );
  assert.equal(
    await client.scheduleChangeApproval.count({ where: { lesson_id: lessons[0].id } }),
    0,
  );
  refused(
    await call(`lessons/${lessons[0].id}/reschedule`, {
      actor: 'director',
      method: 'PATCH',
      body: {
        startsAt: day(110).toISOString(),
        endsAt: day(110, 1.5).toISOString(),
        reason: 'Synthetic child request',
      },
    }),
    409,
    code,
  );
  const time = { scheduled_at: day(110), scheduled_end_at: day(110, 1.5) };
  await client.$transaction([
    client.groupSession.update({ where: { id: session.id }, data: time }),
    client.lessonOccurrence.updateMany({ where: { group_session_id: session.id }, data: time }),
  ]);
});

test('a cancelled lesson of one child leaves the others in the schedule', async () => {
  const { session, lessons } = state.planned[2];
  good(
    await call(`manager/lessons/${lessons[0].id}/cancel`, {
      body: { reason: 'Synthetic illness', chargeable: false },
    }),
  );
  const rows = await client.lessonOccurrence.groupBy({
    by: ['status'],
    where: { group_session_id: session.id },
    _count: true,
  });
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.status, r._count])), {
    CANCELLED: 1,
    SCHEDULED: 4,
  });
});

test('a child leaves with the future lessons and the course goes on with one child', async () => {
  const leave = (index, at) =>
    client.$transaction(async (tx) => {
      const member = state.members[index];
      await tx.lessonOccurrence.updateMany({
        where: { enrollment_id: member.enrollment_id, scheduled_at: { gte: at } },
        data: { status: 'CANCELLED' },
      });
      await tx.groupMembership.update({
        where: { id: member.id },
        data: { left_at: at, leave_reason: 'Synthetic' },
      });
    });
  await violates(
    client.groupMembership.update({
      where: { id: state.members[1].id },
      data: { left_at: day(20), leave_reason: 'Synthetic' },
    }),
    'Planned lessons remain',
  );
  for (const index of [1, 2, 3, 4]) await leave(index, day(20));
  await violates(
    client.groupMembership.update({
      where: { id: state.members[1].id },
      data: { left_at: null, leave_reason: null },
    }),
    'Membership history is final',
  );
  const last = await client.lessonOccurrence.count({
    where: { group_session_id: state.planned[23].session.id, status: 'SCHEDULED' },
  });
  assert.equal(last, 1);
  assert.equal(
    (await client.courseGroup.findUniqueOrThrow({ where: { id: state.group.id } })).status,
    'ACTIVE',
  );
});

test('the API role adds group rows and never deletes them', async () => {
  const id = randomUUID();
  await runtimePool.query(
    'INSERT INTO courses (id, subject_id, source_operation_id) VALUES ($1, $2, $3)',
    [id, state.subject.id, randomUUID()],
  );
  for (const table of ['courses', 'course_groups', 'group_memberships', 'group_sessions'])
    await assert.rejects(runtimePool.query(`DELETE FROM ${table}`), { code: '42501' });
});
