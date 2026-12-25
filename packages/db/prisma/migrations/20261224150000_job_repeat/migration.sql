-- A person may return a dead background job to the queue. The event stays the same row, so its handler
-- sees the same key and cannot do the work twice; every return is counted.
ALTER TABLE outbox_events
  ADD COLUMN repeats integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT ck_outbox_repeats CHECK (repeats >= 0);

CREATE OR REPLACE FUNCTION t04_guard_outbox() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  audit audit_events;
  delivery text[] := ARRAY['status','attempts','last_attempt_at','next_attempt_at','locked_by','locked_until','published_at','delivery_reference','last_error_code','updated_at'];
BEGIN
  IF TG_OP='INSERT' THEN
    SELECT * INTO audit FROM audit_events WHERE id=NEW.audit_event_id;
    IF audit.result IS DISTINCT FROM 'SUCCESS'::"AuditResult" OR audit.source_operation_id IS DISTINCT FROM NEW.source_operation_id THEN
      RAISE EXCEPTION 'Outbox needs matching successful audit' USING ERRCODE='23514',CONSTRAINT='ck_outbox_audit';
    END IF;
    IF NEW.status<>'PENDING' OR NEW.published_at IS NOT NULL OR NEW.attempts<>0 OR NEW.repeats<>0 THEN RAISE EXCEPTION 'Outbox starts undelivered' USING ERRCODE='23514'; END IF;
  ELSIF OLD.status='DEAD' AND NEW.status='PENDING' THEN
    IF NEW.repeats<>OLD.repeats+1 OR NEW.attempts<>OLD.attempts OR NEW.locked_by IS NOT NULL OR
      (to_jsonb(NEW)-delivery-'repeats') IS DISTINCT FROM (to_jsonb(OLD)-delivery-'repeats') THEN
      RAISE EXCEPTION 'A dead event returns to the queue unchanged' USING ERRCODE='23514',CONSTRAINT='ck_outbox_immutable';
    END IF;
  ELSE
    IF OLD.status IN ('DELIVERED','DEAD') OR OLD.published_at IS NOT NULL OR NEW.attempts<OLD.attempts OR
      (to_jsonb(NEW)-delivery) IS DISTINCT FROM (to_jsonb(OLD)-delivery) THEN
      RAISE EXCEPTION 'Outbox source/payload or delivered state is immutable' USING ERRCODE='23514',CONSTRAINT='ck_outbox_immutable';
    END IF;
  END IF;
  RETURN NEW;
END $$;
