BEGIN;

-- Two tariff categories. Rows created before them keep NULL and are sold only to each other.
CREATE TYPE subject_category AS ENUM ('SCHOOL_EDUCATION', 'FUTURE_SKILLS');
ALTER TABLE subjects ADD COLUMN category subject_category;
ALTER TABLE sale_conditions
  ADD COLUMN category subject_category,
  ADD COLUMN lesson_duration_min integer,
  ADD CONSTRAINT ck_sale_category_duration CHECK (
    num_nonnulls(category, lesson_duration_min) IN (0, 2) AND lesson_duration_min > 0
  );

-- A subject never moves to another tariff: sold subscriptions and booked lessons rely on it.
CREATE FUNCTION guard_subject_category() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION 'Subject category is final' USING ERRCODE = '23514', CONSTRAINT = 'ck_subject_category_final';
END $$;
CREATE TRIGGER trg_subject_category BEFORE UPDATE ON subjects FOR EACH ROW
  WHEN (OLD.category IS NOT NULL AND NEW.category IS DISTINCT FROM OLD.category)
  EXECUTE FUNCTION guard_subject_category();

-- New catalogue versions always name their category; retiring an older one stays possible.
CREATE FUNCTION guard_sale_category() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION 'A published sale version needs a category' USING ERRCODE = '23514', CONSTRAINT = 'ck_sale_category_required';
END $$;
CREATE TRIGGER trg_sale_category BEFORE INSERT ON sale_conditions FOR EACH ROW
  WHEN (NEW.published_by_id IS NOT NULL AND NEW.category IS NULL)
  EXECUTE FUNCTION guard_sale_category();

-- The original history guard also refused to close a version, so a published price could never change.
-- Closing is now allowed; trg_sale_condition_version still demands a director's decision for it.
DROP TRIGGER trg_t03_history ON sale_conditions;
CREATE TRIGGER trg_sale_condition_terms BEFORE UPDATE ON sale_conditions FOR EACH ROW
  WHEN (to_jsonb(NEW) - ARRAY['valid_to', 'updated_at', 'retired_by_id', 'retirement_basis']
    IS DISTINCT FROM to_jsonb(OLD) - ARRAY['valid_to', 'updated_at', 'retired_by_id', 'retirement_basis'])
  EXECUTE FUNCTION t03_immutable_record();
CREATE TRIGGER trg_sale_condition_no_delete BEFORE DELETE ON sale_conditions FOR EACH ROW
  EXECUTE FUNCTION t03_immutable_record();

-- The last line of defence against selling a subject at the price of the other category.
CREATE FUNCTION guard_subscription_category() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF (SELECT s.category FROM public.student_subject_enrollments e JOIN public.subjects s ON s.id = e.subject_id WHERE e.id = NEW.enrollment_id)
    IS DISTINCT FROM (SELECT category FROM public.sale_conditions WHERE id = NEW.sale_condition_id) THEN
    RAISE EXCEPTION 'Subject and sale condition belong to different categories'
      USING ERRCODE = '23514', CONSTRAINT = 'ck_subscription_category';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_subscription_category BEFORE INSERT OR UPDATE OF enrollment_id, sale_condition_id ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION guard_subscription_category();

COMMIT;
