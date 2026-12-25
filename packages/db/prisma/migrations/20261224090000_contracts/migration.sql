BEGIN;

-- Who the operator was on a given day, which text was signed, by whom and where the signed file is.
-- A new operator or a new text changes only later contracts: every contract keeps its own side and revision.
CREATE TYPE contract_kind AS ENUM ('TEACHER_OPERATOR', 'TEACHER_FAMILY', 'PLATFORM_TERMS', 'DATA_CONSENT');
CREATE TYPE private_document_kind AS ENUM ('CONTRACT', 'CONSENT', 'EXECUTOR_STATUS', 'RECEIPT', 'APPLICATION', 'REFUND_PROOF');

CREATE TABLE operator_versions (
  id uuid NOT NULL,
  legal_name text NOT NULL,
  legal_form text NOT NULL,
  registration_number text,
  valid_from timestamptz(3) NOT NULL,
  valid_to timestamptz(3),
  published_by_id uuid NOT NULL,
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT operator_versions_pkey PRIMARY KEY (id),
  CONSTRAINT fk_operator_version_publisher FOREIGN KEY (published_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_operator_version_name CHECK (length(trim(legal_name)) > 0 AND length(trim(legal_form)) > 0),
  CONSTRAINT ck_operator_version_period CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT ex_operator_version_period EXCLUDE USING gist (tstzrange(valid_from, valid_to, '[)') WITH &&)
);
CREATE UNIQUE INDEX operator_versions_source_operation_id_key ON operator_versions (source_operation_id);
CREATE INDEX operator_versions_published_by_id_idx ON operator_versions (published_by_id);

CREATE TABLE contract_revisions (
  id uuid NOT NULL,
  kind contract_kind NOT NULL,
  revision text NOT NULL,
  locale varchar(2) NOT NULL,
  published_at timestamptz(3) NOT NULL,
  published_by_id uuid NOT NULL,
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT contract_revisions_pkey PRIMARY KEY (id),
  CONSTRAINT fk_contract_revision_publisher FOREIGN KEY (published_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_contract_revision_text CHECK (length(trim(revision)) > 0 AND locale IN ('ro', 'ru'))
);
CREATE UNIQUE INDEX contract_revisions_kind_revision_locale_key ON contract_revisions (kind, revision, locale);
CREATE UNIQUE INDEX contract_revisions_id_kind_key ON contract_revisions (id, kind);
CREATE UNIQUE INDEX contract_revisions_source_operation_id_key ON contract_revisions (source_operation_id);
CREATE INDEX contract_revisions_published_by_id_idx ON contract_revisions (published_by_id);
CREATE TRIGGER trg_contract_revision_history BEFORE UPDATE OR DELETE ON contract_revisions FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

-- The bytes live in the private storage next to materials and homework; this row says what the file is.
CREATE TABLE private_documents (
  id uuid NOT NULL,
  kind private_document_kind NOT NULL,
  staging_key text NOT NULL,
  expires_at timestamptz(3) NOT NULL,
  confirmed_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT private_documents_pkey PRIMARY KEY (id),
  CONSTRAINT fk_private_document_file FOREIGN KEY (id) REFERENCES s3_objects(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_private_document_staging CHECK (staging_key = 'documents/incoming/' || id::text)
);
CREATE UNIQUE INDEX private_documents_staging_key_key ON private_documents (staging_key);
CREATE INDEX private_documents_expires_at_id_idx ON private_documents (expires_at, id);

CREATE TABLE contracts (
  id uuid NOT NULL,
  kind contract_kind NOT NULL,
  revision_id uuid NOT NULL,
  operator_version_id uuid,
  teacher_id uuid,
  representative_id uuid,
  student_id uuid,
  document_id uuid NOT NULL,
  signed_on date NOT NULL,
  valid_from timestamptz(3) NOT NULL,
  checked_by_id uuid NOT NULL,
  ended_at timestamptz(3),
  end_reason text,
  ended_by_id uuid,
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT contracts_pkey PRIMARY KEY (id),
  CONSTRAINT fk_contract_revision FOREIGN KEY (revision_id, kind) REFERENCES contract_revisions(id, kind) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_contract_operator FOREIGN KEY (operator_version_id) REFERENCES operator_versions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_contract_teacher FOREIGN KEY (teacher_id) REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_contract_representative FOREIGN KEY (representative_id) REFERENCES representatives(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_contract_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_contract_document FOREIGN KEY (document_id) REFERENCES private_documents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_contract_checker FOREIGN KEY (checked_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_contract_ender FOREIGN KEY (ended_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_contract_parties CHECK (CASE kind
    WHEN 'TEACHER_OPERATOR' THEN num_nonnulls(teacher_id, operator_version_id) = 2 AND num_nonnulls(representative_id, student_id) = 0
    WHEN 'TEACHER_FAMILY' THEN num_nonnulls(teacher_id, representative_id, student_id) = 3 AND operator_version_id IS NULL
    ELSE num_nonnulls(operator_version_id, representative_id, student_id) = 3 AND teacher_id IS NULL END),
  CONSTRAINT ck_contract_end CHECK (num_nonnulls(ended_at, end_reason, ended_by_id) IN (0, 3) AND (ended_at IS NULL OR ended_at >= valid_from))
);
CREATE UNIQUE INDEX contracts_source_operation_id_key ON contracts (source_operation_id);
-- One file belongs to one contract, so access to a file never reaches beyond its own sides.
CREATE UNIQUE INDEX contracts_document_id_key ON contracts (document_id);
CREATE INDEX contracts_revision_id_kind_idx ON contracts (revision_id, kind);
CREATE INDEX contracts_operator_version_id_idx ON contracts (operator_version_id);
CREATE INDEX contracts_teacher_id_idx ON contracts (teacher_id);
CREATE INDEX contracts_representative_id_idx ON contracts (representative_id);
CREATE INDEX contracts_student_id_idx ON contracts (student_id);
CREATE INDEX contracts_checked_by_id_idx ON contracts (checked_by_id);
CREATE INDEX contracts_ended_by_id_idx ON contracts (ended_by_id);
-- The same sides hold one open contract of a kind. Another operator version is another side.
CREATE UNIQUE INDEX uq_contract_open_operator ON contracts (teacher_id, operator_version_id)
  WHERE kind = 'TEACHER_OPERATOR' AND ended_at IS NULL;
CREATE UNIQUE INDEX uq_contract_open_family ON contracts (teacher_id, student_id, representative_id)
  WHERE kind = 'TEACHER_FAMILY' AND ended_at IS NULL;
CREATE UNIQUE INDEX uq_contract_open_platform ON contracts (kind, student_id, representative_id, operator_version_id)
  WHERE kind IN ('PLATFORM_TERMS', 'DATA_CONSENT') AND ended_at IS NULL;

-- A version is closed once by the next one, never rewritten, and not behind the back of its own contracts.
CREATE FUNCTION guard_operator_version() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.valid_to IS NOT NULL OR NEW.valid_to IS NULL
    OR to_jsonb(NEW) - 'valid_to' IS DISTINCT FROM to_jsonb(OLD) - 'valid_to' THEN
    RAISE EXCEPTION 'Operator version is final' USING ERRCODE = '23514', CONSTRAINT = 'ck_operator_version_final';
  END IF;
  IF EXISTS (SELECT 1 FROM contracts WHERE operator_version_id = NEW.id AND valid_from >= NEW.valid_to) THEN
    RAISE EXCEPTION 'Contracts of this operator start later' USING ERRCODE = '23514', CONSTRAINT = 'ck_operator_version_used';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_operator_version BEFORE UPDATE ON operator_versions FOR EACH ROW EXECUTE FUNCTION guard_operator_version();

CREATE FUNCTION guard_private_document() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.confirmed_at IS NOT NULL
    OR to_jsonb(NEW) - 'confirmed_at' IS DISTINCT FROM to_jsonb(OLD) - 'confirmed_at') THEN
    RAISE EXCEPTION 'A stored document is never replaced' USING ERRCODE = '23514', CONSTRAINT = 'ck_private_document_final';
  END IF;
  IF NEW.confirmed_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM s3_objects WHERE id = NEW.id AND status = 'VERIFIED' AND sha256 IS NOT NULL) THEN
    RAISE EXCEPTION 'The file is not verified' USING ERRCODE = '23514', CONSTRAINT = 'ck_private_document_verified';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_private_document BEFORE INSERT OR UPDATE ON private_documents FOR EACH ROW EXECUTE FUNCTION guard_private_document();

CREATE FUNCTION guard_contract() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE side operator_versions; terms contract_revisions;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL
      OR to_jsonb(NEW) - ARRAY['ended_at', 'end_reason', 'ended_by_id']
        IS DISTINCT FROM to_jsonb(OLD) - ARRAY['ended_at', 'end_reason', 'ended_by_id'] THEN
      RAISE EXCEPTION 'A signed contract is final' USING ERRCODE = '23514', CONSTRAINT = 'ck_contract_final';
    END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO terms FROM contract_revisions WHERE id = NEW.revision_id;
  IF NEW.signed_on < (terms.published_at AT TIME ZONE 'Europe/Chisinau')::date
    OR NEW.signed_on > (NEW.valid_from AT TIME ZONE 'Europe/Chisinau')::date THEN
    RAISE EXCEPTION 'Signed before the text existed or after the contract starts' USING ERRCODE = '23514', CONSTRAINT = 'ck_contract_dates';
  END IF;
  IF NEW.operator_version_id IS NOT NULL THEN
    SELECT * INTO side FROM operator_versions WHERE id = NEW.operator_version_id FOR SHARE;
    IF NEW.valid_from < side.valid_from OR NEW.valid_from >= side.valid_to THEN
      RAISE EXCEPTION 'Another operator acts on that day' USING ERRCODE = '23514', CONSTRAINT = 'ck_contract_operator';
    END IF;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM private_documents WHERE id = NEW.document_id AND confirmed_at IS NOT NULL
      AND kind = (CASE NEW.kind WHEN 'DATA_CONSENT' THEN 'CONSENT' ELSE 'CONTRACT' END)::private_document_kind
  ) THEN
    RAISE EXCEPTION 'The signed file is missing' USING ERRCODE = '23514', CONSTRAINT = 'ck_contract_document';
  END IF;
  IF NEW.representative_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM student_representative_links WHERE student_id = NEW.student_id AND representative_id = NEW.representative_id
      AND verification_status = 'VERIFIED' AND role IN ('PARENT', 'LEGAL_GUARDIAN')
      AND valid_from <= clock_timestamp() AND (valid_to IS NULL OR valid_to > clock_timestamp())
  ) THEN
    RAISE EXCEPTION 'The adult is not a verified legal representative' USING ERRCODE = '23514', CONSTRAINT = 'ck_contract_representative';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_contract BEFORE INSERT OR UPDATE ON contracts FOR EACH ROW EXECUTE FUNCTION guard_contract();

-- Nothing is deleted, and only the closing stage of a row can be written later.
GRANT SELECT, INSERT ON operator_versions, contract_revisions, private_documents, contracts TO online_school_runtime;
GRANT UPDATE (valid_to) ON operator_versions TO online_school_runtime;
GRANT UPDATE (confirmed_at) ON private_documents TO online_school_runtime;
GRANT UPDATE (ended_at, end_reason, ended_by_id) ON contracts TO online_school_runtime;

COMMIT;
