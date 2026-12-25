BEGIN;

-- The teacher owes the operator a commission for every used right.
CREATE TABLE commission_charges (
  id uuid PRIMARY KEY, teacher_id uuid NOT NULL REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, paid_right_id uuid NOT NULL REFERENCES paid_rights(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  lesson_occurrence_id uuid NOT NULL REFERENCES lesson_occurrences(id) ON DELETE RESTRICT ON UPDATE RESTRICT, consumption_id uuid REFERENCES entitlement_consumptions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reason text NOT NULL CHECK (reason IN ('LESSON','LATE_CANCELLATION','NO_SHOW','TEACHER_FAULT')), price numeric(20,4) NOT NULL,
  points integer NOT NULL CHECK (points BETWEEN 0 AND 10), share_basis "AccrualRateBasis" NOT NULL, share numeric(20,4) NOT NULL CHECK (share BETWEEN 0 AND 250),
  amount numeric(20,4) NOT NULL, currency varchar(3) NOT NULL DEFAULT 'MDL', terms_contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  financial_period_id uuid NOT NULL REFERENCES financial_periods(id) ON DELETE RESTRICT ON UPDATE RESTRICT, charged_at timestamptz(3) NOT NULL, reversed_by_id uuid UNIQUE,
  source_operation_id uuid NOT NULL UNIQUE, created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT ck_commission_amount CHECK (amount = price - share AND amount > 0),
  CONSTRAINT ck_commission_share CHECK (CASE WHEN reason IN ('LATE_CANCELLATION','NO_SHOW') THEN share_basis = 'FIXED_LATE_CANCELLATION' AND share = 200
    ELSE share_basis IN ('INDIVIDUAL_PROMISE','FINANCIAL_EXCEPTION') OR (share_basis = 'POINTS_LINEAR' AND share = 200 + 5 * points) END),
  CONSTRAINT ck_commission_source CHECK ((reason = 'TEACHER_FAULT') = (consumption_id IS NULL))
);
-- One commission per right: a lesson the teacher missed and later held is charged once.
CREATE UNIQUE INDEX uq_commission_right ON commission_charges (paid_right_id) WHERE reversed_by_id IS NULL;
CREATE INDEX ON commission_charges (teacher_id, financial_period_id);
CREATE TABLE commission_adjustments (
  id uuid PRIMARY KEY, charge_id uuid NOT NULL REFERENCES commission_charges(id) ON DELETE RESTRICT ON UPDATE RESTRICT, delta numeric(20,4) NOT NULL CHECK (delta <> 0), reason text NOT NULL CHECK (length(trim(reason)) > 0),
  financial_period_id uuid NOT NULL REFERENCES financial_periods(id) ON DELETE RESTRICT ON UPDATE RESTRICT, author_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, effective_at timestamptz(3) NOT NULL,
  source_operation_id uuid NOT NULL UNIQUE, created_at timestamptz(3) NOT NULL DEFAULT now()
);
ALTER TABLE commission_charges ADD FOREIGN KEY (reversed_by_id) REFERENCES commission_adjustments(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE TABLE commission_disputes (
  id uuid PRIMARY KEY, charge_id uuid NOT NULL REFERENCES commission_charges(id) ON DELETE RESTRICT ON UPDATE RESTRICT, reason text NOT NULL, opened_at timestamptz(3) NOT NULL,
  resolved_at timestamptz(3), resolved_by_id uuid REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, resolution text, adjustment_id uuid REFERENCES commission_adjustments(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  source_operation_id uuid NOT NULL UNIQUE, CHECK (num_nonnulls(resolved_at, resolved_by_id, resolution) IN (0, 3))
);
CREATE UNIQUE INDEX uq_open_commission_dispute ON commission_disputes (charge_id) WHERE resolved_at IS NULL;
CREATE TABLE commission_statements (
  id uuid PRIMARY KEY, teacher_id uuid NOT NULL REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, financial_period_id uuid NOT NULL REFERENCES financial_periods(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  charged numeric(20,4) NOT NULL, adjusted numeric(20,4) NOT NULL, disputed numeric(20,4) NOT NULL, published_at timestamptz(3) NOT NULL, answered_at timestamptz(3),
  source_operation_id uuid NOT NULL UNIQUE, UNIQUE (teacher_id, financial_period_id)
);
CREATE TABLE commission_payments (
  id uuid PRIMARY KEY, teacher_id uuid REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, amount numeric(20,4) NOT NULL CHECK (amount > 0), currency varchar(3) NOT NULL DEFAULT 'MDL',
  received_at timestamptz(3) NOT NULL, bank_operation_ref text NOT NULL UNIQUE, registered_by_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  confirmed_by_id uuid REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, confirmed_at timestamptz(3), source_operation_id uuid NOT NULL UNIQUE,
  created_at timestamptz(3) NOT NULL DEFAULT now(), CHECK (num_nonnulls(confirmed_by_id, confirmed_at) IN (0, 2)), CHECK (confirmed_at IS NULL OR teacher_id IS NOT NULL)
);
CREATE TABLE commission_payment_allocations (
  payment_id uuid NOT NULL REFERENCES commission_payments(id) ON DELETE RESTRICT ON UPDATE RESTRICT, statement_id uuid NOT NULL REFERENCES commission_statements(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  amount numeric(20,4) NOT NULL CHECK (amount > 0), PRIMARY KEY (payment_id, statement_id)
);

-- Points are counted once, on the first of the month. A mistake is corrected by the next version.
CREATE TABLE teacher_month_points (
  id uuid PRIMARY KEY, teacher_id uuid NOT NULL REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, month date NOT NULL,
  version integer NOT NULL CHECK (version > 0), eligible_months integer NOT NULL CHECK (eligible_months >= 0), active_students integer NOT NULL CHECK (active_students >= 0),
  tenure_points integer NOT NULL CHECK (tenure_points BETWEEN 0 AND 6), student_points integer NOT NULL CHECK (student_points BETWEEN 0 AND 4),
  reason text, author_id uuid REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT, calculated_at timestamptz(3) NOT NULL,
  source_operation_id uuid NOT NULL UNIQUE, UNIQUE (teacher_id, month, version),
  CONSTRAINT ck_month_points_month CHECK (month = date_trunc('month', month)::date),
  CONSTRAINT ck_month_points_values CHECK (tenure_points = least(6, eligible_months / 2) AND student_points = least(4, active_students / 2)),
  CONSTRAINT ck_month_points_correction CHECK (num_nonnulls(reason, author_id) = CASE WHEN version = 1 THEN 0 ELSE 2 END)
);
CREATE INDEX ON teacher_month_points (author_id);
CREATE TRIGGER trg_month_points_history BEFORE UPDATE OR DELETE ON teacher_month_points FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

CREATE FUNCTION guard_commission_charge() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE paid paid_rights; sub subscriptions; lesson lesson_occurrences; used entitlement_consumptions; terms contracts;
BEGIN
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND (OLD.reversed_by_id IS NOT NULL OR (to_jsonb(NEW) - 'reversed_by_id') <> (to_jsonb(OLD) - 'reversed_by_id')
    OR NOT EXISTS (SELECT 1 FROM commission_adjustments WHERE id = NEW.reversed_by_id AND charge_id = OLD.id))) THEN
    RAISE EXCEPTION 'Commission is corrected by a linked adjustment' USING ERRCODE='23514', CONSTRAINT='ck_commission_immutable';
  END IF;
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  SELECT * INTO paid FROM paid_rights WHERE id = NEW.paid_right_id FOR UPDATE;
  SELECT * INTO sub FROM subscriptions WHERE id = paid.subscription_id;
  SELECT * INTO lesson FROM lesson_occurrences WHERE id = NEW.lesson_occurrence_id;
  SELECT * INTO terms FROM contracts WHERE id = NEW.terms_contract_id;
  PERFORM t03_require_open_period(NEW.charged_at, NEW.financial_period_id);
  IF NEW.price <> paid.paid_price OR NEW.teacher_id <> sub.executor_teacher_id OR lesson.scheduled_teacher_id <> NEW.teacher_id
    OR lesson.enrollment_id <> sub.enrollment_id OR terms.kind <> 'TEACHER_OPERATOR' OR terms.teacher_id <> NEW.teacher_id THEN
    RAISE EXCEPTION 'Commission does not match its right' USING ERRCODE='23514', CONSTRAINT='ck_commission_scope';
  END IF;
  IF NEW.consumption_id IS NOT NULL THEN
    SELECT * INTO used FROM entitlement_consumptions WHERE id = NEW.consumption_id;
    IF used.paid_right_id IS DISTINCT FROM paid.id OR used.cancelled_at IS NOT NULL OR used.lesson_occurrence_id <> lesson.id
      OR used.basis::text <> (CASE NEW.reason WHEN 'LESSON' THEN 'CONFIRMED_LESSON' ELSE NEW.reason END) THEN
      RAISE EXCEPTION 'Commission needs the matching consumption' USING ERRCODE='23514', CONSTRAINT='ck_commission_consumption';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_commission_charge BEFORE INSERT OR UPDATE OR DELETE ON commission_charges FOR EACH ROW EXECUTE FUNCTION guard_commission_charge();
CREATE FUNCTION guard_commission_adjustment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total numeric;
BEGIN
  PERFORM t03_require_open_period(NEW.effective_at, NEW.financial_period_id);
  SELECT c.amount + coalesce((SELECT sum(delta) FROM commission_adjustments WHERE charge_id = c.id), 0) INTO total FROM commission_charges c WHERE c.id = NEW.charge_id FOR UPDATE;
  IF total + NEW.delta < 0 THEN RAISE EXCEPTION 'Commission cannot be negative' USING ERRCODE='23514', CONSTRAINT='ck_commission_nonnegative'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_commission_adjustment BEFORE INSERT ON commission_adjustments FOR EACH ROW EXECUTE FUNCTION guard_commission_adjustment();
CREATE TRIGGER trg_commission_adjustment_history BEFORE UPDATE OR DELETE ON commission_adjustments FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();
CREATE FUNCTION guard_commission_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.confirmed_at IS NOT NULL THEN RAISE EXCEPTION 'Confirmed receipt is immutable' USING ERRCODE='23514'; END IF;
  IF NEW.confirmed_at IS NOT NULL THEN PERFORM t03_assert_director(NEW.confirmed_by_id, NEW.confirmed_at); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_commission_payment BEFORE INSERT OR UPDATE ON commission_payments FOR EACH ROW EXECUTE FUNCTION guard_commission_payment();
CREATE FUNCTION guard_commission_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE money commission_payments; sheet commission_statements;
BEGIN
  SELECT * INTO money FROM commission_payments WHERE id = NEW.payment_id FOR UPDATE;
  SELECT * INTO sheet FROM commission_statements WHERE id = NEW.statement_id FOR UPDATE;
  IF money.confirmed_at IS NULL OR money.teacher_id <> sheet.teacher_id
    OR (SELECT coalesce(sum(amount),0) FROM commission_payment_allocations WHERE payment_id = money.id) + NEW.amount > money.amount
    OR (SELECT coalesce(sum(amount),0) FROM commission_payment_allocations WHERE statement_id = sheet.id) + NEW.amount > sheet.charged + sheet.adjusted THEN
    RAISE EXCEPTION 'Allocation exceeds the payment or the debt' USING ERRCODE='23514', CONSTRAINT='ck_commission_allocation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_commission_allocation BEFORE INSERT ON commission_payment_allocations FOR EACH ROW EXECUTE FUNCTION guard_commission_allocation();

-- Only the operator's own money reaches the ledger: a charge, its correction and the money received.
ALTER TABLE ledger_documents ADD COLUMN commission_charge_id uuid UNIQUE REFERENCES commission_charges(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD COLUMN commission_adjustment_id uuid UNIQUE REFERENCES commission_adjustments(id) ON DELETE RESTRICT ON UPDATE RESTRICT, ADD COLUMN commission_payment_id uuid UNIQUE REFERENCES commission_payments(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  DROP CONSTRAINT ck_ledger_document_source, ADD CONSTRAINT ck_ledger_document_source CHECK (num_nonnulls(payment_id, refund_id, accrual_id, payout_id, correction_of_document_id,
    distribution_id, consumption_id, refund_approval_id, refund_transfer_id, commission_charge_id, commission_adjustment_id, commission_payment_id) = 1 AND length(trim(basis)) > 0);
CREATE FUNCTION guard_commission_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE doc ledger_documents; expected numeric;
BEGIN
  SELECT * INTO doc FROM ledger_documents WHERE id = NEW.document_id;
  IF EXISTS (SELECT 1 FROM payment_receipts WHERE id = doc.payment_id AND executor_teacher_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM payment_distributions d JOIN payment_receipts p ON p.id = d.payment_id WHERE d.id = doc.distribution_id AND p.executor_teacher_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Family money is not the operator''s money' USING ERRCODE='23514', CONSTRAINT='ck_ledger_family_money';
  END IF;
  SELECT amount INTO expected FROM commission_charges WHERE id = doc.commission_charge_id;
  expected := coalesce(expected, (SELECT abs(delta) FROM commission_adjustments WHERE id = doc.commission_adjustment_id),
    (SELECT amount FROM commission_payments WHERE id = doc.commission_payment_id AND confirmed_at IS NOT NULL));
  IF num_nonnulls(doc.commission_charge_id, doc.commission_adjustment_id, doc.commission_payment_id) = 1 AND
    (SELECT sum(amount) FROM ledger_lines WHERE entry_id = NEW.id AND direction = 'DEBIT') IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'Entry differs from the commission' USING ERRCODE='23514', CONSTRAINT='ck_ledger_commission';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_commission_ledger BEFORE UPDATE ON ledger_entries FOR EACH ROW WHEN (NEW.published_at IS NOT NULL) EXECUTE FUNCTION guard_commission_ledger();

-- A dispute about a lesson paid to a teacher is settled by the returned commission, not by reversed revenue.
DO $$
DECLARE body text;
BEGIN
  body := pg_get_functiondef('mgr07_task_guard'::regproc);
  body := replace(body, 'AND c.id=NEW.original_consumption_id AND c.cancelled_at IS NOT NULL) THEN', 'AND c.id=NEW.original_consumption_id AND c.cancelled_at IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM public.ledger_entries e JOIN public.ledger_documents d ON d.id=e.document_id JOIN public.commission_charges ch ON ch.reversed_by_id=d.commission_adjustment_id WHERE e.id=NEW.ledger_publication_id AND e.published_at IS NOT NULL AND ch.consumption_id=NEW.original_consumption_id) THEN');
  EXECUTE body;
  body := pg_get_functiondef('mgr08_guard_source'::regproc);
  body := replace(body, 't.ledger_publication_id IS NOT NULL)', '(t.ledger_publication_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.entitlement_consumptions c WHERE c.id=t.original_consumption_id AND c.paid_right_id IS NOT NULL)))');
  body := replace(body, 'p.confirmed_by_director_at<=NEW.occurred_at AND p.confirmed_by_director_id IS NOT NULL', 'coalesce(p.confirmed_by_director_at,p.verified_at)<=NEW.occurred_at');
  EXECUTE body;
END $$;

-- The API role: no DELETE anywhere, UPDATE only where a row has a later stage.
CREATE INDEX ON commission_charges (paid_right_id);
CREATE INDEX ON commission_charges (lesson_occurrence_id);
CREATE INDEX ON commission_charges (consumption_id);
CREATE INDEX ON commission_charges (terms_contract_id);
CREATE INDEX ON commission_charges (financial_period_id);
CREATE INDEX ON commission_adjustments (charge_id);
CREATE INDEX ON commission_adjustments (financial_period_id);
CREATE INDEX ON commission_adjustments (author_id);
CREATE INDEX ON commission_disputes (charge_id);
CREATE INDEX ON commission_disputes (resolved_by_id);
CREATE INDEX ON commission_disputes (adjustment_id);
CREATE INDEX ON commission_statements (financial_period_id);
CREATE INDEX ON commission_payments (teacher_id);
CREATE INDEX ON commission_payments (registered_by_id);
CREATE INDEX ON commission_payments (confirmed_by_id);
CREATE INDEX ON commission_payment_allocations (statement_id);
GRANT SELECT, INSERT ON teacher_month_points, commission_charges, commission_adjustments, commission_disputes, commission_statements, commission_payments, commission_payment_allocations TO online_school_runtime;
GRANT UPDATE ON commission_charges, commission_disputes, commission_statements, commission_payments TO online_school_runtime;

COMMIT;
