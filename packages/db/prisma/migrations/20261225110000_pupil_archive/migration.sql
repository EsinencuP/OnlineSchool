BEGIN;

-- Why a pupil left the working list and who brought them back. The pupil's history itself is never deleted.
CREATE TABLE pupil_archive_events (
  id uuid PRIMARY KEY, student_id uuid NOT NULL REFERENCES students(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('ARCHIVED','RESTORED')), reason text NOT NULL CHECK (length(trim(reason)) >= 5),
  author_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  effective_at timestamptz(3) NOT NULL, source_operation_id uuid NOT NULL UNIQUE
);
CREATE INDEX ON pupil_archive_events (student_id, effective_at);
CREATE INDEX ON pupil_archive_events (author_id);
CREATE TRIGGER trg_pupil_archive_history BEFORE UPDATE OR DELETE ON pupil_archive_events FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

-- No subject starts or continues for a pupil in the archive, even in the same second.
CREATE FUNCTION guard_enrollment_pupil() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM students WHERE id = NEW.student_id AND archived_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pupil is in the archive' USING ERRCODE='23514', CONSTRAINT='ck_enrollment_pupil_active';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_enrollment_pupil BEFORE INSERT OR UPDATE OF status ON student_subject_enrollments FOR EACH ROW
  WHEN (NEW.status = 'ACTIVE') EXECUTE FUNCTION guard_enrollment_pupil();

GRANT SELECT, INSERT ON pupil_archive_events TO online_school_runtime;

COMMIT;
