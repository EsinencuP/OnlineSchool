BEGIN;

-- The family pays the teacher; a verified receipt opens numbered rights.
CREATE TABLE discount_approvals (
  id uuid PRIMARY KEY, student_id uuid NOT NULL REFERENCES students(id) ON DELETE RESTRICT ON UPDATE RESTRICT, percent_bps integer NOT NULL CHECK (percent_bps IN (500, 1000)),
  basis text NOT NULL CHECK (basis IN ('PROMO_MENTION','REFERRAL','ACQUISITION','OTHER_MARKETING')), note text,
  status text NOT NULL CHECK (status IN ('DRAFT','PENDING_APPROVAL','APPROVED','RESERVED','CONSUMED','REJECTED','REVOKED','EXPIRED')),
  sale_condition_id uuid REFERENCES sale_conditions(id) ON DELETE RESTRICT ON UPDATE RESTRICT, max_lessons integer CHECK (max_lessons > 0), rules_version text NOT NULL,
  requested_by_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, decided_by_id uuid REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, decided_at timestamptz(3),
  decision_reason text, expires_at timestamptz(3), consumed_at timestamptz(3), source_operation_id uuid NOT NULL UNIQUE,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK (basis <> 'OTHER_MARKETING' OR length(trim(note)) > 0), CHECK ((status = 'CONSUMED') = (consumed_at IS NOT NULL)),
  CHECK (status IN ('DRAFT','PENDING_APPROVAL','EXPIRED') OR num_nonnulls(decided_by_id, decided_at) = 2)
);
-- One live or used discount per child, whatever the subject.
CREATE UNIQUE INDEX uq_student_discount ON discount_approvals (student_id) WHERE status NOT IN ('REJECTED','REVOKED','EXPIRED');

-- executor_teacher_id marks a row of the new model. Old rows keep NULL and their old meaning.
ALTER TABLE subscriptions ADD COLUMN executor_teacher_id uuid REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, ADD COLUMN contract_id uuid REFERENCES contracts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD COLUMN list_unit_price numeric(20,4), ADD COLUMN discount_approval_id uuid UNIQUE REFERENCES discount_approvals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT ck_subscription_executor CHECK (num_nonnulls(executor_teacher_id, contract_id, list_unit_price) IN (0, 3)
    AND (discount_approval_id IS NULL OR executor_teacher_id IS NOT NULL)
    AND (executor_teacher_id IS NULL OR (full_price = original_paid_unit_price * lesson_count AND original_paid_unit_price <= list_unit_price
      AND (discount_approval_id IS NOT NULL OR original_paid_unit_price = list_unit_price))));
CREATE FUNCTION guard_executor_subscription() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE deal contracts; discount discount_approvals; pupil uuid;
BEGIN
  SELECT student_id INTO pupil FROM student_subject_enrollments WHERE id = NEW.enrollment_id;
  SELECT * INTO deal FROM contracts WHERE id = NEW.contract_id;
  IF deal.kind IS DISTINCT FROM 'TEACHER_FAMILY' OR deal.teacher_id <> NEW.executor_teacher_id OR deal.student_id <> pupil OR deal.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'Family contract with this teacher required' USING ERRCODE='23514', CONSTRAINT='ck_subscription_contract';
  END IF;
  IF NEW.discount_approval_id IS NOT NULL THEN
    SELECT * INTO discount FROM discount_approvals WHERE id = NEW.discount_approval_id FOR UPDATE;
    IF discount.student_id <> pupil OR discount.status NOT IN ('APPROVED','RESERVED') OR NEW.lesson_count > discount.max_lessons
      OR NEW.original_paid_unit_price <> round(NEW.list_unit_price * (10000 - discount.percent_bps) / 10000, 2) THEN
      RAISE EXCEPTION 'Discount does not match the approval' USING ERRCODE='23514', CONSTRAINT='ck_subscription_discount';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_executor_subscription BEFORE INSERT ON subscriptions FOR EACH ROW WHEN (NEW.executor_teacher_id IS NOT NULL) EXECUTE FUNCTION guard_executor_subscription();

ALTER TABLE payment_receipts ADD COLUMN executor_teacher_id uuid REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, ADD COLUMN requisites_id uuid REFERENCES teacher_requisites(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD COLUMN payer_id uuid REFERENCES representatives(id) ON DELETE RESTRICT ON UPDATE RESTRICT, ADD COLUMN receipt_document_id uuid REFERENCES private_documents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD COLUMN bank_operation_ref text, ADD COLUMN verified_by_id uuid REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, ADD COLUMN verified_at timestamptz(3),
  ADD COLUMN verification_operation_id uuid UNIQUE,
  ADD CONSTRAINT ck_receipt_executor CHECK (executor_teacher_id IS NULL
    OR (num_nonnulls(requisites_id, payer_id, receipt_document_id) = 3 AND method = 'BANK_TRANSFER' AND confirmed_by_director_at IS NULL)),
  ADD CONSTRAINT ck_receipt_verification CHECK (num_nonnulls(verified_by_id, verified_at, verification_operation_id) IN (0, 3)
    AND (verified_at IS NULL OR (executor_teacher_id IS NOT NULL AND rejected_at IS NULL)));
-- One file proves one transfer.
CREATE UNIQUE INDEX uq_receipt_file ON payment_receipts (receipt_document_id) WHERE receipt_document_id IS NOT NULL;
CREATE UNIQUE INDEX uq_receipt_bank_operation ON payment_receipts (executor_teacher_id, bank_operation_ref) WHERE bank_operation_ref IS NOT NULL AND rejected_at IS NULL;
ALTER TABLE payment_distributions ADD COLUMN approved_by_staff_id uuid REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  DROP CONSTRAINT ck_distribution_approval, ADD CONSTRAINT ck_distribution_approval CHECK (
    num_nonnulls(approved_by_director_id, approved_by_staff_id) <= 1
    AND num_nonnulls(coalesce(approved_by_director_id, approved_by_staff_id), approved_at, approval_operation_id) IN (0, 3));

-- Director's one-off permission to open half of the lessons.
CREATE TABLE half_payment_approvals (
  subscription_id uuid PRIMARY KEY REFERENCES subscriptions(id) ON DELETE RESTRICT ON UPDATE RESTRICT, rest_due_on date NOT NULL, reason text NOT NULL,
  approved_by_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, approved_at timestamptz(3) NOT NULL, source_operation_id uuid NOT NULL UNIQUE
);

-- A receipt that raises a question opens nothing until the question is answered.
CREATE TABLE receipt_cases (
  id uuid PRIMARY KEY, receipt_id uuid NOT NULL REFERENCES payment_receipts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('UNCLEAR','DUPLICATE','FAKE','OTHER_RECIPIENT','DISPUTE')), note text NOT NULL CHECK (length(trim(note)) > 0),
  opened_by_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, opened_at timestamptz(3) NOT NULL,
  director_required boolean NOT NULL DEFAULT false, resolved_by_id uuid REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  resolved_at timestamptz(3), resolution text, source_operation_id uuid NOT NULL UNIQUE,
  CONSTRAINT ck_receipt_case_resolution CHECK (num_nonnulls(resolved_by_id, resolved_at, resolution) IN (0, 3))
);
CREATE UNIQUE INDEX uq_open_receipt_case ON receipt_cases (receipt_id) WHERE resolved_at IS NULL;
CREATE INDEX ON receipt_cases (receipt_id, opened_at);
CREATE INDEX ON receipt_cases (opened_by_id);
CREATE INDEX ON receipt_cases (resolved_by_id);
-- A checked receipt is never rewritten. That the money did not arrive or went back is a separate record.
CREATE TABLE payment_revocations (
  id uuid PRIMARY KEY, receipt_id uuid NOT NULL UNIQUE REFERENCES payment_receipts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reason text NOT NULL CHECK (length(trim(reason)) > 0), retired_rights integer NOT NULL CHECK (retired_rights >= 0), used_rights integer NOT NULL CHECK (used_rights >= 0),
  decided_by_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, revoked_at timestamptz(3) NOT NULL,
  source_operation_id uuid NOT NULL UNIQUE
);
CREATE INDEX ON payment_revocations (decided_by_id);
-- Rights closed because the money went back point at the decision, unlike any other correction.
ALTER TABLE entitlement_adjustments ADD COLUMN revocation_id uuid REFERENCES payment_revocations(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX ON entitlement_adjustments (revocation_id);
CREATE FUNCTION guard_payment_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM t03_assert_director(NEW.decided_by_id, NEW.revoked_at);
  IF NOT EXISTS (SELECT 1 FROM payment_receipts WHERE id = NEW.receipt_id AND executor_teacher_id IS NOT NULL AND verified_at <= NEW.revoked_at) THEN
    RAISE EXCEPTION 'Only a checked receipt can be revoked' USING ERRCODE='23514', CONSTRAINT='ck_revocation_receipt';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_payment_revocation BEFORE INSERT ON payment_revocations FOR EACH ROW EXECUTE FUNCTION guard_payment_revocation();
CREATE TRIGGER trg_payment_revocation_history BEFORE UPDATE OR DELETE ON payment_revocations FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

-- Every paid lesson is a numbered right with its own price.
CREATE TABLE paid_rights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), grant_id uuid NOT NULL REFERENCES entitlement_grants(id) ON DELETE RESTRICT ON UPDATE RESTRICT, subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  number integer NOT NULL CHECK (number > 0), list_price numeric(20,4) NOT NULL, paid_price numeric(20,4) NOT NULL CHECK (paid_price > 0 AND paid_price <= list_price),
  expires_at timestamptz(3) NOT NULL, retired_by_adjustment_id uuid REFERENCES entitlement_adjustments(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  created_at timestamptz(3) NOT NULL DEFAULT now(), UNIQUE (subscription_id, number)
);
CREATE INDEX ON paid_rights (grant_id);
ALTER TABLE entitlement_consumptions ADD COLUMN paid_right_id uuid REFERENCES paid_rights(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE UNIQUE INDEX uq_right_consumption ON entitlement_consumptions (paid_right_id) WHERE cancelled_at IS NULL;

CREATE FUNCTION issue_paid_rights() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sub subscriptions; issued integer; paid_on timestamptz;
BEGIN
  SELECT * INTO sub FROM subscriptions WHERE id = NEW.subscription_id;
  IF sub.executor_teacher_id IS NULL THEN RETURN NULL; END IF;
  SELECT p.received_at INTO paid_on FROM payment_distributions d JOIN payment_receipts p ON p.id = d.payment_id WHERE d.id = NEW.payment_distribution_id;
  SELECT count(*) INTO issued FROM paid_rights WHERE subscription_id = sub.id;
  INSERT INTO paid_rights (grant_id, subscription_id, number, list_price, paid_price, expires_at)
    SELECT NEW.id, sub.id, issued + n, sub.list_unit_price, sub.original_paid_unit_price, paid_on + interval '12 months' FROM generate_series(1, NEW.quantity) n;
  UPDATE discount_approvals SET status = 'CONSUMED', consumed_at = NEW.granted_at WHERE id = sub.discount_approval_id AND status <> 'CONSUMED';
  RETURN NULL;
END $$;
CREATE TRIGGER trg_issue_paid_rights AFTER INSERT ON entitlement_grants FOR EACH ROW EXECUTE FUNCTION issue_paid_rights();
CREATE FUNCTION guard_paid_right() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.retired_by_adjustment_id IS NOT NULL OR (to_jsonb(NEW) - 'retired_by_adjustment_id') <> (to_jsonb(OLD) - 'retired_by_adjustment_id')
    OR EXISTS (SELECT 1 FROM entitlement_consumptions WHERE paid_right_id = OLD.id AND cancelled_at IS NULL) THEN
    RAISE EXCEPTION 'Paid right is immutable' USING ERRCODE='23514', CONSTRAINT='ck_paid_right_immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_paid_right BEFORE UPDATE OR DELETE ON paid_rights FOR EACH ROW EXECUTE FUNCTION guard_paid_right();
CREATE FUNCTION guard_right_consumption() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sub subscriptions; paid paid_rights; lesson lesson_occurrences;
BEGIN
  SELECT * INTO sub FROM subscriptions WHERE id = NEW.subscription_id;
  IF NEW.basis IN ('LATE_CANCELLATION','NO_SHOW') OR sub.executor_teacher_id IS NOT NULL THEN
    SELECT * INTO paid FROM paid_rights WHERE id = NEW.paid_right_id FOR UPDATE;
    SELECT * INTO lesson FROM lesson_occurrences WHERE id = NEW.lesson_occurrence_id;
    IF paid.grant_id IS DISTINCT FROM NEW.grant_id OR NEW.quantity <> 1 OR paid.retired_by_adjustment_id IS NOT NULL THEN
      RAISE EXCEPTION 'A live paid right is required' USING ERRCODE='23514', CONSTRAINT='ck_consumption_right';
    END IF;
    IF lesson.scheduled_teacher_id <> sub.executor_teacher_id THEN
      RAISE EXCEPTION 'Right belongs to another teacher' USING ERRCODE='23514', CONSTRAINT='ck_consumption_executor';
    END IF;
    IF NEW.basis IN ('LATE_CANCELLATION','NO_SHOW') AND lesson.status <> 'CANCELLED' THEN
      RAISE EXCEPTION 'Lesson must be closed as not held' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_right_consumption BEFORE INSERT ON entitlement_consumptions FOR EACH ROW EXECUTE FUNCTION guard_right_consumption();
-- At commit the number of live rights equals the grant after its adjustments.
CREATE FUNCTION check_right_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM paid_rights WHERE grant_id = NEW.grant_id) AND
    (SELECT count(*) FROM paid_rights WHERE grant_id = NEW.grant_id AND retired_by_adjustment_id IS NULL) <>
    (SELECT g.quantity + coalesce((SELECT sum(delta_quantity) FROM entitlement_adjustments WHERE grant_id = g.id AND kind = 'GRANT_DELTA'), 0) FROM entitlement_grants g WHERE g.id = NEW.grant_id) THEN
    RAISE EXCEPTION 'Retired rights do not match the adjustment' USING ERRCODE='23514', CONSTRAINT='ck_right_count';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_right_count AFTER INSERT ON entitlement_adjustments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_right_count();

-- Existing guards: the old path is untouched, the new path is recognised by executor_teacher_id.
CREATE FUNCTION assert_active_staff(staff_id uuid, at_time timestamptz, allowed text[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM staff_accounts s JOIN auth_accounts a ON a.id = s.account_id JOIN role_assignments ra ON ra.account_id = a.id JOIN roles r ON r.id = ra.role_id
    WHERE s.id = staff_id AND r.code::text = ANY(allowed) AND ra.valid_from <= at_time AND (ra.valid_to IS NULL OR ra.valid_to > at_time)
      AND (s.deactivated_at IS NULL OR s.deactivated_at > at_time) AND (a.disabled_at IS NULL OR a.disabled_at > at_time)) THEN
    RAISE EXCEPTION 'Active staff member required' USING ERRCODE='23514', CONSTRAINT='ck_active_staff';
  END IF;
END $$;
CREATE FUNCTION guard_verified_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target teacher_requisites;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.verified_at IS NOT NULL THEN
    RAISE EXCEPTION 'Verified receipt is immutable' USING ERRCODE='23514', CONSTRAINT='ck_verified_receipt_immutable';
  END IF;
  SELECT * INTO target FROM teacher_requisites WHERE id = NEW.requisites_id;
  IF target.teacher_id <> NEW.executor_teacher_id OR target.valid_from IS NULL THEN
    RAISE EXCEPTION 'Verified requisites of this teacher required' USING ERRCODE='23514', CONSTRAINT='ck_receipt_requisites';
  END IF;
  IF NEW.verified_at IS NOT NULL AND EXISTS (SELECT 1 FROM receipt_cases WHERE receipt_id = NEW.id AND resolved_at IS NULL) THEN
    RAISE EXCEPTION 'The receipt has an open question' USING ERRCODE='23514', CONSTRAINT='ck_receipt_open_case';
  END IF;
  IF NEW.verified_at IS NOT NULL THEN PERFORM assert_active_staff(NEW.verified_by_id, NEW.verified_at, ARRAY['MANAGER','DIRECTOR']); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_verified_receipt BEFORE INSERT OR UPDATE ON payment_receipts FOR EACH ROW WHEN (NEW.executor_teacher_id IS NOT NULL) EXECUTE FUNCTION guard_verified_receipt();
-- t03_guard_payment lists the columns that may change after registration: add the verification ones.
DO $$
DECLARE body text := pg_get_functiondef('t03_guard_payment'::regproc);
BEGIN
  body := replace(body, '''confirmation_operation_id'',''updated_at''', '''confirmation_operation_id'',''updated_at'',''verified_by_id'',''verified_at'',''verification_operation_id''');
  EXECUTE body;
END $$;

CREATE OR REPLACE FUNCTION t03_paid_at(sub_id uuid, at_time timestamptz) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(d.amount),0) FROM payment_distributions d JOIN payment_receipts p ON p.id=d.payment_id
  WHERE d.subscription_id=sub_id AND d.approved_at<=at_time AND coalesce(p.confirmed_by_director_at,p.verified_at)<=at_time
    AND NOT EXISTS (SELECT 1 FROM payment_revocations r WHERE r.receipt_id=p.id AND r.revoked_at<=at_time)
$$;
-- Old sales open rights only when paid in full. A teacher's sale opens exactly the rights that were issued for it.
CREATE FUNCTION rights_open(sub_id uuid, at_time timestamptz) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN s.executor_teacher_id IS NULL THEN t03_paid_at(s.id,at_time)>=s.full_price
    ELSE EXISTS (SELECT 1 FROM entitlement_grants g WHERE g.subscription_id=s.id AND g.granted_at<=at_time) END
  FROM subscriptions s WHERE s.id=sub_id
$$;
CREATE OR REPLACE FUNCTION t03_guard_distribution() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE receipt payment_receipts; sub subscriptions; allocated numeric;
BEGIN
  IF TG_OP='UPDATE' AND OLD.approved_at IS NOT NULL THEN RAISE EXCEPTION 'Approved distribution is immutable' USING ERRCODE='23514'; END IF;
  SELECT * INTO receipt FROM payment_receipts WHERE id=NEW.payment_id FOR UPDATE;
  SELECT * INTO sub FROM subscriptions WHERE id=NEW.subscription_id FOR UPDATE;
  IF receipt.currency<>NEW.currency OR sub.currency<>NEW.currency THEN RAISE EXCEPTION 'Currency mismatch' USING ERRCODE='23514', CONSTRAINT='ck_distribution_currency'; END IF;
  IF receipt.executor_teacher_id IS DISTINCT FROM sub.executor_teacher_id THEN RAISE EXCEPTION 'Money and rights belong to different teachers' USING ERRCODE='23514', CONSTRAINT='ck_distribution_executor'; END IF;
  IF NEW.approved_at IS NOT NULL THEN
    IF receipt.executor_teacher_id IS NULL THEN PERFORM t03_assert_director(NEW.approved_by_director_id,NEW.approved_at);
    ELSE PERFORM assert_active_staff(NEW.approved_by_staff_id,NEW.approved_at,ARRAY['MANAGER','DIRECTOR']); END IF;
    IF coalesce(receipt.confirmed_by_director_at,receipt.verified_at) IS NULL OR coalesce(receipt.confirmed_by_director_at,receipt.verified_at)>NEW.approved_at THEN
      RAISE EXCEPTION 'Unconfirmed payment cannot be allocated' USING ERRCODE='23514', CONSTRAINT='ck_distribution_confirmed_payment';
    END IF;
    SELECT coalesce(sum(amount),0) INTO allocated FROM payment_distributions WHERE payment_id=NEW.payment_id AND approved_at IS NOT NULL AND id<>NEW.id;
    IF allocated+NEW.amount>receipt.amount THEN RAISE EXCEPTION 'Payment over-allocation' USING ERRCODE='23514', CONSTRAINT='ck_distribution_total'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION t03_guard_grant() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sub subscriptions; distribution payment_distributions; granted integer; paid numeric; allowed integer;
BEGIN
  SELECT * INTO sub FROM subscriptions WHERE id=NEW.subscription_id FOR UPDATE;
  SELECT * INTO distribution FROM payment_distributions WHERE id=NEW.payment_distribution_id;
  paid:=t03_paid_at(sub.id,NEW.granted_at);
  allowed:=CASE WHEN paid>=sub.full_price THEN sub.lesson_count
    WHEN sub.executor_teacher_id IS NOT NULL AND paid*2>=sub.full_price AND EXISTS (SELECT 1 FROM half_payment_approvals WHERE subscription_id=sub.id AND approved_at<=NEW.granted_at) THEN sub.lesson_count/2
    ELSE 0 END;
  IF distribution.subscription_id IS DISTINCT FROM sub.id OR distribution.approved_at IS NULL OR distribution.approved_at>NEW.granted_at OR allowed=0 THEN
    RAISE EXCEPTION 'Paid rights require full confirmed allocated payment' USING ERRCODE='23514', CONSTRAINT='ck_grant_paid_basis';
  END IF;
  SELECT coalesce(sum(quantity),0) INTO granted FROM entitlement_grants WHERE subscription_id=sub.id;
  -- Rights withdrawn with a revoked transfer may be opened again by the next transfer.
  IF sub.executor_teacher_id IS NOT NULL THEN
    granted:=granted-(SELECT count(*) FROM paid_rights WHERE subscription_id=sub.id AND retired_by_adjustment_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM entitlement_adjustments a WHERE a.id=retired_by_adjustment_id AND a.revocation_id IS NOT NULL));
  END IF;
  IF granted+NEW.quantity>allowed THEN RAISE EXCEPTION 'Duplicate/excess rights issuance' USING ERRCODE='23514', CONSTRAINT='ck_grant_total'; END IF;
  RETURN NEW;
END $$;

-- The date of the second half may move by agreement; the permission itself does not change.
CREATE FUNCTION guard_half_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN PERFORM t03_assert_director(NEW.approved_by_id, NEW.approved_at); RETURN NEW; END IF;
  IF TG_OP = 'DELETE' OR to_jsonb(NEW) - 'rest_due_on' <> to_jsonb(OLD) - 'rest_due_on' THEN
    RAISE EXCEPTION 'Permission is final' USING ERRCODE='23514', CONSTRAINT='ck_half_payment_final';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_half_payment BEFORE INSERT OR UPDATE OR DELETE ON half_payment_approvals FOR EACH ROW EXECUTE FUNCTION guard_half_payment();

-- Points linear from now on; the three old steps stay valid for the lessons already held.
ALTER TABLE lesson_occurrences ADD CONSTRAINT ck_lesson_start_rate_linear CHECK (rate_basis_at_start IS DISTINCT FROM 'POINTS_LINEAR'
  OR (rate_currency_at_start = 'MDL' AND rate_at_start_snapshot = 200 + 5 * points_at_start_snapshot)) NOT VALID;

-- Older guards read the director's confirmation. A checked receipt of a teacher's sale stands in its place.
CREATE OR REPLACE FUNCTION t03_guard_activation_finance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sub subscriptions; enrollment student_subject_enrollments; receipt payment_receipts; permission temporary_access_permissions; confirmed timestamptz;
BEGIN
  SELECT * INTO sub FROM subscriptions WHERE id=NEW.activation_subscription_id FOR UPDATE;
  SELECT * INTO enrollment FROM student_subject_enrollments WHERE id=sub.enrollment_id;
  SELECT * INTO receipt FROM payment_receipts WHERE id=NEW.activation_payment_confirmation_id;
  confirmed:=coalesce(receipt.confirmed_by_director_at,receipt.verified_at);
  IF enrollment.student_id IS DISTINCT FROM NEW.student_id OR confirmed IS NULL OR confirmed>NEW.activated_at OR NOT EXISTS
    (SELECT 1 FROM payment_distributions WHERE subscription_id=sub.id AND payment_id=receipt.id AND approved_at<=NEW.activated_at) THEN
    RAISE EXCEPTION 'Activation requires a confirmed allocated payment for this student' USING ERRCODE='23514', CONSTRAINT='ck_activation_payment_basis';
  END IF;
  IF NEW.activation_basis='FULL_PAYMENT' THEN
    IF NOT rights_open(sub.id,NEW.activated_at) THEN RAISE EXCEPTION 'Incomplete payment needs a separate director admission' USING ERRCODE='23514', CONSTRAINT='ck_activation_full_payment'; END IF;
  ELSE
    SELECT * INTO permission FROM temporary_access_permissions WHERE id=NEW.activation_director_admission_id FOR UPDATE;
    IF rights_open(sub.id,NEW.activated_at) OR permission.subscription_id IS DISTINCT FROM sub.id OR permission.approved_at>NEW.activated_at
      OR permission.valid_from>NEW.activated_at OR permission.valid_to<=NEW.activated_at
      OR (permission.revoked_at IS NOT NULL AND permission.revoked_at<=NEW.activated_at) THEN
      RAISE EXCEPTION 'Invalid or expired limited director admission' USING ERRCODE='23514', CONSTRAINT='ck_activation_limited_admission';
    END IF;
  END IF;
  RETURN NEW;
END $$;
-- The rest of the older guards change only in the words that name the confirmation.
DO $$
DECLARE body text;
BEGIN
  body := pg_get_functiondef('check_student_activation_director'::regproc);
  body := replace(body, 'SELECT r.confirmed_by_director_at,r.confirmed_by_director_id INTO', 'SELECT coalesce(r.confirmed_by_director_at,r.verified_at),coalesce(r.confirmed_by_director_id,r.verified_by_id) INTO');
  body := replace(body, 'role.code=''DIRECTOR''', '(role.code=''DIRECTOR'' OR (role.code=''MANAGER'' AND EXISTS(SELECT 1 FROM payment_receipts r WHERE r.id=NEW.activation_payment_confirmation_id AND r.executor_teacher_id IS NOT NULL)))');
  EXECUTE body;
  body := pg_get_functiondef('stu10_queue_payment'::regproc);
  body := replace(body, 'p.confirmed_by_director_id IS NOT NULL AND p.confirmed_by_director_at<=', 'coalesce(p.confirmed_by_director_at,p.verified_at)<=');
  body := replace(body, 'd.approved_by_director_id IS NOT NULL AND ', '');
  EXECUTE body;
  body := pg_get_functiondef('stu10_guard_source'::regproc);
  body := replace(body, 'd.approved_by_director_id IS NOT NULL AND p.confirmed_by_director_at<=NEW.occurred_at AND p.confirmed_by_director_id IS NOT NULL', 'coalesce(p.confirmed_by_director_at,p.verified_at)<=NEW.occurred_at');
  EXECUTE body;
  body := pg_get_functiondef('mgr04_operation_guard'::regproc);
  body := replace(body, 'NEW.type IN(''CREATE'',''RENEW'') AND NOT EXISTS(', 'NEW.type IN(''CREATE'',''RENEW'') AND NOT EXISTS(
    SELECT 1 FROM public.payment_distributions d JOIN public.payment_receipts receipt ON receipt.id=d.payment_id
      JOIN public.manager_subscription_periods p ON p.financial_subscription_id=d.subscription_id
      WHERE NEW.ledger_publication_id IS NULL AND d.id=NEW.distribution_id AND p.manager_subscription_id=NEW.subscription_id
        AND receipt.executor_teacher_id IS NOT NULL AND d.approved_at<=NEW.created_at AND receipt.verified_at<=NEW.created_at
  ) AND NOT EXISTS(');
  EXECUTE body;
END $$;
ALTER TABLE manager_subscription_operations DROP CONSTRAINT manager_subscription_operations_check,
  ADD CONSTRAINT manager_subscription_operations_check CHECK (CASE WHEN type IN ('CREATE','RENEW') THEN distribution_id IS NOT NULL
    ELSE distribution_id IS NULL AND ledger_publication_id IS NULL END);

CREATE INDEX ON discount_approvals (sale_condition_id);
CREATE INDEX ON discount_approvals (requested_by_id);
CREATE INDEX ON discount_approvals (decided_by_id);
CREATE INDEX ON subscriptions (executor_teacher_id);
CREATE INDEX ON subscriptions (contract_id);
CREATE INDEX ON payment_receipts (executor_teacher_id);
CREATE INDEX ON payment_receipts (requisites_id);
CREATE INDEX ON payment_receipts (payer_id);
CREATE INDEX ON payment_receipts (verified_by_id);
CREATE INDEX ON payment_distributions (approved_by_staff_id);
CREATE INDEX ON half_payment_approvals (approved_by_id);
CREATE INDEX ON paid_rights (retired_by_adjustment_id);

-- The API role: no DELETE anywhere, UPDATE only where a row has a later stage.
GRANT SELECT, INSERT ON discount_approvals, half_payment_approvals, paid_rights, receipt_cases, payment_revocations TO online_school_runtime;
GRANT UPDATE ON discount_approvals, paid_rights TO online_school_runtime;
GRANT UPDATE (rest_due_on) ON half_payment_approvals TO online_school_runtime;
GRANT UPDATE (director_required, resolved_by_id, resolved_at, resolution) ON receipt_cases TO online_school_runtime;

COMMIT;
