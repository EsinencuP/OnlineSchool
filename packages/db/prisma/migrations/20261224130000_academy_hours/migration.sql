BEGIN;

-- When people of the academy answer. Every change is a new version from its own date.
CREATE TABLE academy_hours (
  id uuid NOT NULL,
  valid_from timestamptz(3) NOT NULL,
  -- Seven days from Monday: null for a day off or {"opens":"09:00","closes":"20:00"}.
  week jsonb NOT NULL,
  basis text NOT NULL,
  published_by_id uuid NOT NULL,
  source_operation_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT academy_hours_pkey PRIMARY KEY (id),
  CONSTRAINT fk_academy_hours_publisher FOREIGN KEY (published_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_academy_hours_week CHECK (jsonb_typeof(week) = 'array' AND jsonb_array_length(week) = 7),
  CONSTRAINT ck_academy_hours_basis CHECK (length(trim(basis)) BETWEEN 5 AND 500)
);
CREATE UNIQUE INDEX academy_hours_source_operation_id_key ON academy_hours (source_operation_id);
CREATE UNIQUE INDEX academy_hours_valid_from_key ON academy_hours (valid_from);
CREATE INDEX academy_hours_published_by_id_idx ON academy_hours (published_by_id);

CREATE FUNCTION guard_academy_hours() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM public.t03_assert_director(NEW.published_by_id, clock_timestamp());
  IF NEW.valid_from < clock_timestamp() - interval '1 minute' THEN
    RAISE EXCEPTION 'Working hours never change the past' USING ERRCODE = '23514', CONSTRAINT = 'ck_academy_hours_future';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_academy_hours BEFORE INSERT ON academy_hours FOR EACH ROW EXECUTE FUNCTION guard_academy_hours();
CREATE TRIGGER trg_academy_hours_history BEFORE UPDATE OR DELETE ON academy_hours FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

GRANT SELECT, INSERT ON academy_hours TO online_school_runtime;

COMMIT;
