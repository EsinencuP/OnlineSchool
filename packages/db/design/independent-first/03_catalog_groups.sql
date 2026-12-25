-- Draft. Moving a group session needs the consent of every family.
-- Categories, courses, groups and sessions already live in the real migrations
-- 20261223200000_subject_categories and 20261223210000_course_groups.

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
GRANT SELECT, INSERT ON group_reschedules, group_reschedule_answers TO online_school_runtime;
GRANT UPDATE ON group_reschedules TO online_school_runtime;
