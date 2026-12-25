import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from '../../../../tests/support/test-harness.mjs';
import { DAY, HOUR, iso, live, QA, qaId } from './live.mjs';

// Signing is local; the S3 round trip of confirm() is replaced by a stub.
Object.assign(process.env, {
  S3_BUCKET: 'school-test-bucket',
  S3_ENDPOINT: 'https://s3.test.invalid',
  S3_REGION: 'test-1',
  S3_ACCESS_KEY: 'test-access-key',
  S3_SECRET_KEY: 'test-secret-key',
});
const ago = (days) => iso(Date.now() - days * DAY);
const day = (value) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Chisinau' }).format(new Date(value));
const state = {};
const [teacher, otherTeacher] = QA.teachers;
let hours = 0;

const { good, refused, call, pool, client } = live(async (school) => {
  state.app = school.app;
  const { PrivateUploads } = await import('../../dist/modules/storage/private-uploads.service.js');
  school.app.get(PrivateUploads).confirm = async () => randomBytes(32).toString('hex');
  await school.open('manager2', qaId('seed-manager-002/auth'));
  await school.open('teacher2', qaId('seed-teacher-002/auth'));
});
async function document(kind, actor = 'manager') {
  const file = { kind, fileName: 'S.pdf', fileSizeBytes: 2048, mimeType: 'application/pdf' };
  const { id } = await good(actor, 'POST', 'contract-documents', file);
  await good(actor, 'POST', `contract-documents/${id}/confirm`);
  return id;
}
const revision = (kind) =>
  good('director', 'POST', 'director/contract-revisions', {
    kind,
    revision: '1.0',
    locale: 'ro',
    publishedAt: ago(60),
    textSha256: 'a'.repeat(64),
  });
/** A checked teacher with an account, a contract with the operator and a working history. */
async function executor(id, actor) {
  const base = `director/teachers/${id}`;
  const status = await good(actor, 'POST', 'teacher/onboarding/executor-status', {
    legalForm: 'Synthetic form',
    activity: 'Synthetic teaching',
  });
  await good('director', 'POST', `${base}/executor-statuses/${status.id}/decision`, {
    decision: 'VERIFIED',
    checkDueOn: day(Date.now() + 90 * DAY),
  });
  const requisites = await good(actor, 'POST', 'teacher/onboarding/requisites', {
    beneficiaryName: 'Synthetic Teacher',
    bankName: 'Synthetic Bank',
    accountNumber: 'MD24AG000225100013104168',
  });
  await good('director', 'POST', `${base}/requisites/${requisites.id}/decision`, {
    decision: 'VERIFIED',
  });
  await good('director', 'POST', 'contracts', {
    kind: 'TEACHER_OPERATOR',
    revisionId: state.teacherText,
    documentId: await document('CONTRACT', 'director'),
    teacherId: id,
    signedOn: day(ago(41)),
    validFrom: ago(40),
  });
}
async function family(name, teachers = [teacher]) {
  const student = await client.student.create({ data: { full_name: `Synthetic ${name}` } });
  await client.assignedManager.create({
    data: { student_id: student.id, manager_id: QA.managers[0], assigned_at: new Date(ago(50)) },
  });
  const adult = await client.representative.create({ data: { full_name: `Adult ${name}` } });
  await client.studentRepresentativeLink.create({
    data: {
      student_id: student.id,
      representative_id: adult.id,
      role: 'PARENT',
      basis: 'Synthetic basis',
      valid_from: new Date(ago(50)),
      verification_status: 'VERIFIED',
      verified_at: new Date(ago(50)),
      verified_by_staff_id: QA.managers[0],
    },
  });
  const subject = await client.subject.findUniqueOrThrow({ where: { code: 'MATHEMATICS' } });
  const enrollment = await client.studentSubjectEnrollment.create({
    data: {
      student_id: student.id,
      subject_id: subject.id,
      valid_from: new Date(ago(50)),
      source_operation_id: randomUUID(),
    },
  });
  const assignments = {};
  for (const id of teachers) {
    assignments[id] = (
      await client.teachingAssignment.create({
        data: {
          enrollment_id: enrollment.id,
          teacher_id: id,
          valid_from: new Date(ago(50)),
          basis: 'Synthetic assignment',
          assigned_by_id: QA.managers[0],
          source_operation_id: randomUUID(),
        },
      })
    ).id;
    await good('manager', 'POST', 'contracts', {
      kind: 'TEACHER_FAMILY',
      revisionId: state.familyText,
      documentId: await document('CONTRACT'),
      teacherId: id,
      studentId: student.id,
      representativeId: adult.id,
      signedOn: day(ago(31)),
      validFrom: ago(30),
    });
  }
  return { student: student.id, adult: adult.id, enrollment: enrollment.id, assignments };
}
const buy = (home, { plan = state.plan8, by = teacher } = {}) =>
  good('manager', 'POST', 'purchases', {
    enrollmentId: home.enrollment,
    planId: plan,
    teacherId: by,
  });
const receiptBody = async (home, amount, extra = {}) => ({
  payerId: home.adult,
  amount,
  paidOn: day(ago(1)),
  documentId: await document('RECEIPT'),
  ...extra,
});
const attach = async (purchase, home, amount, extra) =>
  good(
    'manager',
    'POST',
    `purchases/${purchase.id}/receipts`,
    await receiptBody(home, amount, extra),
  );
async function pay(purchase, home, amount, extra) {
  const receipt = await attach(purchase, home, amount, extra);
  return good('manager', 'POST', `family-receipts/${receipt.id}/verify`);
}
const read = (purchase) => good('manager', 'GET', `purchases/${purchase.id}`);
/** Checked facts are final, so the test moves the whole sale into the past below the triggers. */
async function age(purchase) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("SET LOCAL session_replication_role='replica'");
    const back = "-interval '20 days'";
    const id = [purchase.id];
    await db.query(`UPDATE subscriptions SET valid_from=valid_from${back} WHERE id=$1`, id);
    await db.query(
      `UPDATE payment_receipts SET verified_at=verified_at${back},registered_at=registered_at${back},received_at=received_at${back} WHERE id IN (SELECT payment_id FROM payment_distributions WHERE subscription_id=$1)`,
      id,
    );
    await db.query(
      `UPDATE payment_distributions SET approved_at=approved_at${back} WHERE subscription_id=$1`,
      id,
    );
    await db.query(
      `UPDATE entitlement_grants SET granted_at=granted_at${back} WHERE subscription_id=$1`,
      id,
    );
    await db.query('COMMIT');
  } finally {
    db.release();
  }
}
/** A lesson that ended some hours ago; every call takes an earlier free hour. */
async function lesson(home, by = teacher) {
  const start = Math.floor(Date.now() / HOUR) * HOUR - (++hours + 1) * HOUR;
  return client.lessonOccurrence.create({
    data: {
      enrollment_id: home.enrollment,
      teaching_assignment_id: home.assignments[by],
      scheduled_teacher_id: by,
      original_scheduled_at: new Date(start),
      scheduled_at: new Date(start),
      scheduled_end_at: new Date(start + HOUR),
      source_operation_id: randomUUID(),
    },
  });
}
const report = (row, result = 'CONDUCTED', extra = {}) =>
  good('teacher', 'POST', `lessons/${row.id}/outcome`, {
    result,
    note: 'Synthetic lesson note',
    ...(result === 'CONDUCTED'
      ? { actualStartedAt: row.scheduled_at.toISOString(), durationMin: 60 }
      : {}),
    ...extra,
  });
const confirming = (row, sent, extra = {}) => [
  'POST',
  `lessons/${row.id}/confirm-outcome`,
  { reportId: sent.id, basis: 'Synthetic check', ...extra },
];
async function hold(home, ...rest) {
  const row = await lesson(home);
  const sent = await report(row, ...rest);
  await good('manager', ...confirming(row, sent));
  return row;
}
const charges = async (row) =>
  (
    await pool.query(
      `SELECT c.id,c.reason,c.points,c.share::float,c.amount::float,
        coalesce((SELECT sum(delta) FROM commission_adjustments a WHERE a.charge_id=c.id),0)::float AS corrected
      FROM commission_charges c WHERE lesson_occurrence_id=$1`,
      [row.id],
    )
  ).rows;
const points = (when, eligibleMonths, activeStudents) =>
  good('director', 'POST', `director/teachers/${teacher}/points`, {
    month: day(when).slice(0, 7),
    eligibleMonths,
    activeStudents,
    reason: 'Synthetic correction',
  });

test('a sale needs a contract with the teacher and a checked teacher', async () => {
  await good('director', 'POST', 'director/operator-versions', {
    legalName: 'Synthetic Operator',
    legalForm: 'Synthetic form',
    validFrom: ago(60),
  });
  state.familyText = (await revision('TEACHER_FAMILY')).id;
  state.teacherText = (await revision('TEACHER_OPERATOR')).id;
  for (const lessons of [8, 9])
    state[`plan${lessons}`] = (
      await good('director', 'POST', 'director/sale-conditions/publish', {
        code: `SCHOOL-${lessons}`,
        expectedVersion: 0,
        category: 'SCHOOL_EDUCATION',
        lessonCount: lessons,
        durationDays: 31,
        priceBeforeDiscount: String(350 * lessons),
        discount: '0',
        basis: 'Synthetic tariff',
      })
    ).id;
  for (const id of [teacher, otherTeacher])
    if (!(await client.teacherEngagement.count({ where: { teacher_id: id } })))
      await client.teacherEngagement.create({
        data: {
          teacher_id: id,
          starts_at: new Date(ago(45)),
          basis: 'Synthetic start',
          recorded_by_id: QA.director,
          source_operation_id: randomUUID(),
        },
      });
  state.home = await family('first', [teacher, otherTeacher]);
  const body = { enrollmentId: state.home.enrollment, planId: state.plan8, teacherId: teacher };
  await refused(409, 'EXECUTOR_NOT_VERIFIED', 'manager', 'POST', 'purchases', body);
  await executor(teacher, 'teacher');
  await executor(otherTeacher, 'teacher2');
  await refused(403, 'FORBIDDEN', 'manager2', 'POST', 'purchases', body);
  await refused(403, undefined, 'teacher', 'POST', 'purchases', body);
  state.sale = await good('manager', 'POST', 'purchases', body);
  assert.deepEqual(
    [state.sale.state, state.sale.price, state.sale.due, state.sale.lessonPrice, state.sale.opened],
    ['AWAITING_PAYMENT', '2800.00', '2800.00', '350.00', 0],
  );
  assert.equal(state.sale.requisites.accountNumber, 'MD24AG000225100013104168');
  await refused(409, 'PURCHASE_ALREADY_OPEN', 'manager', 'POST', 'purchases', body);
  const spare = await family('spare');
  const unpaid = await buy(spare);
  assert.equal((await good('manager', 'POST', `purchases/${unpaid.id}/close`)).state, 'CLOSED');
  await buy(spare);
});

test('a clear receipt opens the lessons once, even for two managers at the same moment', async () => {
  const shop = await family('Plans');
  const { items } = await good('manager', 'GET', `purchases/plans?enrollmentId=${shop.enrollment}`);
  assert.ok(items.some((plan) => plan.id === state.plan8 && plan.lessons === 8));
  await refused(403, null, 'manager2', 'GET', `purchases/plans?enrollmentId=${shop.enrollment}`);
  const { home, sale } = state;
  const path = `purchases/${sale.id}/receipts`;
  await refused(
    422,
    'PAYER_NOT_VERIFIED',
    'manager',
    'POST',
    path,
    await receiptBody(home, '2800', { payerId: (await family('foreign')).adult }),
  );
  const receipt = await attach(sale, home, '2800', { bankOperationRef: 'OP-1' });
  assert.deepEqual([receipt.state, receipt.accountEnd], ['CHECKING', '4168']);
  assert.equal((await read(sale)).state, 'CHECKING');
  assert.equal((await read(sale)).opened, 0);
  await refused(
    409,
    'RECEIPT_DUPLICATE',
    'manager',
    'POST',
    path,
    await receiptBody(home, '2800', { bankOperationRef: 'OP-1' }),
  );
  const verify = `family-receipts/${receipt.id}/verify`;
  await refused(403, 'FORBIDDEN', 'manager2', 'POST', verify);
  const both = await Promise.all([
    call('manager', 'POST', verify),
    call('director', 'POST', verify),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], JSON.stringify(both));
  const now = await read(sale);
  assert.deepEqual(
    [now.state, now.paid, now.due, now.opened, now.remaining],
    ['PAID', '2800.00', '0.00', 8, 8],
  );
  assert.equal(+new Date(now.expiresAt) > Date.now() + 360 * DAY, true);
  // Money of the family never touches the books of the operator.
  assert.equal(
    (
      await pool.query(
        `SELECT count(*)::int AS total FROM ledger_documents WHERE payment_id=$1 OR distribution_id IN (SELECT id FROM payment_distributions WHERE payment_id=$1)`,
        [receipt.id],
      )
    ).rows[0].total,
    0,
  );
  const [root] = await client.managerSubscription.findMany({
    where: { enrollment_id: home.enrollment },
  });
  assert.equal(root.status, 'ACTIVE');
  await age(sale);
});

test('0, 5 and 10 points leave the operator 150, 125 and 100 MDL of a 350 MDL lesson', async () => {
  const { home, sale } = state;
  const seen = [];
  for (const [months, pupils] of [
    [0, 0],
    [10, 0],
    [12, 8],
  ]) {
    const row = await lesson(home);
    await points(row.scheduled_at, months, pupils);
    const sent = await report(row);
    await good('manager', ...confirming(row, sent));
    const [charge] = await charges(row);
    seen.push([charge.points, charge.share, charge.amount]);
    if (!state.held) state.held = row;
  }
  assert.deepEqual(seen, [
    [0, 200, 150],
    [5, 225, 125],
    [10, 250, 100],
  ]);
  // A later correction of the month's points moves only the difference; the first records stay.
  const [first] = await charges(state.held);
  assert.deepEqual([first.amount, first.corrected], [150, -50]);
  assert.equal((await read(sale)).remaining, 5);
  const month = await good(
    'director',
    'GET',
    `director/commission?teacherId=${teacher}&month=${day(state.held.scheduled_at).slice(0, 7)}`,
  );
  assert.equal(month.points.points, 10);
  const current = await good('teacher', 'GET', 'teacher/commission');
  assert.equal(current.lines.length, 3);
  assert.deepEqual([current.charged, current.total], ['375.00', '300.00']);
  assert.equal(
    (await good('teacher2', 'GET', 'teacher/commission')).lines.length,
    0,
    'another teacher sees nothing',
  );
  // Every posting has two equal sides.
  const odd = await pool.query(
    `SELECT entry_id FROM ledger_lines GROUP BY entry_id
     HAVING sum(CASE direction WHEN 'DEBIT' THEN amount ELSE -amount END)<>0`,
  );
  assert.equal(odd.rowCount, 0);
});

test('one lesson is written off once whatever is repeated', async () => {
  const { home, sale } = state;
  const row = await lesson(home);
  const sent = await report(row);
  const [method, path, body] = confirming(row, sent);
  const key = randomUUID();
  const twice = await Promise.all([
    call('manager', method, path, body, key),
    call('director', method, path, body),
  ]);
  assert.equal(twice.filter((r) => r.status < 300).length, 1, JSON.stringify(twice));
  assert.equal((await charges(row)).length, 1);
  assert.equal((await read(sale)).remaining, 4);
});

test('an absent pupil costs a lesson with a fixed share, a lesson the teacher broke does not', async () => {
  const { home, sale } = state;
  const missed = await hold(home, 'NOT_CONDUCTED', { studentNoShow: true });
  assert.deepEqual(
    (await charges(missed)).map((c) => [c.reason, c.share, c.amount]),
    [['NO_SHOW', 200, 150]],
  );
  assert.equal((await read(sale)).remaining, 3);

  const broken = await lesson(home);
  const sent = await report(broken, 'NOT_CONDUCTED');
  await refused(422, 'OUTCOME_CAUSE_REQUIRED', 'manager', ...confirming(broken, sent));
  await good('manager', ...confirming(broken, sent, { cause: 'TEACHER_FAULT' }));
  assert.deepEqual(
    (await charges(broken)).map((c) => [c.reason, c.amount]),
    [['TEACHER_FAULT', 100]],
  );
  assert.equal((await read(sale)).remaining, 3, 'the family keeps the lesson');
  // The same right is held later: the commission has already been charged.
  const later = await hold(home);
  assert.deepEqual(await charges(later), []);
  assert.equal((await read(sale)).remaining, 2);

  const neutral = await lesson(home);
  const other = await report(neutral, 'NOT_CONDUCTED');
  await good('manager', ...confirming(neutral, other, { cause: 'OTHER' }));
  assert.deepEqual(await charges(neutral), []);
  assert.equal((await read(sale)).remaining, 2);
});

test('money and lessons of two teachers never mix', async () => {
  const { home } = state;
  const theirs = await buy(home, { by: otherTeacher });
  const paid = await pay(theirs, home, '3000', { bankOperationRef: 'OP-1' });
  assert.equal(paid.unallocated, '200.00', 'the rest is owed by the teacher');
  await age(theirs);
  const left = (await read(theirs)).remaining;
  await hold(home);
  assert.equal((await read(theirs)).remaining, left);
  const mine = await buy(await family('second'));
  await refused(403, 'FORBIDDEN', 'manager2', 'POST', `family-receipts/${paid.id}/allocate`, {
    purchaseId: mine.id,
    amount: '200',
  });
  await refused(
    409,
    'RECEIPT_OTHER_TEACHER',
    'manager',
    'POST',
    `family-receipts/${paid.id}/allocate`,
    { purchaseId: mine.id, amount: '200' },
  );
});

test('the rest of a transfer pays for the next lessons of the same teacher', async () => {
  const home = await family('rest');
  const first = await buy(home, { plan: state.plan8 });
  const receipt = await pay(first, home, '5600');
  assert.deepEqual([(await read(first)).state, receipt.unallocated], ['PAID', '2800.00']);
  const next = await buy(home, { plan: state.plan8 });
  const allocate = `family-receipts/${receipt.id}/allocate`;
  await refused(409, 'RECEIPT_REMAINDER_TOO_SMALL', 'manager', 'POST', allocate, {
    purchaseId: next.id,
    amount: '2800.01',
  });
  const used = await good('manager', 'POST', allocate, { purchaseId: next.id, amount: '2800' });
  assert.equal(used.unallocated, '0.00');
  assert.deepEqual([(await read(next)).state, (await read(next)).opened], ['PAID', 8]);
});

test('half of the price opens half of the lessons only by a decision of the director', async () => {
  const home = await family('half');
  const sale = await buy(home, { plan: state.plan9 });
  await pay(sale, home, '1543.50');
  const half = `director/purchases/${sale.id}/half`;
  const body = { restDueOn: day(Date.now() + 10 * DAY), reason: 'Agreed with the family' };
  await refused(409, 'HALF_NOT_PAID', 'director', 'POST', half, body);
  await pay(sale, home, '31.50');
  assert.deepEqual([(await read(sale)).state, (await read(sale)).opened], ['PARTLY_PAID', 0]);
  await refused(403, undefined, 'manager', 'POST', half, body);
  const open = await good('director', 'POST', half, body);
  assert.deepEqual([open.state, open.opened, open.due], ['HALF_OPEN', 4, '1575.00']);
  await refused(409, 'HALF_ALREADY_APPROVED', 'director', 'POST', half, body);
  await pay(sale, home, '100');
  assert.equal((await read(sale)).opened, 4, 'a part of the rest opens nothing');
  const moved = await good('manager', 'POST', `purchases/${sale.id}/rest-date`, {
    restDueOn: day(Date.now() + 15 * DAY),
  });
  assert.equal(moved.half.restDueOn, day(Date.now() + 15 * DAY));
  const last = await pay(sale, home, '1600');
  assert.equal(last.unallocated, '125.00');
  const full = await read(sale);
  assert.deepEqual([full.state, full.opened, full.due], ['PAID', 9, '0.00']);
});

test('two identical transfers are two payments, a questioned one opens nothing', async () => {
  const home = await family('twins');
  const sale = await buy(home);
  const one = await attach(sale, home, '1400');
  const two = await attach(sale, home, '1400');
  assert.equal(two.similar, 1);
  await good('manager', 'POST', `family-receipts/${two.id}/question`, {
    kind: 'FAKE',
    note: 'The bank does not see it',
  });
  await refused(409, 'RECEIPT_HAS_QUESTION', 'manager', 'POST', `family-receipts/${two.id}/verify`);
  await good('manager', 'POST', `family-receipts/${one.id}/verify`);
  assert.deepEqual([(await read(sale)).paid, (await read(sale)).opened], ['1400.00', 0]);
  const answer = [`family-receipts/${two.id}/question/answer`, { note: 'Seen in the statement' }];
  await refused(403, 'DIRECTOR_DECISION_REQUIRED', 'manager', 'POST', answer[0], {
    ...answer[1],
    result: 'CLEARED',
  });
  await good('director', 'POST', answer[0], { ...answer[1], result: 'CLEARED' });
  await good('manager', 'POST', `family-receipts/${two.id}/verify`);
  assert.equal((await read(sale)).opened, 8);
  const rejected = await attach(await buy(await family('no')), await family('x'), '1').catch(
    (e) => e,
  );
  assert.match(String(rejected), /PAYER_NOT_VERIFIED/);
});

test('money that went back closes the unused lessons and keeps the used ones', async () => {
  const home = await family('back');
  const sale = await buy(home, { plan: state.plan9 });
  const first = await pay(sale, home, '1600');
  const second = await pay(sale, home, '1550');
  await age(sale);
  const used = await hold(home);
  const path = `director/family-receipts/${first.id}/revoke`;
  await refused(403, undefined, 'manager', 'POST', path, { reason: 'Transfer was recalled' });
  const gone = await good('director', 'POST', path, { reason: 'Transfer was recalled' });
  assert.deepEqual(
    [gone.state, gone.revocation.retiredLessons, gone.revocation.usedLessons],
    ['REVOKED', 8, 1],
  );
  await refused(409, 'RECEIPT_REVOKED', 'director', 'POST', path, { reason: 'Again please' });
  const card = await good('manager', 'GET', `manager/students/${home.student}`);
  assert.deepEqual(
    card.recentPayments.map((p) => [Number(p.amount), p.status]),
    [[1550, 'CONFIRMED']],
  );
  const now = await read(sale);
  assert.deepEqual([now.paid, now.due, now.remaining], ['1550.00', '1600.00', 0]);
  assert.equal((await charges(used)).length, 1, 'the commission of the held lesson stays');
  assert.equal(second.state, 'VERIFIED');
  assert.equal(
    await client.crmTask.count({ where: { idempotency_key: `receipt-revoked:${first.id}` } }),
    1,
  );
  // The family pays again: exactly the closed lessons come back.
  await pay(sale, home, '1600');
  const again = await read(sale);
  assert.deepEqual([again.state, again.remaining], ['PAID', 8]);
});

test('the calendar opens months ahead, counts points once and recalls the second half', async () => {
  const { FinanceCalendar } = await import('../../dist/modules/finance/finance-calendar.module.js');
  const { TransactionService } = await import('../../dist/core/transaction/transaction.service.js');
  const { TeacherRateService } = await import('../../dist/modules/finance/teacher-rate.service.js');
  const calendar = new FinanceCalendar(
    state.app.get(TransactionService, { strict: false }),
    state.app.get(TeacherRateService, { strict: false }),
  );
  const home = await family('calendar');
  const sale = await buy(home);
  await pay(sale, home, '1400');
  await good('director', 'POST', `director/purchases/${sale.id}/half`, {
    restDueOn: day(Date.now()),
    reason: 'Agreed with the family',
  });
  assert.ok((await calendar.processDue()).value > 0);
  assert.deepEqual(await calendar.processDue(), { ok: true, value: 0 });
  assert.equal(
    await client.crmTask.count({
      where: { student_id: home.student, type: 'PAYMENT_FOLLOW_UP' },
    }),
    1,
  );
  const { openSchoolMonth } = await import('../../dist/modules/finance/school-month.js');
  const open = (time) => client.$transaction((tx) => openSchoolMonth(tx, new Date(time)));
  // Half past one at night on the 1st of April in Chisinau is still March in UTC.
  const april = await Promise.all([1, 2].map(() => open('2027-03-31T22:30:00Z')));
  assert.deepEqual(
    april.filter(Boolean).map((p) => [p.starts_at.toISOString(), p.ends_at.toISOString()]),
    [['2027-03-31T21:00:00.000Z', '2027-04-30T21:00:00.000Z']],
  );
  assert.equal(
    (await open('2027-02-10T00:00:00Z')).ends_at.toISOString(),
    '2027-02-28T22:00:00.000Z',
  );
  assert.equal(await open('2027-02-28T21:59:59Z'), null);
});

const subjectAct = (home, action, body) => [
  'POST',
  `pupil-subjects/${home.enrollment}/${action}`,
  body,
];
/** A booked lesson of the coming days. */
const booked = (home, days) =>
  client.lessonOccurrence.create({
    data: {
      enrollment_id: home.enrollment,
      teaching_assignment_id: home.assignments[teacher],
      scheduled_teacher_id: teacher,
      original_scheduled_at: new Date(Date.now() + days * DAY),
      scheduled_at: new Date(Date.now() + days * DAY),
      scheduled_end_at: new Date(Date.now() + days * DAY + HOUR),
      source_operation_id: randomUUID(),
    },
  });

test('a pause cancels booked lessons only with consent and keeps the paid ones', async () => {
  const home = await family('pause');
  const sale = await buy(home);
  await pay(sale, home, '2800');
  const row = await booked(home, 200);
  const reason = 'The family travels';
  await refused(409, 'SUBJECT_HAS_LESSONS', 'manager', ...subjectAct(home, 'pause', { reason }));
  await refused(
    422,
    'RETURN_DATE_INVALID',
    'manager',
    ...subjectAct(home, 'pause', { reason, returnOn: day(Date.now()) }),
  );
  await refused(403, undefined, 'manager2', ...subjectAct(home, 'pause', { reason }));
  const returnOn = day(Date.now() + 14 * DAY);
  const body = { reason, returnOn, cancelLessons: true };
  // Two managers press the button at once: one pause, one line in the journal.
  const answers = await Promise.all(
    [1, 2].map(() => call('manager', ...subjectAct(home, 'pause', body))),
  );
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
  const paused = answers.find((a) => a.status === 200).body;
  assert.deepEqual(
    [paused.state, paused.remainingLessons, paused.bookedLessons, paused.teachers.length],
    ['PAUSED', 8, 0, 1],
  );
  assert.deepEqual(
    paused.history.map((e) => [e.kind, e.reason, e.returnOn, e.cancelledLessons]),
    [['PAUSED', reason, returnOn, 1]],
  );
  const { rows } = await pool.query(
    `SELECT l.status,(SELECT count(*)::int FROM entitlement_consumptions c WHERE c.lesson_occurrence_id=l.id) AS used
      FROM lesson_occurrences l WHERE id=$1`,
    [row.id],
  );
  assert.deepEqual(rows[0], { status: 'CANCELLED', used: 0 });
  await assert.rejects(booked(home, 201), /ck_lesson_subject_active|paused or finished/);
  const task = await client.crmTask.findFirstOrThrow({ where: { student_id: home.student } });
  assert.equal(day(task.due_at), returnOn);
  const back = await good('manager', ...subjectAct(home, 'return', { reason: 'Back from travel' }));
  assert.deepEqual([back.state, back.history.length, back.remainingLessons], ['ACTIVE', 2, 8]);
  await booked(home, 202);
});

test('a finished subject says what happens to paid lessons and returns with its history', async () => {
  const home = await family('finish');
  const waiting = await buy(home);
  const reason = 'The pupil chose another subject';
  await refused(
    409,
    'SUBJECT_HAS_OPEN_PURCHASE',
    'manager',
    ...subjectAct(home, 'finish', { reason }),
  );
  await pay(waiting, home, '2800');
  await age(waiting);
  await hold(home);
  await refused(
    409,
    'SUBJECT_HAS_PAID_LESSONS',
    'manager',
    ...subjectAct(home, 'finish', { reason }),
  );
  // The same address in capitals must not slip past the question about the paid lessons.
  await refused(
    409,
    'SUBJECT_HAS_PAID_LESSONS',
    'manager',
    ...subjectAct({ enrollment: home.enrollment.toUpperCase() }, 'finish', { reason }),
  );
  const later = await client.teachingAssignment.create({
    data: {
      enrollment_id: home.enrollment,
      teacher_id: otherTeacher,
      valid_from: new Date(Date.now() + 5 * DAY),
      basis: 'Synthetic later assignment',
      assigned_by_id: QA.managers[0],
      source_operation_id: randomUUID(),
    },
  });
  const ended = await good(
    'manager',
    ...subjectAct(home, 'finish', { reason, remainder: 'REFUND' }),
  );
  assert.deepEqual(
    [ended.state, ended.teachers, ended.remainingLessons, ended.history[0].remainder],
    ['ENDED', [], 7, 'REFUND'],
  );
  const { valid_from: from, valid_to: to } = await client.teachingAssignment.findUniqueOrThrow({
    where: { id: later.id },
  });
  assert.equal(to - from, 1, 'a future assignment never begins');
  assert.equal(
    await client.crmTask.count({
      where: { student_id: home.student, idempotency_key: { startsWith: 'subject-refund:' } },
    }),
    1,
  );
  await refused(
    409,
    'SUBJECT_ALREADY_FINISHED',
    'manager',
    ...subjectAct(home, 'finish', { reason }),
  );
  const { subject_id: subjectId } = await client.studentSubjectEnrollment.findUniqueOrThrow({
    where: { id: home.enrollment },
  });
  // A second record of the same subject would lose the lessons and the skills.
  const assign = ['manager', 'POST', `manager/students/${home.student}/teaching-assignments`];
  const body = { subjectId, teacherId: teacher, basis: 'Synthetic assignment' };
  await refused(409, 'SUBJECT_RETURN_REQUIRED', ...assign, body);
  const back = await good(
    'manager',
    ...subjectAct(home, 'return', { reason: 'The pupil is back' }),
  );
  assert.deepEqual([back.state, back.endedAt, back.remainingLessons], ['ACTIVE', null, 7]);
  assert.deepEqual(
    back.history.map((e) => e.kind),
    ['RETURNED', 'FINISHED'],
  );
  const again = await call(...assign, body);
  assert.equal(again.status, 201);
  const list = await good('manager', 'GET', `pupil-subjects?studentId=${home.student}`);
  assert.deepEqual(
    list.items.map((i) => [i.state, i.teachers.length]),
    [['ACTIVE', 1]],
  );
  await refused(403, undefined, 'manager2', 'GET', `pupil-subjects?studentId=${home.student}`);
  await assert.rejects(pool.query('DELETE FROM subject_events'), /immutable|permission/);
});

const text = (word) => ({
  ro: { intro: `${word} introducere pentru familie`, note: `${word} notă pentru familie` },
  ru: { intro: `${word} вступление для семьи`, note: `${word} примечание для семьи` },
});
const publish = (kind, expectedVersion, extra = {}) =>
  good('director', 'POST', 'director/document-templates', {
    kind,
    expectedVersion,
    ...text('Synthetic'),
    ...(kind === 'PAYMENT_DETAILS' ? { validDays: 5 } : {}),
    ...extra,
  });
const paper = (kind, purchase, extra = {}) => ({ kind, purchaseId: purchase.id, ...extra });

test('a paper names the teacher, keeps its number and text, and is numbered without gaps', async () => {
  const home = await family('Papers');
  const bought = await buy(home);
  const ask = (body) => good('manager', 'POST', 'documents', body);
  await refused(
    409,
    'DOCUMENT_TEMPLATE_REQUIRED',
    'manager',
    'POST',
    'documents',
    paper('PAYMENT_DETAILS', bought),
  );
  const draft = await good('director', 'GET', 'director/document-templates');
  assert.deepEqual([...new Set(draft.items.map((t) => t.version))], [0]);
  for (const kind of ['PAYMENT_DETAILS', 'PAYMENT_CONFIRMATION', 'LESSON_SUMMARY'])
    await publish(kind, 0);
  await refused(409, 'VERSION_CONFLICT', 'director', 'POST', 'director/document-templates', {
    kind: 'LESSON_SUMMARY',
    expectedVersion: 0,
    ...text('Late'),
  });
  await refused(403, null, 'manager', 'POST', 'director/document-templates', {
    kind: 'LESSON_SUMMARY',
    expectedVersion: 1,
    ...text('Manager'),
  });

  const first = await ask(paper('PAYMENT_DETAILS', bought));
  const stored = await client.issuedDocument.findUniqueOrThrow({ where: { id: first.id } });
  const [{ full_name: name }, operator] = [
    await client.teacherAccount.findUniqueOrThrow({ where: { id: teacher } }),
    await client.operatorVersion.findFirstOrThrow(),
  ];
  assert.equal(first.number.endsWith('-00001'), true);
  assert.equal(first.executor, name);
  assert.equal(stored.data.executor.name, name);
  assert.notEqual(stored.data.executor.name, operator.legal_name);
  assert.equal(stored.data.details.account, 'MD24AG000225100013104168');
  assert.equal(stored.data.due, bought.due);
  assert.equal(stored.data.details.purpose.includes('Papers'), false, 'no child in the bank text');

  // Two managers at once and a later repeat: one paper, one number.
  const same = await Promise.all([1, 2, 3].map(() => ask(paper('PAYMENT_DETAILS', bought))));
  assert.deepEqual([...new Set(same.map((d) => d.id))], [first.id]);
  // A refused command does not take a number.
  await refused(
    409,
    'RECEIPT_NOT_VERIFIED',
    'manager',
    'POST',
    'documents',
    paper('PAYMENT_CONFIRMATION', bought, {
      receiptId: (await attach(bought, home, bought.price)).id,
    }),
  );
  const sale = await read(bought);
  const receiptId = sale.receipts[0].id;
  const waiting = async () =>
    (await good('manager', 'GET', 'manager/dashboard')).pendingPayments.count;
  const before = await waiting();
  await good('manager', 'POST', `family-receipts/${receiptId}/verify`);
  await refused(
    409,
    'NOTHING_TO_PAY',
    'manager',
    'POST',
    'documents',
    paper('PAYMENT_DETAILS', bought),
  );
  const confirmed = await ask(paper('PAYMENT_CONFIRMATION', bought, { receiptId }));
  // The older lists of money received by the school do not know this receipt.
  assert.equal(await waiting(), before - 1);
  for (const list of ['payments', 'distributions'])
    assert.equal(
      (await good('manager', 'GET', `manager/students/${home.student}/${list}`)).total,
      0,
    );
  assert.equal(confirmed.number.startsWith('CP-'), true);
  assert.equal(confirmed.number.endsWith('-00001'), true);

  // A new text makes a new paper; the old one keeps its words and its number.
  const summary = await ask(paper('LESSON_SUMMARY', bought));
  await publish('LESSON_SUMMARY', 1, { ...text('Second'), retentionYears: 5 });
  const next = await ask(paper('LESSON_SUMMARY', bought));
  assert.deepEqual([summary.templateVersion, next.templateVersion], [1, 2]);
  assert.equal(next.number.endsWith('-00002'), true);
  assert.equal(summary.retainUntil, null);
  assert.equal(Number(next.retainUntil.slice(0, 4)) - Number(next.issuedAt.slice(0, 4)), 5);
  assert.deepEqual(await good('manager', 'GET', `documents/${summary.id}`), summary);
  for (const sql of [
    "UPDATE issued_documents SET data='{}' WHERE id=$1",
    'DELETE FROM issued_documents WHERE id=$1',
  ])
    await assert.rejects(pool.query(sql, [summary.id]));
  const numbers = await pool.query(
    'SELECT series,array_agg(number ORDER BY number) AS list FROM issued_documents GROUP BY series',
  );
  for (const { list } of numbers.rows)
    assert.deepEqual(
      list,
      list.map((_, i) => i + 1),
    );

  // Another manager neither sees nor makes papers of this family.
  await refused(403, null, 'manager2', 'GET', `documents/${first.id}`);
  await refused(403, null, 'manager2', 'POST', 'documents', paper('LESSON_SUMMARY', bought));
  const list = await good('manager', 'GET', `documents?studentId=${home.student}`);
  assert.equal(list.total, 4);
  await refused(409, 'DOCUMENT_NOT_READY', 'manager', 'GET', `documents/${first.id}/files/ro`);

  // The worker makes both languages from the stored facts, byte for byte the same every time.
  const { issuedDocumentHandler } = await import('../../../worker/dist/issued-documents.js');
  const files = new Map();
  const storage = {
    bucket: () => 'school-test-bucket',
    putPdf: async (_bucket, key, bytes, sha256) =>
      files.set(`${key}#${files.size}`, { bytes, sha256 }),
  };
  const event = { aggregate_id: next.id };
  const handle = issuedDocumentHandler(storage);
  await assert.rejects(
    client.$transaction(async (tx) => {
      assert.equal((await handle(tx, event, new Date())).ok, true);
      throw new Error('lost after the upload');
    }),
    /lost after the upload/,
  );
  for (let i = 0; i < 2; i++)
    await client.$transaction(async (tx) =>
      assert.equal((await handle(tx, event, new Date())).ok, true),
    );
  const sums = [...files.values()].map((f) => f.sha256);
  assert.equal(sums.length, 4);
  assert.deepEqual(sums.slice(0, 2), sums.slice(2));
  assert.deepEqual((await good('manager', 'GET', `documents/${next.id}`)).files, ['ro', 'ru']);
  const link = await good('manager', 'GET', `documents/${next.id}/files/ru`);
  assert.equal(link.url.includes(`issued-documents/${next.id}/ru.pdf`), true);
});

test('a pupil goes to the archive only when nothing is open and comes back with the history', async () => {
  const home = await family('Archive');
  const address = `pupils/${home.student}`;
  const reason = { reason: 'Synthetic family moved away' };
  const view = await good('manager', 'GET', `${address}/archive`);
  assert.deepEqual([view.archivedAt, view.blockers], [null, ['SUBJECTS']]);
  await refused(409, 'PUPIL_ARCHIVE_BLOCKED', 'manager', 'POST', `${address}/archive`, reason);
  await good('manager', ...subjectAct(home, 'finish', reason));
  await refused(403, null, 'manager2', 'POST', `${address}/archive`, reason);
  const [first, second] = await Promise.all([
    call('manager', 'POST', `${address}/archive`, reason),
    call('director', 'POST', `${address}/archive`, reason),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  const card = await good('manager', 'GET', `manager/students/${home.student}`);
  assert.equal(card.status, 'ARCHIVED');
  await refused(409, 'PUPIL_ARCHIVED', 'manager', ...subjectAct(home, 'return', reason));
  await assert.rejects(
    pool.query("UPDATE student_subject_enrollments SET status='ACTIVE',valid_to=NULL WHERE id=$1", [
      home.enrollment,
    ]),
    /archive/,
  );
  const back = await good('manager', 'POST', `${address}/restore`, reason);
  assert.deepEqual(
    back.history.map((e) => e.kind),
    ['RESTORED', 'ARCHIVED'],
  );
  await good('manager', ...subjectAct(home, 'return', reason));
});

test('the cabinet of a pupil opens after the first checked receipt', async () => {
  const home = await family('Cabinet');
  const account = [
    'manager',
    'POST',
    `manager/students/${home.student}/account`,
    { loginEmail: 'synthetic.cabinet@example.test' },
  ];
  await refused(409, 'FIRST_PAYMENT_NOT_CONFIRMED', ...account);
  const receipt = await attach(await buy(home), home, '2800');
  await refused(409, 'FIRST_PAYMENT_NOT_CONFIRMED', ...account);
  await good('manager', 'POST', `family-receipts/${receipt.id}/verify`);
  const issued = await good(...account);
  assert.ok(issued.temporaryPassword);
  assert.equal((await good('manager', 'GET', `manager/students/${home.student}`)).hasAccount, true);

  // A pupil with a cabinet gets a notice about a freeze; the notice must not break the freeze.
  const periods = await good('manager', 'GET', `manager/students/${home.student}/subscriptions`);
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const frozen = await good('manager', 'POST', `manager/subscriptions/${periods[0].id}/freeze`, {
    startsOn: day(1),
    endsOn: day(6),
    reason: 'ILLNESS',
  });
  assert.equal(frozen.id, periods[0].id);
});
