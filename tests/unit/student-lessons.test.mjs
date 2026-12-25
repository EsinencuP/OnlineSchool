import '../../apps/api/node_modules/reflect-metadata/Reflect.js';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import {
  LessonsQueryPipe,
  lessonPeriod,
  preferredDate,
} from '../../apps/api/dist/student/lessons/lesson-period.js';
import { StudentLessonsService } from '../../apps/api/dist/student/lessons/lessons.service.js';
import { DashboardService } from '../../apps/api/dist/student/dashboard/dashboard.service.js';
import { studentMeetLinkSql } from '../../apps/api/dist/student/lessons/meet-access.js';
import { StudentCrmTaskService } from '../../apps/api/dist/student/lessons/student-crm-task.service.js';
import { OutcomesService } from '../../apps/api/dist/modules/schedule/outcomes.service.js';
import { createHandlers } from '../../apps/worker/dist/handlers.js';
import { Prisma } from '../../packages/db/dist/index.js';
import { admission } from '../../apps/api/dist/modules/schedule/booking.service.js';
import {
  directorAdmissionWindowSql,
  lessonSubscriptionWindowSql,
} from '../../apps/api/dist/modules/finance/lesson-access.sql.js';
const pipe = new LessonsQueryPipe(),
  student = {
    userId: randomUUID(),
    studentProfileId: randomUUID(),
    hasActiveAccess: true,
    mustChangePassword: false,
    subjectIds: [],
    timeZone: 'Europe/Chisinau',
  };
const fixed = new Date('2026-10-27T12:00:00Z');
let client, service, row;
beforeEach(() => {
  row = {
    id: randomUUID(),
    scheduled_at: new Date(+fixed + 600000),
    scheduled_end_at: new Date(+fixed + 4200000),
    teacher_name: 'Teacher',
    subject_name: 'Math',
    student_status: 'SCHEDULED',
    google_meet_link: 'https://meet.google.com/abc-defg-hij',
    total: 1,
  };
  client = { $queryRaw: jest.fn(async () => [row]) };
  service = new StudentLessonsService({ client }, {}, {});
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('STU-12 detail SQL binds owner and selected ID without a calendar limit', async () => {
  await service.list(student, { period: 'month', page: 1, pageSize: 1 }, row.id);
  const sql = client.$queryRaw.mock.calls[0][0];
  expect(sql.sql).toContain('WHERE e.student_id=');
  expect(sql.sql).toContain('AND l.id=');
  expect(sql.values).toContain(student.studentProfileId);
  expect(sql.values).toContain(row.id);
  expect(sql.sql).not.toContain('AND l.scheduled_at>=');
});
test.each([600001, 600000, 0, -3600000, -3600001])(
  'TASK-028 dashboard, list and detail share exact projection at %sms',
  async (delta) => {
    jest.useFakeTimers({ now: fixed });
    row.scheduled_at = new Date(+fixed + delta);
    row.scheduled_end_at = new Date(+row.scheduled_at + 3600000);
    const dashboard = new DashboardService({ client });
    const query = pipe.transform({ period: 'today' });
    const [hero, list, detail] = await Promise.all([
      dashboard.currentLesson(student, fixed),
      service.list(student, query),
      service.list(student, query, row.id),
    ]);
    const [listed] = list.value.items;
    const [selected] = detail.value.items;
    expect(selected).toEqual(listed);
    if (delta === -3600001) expect(hero).toBeNull();
    else expect(listed).toMatchObject(hero);
  },
);
test('TASK-028 eligibility SQL binds enrollment, active assignment, freeze and unused director admission', async () => {
  const expression = studentMeetLinkSql(fixed);
  for (const rule of [
    "l.status='SCHEDULED'",
    "e.status='ACTIVE'",
    'e.valid_from<=l.scheduled_at',
    'a.enrollment_id=e.id',
    'a.teacher_id=t.id',
    'a.valid_from<=l.scheduled_at',
    'a.valid_to>',
    't.deactivated_at IS NULL',
    's.archived_at IS NULL',
    'sub.enrollment_id=e.id',
    'sub.frozen_until>',
    'rights_open(sub.id,?)',
    'entitlement_consumptions',
    'temporary_access_permissions',
    'p.revoked_at>',
    'p.valid_to>',
    '<p.max_lessons',
    'l.meet_link_overridden',
  ])
    expect(expression.sql).toContain(rule);
  expect(expression.values.every((value) => value === fixed)).toBe(true);
  expect(expression.sql).not.toMatch(/\b(UPDATE|INSERT|DELETE)\b/);
  await service.list(student, pipe.transform({ period: 'today' }));
  expect(client.$queryRaw.mock.calls[0][0].sql).toContain(expression.sql);
});

test('booking and Meet apply the same subscription window and superseding allocation check', async () => {
  const enrollment = randomUUID(),
    permission = randomUUID();
  const statements = [];
  const tx = {
    $queryRaw: async (parts, ...values) => {
      const query = Prisma.sql(parts, ...values);
      statements.push(query);
      return statements.length === 1 ? [{ ok: false }] : [{ id: permission }];
    },
  };
  await expect(
    admission(tx, { enrollmentId: enrollment, teacherId: randomUUID() }, fixed, permission),
  ).resolves.toEqual({
    paid: false,
    permissionId: permission,
  });
  const window = lessonSubscriptionWindowSql(fixed).sql;
  const directorDecision = directorAdmissionWindowSql(fixed).sql;
  const [paidQuery, limitedQuery] = statements;
  expect(window).toContain('subscription_freeze_history');
  expect(directorDecision).toContain('d.approved_at>p.approved_at');
  expect(directorDecision).toContain('coalesce(r.confirmed_by_director_at,r.verified_at)<=');
  expect(paidQuery.sql).toContain(window);
  expect(limitedQuery.sql).toContain(window);
  expect(limitedQuery.sql).toContain(directorDecision);
  expect(limitedQuery.sql).toContain('NOT rights_open(sub.id,');
  expect(limitedQuery.sql).toContain('<p.max_lessons');
  expect(limitedQuery.sql).toContain('t03_admission_slots_used(p.id,NULL,NULL)');
  expect(limitedQuery.values).toContain(enrollment);
  expect(limitedQuery.values).toContain(permission);
  const meet = studentMeetLinkSql(fixed).sql;
  expect(meet).toContain(window);
  expect(meet).toContain(directorDecision);
  expect(meet).toContain('t03_admission_slots_used(p.id,l.id,');
});

test('STU-12 next five lessons cross month boundaries but exclude ended and unscheduled rows', async () => {
  await service.list(student, { period: 'month', page: 1, pageSize: 5 }, undefined, true);
  const sql = client.$queryRaw.mock.calls[0][0];
  expect(sql.sql).toContain("l.status='SCHEDULED' AND l.scheduled_end_at>");
  expect(sql.sql).not.toContain('AND l.scheduled_at>=');
  expect(sql.values).toContain(student.studentProfileId);
  expect(sql.values.filter((v) => typeof v === 'number')).toEqual([5, 0]);
});
test('query defaults and calendar contract are explicit', () => {
  expect(pipe.transform({})).toEqual({ period: 'week', page: 1, pageSize: 20 });
  expect(pipe.transform({ month: '2025-09' })).toEqual({
    period: 'month',
    month: '2025-09',
    page: 1,
    pageSize: 62,
  });
  expect(pipe.transform({ period: 'archive', page: '2', pageSize: '100' })).toEqual({
    period: 'archive',
    page: 2,
    pageSize: 100,
  });
});
test.each([
  { page: '0' },
  { page: '1.5' },
  { page: ['1', '2'] },
  { pageSize: '101' },
  { pageSize: '-1' },
  { page: '9007199254740992' },
  { page: '9007199254740991', pageSize: '100' },
  { period: 'all' },
  { month: '2025-13' },
  { month: '0000-01' },
  { month: '2025-09-01' },
  { month: '2025-09', page: '1' },
  { month: '2025-09', period: 'archive' },
  { studentProfileId: 'foreign' },
])('invalid query is rejected before a DB read: %j', (input) => {
  expect(() => pipe.transform(input)).toThrow();
});
test('today uses the student day at a UTC date boundary', () => {
  const period = lessonPeriod(
    pipe.transform({ period: 'today' }),
    new Date('2026-10-27T23:30:00Z'),
    'Europe/Chisinau',
  );
  expect(period.from.toISOString()).toBe('2026-10-27T22:00:00.000Z');
  expect(period.until.toISOString()).toBe('2026-10-28T22:00:00.000Z');
});
test('ISO week starts Monday in the student zone', () => {
  const period = lessonPeriod(pipe.transform({ period: 'week' }), fixed, 'Europe/Chisinau');
  expect(period.from.toISOString()).toBe('2026-10-25T22:00:00.000Z');
  expect(period.until.toISOString()).toBe('2026-11-01T22:00:00.000Z');
});
test('calendar month handles DST and end-exclusive boundaries', () => {
  const period = lessonPeriod(pipe.transform({ month: '2026-03' }), fixed, 'Europe/Chisinau');
  expect(period.from.toISOString()).toBe('2026-02-28T22:00:00.000Z');
  expect(period.until.toISOString()).toBe('2026-03-31T21:00:00.000Z');
  const spring = lessonPeriod(
    pipe.transform({ period: 'today' }),
    new Date('2026-03-29T12:00Z'),
    'Europe/Chisinau',
  );
  expect((+spring.until - +spring.from) / 3600000).toBe(23);
});
test('TASK-029 autumn DST keeps the exclusive next local midnight and ISO week', () => {
  const time = new Date('2026-10-25T12:00:00Z');
  const day = lessonPeriod(pipe.transform({ period: 'today' }), time, 'Europe/Chisinau');
  expect(day.from.toISOString()).toBe('2026-10-24T21:00:00.000Z');
  expect(day.until.toISOString()).toBe('2026-10-25T22:00:00.000Z');
  expect(+day.until - +day.from).toBe(25 * 3600000);
  const week = lessonPeriod(pipe.transform({ period: 'week' }), time, 'Europe/Chisinau');
  expect(+week.until - +week.from).toBe(169 * 3600000);
  const spring = lessonPeriod(
    pipe.transform({ period: 'week' }),
    new Date('2026-03-29T12:00Z'),
    'Europe/Chisinau',
  );
  expect(+spring.until - +spring.from).toBe(167 * 3600000);
});
test('TASK-029 overflow fallback paginates the same month within owned subject scope', async () => {
  const subjectId = randomUUID();
  const query = pipe.transform({
    month: '2026-03',
    view: 'list',
    page: '4',
    pageSize: '20',
    subjectId,
  });
  row.total = 65;
  row.subject_id = subjectId;
  row.original_scheduled_at = new Date('2026-03-01T12:00Z');
  const result = await service.list(student, query);
  expect(result.ok).toBe(true);
  expect(result.value).toMatchObject({
    total: 65,
    page: 4,
    pageSize: 20,
    items: [{ subjectId, originalScheduledAt: '2026-03-01T12:00:00.000Z' }],
  });
  const sql = client.$queryRaw.mock.calls[0][0];
  expect(sql.sql).toContain('AND e.subject_id=');
  expect(sql.values).toEqual(expect.arrayContaining([student.studentProfileId, subjectId, 20, 60]));
  const times = sql.values
    .filter((value) => value instanceof Date)
    .map((value) => value.toISOString());
  expect(times).toContain('2026-02-28T22:00:00.000Z');
  expect(times).toContain('2026-03-31T21:00:00.000Z');
});
test.each([
  { view: 'list' },
  { month: '2026-03', view: 'other' },
  { month: '2026-03', view: 'calendar', page: '1' },
  { period: 'today', subjectId: 'not-an-id' },
])('TASK-029 rejects ambiguous view or subject input %j', (input) => {
  expect(() => pipe.transform(input)).toThrow();
});
test('TASK-029 request receipt returns only the owned committed task or UNKNOWN', async () => {
  const requestKey = randomUUID();
  const crmTaskId = randomUUID();
  client.$queryRaw.mockResolvedValueOnce([
    { crmTaskId, type: 'RESCHEDULE_REQUEST', payload: 'private' },
  ]);
  expect(await service.requestResult(student, row.id, requestKey)).toEqual({
    status: 'CREATED',
    crmTaskId,
    type: 'RESCHEDULE_REQUEST',
  });
  const [, ...parameters] = client.$queryRaw.mock.calls[0];
  expect(parameters).toEqual(
    expect.arrayContaining([
      student.studentProfileId,
      row.id,
      `student-reschedule:${student.userId}:${requestKey}`,
      `student-dispute:${student.userId}:${requestKey}`,
    ]),
  );
  client.$queryRaw.mockResolvedValueOnce([]);
  expect(await service.requestResult(student, row.id, requestKey)).toEqual({
    status: 'UNKNOWN',
    crmTaskId: null,
    type: null,
  });
  client.$queryRaw.mockRejectedValueOnce(new Error('secret DB address'));
  await expect(service.requestResult(student, row.id, requestKey)).rejects.toMatchObject({
    domain: { code: 'STUDENT_LESSON_REQUEST_UNAVAILABLE', status: 503 },
  });
});
test.each(['2026-02-30', '2026-13-01', '2026-10-27T12:00:00Z', '0000-01-01', '2026-10-26'])(
  'invalid/past preferred date is rejected: %s',
  (value) => {
    expect(() => preferredDate(value, '2026-10-27')).toThrow();
  },
);
test('preferred date allows today and real leap days', () => {
  expect(preferredDate('2028-02-29', '2026-10-27')).toBe('2028-02-29');
  expect(preferredDate('2026-10-27', '2026-10-27')).toBe('2026-10-27');
});
test.each([
  [600001, false],
  [600000, true],
  [1, true],
  [0, true],
  [-3599999, true],
  [-3600000, true],
  [-3600001, false],
])('Meet window at %s milliseconds: %s', async (delta, allowed) => {
  jest.useFakeTimers({ now: fixed });
  row.scheduled_at = new Date(+fixed + delta);
  row.scheduled_end_at = new Date(+row.scheduled_at + 3600000);
  const result = await service.list(student, pipe.transform({ period: 'today' }));
  expect(result.value.items[0].canJoin).toBe(allowed);
  expect(result.value.items[0].meetLink).toBe(allowed ? row.google_meet_link : null);
});
test.each(['COMPLETED', 'CANCELLED', 'NO_SHOW', 'STAR_PENDING', 'DISPUTED'])(
  'terminal/unresolved %s cannot open Meet or request a move',
  async (status) => {
    jest.useFakeTimers({ now: fixed });
    row.student_status = status;
    row.scheduled_at = new Date(+fixed + 2 * 86400000);
    const card = (await service.list(student, pipe.transform({}))).value.items[0];
    expect(card.canJoin).toBe(false);
    expect(card.meetLink).toBeNull();
    expect(card.canRequestReschedule).toBe(false);
  },
);
test.each([
  [86400000, true],
  [86399999, false],
  [86400001, true],
])('reschedule eligibility uses exact 24h at %s milliseconds', async (delta, allowed) => {
  jest.useFakeTimers({ now: fixed });
  row.scheduled_at = new Date(+fixed + delta);
  expect(
    (await service.list(student, pipe.transform({}))).value.items[0].canRequestReschedule,
  ).toBe(allowed);
});
test('missing/unsafe Meet links stay hidden within the time window', async () => {
  jest.useFakeTimers({ now: fixed });
  row.google_meet_link = 'https://evil.invalid';
  expect((await service.list(student, pipe.transform({}))).value.items[0]).toMatchObject({
    canJoin: false,
    meetLink: null,
  });
});
test('page beyond the end keeps the true total; calendar overflow is explicit', async () => {
  client.$queryRaw.mockResolvedValue([{ id: null, total: 42 }]);
  expect((await service.list(student, pipe.transform({ page: '100' }))).value).toEqual({
    items: [],
    total: 42,
    page: 100,
    pageSize: 20,
  });
  client.$queryRaw.mockResolvedValue([{ ...row, total: 63 }]);
  expect((await service.list(student, pipe.transform({ month: '2026-10' }))).error.code).toBe(
    'CALENDAR_MONTH_LIMIT_EXCEEDED',
  );
});
test('SQL binds ownership, end-exclusive periods and stable archive order', async () => {
  await service.list(student, pipe.transform({ period: 'archive', page: '2' }));
  let sql = client.$queryRaw.mock.calls[0][0];
  expect(sql.sql).toContain("student_status IN ('COMPLETED','CANCELLED','NO_SHOW')");
  expect(sql.sql).toContain('ORDER BY scheduled_at DESC,id DESC');
  expect(sql.values).toContain(student.studentProfileId);
  expect(sql.values.at(-1)).toBe(20);
  client.$queryRaw.mockClear();
  await service.list(student, pipe.transform({ period: 'today' }));
  sql = client.$queryRaw.mock.calls[0][0];
  expect(sql.sql).toContain('l.scheduled_at>=');
  expect(sql.sql).toContain('l.scheduled_at<');
});
test('DB failures become sanitized Result.Err', async () => {
  client.$queryRaw.mockRejectedValue(Error('private password dburl'));
  const result = await service.list(student, pipe.transform({}));
  expect(result.error.code).toBe('STUDENT_LESSONS_UNAVAILABLE');
  expect(JSON.stringify(result)).not.toContain('private');
});
test('CRM task is addressed to one lesson/student and active assigned manager', async () => {
  const id = randomUUID(),
    manager = randomUUID(),
    ctx = {
      actor: { accountId: student.userId },
      operationId: randomUUID(),
      tx: {
        assignedManager: { findFirst: jest.fn(async () => ({ manager_id: manager })) },
        crmTask: { create: jest.fn(async () => ({ id })) },
      },
    };
  const input = {
    lessonId: row.id,
    studentProfileId: student.studentProfileId,
    payload: { reason: 'Move please', preferredDate: '2026-11-01' },
  };
  expect(await new StudentCrmTaskService().create(ctx, input, fixed)).toEqual({
    crmTaskId: id,
    status: 'CREATED',
  });
  expect(ctx.tx.crmTask.create.mock.calls[0][0].data).toMatchObject({
    type: 'RESCHEDULE_REQUEST',
    student_id: student.studentProfileId,
    lesson_id: row.id,
    payload: input.payload,
    assigned_manager_id: manager,
  });
});
test('teacher cannot label a conducted lesson as student no-show', async () => {
  const access = {
    lesson: async () => ({ status: 'SCHEDULED', scheduled_end_at: new Date(+fixed - 1000) }),
    teacher: async () => randomUUID(),
  };
  // Reject the contradictory classification before any report/finance write.
  const tx = {
    $queryRaw: async (parts) =>
      parts.join('').includes('clock_timestamp') ? [{ now: fixed }] : [],
  };
  const outcomes = new OutcomesService(access, {}, {});
  await expect(
    outcomes.report({ tx }, row.id, {
      result: 'CONDUCTED',
      studentNoShow: true,
      note: 'Confirmed attendance',
      actualStartedAt: '2026-10-27T10:00:00Z',
      durationMin: 30,
    }),
  ).rejects.toMatchObject({ domain: { code: 'INVALID_NO_SHOW_RESULT' } });
});

test('explicit absence is stored as a report classification without changing the lesson or finances', async () => {
  const access = {
    lesson: async () => ({
      status: 'SCHEDULED',
      scheduled_end_at: new Date(+fixed - 1000),
      enrollment_id: randomUUID(),
      version: 1,
    }),
    teacher: async () => randomUUID(),
  };
  const tx = {
    $queryRaw: async (parts) =>
      parts.join('').includes('clock_timestamp') ? [{ now: fixed }] : [],
    lessonOutcomeReport: {
      findFirst: async () => null,
      create: jest.fn(async ({ data }) => ({ id: randomUUID(), ...data })),
    },
    studentSubjectEnrollment: {
      findUniqueOrThrow: async () => ({ student_id: student.studentProfileId }),
    },
  };
  const result = await new OutcomesService(access, {}, {}).report(
    { tx, operationId: randomUUID() },
    row.id,
    { result: 'NOT_CONDUCTED', studentNoShow: true, note: 'Student did not attend' },
  );
  expect(result.student_no_show).toBe(true);
  expect(tx.lessonOutcomeReport.create).toHaveBeenCalledTimes(1);
});
test('worker recognizes the committed reschedule event instead of dead-lettering an unknown topic', () => {
  expect(createHandlers().has('student.lesson.reschedule-requested.v1')).toBe(true);
  expect(createHandlers().has('student.password.change.v1')).toBe(true);
  expect(createHandlers().has('student.lesson.dispute-requested.v1')).toBe(true);
});
