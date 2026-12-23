-- Draft. The director decides, the teacher returns the money, the proof closes the obligation.
ALTER TABLE refund_records ADD COLUMN executor_teacher_id uuid REFERENCES teacher_accounts(id), ADD COLUMN application_id uuid REFERENCES representative_actions(id),
  ADD COLUMN payee_id uuid REFERENCES representatives(id), ADD COLUMN payee_change_document_id uuid REFERENCES private_documents(id), ADD COLUMN due_on date,
  ADD CONSTRAINT ck_refund_executor CHECK (num_nonnulls(executor_teacher_id, payee_id, due_on) IN (0, 3));
ALTER TABLE refund_transfers ADD COLUMN proof_document_id uuid REFERENCES private_documents(id);
CREATE FUNCTION guard_executor_refund() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sub subscriptions;
BEGIN
  SELECT * INTO sub FROM subscriptions WHERE id = NEW.subscription_id;
  IF NEW.executor_teacher_id IS DISTINCT FROM sub.executor_teacher_id THEN
    RAISE EXCEPTION 'The teacher who was paid returns the money' USING ERRCODE='23514', CONSTRAINT='ck_refund_executor_scope';
  END IF;
  IF NEW.executor_teacher_id IS NOT NULL AND NEW.payee_change_document_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM payment_distributions d JOIN payment_receipts p ON p.id = d.payment_id WHERE d.subscription_id = sub.id AND p.payer_id = NEW.payee_id) THEN
    RAISE EXCEPTION 'Refund goes to the payer' USING ERRCODE='23514', CONSTRAINT='ck_refund_payee';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_executor_refund BEFORE INSERT OR UPDATE ON refund_records FOR EACH ROW EXECUTE FUNCTION guard_executor_refund();
CREATE FUNCTION guard_refund_proof() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind = 'PAID' AND NEW.status = 'VERIFIED' AND NEW.proof_document_id IS NULL
    AND EXISTS (SELECT 1 FROM refund_records WHERE id = NEW.refund_id AND executor_teacher_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Proof of the transfer required' USING ERRCODE='23514', CONSTRAINT='ck_refund_proof';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_refund_proof BEFORE INSERT OR UPDATE ON refund_transfers FOR EACH ROW EXECUTE FUNCTION guard_refund_proof();
-- A teacher's refund never touches the operator's cash, so there is no journal pair to demand.
DO $$
DECLARE body text := pg_get_functiondef('assert_refund_journal'::regproc);
BEGIN
  body := replace(body, 'SELECT count(*),count(*) FILTER', 'IF EXISTS (SELECT 1 FROM refund_records r WHERE r.executor_teacher_id IS NOT NULL
    AND r.id = CASE WHEN transfer THEN (SELECT refund_id FROM refund_transfers WHERE id=source_id) ELSE source_id END) THEN RETURN; END IF;
  SELECT count(*),count(*) FILTER');
  EXECUTE body;
END $$;
