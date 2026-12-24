BEGIN;

-- Teachers who worked before keep working; everybody invited through the platform is admitted first.
ALTER TABLE teacher_accounts ADD COLUMN admission_required boolean NOT NULL DEFAULT false;

CREATE TABLE teacher_candidates (
  id uuid NOT NULL,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text,
  experience text,
  responsible_id uuid NOT NULL,
  decision text,
  decided_by_id uuid,
  decided_at timestamptz(3),
  decision_reason text,
  teacher_id uuid,
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT teacher_candidates_pkey PRIMARY KEY (id),
  CONSTRAINT fk_teacher_candidate_responsible FOREIGN KEY (responsible_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_teacher_candidate_decider FOREIGN KEY (decided_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_teacher_candidate_teacher FOREIGN KEY (teacher_id) REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_teacher_candidate_contact CHECK (length(trim(full_name)) > 0 AND email = lower(trim(email))),
  CONSTRAINT ck_teacher_candidate_decision CHECK (num_nonnulls(decision, decided_by_id, decided_at) IN (0, 3)
    AND (decision IS NULL OR decision IN ('ACCEPTED', 'REJECTED'))
    AND (decision IS DISTINCT FROM 'REJECTED' OR length(trim(coalesce(decision_reason, ''))) > 0)
    AND (teacher_id IS NULL OR decision IS NOT DISTINCT FROM 'ACCEPTED'))
);
CREATE UNIQUE INDEX teacher_candidates_source_operation_id_key ON teacher_candidates (source_operation_id);
CREATE UNIQUE INDEX teacher_candidates_teacher_id_key ON teacher_candidates (teacher_id);
CREATE UNIQUE INDEX uq_teacher_candidate_open ON teacher_candidates (email) WHERE decision IS NULL;
CREATE INDEX teacher_candidates_email_idx ON teacher_candidates (email);
CREATE INDEX teacher_candidates_responsible_id_idx ON teacher_candidates (responsible_id);
CREATE INDEX teacher_candidates_decided_by_id_idx ON teacher_candidates (decided_by_id);

CREATE TABLE teacher_candidate_subjects (
  candidate_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  CONSTRAINT teacher_candidate_subjects_pkey PRIMARY KEY (candidate_id, subject_id),
  CONSTRAINT fk_candidate_subject_candidate FOREIGN KEY (candidate_id) REFERENCES teacher_candidates(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_candidate_subject_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX teacher_candidate_subjects_subject_id_idx ON teacher_candidate_subjects (subject_id);

-- Results only. Papers of a candidate are looked at, not stored.
CREATE TABLE teacher_candidate_steps (
  id uuid NOT NULL,
  candidate_id uuid NOT NULL,
  step text NOT NULL,
  passed boolean NOT NULL,
  note text NOT NULL,
  held_at timestamptz(3) NOT NULL,
  recorded_by_id uuid NOT NULL,
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT teacher_candidate_steps_pkey PRIMARY KEY (id),
  CONSTRAINT fk_candidate_step_candidate FOREIGN KEY (candidate_id) REFERENCES teacher_candidates(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_candidate_step_author FOREIGN KEY (recorded_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_candidate_step CHECK (step IN ('DOCUMENTS', 'INTERVIEW', 'DEMO_LESSON') AND length(trim(note)) > 0)
);
CREATE UNIQUE INDEX teacher_candidate_steps_source_operation_id_key ON teacher_candidate_steps (source_operation_id);
CREATE INDEX teacher_candidate_steps_candidate_id_created_at_idx ON teacher_candidate_steps (candidate_id, created_at);
CREATE INDEX teacher_candidate_steps_recorded_by_id_idx ON teacher_candidate_steps (recorded_by_id);
CREATE TRIGGER trg_candidate_step_history BEFORE UPDATE OR DELETE ON teacher_candidate_steps FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

CREATE FUNCTION guard_teacher_candidate() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE deciding text[] := ARRAY['decision', 'decided_by_id', 'decided_at', 'decision_reason'];
BEGIN
  IF NOT (
    (OLD.decision IS NULL AND NEW.decision IS NOT NULL AND to_jsonb(NEW) - deciding = to_jsonb(OLD) - deciding)
    OR (OLD.decision = 'ACCEPTED' AND OLD.teacher_id IS NULL AND NEW.teacher_id IS NOT NULL
      AND to_jsonb(NEW) - 'teacher_id' = to_jsonb(OLD) - 'teacher_id')
  ) THEN
    RAISE EXCEPTION 'A decided application is final' USING ERRCODE = '23514', CONSTRAINT = 'ck_teacher_candidate_final';
  END IF;
  IF OLD.decision IS NULL THEN PERFORM t03_assert_director(NEW.decided_by_id, NEW.decided_at); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_teacher_candidate BEFORE UPDATE ON teacher_candidates FOR EACH ROW EXECUTE FUNCTION guard_teacher_candidate();

CREATE TABLE teacher_admissions (
  id uuid NOT NULL,
  teacher_id uuid NOT NULL,
  executor_status_id uuid NOT NULL,
  requisites_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  note text,
  admitted_by_id uuid NOT NULL,
  admitted_at timestamptz(3) NOT NULL,
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT teacher_admissions_pkey PRIMARY KEY (id),
  CONSTRAINT fk_teacher_admission_teacher FOREIGN KEY (teacher_id) REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_teacher_admission_status FOREIGN KEY (executor_status_id) REFERENCES teacher_executor_statuses(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_teacher_admission_requisites FOREIGN KEY (requisites_id) REFERENCES teacher_requisites(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_teacher_admission_contract FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_teacher_admission_director FOREIGN KEY (admitted_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX teacher_admissions_teacher_id_key ON teacher_admissions (teacher_id);
CREATE UNIQUE INDEX teacher_admissions_source_operation_id_key ON teacher_admissions (source_operation_id);
CREATE INDEX teacher_admissions_executor_status_id_idx ON teacher_admissions (executor_status_id);
CREATE INDEX teacher_admissions_requisites_id_idx ON teacher_admissions (requisites_id);
CREATE INDEX teacher_admissions_contract_id_idx ON teacher_admissions (contract_id);
CREATE INDEX teacher_admissions_admitted_by_id_idx ON teacher_admissions (admitted_by_id);

CREATE FUNCTION guard_teacher_admission() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM t03_assert_director(NEW.admitted_by_id, NEW.admitted_at);
  IF NOT EXISTS (SELECT 1 FROM teacher_executor_statuses WHERE id = NEW.executor_status_id AND teacher_id = NEW.teacher_id
      AND valid_from <= NEW.admitted_at AND valid_to IS NULL AND check_due_on >= (NEW.admitted_at AT TIME ZONE 'Europe/Chisinau')::date)
    OR NOT EXISTS (SELECT 1 FROM teacher_requisites WHERE id = NEW.requisites_id AND teacher_id = NEW.teacher_id
      AND valid_from <= NEW.admitted_at AND valid_to IS NULL)
    OR NOT EXISTS (SELECT 1 FROM contracts WHERE id = NEW.contract_id AND teacher_id = NEW.teacher_id
      AND kind = 'TEACHER_OPERATOR' AND ended_at IS NULL) THEN
    RAISE EXCEPTION 'Checked standing, account and contract are required' USING ERRCODE = '23514', CONSTRAINT = 'ck_teacher_admission_basis';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_teacher_admission BEFORE INSERT ON teacher_admissions FOR EACH ROW EXECUTE FUNCTION guard_teacher_admission();
CREATE TRIGGER trg_teacher_admission_history BEFORE UPDATE OR DELETE ON teacher_admissions FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

-- No pupil and no lesson before the admission, whatever command asks for it.
CREATE FUNCTION guard_admitted_teacher() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM teacher_accounts t WHERE t.id = NEW.teacher_id AND t.admission_required
    AND NOT EXISTS (SELECT 1 FROM teacher_admissions a WHERE a.teacher_id = t.id)) THEN
    RAISE EXCEPTION 'The teacher is not admitted yet' USING ERRCODE = '23514', CONSTRAINT = 'ck_teacher_admitted';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_assignment_admitted BEFORE INSERT ON teaching_assignments FOR EACH ROW EXECUTE FUNCTION guard_admitted_teacher();

GRANT INSERT (admission_required) ON teacher_accounts TO online_school_runtime;
GRANT SELECT, INSERT ON teacher_candidates, teacher_candidate_subjects, teacher_candidate_steps, teacher_admissions TO online_school_runtime;
GRANT UPDATE (decision, decided_by_id, decided_at, decision_reason, teacher_id) ON teacher_candidates TO online_school_runtime;

COMMIT;
