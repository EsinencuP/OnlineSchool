-- Draft. Who receives the money and what the adult did. Operator versions, contracts and signed files are
-- migrations already.
CREATE TABLE teacher_executor_statuses (
  id uuid PRIMARY KEY, teacher_id uuid NOT NULL REFERENCES teacher_accounts(id), legal_form text NOT NULL,
  document_id uuid REFERENCES private_documents(id), verified_by_id uuid REFERENCES staff_accounts(id), verified_at timestamptz(3),
  valid_from timestamptz(3) NOT NULL, valid_to timestamptz(3), source_operation_id uuid NOT NULL UNIQUE,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(verified_by_id, verified_at) IN (0, 2)), CHECK (valid_to IS NULL OR valid_to > valid_from),
  EXCLUDE USING gist (teacher_id WITH =, tstzrange(valid_from, valid_to) WITH &&)
);
CREATE TABLE teacher_requisites (
  id uuid PRIMARY KEY, teacher_id uuid NOT NULL REFERENCES teacher_accounts(id), beneficiary_name text NOT NULL, account_number text NOT NULL,
  bank_name text NOT NULL, verified_by_id uuid REFERENCES staff_accounts(id), verified_at timestamptz(3),
  valid_from timestamptz(3) NOT NULL, valid_to timestamptz(3), source_operation_id uuid NOT NULL UNIQUE,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(verified_by_id, verified_at) IN (0, 2)), CHECK (valid_to IS NULL OR valid_to > valid_from),
  EXCLUDE USING gist (teacher_id WITH =, tstzrange(valid_from, valid_to) WITH &&)
);
-- One line per action of the adult that the manager received (docs/platform-rules.md).
CREATE TABLE representative_actions (
  id uuid PRIMARY KEY, student_id uuid NOT NULL REFERENCES students(id), representative_id uuid NOT NULL REFERENCES representatives(id),
  kind text NOT NULL CHECK (length(trim(kind)) > 0), received_at timestamptz(3) NOT NULL, channel text NOT NULL, details jsonb NOT NULL DEFAULT '{}',
  document_id uuid REFERENCES private_documents(id), lesson_occurrence_id uuid REFERENCES lesson_occurrences(id),
  corrects_id uuid UNIQUE REFERENCES representative_actions(id), recorded_by_id uuid NOT NULL REFERENCES staff_accounts(id),
  recorded_at timestamptz(3) NOT NULL DEFAULT now(), source_operation_id uuid NOT NULL UNIQUE,
  CHECK (received_at <= recorded_at)
);
CREATE INDEX ON representative_actions (student_id, received_at);
CREATE TRIGGER trg_action_history BEFORE UPDATE OR DELETE ON representative_actions FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

-- The API role: no DELETE anywhere, UPDATE only where a row has a later stage.
GRANT SELECT, INSERT ON teacher_executor_statuses, teacher_requisites, representative_actions TO online_school_runtime;
GRANT UPDATE ON teacher_executor_statuses, teacher_requisites TO online_school_runtime;
