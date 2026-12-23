BEGIN;

-- Future Skills courses are taught in groups. A session owns the time and the teacher of a group lesson;
-- every child keeps an ordinary lesson, so outcomes, rights and accruals stay per child.
CREATE TYPE course_group_status AS ENUM ('RECRUITING', 'ACTIVE', 'COMPLETED', 'CANCELLED');

CREATE TABLE courses (
  id uuid NOT NULL,
  subject_id uuid NOT NULL,
  lesson_count integer NOT NULL DEFAULT 24,
  lessons_per_month integer NOT NULL DEFAULT 8,
  lesson_duration_min integer NOT NULL DEFAULT 90,
  min_start_size integer NOT NULL DEFAULT 3,
  max_size integer NOT NULL DEFAULT 5,
  join_days integer NOT NULL DEFAULT 14,
  archived_at timestamptz(3),
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT courses_pkey PRIMARY KEY (id),
  CONSTRAINT fk_course_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_course_terms CHECK (
    lesson_count > 0 AND lessons_per_month BETWEEN 1 AND lesson_count AND lesson_duration_min > 0
    AND min_start_size BETWEEN 1 AND max_size AND join_days >= 0
  )
);
CREATE UNIQUE INDEX courses_source_operation_id_key ON courses (source_operation_id);
CREATE INDEX courses_subject_id_idx ON courses (subject_id);

CREATE TABLE course_groups (
  id uuid NOT NULL,
  course_id uuid NOT NULL,
  teacher_id uuid,
  status course_group_status NOT NULL DEFAULT 'RECRUITING',
  started_at timestamptz(3),
  finished_at timestamptz(3),
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT course_groups_pkey PRIMARY KEY (id),
  CONSTRAINT fk_course_group_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_course_group_teacher FOREIGN KEY (teacher_id) REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_group_dates CHECK (
    (status <> 'RECRUITING' OR num_nonnulls(started_at, finished_at) = 0)
    AND (status NOT IN ('ACTIVE', 'COMPLETED') OR (started_at IS NOT NULL AND teacher_id IS NOT NULL))
    AND (status IN ('COMPLETED', 'CANCELLED')) = (finished_at IS NOT NULL)
    AND (started_at IS NULL OR finished_at IS NULL OR finished_at >= started_at)
  )
);
CREATE UNIQUE INDEX course_groups_source_operation_id_key ON course_groups (source_operation_id);
CREATE INDEX course_groups_course_id_idx ON course_groups (course_id);
CREATE INDEX course_groups_teacher_id_idx ON course_groups (teacher_id);

CREATE TABLE group_memberships (
  id uuid NOT NULL,
  group_id uuid NOT NULL,
  enrollment_id uuid NOT NULL,
  joined_at timestamptz(3) NOT NULL,
  left_at timestamptz(3),
  leave_reason text,
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT group_memberships_pkey PRIMARY KEY (id),
  CONSTRAINT fk_group_membership_group FOREIGN KEY (group_id) REFERENCES course_groups(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_group_membership_enrollment FOREIGN KEY (enrollment_id) REFERENCES student_subject_enrollments(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_group_membership_end CHECK (num_nonnulls(left_at, leave_reason) IN (0, 2) AND (left_at IS NULL OR left_at >= joined_at))
);
CREATE UNIQUE INDEX group_memberships_source_operation_id_key ON group_memberships (source_operation_id);
CREATE UNIQUE INDEX uq_current_group_membership ON group_memberships (enrollment_id) WHERE left_at IS NULL;
CREATE INDEX group_memberships_group_id_idx ON group_memberships (group_id);

CREATE TABLE group_sessions (
  id uuid NOT NULL,
  group_id uuid NOT NULL,
  number integer NOT NULL,
  teacher_id uuid NOT NULL,
  scheduled_at timestamptz(3) NOT NULL,
  scheduled_end_at timestamptz(3) NOT NULL,
  cancelled_at timestamptz(3),
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT group_sessions_pkey PRIMARY KEY (id),
  CONSTRAINT fk_group_session_group FOREIGN KEY (group_id) REFERENCES course_groups(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_group_session_teacher FOREIGN KEY (teacher_id) REFERENCES teacher_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_group_session_number CHECK (number > 0)
);
CREATE UNIQUE INDEX group_sessions_source_operation_id_key ON group_sessions (source_operation_id);
CREATE UNIQUE INDEX uq_group_session_number ON group_sessions (group_id, number) WHERE cancelled_at IS NULL;
CREATE INDEX group_sessions_teacher_id_scheduled_at_idx ON group_sessions (teacher_id, scheduled_at);

ALTER TABLE lesson_occurrences
  ADD COLUMN group_session_id uuid,
  ADD CONSTRAINT fk_lesson_group_session FOREIGN KEY (group_session_id) REFERENCES group_sessions(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE UNIQUE INDEX uq_group_session_enrollment ON lesson_occurrences (group_session_id, enrollment_id);

-- Course terms are what families signed up for: a change is a new course.
CREATE FUNCTION guard_course() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF to_jsonb(NEW) - 'archived_at' IS DISTINCT FROM to_jsonb(OLD) - 'archived_at' THEN
      RAISE EXCEPTION 'Course terms are final' USING ERRCODE = '23514', CONSTRAINT = 'ck_course_final';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM subjects WHERE id = NEW.subject_id AND category = 'FUTURE_SKILLS') THEN
    RAISE EXCEPTION 'Only Future Skills subjects are taught as a group course' USING ERRCODE = '23514', CONSTRAINT = 'ck_course_category';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_course BEFORE INSERT OR UPDATE ON courses FOR EACH ROW EXECUTE FUNCTION guard_course();

-- A group starts only when full enough. Later it goes on with any number of children.
CREATE FUNCTION guard_course_group() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'RECRUITING' THEN
      RAISE EXCEPTION 'A new group starts with recruiting' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_status';
    END IF;
    RETURN NEW;
  END IF;
  IF ROW(NEW.id, NEW.course_id, NEW.source_operation_id, NEW.created_at)
      IS DISTINCT FROM ROW(OLD.id, OLD.course_id, OLD.source_operation_id, OLD.created_at)
    OR (OLD.started_at IS NOT NULL AND NEW.started_at IS DISTINCT FROM OLD.started_at)
    OR (OLD.finished_at IS NOT NULL AND NEW IS DISTINCT FROM OLD) THEN
    RAISE EXCEPTION 'Group history is final' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_final';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'RECRUITING' AND NEW.status IN ('ACTIVE', 'CANCELLED'))
    OR (OLD.status = 'ACTIVE' AND NEW.status IN ('COMPLETED', 'CANCELLED'))) THEN
    RAISE EXCEPTION 'Group status cannot go back' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_status';
  END IF;
  IF OLD.status = 'RECRUITING' AND NEW.status = 'ACTIVE'
    AND (SELECT count(*) FROM group_memberships WHERE group_id = NEW.id AND left_at IS NULL)
      < (SELECT min_start_size FROM courses WHERE id = NEW.course_id) THEN
    RAISE EXCEPTION 'Group is not full enough to start' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_start_size';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_course_group BEFORE INSERT OR UPDATE ON course_groups FOR EACH ROW EXECUTE FUNCTION guard_course_group();

-- The group row is locked, so two children cannot take the last place together.
CREATE FUNCTION guard_group_membership() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE grp course_groups; course courses;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.left_at IS NOT NULL
      OR to_jsonb(NEW) - ARRAY['left_at', 'leave_reason'] IS DISTINCT FROM to_jsonb(OLD) - ARRAY['left_at', 'leave_reason'] THEN
      RAISE EXCEPTION 'Membership history is final' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_membership_final';
    END IF;
    PERFORM 1 FROM course_groups WHERE id = NEW.group_id FOR UPDATE;
    RETURN NEW;
  END IF;
  SELECT * INTO grp FROM course_groups WHERE id = NEW.group_id FOR UPDATE;
  SELECT * INTO course FROM courses WHERE id = grp.course_id;
  IF grp.status NOT IN ('RECRUITING', 'ACTIVE')
    OR (grp.status = 'ACTIVE' AND NEW.joined_at >= grp.started_at + make_interval(days => course.join_days)) THEN
    RAISE EXCEPTION 'Joining is closed' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_join_window';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM student_subject_enrollments WHERE id = NEW.enrollment_id AND subject_id = course.subject_id) THEN
    RAISE EXCEPTION 'Enrollment is for another subject' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_subject';
  END IF;
  IF NEW.left_at IS NULL
    AND (SELECT count(*) FROM group_memberships WHERE group_id = grp.id AND left_at IS NULL) >= course.max_size THEN
    RAISE EXCEPTION 'Group is full' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_size';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_group_membership BEFORE INSERT OR UPDATE ON group_memberships FOR EACH ROW EXECUTE FUNCTION guard_group_membership();

-- The session keeps its own teacher: a later change of the group's teacher leaves held lessons alone.
CREATE FUNCTION guard_group_session() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE grp course_groups; course courses;
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.cancelled_at IS NOT NULL
    OR ROW(NEW.id, NEW.group_id, NEW.number, NEW.source_operation_id, NEW.created_at)
      IS DISTINCT FROM ROW(OLD.id, OLD.group_id, OLD.number, OLD.source_operation_id, OLD.created_at)) THEN
    RAISE EXCEPTION 'Session identity is final' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_session_final';
  END IF;
  SELECT * INTO grp FROM course_groups WHERE id = NEW.group_id FOR SHARE;
  SELECT * INTO course FROM courses WHERE id = grp.course_id;
  IF TG_OP = 'INSERT' THEN
    IF grp.status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'Sessions are planned for a started group' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_session_status';
    END IF;
    IF NEW.number > course.lesson_count THEN
      RAISE EXCEPTION 'The course has fewer lessons' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_session_count';
    END IF;
    NEW.teacher_id := coalesce(NEW.teacher_id, grp.teacher_id);
  END IF;
  IF NEW.scheduled_end_at <> NEW.scheduled_at + make_interval(mins => course.lesson_duration_min) THEN
    RAISE EXCEPTION 'Session length differs from the course' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_session_length';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_group_session BEFORE INSERT OR UPDATE ON group_sessions FOR EACH ROW EXECUTE FUNCTION guard_group_session();

CREATE FUNCTION guard_lesson_group_session() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION 'A lesson never joins or leaves a group session' USING ERRCODE = '23514', CONSTRAINT = 'ck_lesson_group_session_final';
END $$;
CREATE TRIGGER trg_lesson_group_session BEFORE UPDATE ON lesson_occurrences FOR EACH ROW
  WHEN (NEW.group_session_id IS DISTINCT FROM OLD.group_session_id) EXECUTE FUNCTION guard_lesson_group_session();

-- A teacher holds several lessons at once only inside one session. One-to-one lessons compare by their own id.
ALTER TABLE lesson_occurrences DROP CONSTRAINT no_overlapping_confirmed_lessons;
ALTER TABLE lesson_occurrences ADD CONSTRAINT no_overlapping_confirmed_lessons
  EXCLUDE USING gist (
    scheduled_teacher_id WITH =,
    tstzrange(scheduled_at, scheduled_end_at, '[)') WITH &&,
    coalesce(group_session_id, id) WITH <>
  ) WHERE (status <> 'CANCELLED');

-- Checked at commit: one command may move the session and all its lessons together.
CREATE FUNCTION check_group_session_lessons() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE target uuid := CASE WHEN TG_TABLE_NAME = 'group_sessions' THEN NEW.id ELSE (to_jsonb(NEW)->>'group_session_id')::uuid END;
BEGIN
  IF EXISTS (
    SELECT 1 FROM lesson_occurrences l JOIN group_sessions s ON s.id = l.group_session_id
    WHERE s.id = target AND l.status <> 'CANCELLED' AND (
      s.cancelled_at IS NOT NULL OR l.scheduled_at <> s.scheduled_at OR l.scheduled_end_at <> s.scheduled_end_at
      OR l.scheduled_teacher_id <> s.teacher_id
      OR NOT EXISTS (
        SELECT 1 FROM group_memberships m WHERE m.group_id = s.group_id AND m.enrollment_id = l.enrollment_id
          AND m.joined_at <= s.scheduled_at AND (m.left_at IS NULL OR m.left_at > s.scheduled_at)
      )
    )
  ) THEN
    RAISE EXCEPTION 'Lesson differs from its group session' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_session_lessons';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_group_session_lessons AFTER INSERT OR UPDATE ON group_sessions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_group_session_lessons();
CREATE CONSTRAINT TRIGGER trg_lesson_in_group_session AFTER INSERT OR UPDATE ON lesson_occurrences
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.group_session_id IS NOT NULL) EXECUTE FUNCTION check_group_session_lessons();

-- A child leaves only together with the lessons planned after that day.
CREATE FUNCTION check_group_membership_end() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM lesson_occurrences l JOIN group_sessions s ON s.id = l.group_session_id
    WHERE s.group_id = NEW.group_id AND l.enrollment_id = NEW.enrollment_id
      AND l.status <> 'CANCELLED' AND s.scheduled_at >= NEW.left_at
  ) THEN
    RAISE EXCEPTION 'Planned lessons remain after leaving the group' USING ERRCODE = '23514', CONSTRAINT = 'ck_group_membership_lessons';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_group_membership_end AFTER UPDATE ON group_memberships
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.left_at IS NOT NULL) EXECUTE FUNCTION check_group_membership_end();

GRANT SELECT, INSERT, UPDATE ON courses, course_groups, group_memberships, group_sessions TO online_school_runtime;

COMMIT;
