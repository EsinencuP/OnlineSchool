import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from '../../../../tests/support/test-harness.mjs';
import { live, QA, qaId } from './live.mjs';

const { good, refused, pool } = live();
const rows = async (sql, values = []) => (await pool.query(sql, values)).rows;
const student = qaId('seed-student-001');

async function letter(column, id, email = 'old@example.test') {
  const [row] = await rows(
    `INSERT INTO notification_dispatches(id,${column},channel,template_code,locale,variables,dedupe_key,status,recipient_email,subject,body,failure_reason)
     VALUES($1,$2,'EMAIL','MANUAL_MESSAGE','ru','{}',$3,'FAILED',$4,'Subject','Body','DELIVERY_FAILED') RETURNING id`,
    [randomUUID(), id, `test:${randomUUID()}`, email],
  );
  return row.id;
}

test('a failed letter is listed for its people and goes once more to the current address', async () => {
  await pool.query("UPDATE students SET email='now@example.test' WHERE id=$1", [student]);
  await pool.query(
    "INSERT INTO assigned_managers(id,student_id,manager_id,assigned_at,updated_at) VALUES($1,$2,$3,now()-interval '1 day',now())",
    [randomUUID(), student, QA.managers[0]],
  );
  const teacherAccount = qaId('seed-teacher-001/auth');
  await pool.query("UPDATE auth_accounts SET login_id='teacher@example.test' WHERE id=$1", [
    teacherAccount,
  ]);
  const own = await letter('student_id', student);
  const staff = await letter('account_id', teacherAccount);

  const all = (await good('director', 'GET', 'failed-mail')).items;
  assert.deepEqual(all.map((x) => x.id).sort(), [own, staff].sort());
  assert.equal(all.find((x) => x.id === own).email, 'now@example.test');
  assert.equal(all.find((x) => x.id === staff).recipientKind, 'STAFF');
  // A manager sees letters of the own pupils only.
  assert.deepEqual(
    (await good('manager', 'GET', 'failed-mail')).items.map((x) => x.id),
    [own],
  );
  await refused(404, 'NOT_FOUND', 'manager', 'POST', `failed-mail/${staff}/repeat`);
  await refused(403, undefined, 'teacher', 'GET', 'failed-mail');

  const { id } = await good('manager', 'POST', `failed-mail/${own}/repeat`);
  const [sent] = await rows('SELECT * FROM notification_dispatches WHERE id=$1', [id]);
  assert.deepEqual(
    [sent.retry_of_id, sent.recipient_email, sent.status, sent.body],
    [own, 'now@example.test', 'QUEUED', 'Body'],
  );
  assert.equal(
    (
      await rows(
        "SELECT 1 FROM outbox_events WHERE topic='notification.deliver.v1' AND aggregate_id=$1",
        [id],
      )
    ).length,
    1,
  );
  await refused(409, 'MAIL_ALREADY_REPEATED', 'director', 'POST', `failed-mail/${own}/repeat`);
  assert.deepEqual((await good('manager', 'GET', 'failed-mail')).items, []);
});

test('a dead job returns to the queue once per failure, a letter has its own way', async () => {
  const dead = async (topic) => {
    const id = randomUUID();
    const operation = randomUUID();
    const audit = randomUUID();
    await pool.query(
      `INSERT INTO audit_events(id,actor_kind,system_actor_ref,action,resource_type,result,request_id,source_operation_id,event_key)
       VALUES($1,'SYSTEM','test','test','Fixture','SUCCESS',$2,$3,$4)`,
      [audit, randomUUID(), operation, `test:${audit}`],
    );
    await pool.query(
      `INSERT INTO outbox_events(id,topic,aggregate_type,aggregate_id,source_operation_id,audit_event_id,event_key,payload,updated_at)
       VALUES($1,$2,'Fixture',$1,$3,$4,$5,'{"schemaVersion":1}',now())`,
      [id, topic, operation, audit, `test:${id}`],
    );
    await pool.query("UPDATE outbox_events SET status='DEAD',last_error_code='TEST' WHERE id=$1", [
      id,
    ]);
    return id;
  };
  const job = await dead('file.access-revoked.v1');
  const mail = await dead('notification.deliver.v1');
  const listed = (await good('director', 'GET', 'qa/queues')).latestDead;
  assert.equal(listed.find((x) => x.id === job).repeatable, true);
  assert.equal(listed.find((x) => x.id === mail).repeatable, false);
  await refused(409, 'OUTBOX_REPLAY_INELIGIBLE', 'director', 'POST', `qa/outbox/${mail}/repeat`);
  await refused(403, undefined, 'manager', 'POST', `qa/outbox/${job}/repeat`);
  await good('director', 'POST', `qa/outbox/${job}/repeat`);
  await refused(409, 'OUTBOX_REPLAY_INELIGIBLE', 'director', 'POST', `qa/outbox/${job}/repeat`);
  const [row] = await rows('SELECT status,repeats FROM outbox_events WHERE id=$1', [job]);
  assert.deepEqual(row, { status: 'PENDING', repeats: 1 });
  await assert.rejects(pool.query("UPDATE outbox_events SET topic='x' WHERE id=$1", [mail]));
});
