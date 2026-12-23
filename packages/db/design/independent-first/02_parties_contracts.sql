-- Draft. Who the parties are, what they signed and where the signed file is.
CREATE TABLE operator_versions (
  id uuid PRIMARY KEY, legal_name text NOT NULL, legal_form text NOT NULL,
  valid_from timestamptz(3) NOT NULL, valid_to timestamptz(3), source_operation_id uuid NOT NULL UNIQUE,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  EXCLUDE USING gist (tstzrange(valid_from, valid_to) WITH &&)
);
-- Receipts, contracts, applications. The bytes live in closed storage, never behind a public link.
CREATE TABLE private_documents (
  id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('CONTRACT','RECEIPT','APPLICATION','REFUND_PROOF','CONSENT','EXECUTOR_STATUS')),
  storage_key text NOT NULL UNIQUE, sha256 char(64) NOT NULL, mime_type text NOT NULL, size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  uploaded_by_account_id uuid NOT NULL REFERENCES auth_accounts(id), replaces_id uuid UNIQUE REFERENCES private_documents(id),
  erased_at timestamptz(3), source_operation_id uuid NOT NULL UNIQUE, created_at timestamptz(3) NOT NULL DEFAULT now()
);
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
CREATE TABLE contract_revisions (
  id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('TEACHER_OPERATOR','TEACHER_FAMILY','PLATFORM_TERMS','DATA_CONSENT')),
  revision text NOT NULL, locale text NOT NULL CHECK (locale IN ('ro','ru')), published_at timestamptz(3) NOT NULL,
  UNIQUE (kind, revision, locale), UNIQUE (id, kind)
);
CREATE TABLE contracts (
  id uuid PRIMARY KEY, kind text NOT NULL, revision_id uuid NOT NULL, operator_version_id uuid REFERENCES operator_versions(id),
  teacher_id uuid REFERENCES teacher_accounts(id), representative_id uuid REFERENCES representatives(id), student_id uuid REFERENCES students(id),
  document_id uuid NOT NULL REFERENCES private_documents(id), signed_on date NOT NULL, valid_from timestamptz(3) NOT NULL,
  ended_at timestamptz(3), end_reason text, checked_by_id uuid NOT NULL REFERENCES staff_accounts(id),
  source_operation_id uuid NOT NULL UNIQUE, created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (revision_id, kind) REFERENCES contract_revisions(id, kind),
  CHECK (num_nonnulls(ended_at, end_reason) IN (0, 2)),
  CONSTRAINT ck_contract_parties CHECK (CASE kind
    WHEN 'TEACHER_OPERATOR' THEN num_nonnulls(teacher_id, operator_version_id) = 2 AND num_nonnulls(representative_id, student_id) = 0
    WHEN 'TEACHER_FAMILY' THEN num_nonnulls(teacher_id, representative_id, student_id) = 3 AND operator_version_id IS NULL
    ELSE num_nonnulls(operator_version_id, representative_id, student_id) = 3 AND teacher_id IS NULL END)
);
CREATE INDEX ON contracts (student_id); CREATE INDEX ON contracts (teacher_id); CREATE INDEX ON contracts (representative_id);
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
GRANT SELECT, INSERT ON operator_versions, private_documents, teacher_executor_statuses, teacher_requisites, contract_revisions, contracts, representative_actions TO online_school_runtime;
GRANT UPDATE ON operator_versions, private_documents, teacher_executor_statuses, teacher_requisites, contracts TO online_school_runtime;
