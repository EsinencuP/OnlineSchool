-- Draft. Stricter than today: a child cannot be booked for two lessons at once.
-- Goes in with the group schedule, after existing bookings are checked. Older rows keep NULL and are not re-checked.
ALTER TABLE lesson_occurrences ADD COLUMN booked_student_id uuid REFERENCES students(id);
CREATE FUNCTION fill_booked_student() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT student_id INTO NEW.booked_student_id FROM student_subject_enrollments WHERE id = NEW.enrollment_id;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_booked_student BEFORE INSERT ON lesson_occurrences FOR EACH ROW EXECUTE FUNCTION fill_booked_student();
ALTER TABLE lesson_occurrences ADD CONSTRAINT no_overlapping_student_lessons
  EXCLUDE USING gist (booked_student_id WITH =, tstzrange(scheduled_at, scheduled_end_at) WITH &&) WHERE (status <> 'CANCELLED');
