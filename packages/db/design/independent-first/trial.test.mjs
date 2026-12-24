// Applies the draft to copies of local databases and walks the new model's life cycles on it.
// TRIAL_ADMIN_URL   - localhost maintenance database
// TRIAL_EMPTY       - template: migrations and reference roles only
// TRIAL_WITH_DATA   - template: the same plus synthetic operations of the previous model
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { director, insert } from '../../test/integration/finance-fixtures.mjs';

const adminUrl = new URL(process.env.TRIAL_ADMIN_URL ?? 'missing:');
assert.ok(['127.0.0.1', 'localhost'].includes(adminUrl.hostname), 'Local database only');
const files = readdirSync(import.meta.dirname)
  .filter((file) => file.endsWith('.sql'))
  .sort();
const suffix = randomBytes(4).toString('hex');
const opened = [];
let admin, db, staff;

async function copy(label, template) {
  assert.match(template ?? '', /^online_school_test[a-z0-9_]*$/);
  const name = `online_school_test_draft_${label}_${suffix}`;
  await admin.query(`CREATE DATABASE ${name} TEMPLATE ${template}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  await client.query("SET TIME ZONE 'UTC'");
  opened.push([name, client]);
  return client;
}
async function applyDraft(client) {
  for (const file of files) {
    await client.query('BEGIN');
    await client.query(readFileSync(new URL(file, import.meta.url), 'utf8'));
    await client.query('COMMIT');
  }
}
/** Hash of every table, limited to the columns that existed before the draft. */
async function fingerprint(client, shape) {
  shape ??= (
    await client.query(`SELECT table_name, array_agg(quote_ident(column_name) ORDER BY ordinal_position) AS columns
      FROM information_schema.columns JOIN information_schema.tables USING (table_schema, table_name)
      WHERE table_schema='public' AND table_type='BASE TABLE' GROUP BY 1 ORDER BY 1`)
  ).rows.map((row) => ({ ...row, columns: [].concat(row.columns) }));
  const result = {};
  for (const { table_name, columns } of shape) {
    const list = Array.isArray(columns[0]) ? columns[0] : columns;
    const names = typeof list === 'string' ? list : list.join(',').replace(/^\{|\}$/g, '');
    const { rows } = await client.query(
      `SELECT count(*)::int AS n, md5(coalesce(string_agg(r, '|' ORDER BY r), '')) AS hash FROM (SELECT ROW(${names})::text AS r FROM ${table_name}) x`,
    );
    result[table_name] = rows[0];
  }
  return { shape, result };
}

before(async () => {
  admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
});
after(async () => {
  // Only the copies created above are dropped.
  for (const [name, client] of opened) {
    await client.end();
    await admin.query(`DROP DATABASE ${name}`);
  }
  await admin.end();
});

test('operations of the previous model are byte for byte the same after the draft', async () => {
  const old = await copy('old', process.env.TRIAL_WITH_DATA);
  const was = await fingerprint(old);
  for (const table of [
    'payment_receipts',
    'entitlement_consumptions',
    'teacher_accruals',
    'ledger_lines',
    'subscriptions',
  ])
    assert.ok(was.result[table].n > 0, `${table} must hold old operations`);
  await applyDraft(old);
  assert.deepEqual((await fingerprint(old, was.shape)).result, was.result);
});

test('the draft applies to an empty database and a failed step leaves no trace', async () => {
  db = await copy('new', process.env.TRIAL_EMPTY);
  const tables = async () =>
    (
      await db.query(
        "SELECT count(*)::int AS n FROM pg_class WHERE relnamespace='public'::regnamespace",
      )
    ).rows[0].n;
  const count = await tables();
  await db.query('BEGIN');
  await db.query(readFileSync(new URL('02_parties_contracts.sql', import.meta.url), 'utf8'));
  await assert.rejects(db.query('SELECT broken'));
  await db.query('ROLLBACK');
  assert.equal(await tables(), count);
  await applyDraft(db);
  staff = await director(db);
  for (const [starts_at, ends_at] of [
    ['2026-10-01Z', '2026-11-01Z'],
    ['2026-11-01Z', '2026-12-01Z'],
    ['2026-12-01Z', '2027-01-01Z'],
  ])
    if (
      !(
        await db.query('SELECT 1 FROM financial_periods WHERE starts_at<=$1 AND ends_at>$1', [
          starts_at,
        ])
      ).rowCount
    )
      await insert(db, 'financial_periods', { starts_at, ends_at });
});

// ---- builders ----
const at = '2026-10-01T12:00:00Z';
const day = (n, hour = 12, minute = 0) =>
  new Date(Date.UTC(2026, 9, 1 + n, hour, minute)).toISOString();
const period = async (when) =>
  (await db.query('SELECT id FROM financial_periods WHERE starts_at<=$1 AND ends_at>$1', [when]))
    .rows[0].id;
const refused = (action, constraint) =>
  assert.rejects(
    action,
    (error) => (assert.equal(error.constraint, constraint, error.message), true),
  );
let seq = 0;
async function doc(kind) {
  const file = await insert(db, 's3_objects', {
    bucket: 'trial',
    key: `trial/${++seq}`,
    sha256: 'a'.repeat(64),
    content_type: 'application/pdf',
    size: 10,
    status: 'VERIFIED',
    uploaded_at: at,
    verified_at: at,
    uploaded_by: staff.account_id,
  });
  return insert(
    db,
    'private_documents',
    {
      id: file.id,
      kind,
      staging_key: `documents/incoming/${file.id}`,
      expires_at: at,
      confirmed_at: at,
    },
    false,
  );
}
const revision = async (kind) =>
  (await db.query('SELECT * FROM contract_revisions WHERE kind=$1', [kind])).rows[0] ??
  insert(db, 'contract_revisions', {
    kind,
    revision: '1.0',
    locale: 'ro',
    published_at: at,
    published_by_id: staff.id,
  });
const operator = async () =>
  (await db.query('SELECT * FROM operator_versions')).rows[0] ??
  insert(db, 'operator_versions', {
    legal_name: 'Synthetic operator',
    legal_form: 'II',
    valid_from: at,
    published_by_id: staff.id,
  });
const contract = async (kind, parties) =>
  insert(db, 'contracts', {
    kind,
    revision_id: (await revision(kind)).id,
    document_id: (await doc('CONTRACT')).id,
    signed_on: '2026-10-01',
    valid_from: at,
    checked_by_id: staff.id,
    ...parties,
  });

async function teacher({ verified = true } = {}) {
  const account = await insert(
    db,
    'auth_accounts',
    { kind: 'TEACHER', login_id: randomUUID() },
    false,
  );
  const person = await insert(
    db,
    'teacher_accounts',
    { account_id: account.id, full_name: 'Synthetic teacher' },
    false,
  );
  const requisites = await insert(db, 'teacher_requisites', {
    teacher_id: person.id,
    beneficiary_name: 'Synthetic',
    account_number: 'MD24AG000225100013104168',
    bank_name: 'Test bank',
    teacher_confirmed_at: at,
    submitted_by_id: account.id,
  });
  if (verified)
    await db.query(
      "UPDATE teacher_requisites SET decision='VERIFIED', decided_by_id=$1, decided_at=$2, valid_from=$2 WHERE id=$3",
      [staff.id, at, requisites.id],
    );
  const terms = await contract('TEACHER_OPERATOR', {
    teacher_id: person.id,
    operator_version_id: (await operator()).id,
  });
  return { ...person, requisites, terms };
}
const subject = (category) =>
  insert(db, 'subjects', { code: randomUUID(), name: 'Synthetic subject', category }, false);
async function family(about) {
  const student = await insert(db, 'students', { full_name: 'Synthetic child' }, false);
  const adult = await insert(db, 'representatives', { full_name: 'Synthetic adult' }, false);
  await insert(
    db,
    'student_representative_links',
    {
      student_id: student.id,
      representative_id: adult.id,
      role: 'PARENT',
      basis: 'Synthetic basis',
      valid_from: at,
      verification_status: 'VERIFIED',
      verified_at: at,
      verified_by_staff_id: staff.id,
    },
    false,
  );
  const enrollment = await insert(db, 'student_subject_enrollments', {
    student_id: student.id,
    subject_id: about.id,
    valid_from: at,
  });
  return { student, adult, enrollment };
}
async function discount(home, percent_bps, extra = {}) {
  return insert(db, 'discount_approvals', {
    student_id: home.student.id,
    percent_bps,
    basis: 'ACQUISITION',
    status: 'APPROVED',
    max_lessons: 8,
    rules_version: '1',
    requested_by_id: staff.id,
    decided_by_id: staff.id,
    decided_at: at,
    ...extra,
  });
}
async function sell(
  home,
  executor,
  { count = 8, list = 350, unit = list, approval, contractId } = {},
) {
  const deal =
    contractId ??
    // One open contract covers every sale between the same sides.
    (
      await db.query(
        'SELECT id FROM contracts WHERE teacher_id=$1 AND student_id=$2 AND representative_id=$3 AND ended_at IS NULL',
        [executor.id, home.student.id, home.adult.id],
      )
    ).rows[0]?.id ??
    (
      await contract('TEACHER_FAMILY', {
        teacher_id: executor.id,
        representative_id: home.adult.id,
        student_id: home.student.id,
      })
    ).id;
  const [{ category }] = (
    await db.query(
      'SELECT s.category FROM subjects s JOIN student_subject_enrollments e ON e.subject_id=s.id WHERE e.id=$1',
      [home.enrollment.id],
    )
  ).rows;
  const condition = await insert(db, 'sale_conditions', {
    code: randomUUID(),
    version: 1,
    category,
    lesson_duration_min: category === 'FUTURE_SKILLS' ? 90 : 60,
    lesson_count: count,
    list_price: list * count,
    discount_amount: (list - unit) * count,
    price: unit * count,
    lesson_unit_price: unit,
    currency: 'MDL',
    valid_from: at,
  });
  return insert(db, 'subscriptions', {
    enrollment_id: home.enrollment.id,
    sale_condition_id: condition.id,
    lesson_count: count,
    full_price: unit * count,
    initial_discount_amount: (list - unit) * count,
    original_paid_unit_price: unit,
    currency: 'MDL',
    valid_from: at,
    executor_teacher_id: executor.id,
    contract_id: deal,
    list_unit_price: list,
    discount_approval_id: approval?.id,
  });
}
async function receipt(home, executor, amount, extra = {}) {
  return insert(db, 'payment_receipts', {
    amount,
    currency: 'MDL',
    student_id: home.student.id,
    registered_by_manager_id: staff.id,
    registered_at: at,
    received_at: at,
    method: 'BANK_TRANSFER',
    purpose: 'FIRST_PAYMENT',
    executor_teacher_id: executor.id,
    requisites_id: executor.requisites.id,
    payer_id: home.adult.id,
    receipt_document_id: (await doc('RECEIPT')).id,
    bank_operation_ref: `OP-${++seq}`,
    verified_by_id: staff.id,
    verified_at: at,
    verification_operation_id: randomUUID(),
    ...extra,
  });
}
const allocate = (money, sub, amount = money.amount) =>
  insert(db, 'payment_distributions', {
    payment_id: money.id,
    subscription_id: sub.id,
    amount,
    currency: 'MDL',
    approved_by_staff_id: staff.id,
    approved_at: at,
    approval_operation_id: randomUUID(),
  });
const grant = (sub, share, quantity) =>
  insert(db, 'entitlement_grants', {
    subscription_id: sub.id,
    payment_distribution_id: share.id,
    quantity,
    basis: 'CONFIRMED_PAYMENT',
    authorized_by_id: staff.id,
    granted_at: at,
  });
async function buy(home, executor, options = {}) {
  const sub = await sell(home, executor, options);
  const money = await receipt(home, executor, sub.full_price);
  const issued = await grant(sub, await allocate(money, sub), sub.lesson_count);
  const rights = (
    await db.query('SELECT * FROM paid_rights WHERE subscription_id=$1 ORDER BY number', [sub.id])
  ).rows;
  return { sub, money, issued, rights };
}
async function managerStaff() {
  const account = await insert(
    db,
    'auth_accounts',
    { kind: 'STAFF', login_id: randomUUID() },
    false,
  );
  const person = await insert(
    db,
    'staff_accounts',
    { account_id: account.id, full_name: 'Synthetic manager' },
    false,
  );
  const role = (await db.query("SELECT id FROM roles WHERE code='MANAGER'")).rows[0];
  await insert(
    db,
    'role_assignments',
    { account_id: account.id, role_id: role.id, valid_from: '2000-01-01Z' },
    false,
  );
  return person;
}
const assignments = new Map();
async function lesson(
  home,
  executor,
  when,
  { points = 0, status = 'CONDUCTED', session, minutes = 60 } = {},
) {
  const key = home.enrollment.id + executor.id;
  if (!assignments.has(key))
    assignments.set(
      key,
      await insert(db, 'teaching_assignments', {
        enrollment_id: home.enrollment.id,
        teacher_id: executor.id,
        valid_from: at,
        basis: 'Synthetic',
        assigned_by_id: staff.id,
      }),
    );
  const end = new Date(Date.parse(when) + minutes * 60000).toISOString();
  const held = status === 'CONDUCTED';
  const rate = { rate: 200 + 5 * points, points };
  const row = await insert(db, 'lesson_occurrences', {
    enrollment_id: home.enrollment.id,
    teaching_assignment_id: assignments.get(key).id,
    scheduled_teacher_id: executor.id,
    original_scheduled_at: when,
    scheduled_at: when,
    scheduled_end_at: end,
    status,
    group_session_id: session?.id,
    ...(held
      ? {
          actual_start_at: when,
          actual_teacher_at_start_id: executor.id,
          rate_at_start_snapshot: rate.rate,
          points_at_start_snapshot: points,
          rate_basis_at_start: 'POINTS_LINEAR',
          rate_currency_at_start: 'MDL',
        }
      : {}),
  });
  if (held)
    await insert(db, 'lesson_actual_outcomes', {
      lesson_occurrence_id: row.id,
      actual_teacher_id: executor.id,
      actual_started_at: when,
      duration_min: minutes,
      confirmed_at: end,
      confirmed_by_id: staff.id,
      rate_snapshot: rate.rate,
      points_snapshot: points,
      rate_basis: 'POINTS_LINEAR',
      basis: 'Synthetic',
      currency: 'MDL',
    });
  return { ...row, points, end };
}
const consume = (bought, right, on, basis = 'CONFIRMED_LESSON') =>
  insert(db, 'entitlement_consumptions', {
    grant_id: right.grant_id,
    subscription_id: bought.sub.id,
    paid_right_id: right.id,
    lesson_occurrence_id: on.id,
    quantity: 1,
    basis,
    reason: 'Synthetic',
    authorized_by_id: staff.id,
    consumed_at: on.end,
  });
async function charge(executor, right, on, reason = 'LESSON', used) {
  const fixed = ['LATE_CANCELLATION', 'NO_SHOW'].includes(reason);
  const share = fixed ? 200 : 200 + 5 * on.points;
  return insert(db, 'commission_charges', {
    teacher_id: executor.id,
    paid_right_id: right.id,
    lesson_occurrence_id: on.id,
    consumption_id: used?.id,
    reason,
    price: right.paid_price,
    points: on.points,
    share_basis: fixed ? 'FIXED_LATE_CANCELLATION' : 'POINTS_LINEAR',
    share,
    amount: Number(right.paid_price) - share,
    terms_contract_id: executor.terms.id,
    financial_period_id: await period(on.end),
    charged_at: on.end,
  });
}
async function use(executor, bought, right, on, reason = 'LESSON') {
  const used = await consume(bought, right, on, reason === 'LESSON' ? 'CONFIRMED_LESSON' : reason);
  return { used, commission: await charge(executor, right, on, reason, used) };
}
const settle = () =>
  db.query('SET CONSTRAINTS ALL IMMEDIATE').then(() => db.query('SET CONSTRAINTS ALL DEFERRED'));

// ---- life cycles (numbers follow docs/release/TESTING_AND_QA_PLAN.md) ----
test('1, 2: a verified receipt to the contracted teacher opens rights once', async () => {
  const [mine, other, unchecked] = [
    await teacher(),
    await teacher(),
    await teacher({ verified: false }),
  ];
  const home = await family(await subject('SCHOOL_EDUCATION'));
  const sub = await sell(home, mine);
  await refused(
    receipt(home, mine, 2800, { requisites_id: other.requisites.id }),
    'ck_receipt_requisites',
  );
  await refused(receipt(home, unchecked, 2800), 'ck_receipt_requisites');
  await refused(sell(home, other, { contractId: sub.contract_id }), 'ck_subscription_contract');
  const money = await receipt(home, mine, 2800, { bank_operation_ref: 'BANK-1' });
  await refused(
    receipt(home, mine, 2800, { bank_operation_ref: 'BANK-1' }),
    'uq_receipt_bank_operation',
  );
  await receipt(home, mine, 2800, { bank_operation_ref: 'BANK-2' }); // a real second transfer of the same sum
  await receipt(home, other, 2800, { bank_operation_ref: 'BANK-1' }); // another teacher's bank
  await refused(allocate(await receipt(home, other, 2800), sub), 'ck_distribution_executor');
  const share = await allocate(money, sub);
  await grant(sub, share, 8);
  await refused(grant(sub, share, 1), 'ck_grant_total');
  const { rows } = await db.query(
    'SELECT number, paid_price::float AS price, expires_at FROM paid_rights WHERE subscription_id=$1 ORDER BY 1',
    [sub.id],
  );
  assert.deepEqual(
    rows.map((r) => [r.number, r.price]),
    Array.from({ length: 8 }, (_, i) => [i + 1, 350]),
  );
  assert.equal(rows[0].expires_at.toISOString().slice(0, 10), '2027-10-01');
});

test('3: eight lessons use eight rights; half a payment opens half by the director decision', async () => {
  const t = await teacher();
  const home = await family(await subject('SCHOOL_EDUCATION'));
  const bought = await buy(home, t);
  for (const [i, right] of bought.rights.entries())
    await use(t, bought, right, await lesson(home, t, day(i)));
  const ninth = await lesson(home, t, day(9));
  await refused(consume(bought, bought.rights[0], ninth), 'ck_entitlement_nonnegative');

  const late = await family(await subject('SCHOOL_EDUCATION'));
  const sub = await sell(late, t);
  const half = await allocate(await receipt(late, t, 1400), sub);
  await refused(grant(sub, half, 4), 'ck_grant_paid_basis');
  await db.query('INSERT INTO half_payment_approvals VALUES ($1,$2,$3,$4,$5,$6)', [
    sub.id,
    '2026-10-20',
    'Synthetic',
    staff.id,
    at,
    randomUUID(),
  ]);
  await refused(grant(sub, half, 5), 'ck_grant_total');
  await grant(sub, half, 4);
  await grant(sub, await allocate(await receipt(late, t, 1400), sub), 4);
  assert.equal(
    (await db.query('SELECT max(number) AS n FROM paid_rights WHERE subscription_id=$1', [sub.id]))
      .rows[0].n,
    8,
  );
});

async function makeGroup(t, about) {
  const course = await insert(db, 'courses', { subject_id: about.id });
  return insert(db, 'course_groups', { course_id: course.id, teacher_id: t.id });
}
const join = (group, home, joined_at = at) =>
  insert(db, 'group_memberships', {
    group_id: group.id,
    enrollment_id: home.enrollment.id,
    joined_at,
  });
const start = (group) =>
  db.query("UPDATE course_groups SET status='ACTIVE', started_at=$2 WHERE id=$1", [group.id, at]);

test('4: recruiting, start, late joining, size limit, shared time and family consent', async () => {
  const t = await teacher();
  const about = await subject('FUTURE_SKILLS');
  const group = await makeGroup(t, about);
  const homes = [];
  for (let i = 0; i < 6; i++) homes.push(await family(about));
  const members = [await join(group, homes[0]), await join(group, homes[1])];
  await refused(start(group), 'ck_group_start_size');
  members.push(await join(group, homes[2]));
  await start(group);
  await refused(join(group, homes[3], day(14)), 'ck_group_join_window');
  members.push(await join(group, homes[3], day(13)), await join(group, homes[4], day(1)));
  await refused(join(group, homes[5], day(2)), 'ck_group_size');

  const session = await insert(db, 'group_sessions', {
    group_id: group.id,
    number: 1,
    scheduled_at: day(20),
    scheduled_end_at: day(20, 13, 30),
  });
  const lessons = [];
  await db.query('BEGIN');
  for (const home of homes.slice(0, 5))
    lessons.push(await lesson(home, t, day(20), { status: 'SCHEDULED', session, minutes: 90 }));
  await db.query('COMMIT');
  // the teacher and the child are busy for everyone else
  await refused(
    lesson(homes[5], t, day(20, 13), { status: 'SCHEDULED' }),
    'no_overlapping_confirmed_lessons',
  );
  const elsewhere = {
    ...homes[0],
    enrollment: await insert(db, 'student_subject_enrollments', {
      student_id: homes[0].student.id,
      subject_id: (await subject('SCHOOL_EDUCATION')).id,
      valid_from: at,
    }),
  };
  await refused(
    lesson(elsewhere, await teacher(), day(20, 13), { status: 'SCHEDULED' }),
    'no_overlapping_student_lessons',
  );
  // one child cannot drift from the group
  await refused(
    db.query('UPDATE lesson_occurrences SET scheduled_at=$2, scheduled_end_at=$3 WHERE id=$1', [
      lessons[0].id,
      day(21),
      day(21, 13, 30),
    ]),
    'ck_group_session_lessons',
  );

  const move = await insert(db, 'group_reschedules', {
    session_id: session.id,
    new_scheduled_at: day(22),
    reason: 'Synthetic',
    proposed_at: day(15),
  });
  const apply = () =>
    db.query("UPDATE group_reschedules SET status='APPLIED' WHERE id=$1", [move.id]);
  for (const [i, member] of members.entries()) {
    await refused(apply(), 'ck_group_reschedule_consent');
    const home = homes[i];
    const action = await insert(db, 'representative_actions', {
      student_id: home.student.id,
      representative_id: home.adult.id,
      kind: 'GROUP_TIME_CONSENT',
      received_at: day(15),
      recorded_at: day(15, 13),
      channel: 'PHONE',
      recorded_by_id: staff.id,
    });
    await db.query('INSERT INTO group_reschedule_answers VALUES ($1,$2,true,$3)', [
      move.id,
      member.id,
      action.id,
    ]);
  }
  await db.query('BEGIN');
  await apply();
  await db.query('UPDATE group_sessions SET scheduled_at=$2, scheduled_end_at=$3 WHERE id=$1', [
    session.id,
    day(22),
    day(22, 13, 30),
  ]);
  await db.query(
    'UPDATE lesson_occurrences SET scheduled_at=$2, scheduled_end_at=$3 WHERE group_session_id=$1',
    [session.id, day(22), day(22, 13, 30)],
  );
  await db.query('COMMIT');

  // the course goes on with one child
  for (const member of members.slice(1))
    await db.query(
      "UPDATE group_memberships SET left_at=$2, leave_reason='Synthetic' WHERE id=$1",
      [member.id, day(23)],
    );
  const next = await insert(db, 'group_sessions', {
    group_id: group.id,
    number: 2,
    scheduled_at: day(24),
    scheduled_end_at: day(24, 13, 30),
  });
  await lesson(homes[0], t, day(24), { status: 'SCHEDULED', session: next, minutes: 90 });
  await refused(
    lesson(homes[1], t, day(24), { status: 'SCHEDULED', session: next, minutes: 90 }),
    'ck_group_session_lessons',
  );
});

test('5: commission by points, late cancellation, no-show, teacher fault, five different children', async () => {
  const t = await teacher();
  const home = await family(await subject('SCHOOL_EDUCATION'));
  const bought = await buy(home, t);
  const sums = [];
  for (const [i, points] of [0, 5, 10].entries())
    sums.push(
      (await use(t, bought, bought.rights[i], await lesson(home, t, day(i), { points }))).commission
        .amount,
    );
  for (const [i, reason] of ['LATE_CANCELLATION', 'NO_SHOW'].entries())
    sums.push(
      (
        await use(
          t,
          bought,
          bought.rights[3 + i],
          await lesson(home, t, day(4 + i), { status: 'CANCELLED', points: 10 }),
          reason,
        )
      ).commission.amount,
    );
  assert.deepEqual(sums.map(Number), [150, 125, 100, 150, 150]);
  await refused(
    consume(bought, bought.rights[0], await lesson(home, t, day(7))),
    'uq_right_consumption',
  );

  // the teacher missed the lesson: commission now, none when it is held later
  const missed = await lesson(home, t, day(8), { status: 'CANCELLED' });
  await charge(t, bought.rights[5], missed, 'TEACHER_FAULT');
  const held = await lesson(home, t, day(9));
  const used = await consume(bought, bought.rights[5], held);
  await refused(charge(t, bought.rights[5], held, 'LESSON', used), 'uq_commission_right');
  await refused(
    charge(t, bought.rights[6], await lesson(home, t, day(10)), 'LESSON'),
    'ck_commission_source',
  );

  const about = await subject('FUTURE_SKILLS');
  const g = await teacher();
  const group = await makeGroup(g, about);
  const kids = [];
  for (const bps of [1000, 500, 0, 0, 0]) {
    const kid = await family(about);
    const approval = bps ? await discount(kid, bps) : undefined;
    kids.push({ kid, bought: await buy(kid, g, { list: 400, unit: 400 - bps / 25, approval }) });
    await join(group, kid);
  }
  await start(group);
  const session = await insert(db, 'group_sessions', {
    group_id: group.id,
    number: 1,
    scheduled_at: day(3),
    scheduled_end_at: day(3, 13, 30),
  });
  let [paid, share, commission] = [0, 0, 0];
  for (const { kid, bought: b } of kids) {
    const row = (
      await use(
        g,
        b,
        b.rights[0],
        await lesson(kid, g, day(3), { points: 10, session, minutes: 90 }),
      )
    ).commission;
    paid += Number(row.price);
    share += Number(row.share);
    commission += Number(row.amount);
  }
  assert.deepEqual([paid, share, commission], [1940, 1250, 690]);
  // second session: one was absent, one cancelled late, one on time, two came
  const second = await insert(db, 'group_sessions', {
    group_id: group.id,
    number: 2,
    scheduled_at: day(5),
    scheduled_end_at: day(5, 13, 30),
  });
  const plan = ['NO_SHOW', 'LATE_CANCELLATION', null, 'LESSON', 'LESSON'];
  for (const [i, reason] of plan.entries()) {
    const on = await lesson(kids[i].kid, g, day(5), {
      session: second,
      minutes: 90,
      status: reason === 'LESSON' ? 'CONDUCTED' : 'CANCELLED',
    });
    if (reason) await use(g, kids[i].bought, kids[i].bought.rights[1], on, reason);
  }
  const left = await db.query(
    'SELECT count(*)::int AS n FROM paid_rights r JOIN subscriptions s ON s.id=r.subscription_id WHERE s.executor_teacher_id=$1 AND NOT EXISTS (SELECT 1 FROM entitlement_consumptions c WHERE c.paid_right_id=r.id)',
    [g.id],
  );
  assert.equal(left.rows[0].n, 5 * 8 - 5 - 4);
});

test('discount: approved size only, once per child, full price afterwards', async () => {
  const t = await teacher();
  const home = await family(await subject('SCHOOL_EDUCATION'));
  await refused(discount(home, 700), 'discount_approvals_percent_bps_check');
  await refused(sell(home, t, { unit: 315 }), 'ck_subscription_executor');
  const approval = await discount(home, 1000);
  await refused(discount(home, 500), 'uq_student_discount');
  await refused(sell(home, t, { unit: 300, approval }), 'ck_subscription_discount');
  const bought = await buy(home, t, { unit: 315, approval });
  assert.deepEqual(
    [
      Number(bought.sub.full_price),
      Number(bought.rights[7].paid_price),
      Number(bought.rights[7].list_price),
    ],
    [2520, 315, 350],
  );
  assert.equal(
    (await db.query('SELECT status FROM discount_approvals WHERE id=$1', [approval.id])).rows[0]
      .status,
    'CONSUMED',
  );
  await refused(discount(home, 500), 'uq_student_discount');
});

test('6, 9, 12: statement, partial payment, closed month, correction, debt after the contract ends', async () => {
  const t = await teacher();
  const home = await family(await subject('SCHOOL_EDUCATION'));
  const bought = await buy(home, t);
  const charges = [];
  for (const i of [0, 1, 2])
    charges.push(
      (await use(t, bought, bought.rights[i], await lesson(home, t, day(i)))).commission,
    );
  await insert(db, 'commission_disputes', {
    charge_id: charges[2].id,
    reason: 'Synthetic',
    opened_at: day(5),
  });
  const october = await period(at);
  const sheet = await insert(db, 'commission_statements', {
    teacher_id: t.id,
    financial_period_id: october,
    charged: 450,
    adjusted: 0,
    disputed: 150,
    published_at: '2026-11-02Z',
  });
  const money = await insert(db, 'commission_payments', {
    teacher_id: t.id,
    amount: 200,
    received_at: '2026-11-09Z',
    bank_operation_ref: `IN-${++seq}`,
    registered_by_id: staff.id,
  });
  const settleDebt = (amount) =>
    db.query('INSERT INTO commission_payment_allocations VALUES ($1,$2,$3)', [
      money.id,
      sheet.id,
      amount,
    ]);
  await refused(settleDebt(200), 'ck_commission_allocation'); // not confirmed yet
  await db.query('UPDATE commission_payments SET confirmed_by_id=$2, confirmed_at=$3 WHERE id=$1', [
    money.id,
    staff.id,
    '2026-11-10Z',
  ]);
  await refused(settleDebt(201), 'ck_commission_allocation');
  await settleDebt(200);

  await db.query(
    'UPDATE financial_periods SET closed_at=$2, closed_by_id=$3, closure_operation_id=$4 WHERE id=$1',
    [october, '2026-11-11Z', staff.id, randomUUID()],
  );
  const fix = (financial_period_id, effective_at, delta) =>
    insert(db, 'commission_adjustments', {
      charge_id: charges[2].id,
      delta,
      reason: 'Synthetic',
      financial_period_id,
      author_id: staff.id,
      effective_at,
    });
  await refused(fix(october, day(3), -150), 'ck_open_financial_period');
  await refused(fix(await period('2026-11-12Z'), '2026-11-12Z', -151), 'ck_commission_nonnegative');
  await fix(await period('2026-11-12Z'), '2026-11-12Z', -150);
  await refused(
    db.query('UPDATE commission_charges SET amount=1 WHERE id=$1', [charges[0].id]),
    'ck_commission_immutable',
  );

  await db.query(
    "UPDATE contracts SET ended_at='2026-11-20Z', end_reason='Synthetic', ended_by_id=checked_by_id WHERE id=$1",
    [t.terms.id],
  );
  const total = await db.query(
    `SELECT (SELECT sum(amount) FROM commission_charges WHERE teacher_id=$1)::float AS charged,
      (SELECT sum(a.delta) FROM commission_adjustments a JOIN commission_charges c ON c.id=a.charge_id WHERE c.teacher_id=$1)::float AS adjusted,
      (SELECT sum(a.amount) FROM commission_payment_allocations a JOIN commission_statements s ON s.id=a.statement_id WHERE s.teacher_id=$1)::float AS received`,
    [t.id],
  );
  assert.deepEqual(total.rows[0], { charged: 450, adjusted: -150, received: 200 }); // debt 100 is kept
});

test('7, 8: the paid teacher returns the money to the payer by proof; rights do not move to a new teacher', async () => {
  const [old, next] = [await teacher(), await teacher()];
  const home = await family(await subject('SCHOOL_EDUCATION'));
  const bought = await buy(home, old);
  const foreign = await lesson(home, next, '2026-11-14T12:00:00Z');
  await refused(consume(bought, bought.rights[0], foreign), 'ck_consumption_executor');
  const manager = await managerStaff();
  const asked = await insert(
    db,
    'manager_requests',
    {
      kind: 'REFUND',
      student_id: home.student.id,
      subscription_id: bought.sub.id,
      requested_by_id: manager.id,
      reason: 'Synthetic',
      requested_at: '2026-11-14T08:00:00Z',
    },
    false,
  );
  const stranger = await insert(
    db,
    'representatives',
    { full_name: 'Synthetic other adult' },
    false,
  );
  const owes = (executor_teacher_id, payee_id) =>
    insert(db, 'refund_records', {
      request_id: asked.id,
      prepared_by_id: manager.id,
      prepared_at: '2026-11-14T09:00:00Z',
      version: 1,
      calculation_snapshot: {},
      quote_revision: 'a'.repeat(64),
      subscription_id: bought.sub.id,
      calculated_amount: 1750,
      original_paid_unit_price: 350,
      paid_unused_quantity: 5,
      calculation_basis: 'Synthetic',
      currency: 'MDL',
      ...(executor_teacher_id ? { executor_teacher_id, payee_id, due_on: '2026-11-28' } : {}),
    });
  await refused(owes(), 'ck_refund_executor_scope');
  await refused(owes(next.id, home.adult.id), 'ck_refund_executor_scope');
  await refused(owes(old.id, stranger.id), 'ck_refund_payee');
  const record = await owes(old.id, home.adult.id);
  await db.query(
    "UPDATE manager_requests SET status='APPROVED', decided_by_id=$2, decided_at=$3, decision_note='Synthetic' WHERE id=$1",
    [asked.id, staff.id, '2026-11-14T10:00:00Z'],
  );

  const decided = '2026-11-14T10:00:00Z';
  const november = await period(decided);
  const approve = async (retire) => {
    await db.query('BEGIN');
    try {
      await db.query(
        "UPDATE refund_records SET approved_amount=1750, approved_by_director_id=$2, approved_by_director_at=$3, approval_operation_id=$4, approval_basis='Synthetic' WHERE id=$1",
        [record.id, staff.id, decided, randomUUID()],
      );
      const off = await insert(db, 'entitlement_adjustments', {
        grant_id: bought.issued.id,
        kind: 'GRANT_DELTA',
        delta_quantity: -5,
        author_id: staff.id,
        reason: 'Synthetic',
        effective_at: decided,
        financial_period_id: november,
        refund_id: record.id,
      });
      if (retire)
        await db.query(
          'UPDATE paid_rights SET retired_by_adjustment_id=$2 WHERE subscription_id=$1 AND number>3',
          [bought.sub.id, off.id],
        );
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  };
  await refused(approve(false), 'ck_right_count');
  await approve(true); // no entry in the operator's ledger is demanded
  const sent = (amount, proof) =>
    insert(db, 'refund_transfers', {
      refund_id: record.id,
      kind: 'PAID',
      status: 'REPORTED',
      amount,
      occurred_at: '2026-11-16T10:00:00Z',
      reference: `RF-${++seq}`,
      channel: 'BANK',
      evidence: `proof-${++seq}`,
      reported_by_id: manager.id,
      reported_at: '2026-11-16T11:00:00Z',
      proof_document_id: proof?.id,
    });
  const verify = (transfer) =>
    db.query(
      "UPDATE refund_transfers SET status='VERIFIED', reviewed_by_id=$2, reviewed_at='2026-11-16T12:00:00Z', review_reason='Synthetic', review_operation_id=$3 WHERE id=$1",
      [transfer.id, staff.id, randomUUID()],
    );
  await refused(verify(await sent(1750)), 'ck_refund_proof');
  await verify(await sent(1750, await doc('REFUND_PROOF')));
  await assert.rejects(sent(1, await doc('REFUND_PROOF')).then(verify), /exceeds approved amount/);
  await refused(
    consume(bought, bought.rights[7], await lesson(home, old, '2026-11-15T12:00:00Z')),
    'ck_consumption_right',
  );
  const fresh = await buy(home, next); // new contract, new money, new rights
  await use(next, fresh, fresh.rights[0], foreign);
});

test('ledger: the operator books only its commission', async () => {
  const t = await teacher();
  const home = await family(await subject('SCHOOL_EDUCATION'));
  const bought = await buy(home, t);
  const when = '2026-11-16T12:00:00Z';
  const { commission } = await use(t, bought, bought.rights[0], await lesson(home, t, when));
  const post = async (source, amount) => {
    const document = await insert(db, 'ledger_documents', { basis: 'Synthetic', ...source });
    const entry = await insert(db, 'ledger_entries', {
      document_id: document.id,
      financial_period_id: await period(when),
      currency: 'MDL',
      effective_at: when,
    });
    for (const [position, account_type, direction] of [
      [1, 'COMMISSION_RECEIVABLE', 'DEBIT'],
      [2, 'COMMISSION_REVENUE', 'CREDIT'],
    ])
      await insert(
        db,
        'ledger_lines',
        { entry_id: entry.id, position, account_type, direction, amount, currency: 'MDL' },
        false,
      );
    const sum = Number(amount).toFixed(4);
    return db.query(
      'UPDATE ledger_entries SET published_at=$2, balanced_at=$2, published_by_id=$3, publication_operation_id=$4, balance_snapshot=$5 WHERE id=$1',
      [entry.id, when, staff.id, randomUUID(), { MDL: { debit: sum, credit: sum } }],
    );
  };
  await post({ commission_charge_id: commission.id }, commission.amount);
  const other = (
    await use(t, bought, bought.rights[1], await lesson(home, t, '2026-11-17T12:00:00Z'))
  ).commission;
  await refused(post({ commission_charge_id: other.id }, 350), 'ck_ledger_commission');
  const share = (
    await db.query('SELECT id FROM payment_distributions WHERE payment_id=$1', [bought.money.id])
  ).rows[0];
  await refused(post({ distribution_id: share.id }, 2800), 'ck_ledger_family_money');
  await settle();
});

test('13: two simultaneous commands use one right once', async () => {
  const t = await teacher();
  const home = await family(await subject('SCHOOL_EDUCATION'));
  const bought = await buy(home, t);
  const on = [
    await lesson(home, t, '2026-11-18T12:00:00Z'),
    await lesson(home, t, '2026-11-19T12:00:00Z'),
  ];
  const url = new URL(adminUrl);
  url.pathname = `/${opened.at(-1)[0]}`;
  const rivals = on.map(() => new pg.Client({ connectionString: url.toString() }));
  await Promise.all(rivals.map((client) => client.connect()));
  const results = await Promise.allSettled(
    rivals.map((client, i) =>
      insert(client, 'entitlement_consumptions', {
        grant_id: bought.issued.id,
        subscription_id: bought.sub.id,
        paid_right_id: bought.rights[0].id,
        lesson_occurrence_id: on[i].id,
        quantity: 1,
        basis: 'CONFIRMED_LESSON',
        reason: 'Synthetic',
        authorized_by_id: staff.id,
        consumed_at: on[i].end,
      }),
    ),
  );
  await Promise.all(rivals.map((client) => client.end()));
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
});
