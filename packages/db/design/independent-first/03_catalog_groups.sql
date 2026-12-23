-- Draft. Categories, courses, groups. A group session owns the time; every child keeps an ordinary lesson.
CREATE TYPE subject_category AS ENUM ('SCHOOL_EDUCATION', 'FUTURE_SKILLS');
ALTER TABLE subjects ADD COLUMN category subject_category;
ALTER TABLE sale_conditions ADD COLUMN category subject_category, ADD COLUMN lesson_duration_min integer CHECK (lesson_duration_min > 0);

CREATE TABLE courses (
  id uuid PRIMARY KEY, subject_id uuid NOT NULL REFERENCES subjects(id), lesson_count integer NOT NULL DEFAULT 24 CHECK (lesson_count > 0),
  lessons_per_month integer NOT NULL DEFAULT 8 CHECK (lessons_per_month > 0), lesson_duration_min integer NOT NULL DEFAULT 90 CHECK (lesson_duration_min > 0),
  min_start_size integer NOT NULL DEFAULT 3, max_size integer NOT NULL DEFAULT 5, join_days integer NOT NULL DEFAULT 14 CHECK (join_days >= 0),
  archived_at timestamptz(3), source_operation_id uuid NOT NULL UNIQUE, created_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK (min_start_size BETWEEN 1 AND max_size)
);
CREATE TABLE course_groups (
  id uuid PRIMARY KEY, course_id uuid NOT NULL REFERENCES courses(id), teacher_id uuid REFERENCES teacher_accounts(id),
  status text NOT NULL DEFAULT 'RECRUITING' CHECK (status IN ('RECRUITING','ACTIVE','COMPLETED','CANCELLED')),
  started_at timestamptz(3), finished_at timestamptz(3), source_operation_id uuid NOT NULL UNIQUE, created_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('ACTIVE','COMPLETED') OR (started_at IS NOT NULL AND teacher_id IS NOT NULL))
);
CREATE TABLE group_memberships (
  id uuid PRIMARY KEY, group_id uuid NOT NULL REFERENCES course_groups(id), enrollment_id uuid NOT NULL REFERENCES student_subject_enrollments(id),
  joined_at timestamptz(3) NOT NULL, left_at timestamptz(3), leave_reason text, source_operation_id uuid NOT NULL UNIQUE,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(left_at, leave_reason) IN (0, 2)), CHECK (left_at >= joined_at)
);
CREATE UNIQUE INDEX uq_current_membership ON group_memberships (enrollment_id) WHERE left_at IS NULL;
CREATE INDEX ON group_memberships (group_id);
CREATE TABLE group_sessions (
  id uuid PRIMARY KEY, group_id uuid NOT NULL REFERENCES course_groups(id), number integer NOT NULL CHECK (number > 0),
  scheduled_at timestamptz(3) NOT NULL, scheduled_end_at timestamptz(3) NOT NULL, cancelled_at timestamptz(3),
  source_operation_id uuid NOT NULL UNIQUE, created_at timestamptz(3) NOT NULL DEFAULT now(), CHECK (scheduled_end_at > scheduled_at)
);
CREATE UNIQUE INDEX uq_group_session_number ON group_sessions (group_id, number) WHERE cancelled_at IS NULL;
CREATE TABLE group_reschedules (
  id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES group_sessions(id), new_scheduled_at timestamptz(3) NOT NULL, reason text NOT NULL,
  proposed_at timestamptz(3) NOT NULL, status text NOT NULL DEFAULT 'COLLECTING' CHECK (status IN ('COLLECTING','APPLIED','DECLINED','WITHDRAWN')),
  source_operation_id uuid NOT NULL UNIQUE
);
CREATE UNIQUE INDEX uq_open_group_reschedule ON group_reschedules (session_id) WHERE status = 'COLLECTING';
CREATE TABLE group_reschedule_answers (
  reschedule_id uuid NOT NULL REFERENCES group_reschedules(id), membership_id uuid NOT NULL REFERENCES group_memberships(id),
  agreed boolean NOT NULL, action_id uuid NOT NULL UNIQUE REFERENCES representative_actions(id), PRIMARY KEY (reschedule_id, membership_id)
);

CREATE FUNCTION guard_group() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE members integer; needed integer;
BEGIN
  IF NEW.status = 'ACTIVE' AND OLD.status = 'RECRUITING' THEN
    SELECT count(*) INTO members FROM group_memberships WHERE group_id = NEW.id AND left_at IS NULL;
    SELECT min_start_size INTO needed FROM courses WHERE id = NEW.course_id;
    IF members < needed THEN RAISE EXCEPTION 'Group is not full enough to start' USING ERRCODE='23514', CONSTRAINT='ck_group_start_size'; END IF;
  ELSIF NEW.status <> OLD.status AND NOT (OLD.status = 'RECRUITING' AND NEW.status = 'CANCELLED')
    AND NOT (OLD.status = 'ACTIVE' AND NEW.status IN ('COMPLETED','CANCELLED')) THEN
    RAISE EXCEPTION 'Group status cannot go back' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_group BEFORE UPDATE ON course_groups FOR EACH ROW EXECUTE FUNCTION guard_group();

CREATE FUNCTION guard_membership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE grp course_groups; course courses;
BEGIN
  SELECT * INTO grp FROM course_groups WHERE id = NEW.group_id FOR UPDATE;
  SELECT * INTO course FROM courses WHERE id = grp.course_id;
  IF grp.status NOT IN ('RECRUITING','ACTIVE') OR (grp.status = 'ACTIVE' AND NEW.joined_at >= grp.started_at + make_interval(days => course.join_days)) THEN
    RAISE EXCEPTION 'Joining is closed' USING ERRCODE='23514', CONSTRAINT='ck_group_join_window';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM student_subject_enrollments WHERE id = NEW.enrollment_id AND subject_id = course.subject_id) THEN
    RAISE EXCEPTION 'Enrollment is for another subject' USING ERRCODE='23514';
  END IF;
  IF (SELECT count(*) FROM group_memberships WHERE group_id = grp.id AND left_at IS NULL) >= course.max_size THEN
    RAISE EXCEPTION 'Group is full' USING ERRCODE='23514', CONSTRAINT='ck_group_size';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_membership BEFORE INSERT ON group_memberships FOR EACH ROW EXECUTE FUNCTION guard_membership();

-- Lessons: link to the session.
ALTER TABLE lesson_occurrences ADD COLUMN group_session_id uuid REFERENCES group_sessions(id);
CREATE UNIQUE INDEX uq_session_enrollment ON lesson_occurrences (group_session_id, enrollment_id) WHERE group_session_id IS NOT NULL;
-- One teacher may hold several lessons at once only inside the same session.
ALTER TABLE lesson_occurrences DROP CONSTRAINT no_overlapping_confirmed_lessons;
ALTER TABLE lesson_occurrences ADD CONSTRAINT no_overlapping_confirmed_lessons
  EXCLUDE USING gist (scheduled_teacher_id WITH =, tstzrange(scheduled_at, scheduled_end_at) WITH &&, coalesce(group_session_id, id) WITH <>)
  WHERE (status <> 'CANCELLED');

-- At commit every live lesson of a session has the session's time and the group's teacher.
CREATE FUNCTION check_session_lessons() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid := CASE WHEN TG_TABLE_NAME = 'group_sessions' THEN NEW.id ELSE (to_jsonb(NEW)->>'group_session_id')::uuid END;
BEGIN
  IF EXISTS (SELECT 1 FROM lesson_occurrences l JOIN group_sessions s ON s.id = l.group_session_id JOIN course_groups g ON g.id = s.group_id
    WHERE s.id = target AND l.status <> 'CANCELLED' AND (l.scheduled_at <> s.scheduled_at OR l.scheduled_end_at <> s.scheduled_end_at
      OR l.scheduled_teacher_id IS DISTINCT FROM g.teacher_id OR s.cancelled_at IS NOT NULL
      OR NOT EXISTS (SELECT 1 FROM group_memberships m WHERE m.group_id = g.id AND m.enrollment_id = l.enrollment_id
        AND (m.left_at IS NULL OR m.left_at > s.scheduled_at)))) THEN
    RAISE EXCEPTION 'Lesson differs from its group session' USING ERRCODE='23514', CONSTRAINT='ck_session_lessons';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_session_time AFTER INSERT OR UPDATE ON group_sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_session_lessons();
CREATE CONSTRAINT TRIGGER trg_session_lesson AFTER INSERT OR UPDATE ON lesson_occurrences DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.group_session_id IS NOT NULL) EXECUTE FUNCTION check_session_lessons();

CREATE FUNCTION guard_group_reschedule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'COLLECTING' THEN RAISE EXCEPTION 'Decision is final' USING ERRCODE='23514'; END IF;
  IF NEW.status = 'APPLIED' AND EXISTS (
    SELECT 1 FROM group_memberships m JOIN group_sessions s ON s.group_id = m.group_id WHERE s.id = NEW.session_id AND m.left_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM group_reschedule_answers a WHERE a.reschedule_id = NEW.id AND a.membership_id = m.id AND a.agreed)) THEN
    RAISE EXCEPTION 'Every family must agree' USING ERRCODE='23514', CONSTRAINT='ck_group_reschedule_consent';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_group_reschedule BEFORE UPDATE ON group_reschedules FOR EACH ROW EXECUTE FUNCTION guard_group_reschedule();

ALTER TABLE lesson_occurrences ADD CONSTRAINT ck_lesson_start_rate_linear CHECK (rate_basis_at_start IS DISTINCT FROM 'POINTS_LINEAR'
  OR (rate_currency_at_start = 'MDL' AND rate_at_start_snapshot = 200 + 5 * points_at_start_snapshot)) NOT VALID;

-- The API role: no DELETE anywhere, UPDATE only where a row has a later stage.
GRANT SELECT, INSERT ON courses, course_groups, group_memberships, group_sessions, group_reschedules, group_reschedule_answers TO online_school_runtime;
GRANT UPDATE ON courses, course_groups, group_memberships, group_sessions, group_reschedules TO online_school_runtime;
