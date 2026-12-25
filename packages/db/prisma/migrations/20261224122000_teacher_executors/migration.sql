BEGIN;

-- The family pays the teacher, so his standing and his account are checked before anything is sold.
-- A row is submitted, decided once by a director and later closed by the next verified row. Nothing is rewritten.
CREATE FUNCTION guard_teacher_paper() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  deciding text[] := ARRAY['decision', 'decided_by_id', 'decided_at', 'decision_reason', 'valid_from', 'check_due_on'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.decision IS NOT NULL OR NEW.valid_to IS NOT NULL THEN
      RAISE EXCEPTION 'Submitted first, decided later' USING ERRCODE = '23514', CONSTRAINT = 'ck_teacher_paper_stage';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' OR NOT (
    (OLD.decision IS NULL AND NEW.decision IS NULL AND to_jsonb(OLD)->>'teacher_confirmed_at' IS NULL
      AND to_jsonb(NEW) - 'teacher_confirmed_at' = to_jsonb(OLD) - 'teacher_confirmed_at') OR
    (OLD.decision IS NULL AND NEW.decision IS NOT NULL AND NEW.valid_to IS NULL AND to_jsonb(NEW) - deciding = to_jsonb(OLD) - deciding)
    OR (OLD.decision = 'VERIFIED' AND OLD.valid_to IS NULL AND NEW.valid_to IS NOT NULL
      AND to_jsonb(NEW) - 'valid_to' = to_jsonb(OLD) - 'valid_to')
  ) THEN
    RAISE EXCEPTION 'A checked record is final' USING ERRCODE = '23514', CONSTRAINT = 'ck_teacher_paper_final';
  END IF;
  IF OLD.decision IS NULL AND NEW.decision IS NOT NULL THEN PERFORM t03_assert_director(NEW.decided_by_id, NEW.decided_at); END IF;
  RETURN NEW;
END $$;

CREATE TABLE teacher_executor_statuses (
  id uuid NOT NULL,
  teacher_id uuid NOT NULL,
  legal_form text NOT NULL,
  activity text NOT NULL,
  registration_number text,
  document_id uuid,
  check_due_on date,
  submitted_by_id uuid NOT NULL,
  decision text,
  decided_by_id uuid,
  decided_at timestamptz(3),
  decision_reason text,
  valid_from timestamptz(3),
  valid_to timestamptz(3),
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT teacher_executor_statuses_pkey PRIMARY KEY (id),
  CONSTRAINT fk_executor_status_teacher FOREIGN KEY (teacher_id) REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_executor_status_author FOREIGN KEY (submitted_by_id) REFERENCES auth_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_executor_status_decider FOREIGN KEY (decided_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_executor_status_document FOREIGN KEY (document_id) REFERENCES private_documents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_executor_status_text CHECK (length(trim(legal_form)) > 0 AND length(trim(activity)) > 0),
  CONSTRAINT ck_executor_status_due CHECK ((check_due_on IS NOT NULL) = (valid_from IS NOT NULL)),
  CONSTRAINT ck_executor_status_decision CHECK (num_nonnulls(decision, decided_by_id, decided_at) IN (0, 3)
    AND (decision IS NULL OR decision IN ('VERIFIED', 'REJECTED'))
    AND (decision IS DISTINCT FROM 'REJECTED' OR length(trim(coalesce(decision_reason, ''))) > 0)),
  CONSTRAINT ck_executor_status_period CHECK ((valid_from IS NOT NULL) = (decision IS NOT DISTINCT FROM 'VERIFIED')
    AND (valid_to IS NULL OR (valid_from IS NOT NULL AND valid_to > valid_from))),
  CONSTRAINT ex_executor_status_period EXCLUDE USING gist (teacher_id WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&) WHERE (valid_from IS NOT NULL)
);
CREATE UNIQUE INDEX teacher_executor_statuses_source_operation_id_key ON teacher_executor_statuses (source_operation_id);
CREATE UNIQUE INDEX uq_executor_status_pending ON teacher_executor_statuses (teacher_id) WHERE decision IS NULL;
CREATE INDEX teacher_executor_statuses_teacher_id_created_at_idx ON teacher_executor_statuses (teacher_id, created_at);
CREATE INDEX teacher_executor_statuses_submitted_by_id_idx ON teacher_executor_statuses (submitted_by_id);
CREATE INDEX teacher_executor_statuses_decided_by_id_idx ON teacher_executor_statuses (decided_by_id);
CREATE TRIGGER trg_executor_status BEFORE INSERT OR UPDATE OR DELETE ON teacher_executor_statuses FOR EACH ROW EXECUTE FUNCTION guard_teacher_paper();
CREATE UNIQUE INDEX teacher_executor_statuses_document_id_key ON teacher_executor_statuses (document_id);

CREATE TABLE teacher_requisites (
  id uuid NOT NULL,
  teacher_id uuid NOT NULL,
  beneficiary_name text NOT NULL,
  account_number text NOT NULL,
  bank_name text NOT NULL,
  teacher_confirmed_at timestamptz(3),
  submitted_by_id uuid NOT NULL,
  decision text,
  decided_by_id uuid,
  decided_at timestamptz(3),
  decision_reason text,
  valid_from timestamptz(3),
  valid_to timestamptz(3),
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT teacher_requisites_pkey PRIMARY KEY (id),
  CONSTRAINT fk_teacher_requisites_teacher FOREIGN KEY (teacher_id) REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_teacher_requisites_author FOREIGN KEY (submitted_by_id) REFERENCES auth_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_teacher_requisites_decider FOREIGN KEY (decided_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_teacher_requisites_text CHECK (length(trim(beneficiary_name)) > 0 AND length(trim(bank_name)) > 0
    AND account_number ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
  -- Money may not be redirected by the staff alone: the teacher confirms an account from the own session.
  CONSTRAINT ck_teacher_requisites_confirmed CHECK (decision IS DISTINCT FROM 'VERIFIED' OR teacher_confirmed_at IS NOT NULL),
  CONSTRAINT ck_teacher_requisites_decision CHECK (num_nonnulls(decision, decided_by_id, decided_at) IN (0, 3)
    AND (decision IS NULL OR decision IN ('VERIFIED', 'REJECTED'))
    AND (decision IS DISTINCT FROM 'REJECTED' OR length(trim(coalesce(decision_reason, ''))) > 0)),
  CONSTRAINT ck_teacher_requisites_period CHECK ((valid_from IS NOT NULL) = (decision IS NOT DISTINCT FROM 'VERIFIED')
    AND (valid_to IS NULL OR (valid_from IS NOT NULL AND valid_to > valid_from))),
  CONSTRAINT ex_teacher_requisites_period EXCLUDE USING gist (teacher_id WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&) WHERE (valid_from IS NOT NULL)
);
CREATE UNIQUE INDEX teacher_requisites_source_operation_id_key ON teacher_requisites (source_operation_id);
CREATE UNIQUE INDEX uq_teacher_requisites_pending ON teacher_requisites (teacher_id) WHERE decision IS NULL;
CREATE INDEX teacher_requisites_teacher_id_created_at_idx ON teacher_requisites (teacher_id, created_at);
CREATE INDEX teacher_requisites_submitted_by_id_idx ON teacher_requisites (submitted_by_id);
CREATE INDEX teacher_requisites_decided_by_id_idx ON teacher_requisites (decided_by_id);
CREATE TRIGGER trg_teacher_requisites BEFORE INSERT OR UPDATE OR DELETE ON teacher_requisites FOR EACH ROW EXECUTE FUNCTION guard_teacher_paper();

GRANT SELECT, INSERT ON teacher_executor_statuses, teacher_requisites TO online_school_runtime;
GRANT UPDATE (decision, decided_by_id, decided_at, decision_reason, valid_from, valid_to, check_due_on) ON teacher_executor_statuses TO online_school_runtime;
GRANT UPDATE (decision, decided_by_id, decided_at, decision_reason, valid_from, valid_to, teacher_confirmed_at) ON teacher_requisites TO online_school_runtime;

COMMIT;
