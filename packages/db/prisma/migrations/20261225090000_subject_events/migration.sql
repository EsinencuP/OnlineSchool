BEGIN;

-- The journal of a subject: every pause, finish and return keeps its reason, date and author.
CREATE TABLE subject_events (
  id uuid PRIMARY KEY, enrollment_id uuid NOT NULL REFERENCES student_subject_enrollments(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('PAUSED','FINISHED','RETURNED')), reason text NOT NULL CHECK (length(trim(reason)) >= 5),
  return_on date, remaining_lessons integer NOT NULL CHECK (remaining_lessons >= 0), remainder text CHECK (remainder IN ('KEEP','REFUND')),
  cancelled_lessons integer NOT NULL CHECK (cancelled_lessons >= 0), author_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  effective_at timestamptz(3) NOT NULL, source_operation_id uuid NOT NULL UNIQUE,
  CONSTRAINT ck_subject_event_return CHECK (return_on IS NULL OR kind = 'PAUSED'),
  -- Paid lessons never disappear silently: finishing says what happens to them.
  CONSTRAINT ck_subject_event_remainder CHECK ((remainder IS NOT NULL) = (kind = 'FINISHED' AND remaining_lessons > 0))
);
CREATE INDEX ON subject_events (enrollment_id, effective_at);
CREATE INDEX ON subject_events (author_id);
CREATE TRIGGER trg_subject_history BEFORE UPDATE OR DELETE ON subject_events FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

-- A lesson booked in the same second as the pause must not survive it.
CREATE FUNCTION guard_lesson_subject() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM student_subject_enrollments WHERE id = NEW.enrollment_id AND status = 'ACTIVE' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subject is paused or finished' USING ERRCODE='23514', CONSTRAINT='ck_lesson_subject_active';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_lesson_subject BEFORE INSERT ON lesson_occurrences FOR EACH ROW
  WHEN (NEW.status IN ('SCHEDULED','STAR_PENDING') AND NEW.scheduled_at > now()) EXECUTE FUNCTION guard_lesson_subject();

GRANT SELECT, INSERT ON subject_events TO online_school_runtime;

COMMIT;
