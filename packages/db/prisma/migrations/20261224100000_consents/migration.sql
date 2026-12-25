BEGIN;

-- The server may now verify an adult and close that link; every step is also a row in relationship_verifications.
CREATE UNIQUE INDEX uq_relation_verified_open ON student_representative_links (student_id, representative_id)
  WHERE verification_status = 'VERIFIED' AND valid_to IS NULL;
GRANT INSERT (phone, email) ON representatives TO online_school_runtime;
GRANT INSERT (verified_at, verified_by_staff_id), UPDATE (verification_status) ON student_representative_links TO online_school_runtime;
GRANT SELECT, INSERT ON relationship_verifications TO online_school_runtime;

-- A consent is withdrawn by a signed paper, and the director checks what follows from it.
ALTER TABLE contracts
  ADD COLUMN end_document_id uuid,
  ADD COLUMN end_checked_by_id uuid,
  ADD COLUMN end_checked_at timestamptz(3),
  ADD COLUMN end_check_note text,
  ADD CONSTRAINT fk_contract_end_document FOREIGN KEY (end_document_id) REFERENCES private_documents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT fk_contract_end_checker FOREIGN KEY (end_checked_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT ck_contract_end_document CHECK (
    (end_document_id IS NOT NULL) = (kind = 'DATA_CONSENT' AND ended_at IS NOT NULL) AND end_document_id IS DISTINCT FROM document_id),
  ADD CONSTRAINT ck_contract_end_check CHECK (
    num_nonnulls(end_checked_by_id, end_checked_at, end_check_note) IN (0, 3)
    AND (end_checked_at IS NULL OR (kind = 'DATA_CONSENT' AND ended_at IS NOT NULL)));
CREATE UNIQUE INDEX contracts_end_document_id_key ON contracts (end_document_id);
CREATE INDEX contracts_end_checked_by_id_idx ON contracts (end_checked_by_id);

CREATE FUNCTION guard_contract_end() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  ending text[] := ARRAY['ended_at', 'end_reason', 'ended_by_id', 'end_document_id'];
  checking text[] := ARRAY['end_checked_by_id', 'end_checked_at', 'end_check_note'];
BEGIN
  -- Two stages, each written once: the end, then the director's check of a withdrawn consent.
  IF NOT (
    (OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL AND to_jsonb(NEW) - ending = to_jsonb(OLD) - ending)
    OR (OLD.ended_at IS NOT NULL AND OLD.end_checked_at IS NULL AND NEW.end_checked_at IS NOT NULL
      AND to_jsonb(NEW) - checking = to_jsonb(OLD) - checking)
  ) THEN
    RAISE EXCEPTION 'A signed contract is final' USING ERRCODE = '23514', CONSTRAINT = 'ck_contract_final';
  END IF;
  IF NEW.end_document_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM private_documents WHERE id = NEW.end_document_id AND kind = 'CONSENT' AND confirmed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'The signed file is missing' USING ERRCODE = '23514', CONSTRAINT = 'ck_contract_document';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER trg_contract ON contracts;
CREATE TRIGGER trg_contract BEFORE INSERT ON contracts FOR EACH ROW EXECUTE FUNCTION guard_contract();
CREATE TRIGGER trg_contract_end BEFORE UPDATE ON contracts FOR EACH ROW EXECUTE FUNCTION guard_contract_end();

GRANT UPDATE (end_document_id, end_checked_by_id, end_checked_at, end_check_note) ON contracts TO online_school_runtime;

COMMIT;
