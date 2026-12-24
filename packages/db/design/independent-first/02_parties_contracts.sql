-- Draft. What the adult did. The parties, their contracts, standing and accounts are migrations already.
-- One line per action of the adult that the manager received (docs/platform-rules.md).
CREATE TABLE representative_actions (
  id uuid PRIMARY KEY, student_id uuid NOT NULL REFERENCES students(id), representative_id uuid NOT NULL REFERENCES representatives(id),
  kind text NOT NULL CHECK (length(trim(kind)) > 0), received_at timestamptz(3) NOT NULL, channel text NOT NULL, details jsonb NOT NULL DEFAULT '{}',
  document_id uuid REFERENCES private_documents(id), lesson_occurrence_id uuid REFERENCES lesson_occurrences(id),
  corrects_id uuid UNIQUE REFERENCES representative_actions(id), recorded_by_id uuid NOT NULL REFERENCES staff_accounts(id),
  recorded_at timestamptz(3) NOT NULL DEFAULT now(), source_operation_id uuid NOT NULL UNIQUE,
  CHECK (received_at <= recorded_at)
);
CREATE INDEX ON representative_actions (student_id, received_at);
CREATE TRIGGER trg_action_history BEFORE UPDATE OR DELETE ON representative_actions FOR EACH ROW EXECUTE FUNCTION t03_immutable_record();

-- The API role only adds lines.
GRANT SELECT, INSERT ON representative_actions TO online_school_runtime;
