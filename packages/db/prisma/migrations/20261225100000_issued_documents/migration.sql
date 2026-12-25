BEGIN;

-- Texts of the documents. A new text is a new version; issued papers keep the one they were made with.
CREATE TABLE document_templates (
  id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('PAYMENT_DETAILS','PAYMENT_CONFIRMATION','LESSON_SUMMARY')),
  version integer NOT NULL CHECK (version > 0), content jsonb NOT NULL, retention_years integer CHECK (retention_years BETWEEN 1 AND 75),
  published_by_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  published_at timestamptz(3) NOT NULL, source_operation_id uuid NOT NULL UNIQUE, UNIQUE (kind, version)
);
CREATE INDEX ON document_templates (published_by_id);
CREATE TRIGGER trg_template_history BEFORE UPDATE OR DELETE ON document_templates FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

-- The counter grows in the transaction of the document, so a failed command leaves no gap.
CREATE TABLE document_counters (
  series text NOT NULL, year integer NOT NULL, last_number integer NOT NULL CHECK (last_number > 0), PRIMARY KEY (series, year)
);
CREATE FUNCTION guard_document_counter() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.last_number <> OLD.last_number + 1 OR (NEW.series, NEW.year) IS DISTINCT FROM (OLD.series, OLD.year) THEN
    RAISE EXCEPTION 'Document numbers only grow by one' USING ERRCODE='23514', CONSTRAINT='ck_document_counter';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_document_counter BEFORE UPDATE OR DELETE ON document_counters FOR EACH ROW EXECUTE FUNCTION guard_document_counter();

CREATE TABLE issued_documents (
  id uuid PRIMARY KEY, kind text NOT NULL, series text NOT NULL, year integer NOT NULL, number integer NOT NULL,
  template_id uuid NOT NULL REFERENCES document_templates(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  payment_id uuid REFERENCES payment_receipts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  teacher_id uuid NOT NULL REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  data jsonb NOT NULL, data_sha256 char(64) NOT NULL CHECK (data_sha256 ~ '^[a-f0-9]{64}$'), retain_until date,
  issued_by_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  issued_at timestamptz(3) NOT NULL, source_operation_id uuid NOT NULL UNIQUE,
  UNIQUE (series, year, number), CONSTRAINT ck_document_payment CHECK ((payment_id IS NOT NULL) = (kind = 'PAYMENT_CONFIRMATION'))
);
CREATE INDEX ON issued_documents (student_id, issued_at);
CREATE INDEX ON issued_documents (subscription_id, kind);
CREATE INDEX ON issued_documents (contract_id);
CREATE INDEX ON issued_documents (template_id);
CREATE INDEX ON issued_documents (payment_id);
CREATE INDEX ON issued_documents (teacher_id);
CREATE INDEX ON issued_documents (issued_by_id);
CREATE FUNCTION number_document() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE deal contracts; sale subscriptions;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM document_templates WHERE id = NEW.template_id AND kind = NEW.kind) THEN
    RAISE EXCEPTION 'Template of another document' USING ERRCODE='23514', CONSTRAINT='ck_document_template';
  END IF;
  -- The party of the document is the party of the contract, never the platform.
  SELECT * INTO sale FROM subscriptions WHERE id = NEW.subscription_id;
  SELECT * INTO deal FROM contracts WHERE id = NEW.contract_id;
  IF sale.contract_id IS DISTINCT FROM NEW.contract_id OR sale.executor_teacher_id IS DISTINCT FROM NEW.teacher_id
    OR deal.student_id IS DISTINCT FROM NEW.student_id THEN
    RAISE EXCEPTION 'Document and contract name different parties' USING ERRCODE='23514', CONSTRAINT='ck_document_parties';
  END IF;
  NEW.series := CASE NEW.kind WHEN 'PAYMENT_DETAILS' THEN 'DP' WHEN 'PAYMENT_CONFIRMATION' THEN 'CP' ELSE 'SL' END;
  NEW.year := extract(year FROM NEW.issued_at AT TIME ZONE 'Europe/Chisinau');
  INSERT INTO document_counters AS c (series, year, last_number) VALUES (NEW.series, NEW.year, 1)
    ON CONFLICT (series, year) DO UPDATE SET last_number = c.last_number + 1 RETURNING last_number INTO NEW.number;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_document_number BEFORE INSERT ON issued_documents FOR EACH ROW EXECUTE FUNCTION number_document();
CREATE TRIGGER trg_document_history BEFORE UPDATE OR DELETE ON issued_documents FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

-- One stored file per language. It can always be made again from the row above with the same result.
CREATE TABLE issued_document_files (
  document_id uuid NOT NULL REFERENCES issued_documents(id) ON DELETE RESTRICT ON UPDATE RESTRICT, locale varchar(2) NOT NULL CHECK (locale IN ('ro','ru')),
  bucket text NOT NULL, object_key text NOT NULL UNIQUE, size_bytes integer NOT NULL CHECK (size_bytes > 0),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'), stored_at timestamptz(3) NOT NULL, PRIMARY KEY (document_id, locale)
);
CREATE TRIGGER trg_document_file_history BEFORE UPDATE OR DELETE ON issued_document_files FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

GRANT SELECT, INSERT ON document_templates, issued_documents, issued_document_files, document_counters TO online_school_runtime;
GRANT UPDATE (last_number) ON document_counters TO online_school_runtime;

COMMIT;
