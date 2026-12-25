-- A pupil whose family pays the teacher gets an account after the first checked receipt.
-- Such money never enters the operator's ledger, so there is no ledger entry to ask for.
CREATE OR REPLACE FUNCTION mgr03_activation_distribution() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.activation_distribution_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM payment_distributions d JOIN subscriptions s ON s.id=d.subscription_id
    JOIN student_subject_enrollments e ON e.id=s.enrollment_id
    JOIN payment_receipts r ON r.id=d.payment_id
    WHERE d.id=NEW.activation_distribution_id AND d.subscription_id=NEW.activation_subscription_id
      AND d.payment_id=NEW.activation_payment_confirmation_id AND e.student_id=NEW.student_id
      AND d.approved_at<=NEW.activated_at
      AND CASE WHEN r.executor_teacher_id IS NOT NULL THEN r.verified_at<=NEW.activated_at
        ELSE EXISTS(SELECT 1 FROM ledger_documents doc JOIN ledger_entries le ON le.document_id=doc.id
          WHERE doc.distribution_id=d.id AND le.published_at<=NEW.activated_at AND le.effective_at<=NEW.activated_at) END
  ) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Activation distribution must be published for this student'; END IF;
  RETURN NEW;
END $$;
