-- Letters to people who work here (not only to pupils and leads) and one repeat of a failed letter.
ALTER TYPE student_notification_type ADD VALUE IF NOT EXISTS 'REQUISITES_CHANGED';
ALTER TYPE student_notification_type ADD VALUE IF NOT EXISTS 'BACKGROUND_JOB_FAILED';

ALTER TABLE notification_dispatches
  ADD COLUMN account_id uuid,
  ADD COLUMN retry_of_id uuid,
  ADD CONSTRAINT fk_dispatch_account FOREIGN KEY (account_id) REFERENCES auth_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT fk_dispatch_retry_of FOREIGN KEY (retry_of_id) REFERENCES notification_dispatches(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT ck_dispatch_retry_of CHECK (retry_of_id IS NULL OR (retry_of_id <> id AND channel = 'EMAIL')),
  DROP CONSTRAINT mgr11_recipient,
  ADD CONSTRAINT mgr11_recipient CHECK (
    num_nonnulls(student_id, lead_id, account_id) = 1
    AND (student_id IS NOT NULL OR (channel = 'EMAIL' AND source_id IS NULL)));
CREATE UNIQUE INDEX notification_dispatches_retry_of_id_key ON notification_dispatches (retry_of_id);
CREATE INDEX notification_dispatches_account_id_idx ON notification_dispatches (account_id);
CREATE INDEX idx_dispatch_failed_mail ON notification_dispatches (created_at DESC, id) WHERE status = 'FAILED' AND channel = 'EMAIL';
