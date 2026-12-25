BEGIN;

-- The fingerprint of the approved text and the marks a person sets under it.
ALTER TABLE contract_revisions
  ADD COLUMN text_sha256 char(64),
  ADD COLUMN document_id uuid,
  ADD COLUMN marks text[] NOT NULL DEFAULT '{}',
  ADD COLUMN required_marks text[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT fk_contract_revision_document FOREIGN KEY (document_id) REFERENCES private_documents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT ck_contract_revision_hash CHECK (text_sha256 ~ '^[0-9a-f]{64}$' AND (document_id IS NULL OR text_sha256 IS NOT NULL)),
  ADD CONSTRAINT ck_contract_revision_marks CHECK (required_marks <@ marks);
CREATE UNIQUE INDEX contract_revisions_document_id_key ON contract_revisions (document_id);

-- What exactly was accepted: the text, its fingerprint, the marks, who and when. A new text needs a new row.
CREATE TABLE terms_acceptances (
  id uuid NOT NULL,
  revision_id uuid NOT NULL,
  text_sha256 char(64),
  contract_id uuid,
  teacher_id uuid,
  marks text[] NOT NULL,
  accepted_at timestamptz(3) NOT NULL,
  recorded_by_id uuid NOT NULL,
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT terms_acceptances_pkey PRIMARY KEY (id),
  CONSTRAINT fk_terms_acceptance_revision FOREIGN KEY (revision_id) REFERENCES contract_revisions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_terms_acceptance_contract FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_terms_acceptance_teacher FOREIGN KEY (teacher_id) REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_terms_acceptance_recorder FOREIGN KEY (recorded_by_id) REFERENCES auth_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_terms_acceptance_side CHECK (num_nonnulls(contract_id, teacher_id) = 1)
);
CREATE UNIQUE INDEX terms_acceptances_source_operation_id_key ON terms_acceptances (source_operation_id);
CREATE UNIQUE INDEX terms_acceptances_contract_id_key ON terms_acceptances (contract_id);
CREATE UNIQUE INDEX terms_acceptances_teacher_id_revision_id_key ON terms_acceptances (teacher_id, revision_id);
CREATE INDEX terms_acceptances_revision_id_idx ON terms_acceptances (revision_id);
CREATE INDEX terms_acceptances_recorded_by_id_idx ON terms_acceptances (recorded_by_id);

CREATE FUNCTION guard_terms_acceptance() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE terms contract_revisions;
BEGIN
  SELECT * INTO terms FROM contract_revisions WHERE id = NEW.revision_id;
  IF NEW.text_sha256 IS DISTINCT FROM terms.text_sha256
    OR NOT (NEW.marks <@ terms.marks AND terms.required_marks <@ NEW.marks) THEN
    RAISE EXCEPTION 'Accepted text or marks differ from the published ones' USING ERRCODE = '23514', CONSTRAINT = 'ck_terms_acceptance_text';
  END IF;
  IF (NEW.teacher_id IS NOT NULL AND terms.kind <> 'TEACHER_RULES')
    OR (NEW.contract_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contracts WHERE id = NEW.contract_id AND revision_id = NEW.revision_id)) THEN
    RAISE EXCEPTION 'The text belongs to another side' USING ERRCODE = '23514', CONSTRAINT = 'ck_terms_acceptance_scope';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_terms_acceptance BEFORE INSERT ON terms_acceptances FOR EACH ROW EXECUTE FUNCTION guard_terms_acceptance();
CREATE TRIGGER trg_terms_acceptance_history BEFORE UPDATE OR DELETE ON terms_acceptances FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

GRANT SELECT, INSERT ON terms_acceptances TO online_school_runtime;

COMMIT;
