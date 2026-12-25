BEGIN;

-- One-time proof that lets an invited manager or teacher set the first password.
CREATE TABLE staff_invitations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    uuid NOT NULL,
  token_hash    char(64) NOT NULL,
  created_by_id uuid NOT NULL,
  created_at    timestamptz(3) NOT NULL DEFAULT now(),
  expires_at    timestamptz(3) NOT NULL,
  accepted_at   timestamptz(3),
  revoked_at    timestamptz(3),
  CONSTRAINT fk_staff_invitation_account FOREIGN KEY (account_id) REFERENCES auth_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_staff_invitation_author FOREIGN KEY (created_by_id) REFERENCES staff_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT ck_staff_invitation_hash CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_staff_invitation_period CHECK (expires_at > created_at AND expires_at <= created_at + interval '72 hours'),
  CONSTRAINT ck_staff_invitation_end CHECK (
    num_nonnulls(accepted_at, revoked_at) <= 1
    AND (accepted_at IS NULL OR (accepted_at >= created_at AND accepted_at < expires_at))
    AND (revoked_at IS NULL OR revoked_at >= created_at))
);
CREATE UNIQUE INDEX staff_invitations_token_hash_key ON staff_invitations (token_hash);
CREATE UNIQUE INDEX uq_staff_invitation_open ON staff_invitations (account_id) WHERE accepted_at IS NULL AND revoked_at IS NULL;
CREATE INDEX staff_invitations_account_id_created_at_idx ON staff_invitations (account_id, created_at);
CREATE INDEX staff_invitations_created_by_id_idx ON staff_invitations (created_by_id);

CREATE FUNCTION guard_staff_invitation() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM t03_assert_director(NEW.created_by_id, clock_timestamp());
    IF num_nonnulls(NEW.accepted_at, NEW.revoked_at) > 0 OR NOT EXISTS (
      SELECT 1 FROM auth_accounts a WHERE a.id = NEW.account_id AND a.kind <> 'STUDENT'
        AND a.password_hash IS NULL AND a.disabled_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM webauthn_credentials c WHERE c.account_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM role_assignments ra JOIN roles r ON r.id = ra.role_id
          WHERE ra.account_id = a.id AND r.code NOT IN ('MANAGER', 'TEACHER'))
    ) THEN
      RAISE EXCEPTION 'Only a manager or teacher who has not joined can be invited' USING ERRCODE = '23514', CONSTRAINT = 'ck_staff_invitation_account';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' OR num_nonnulls(OLD.accepted_at, OLD.revoked_at) > 0
    OR to_jsonb(NEW) - 'accepted_at' - 'revoked_at' IS DISTINCT FROM to_jsonb(OLD) - 'accepted_at' - 'revoked_at' THEN
    RAISE EXCEPTION 'Invitation history is final' USING ERRCODE = '23514', CONSTRAINT = 'ck_staff_invitation_final';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_staff_invitation BEFORE INSERT OR UPDATE OR DELETE ON staff_invitations
  FOR EACH ROW EXECUTE FUNCTION guard_staff_invitation();

REVOKE ALL ON staff_invitations FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE (accepted_at, revoked_at) ON staff_invitations TO online_school_runtime;
-- The client always sends this column, so without the right no account could be created, a pupil's one included.
GRANT INSERT (recovery_registration_required) ON auth_accounts TO online_school_runtime;
GRANT INSERT (id, account_id, account_kind, full_name, phone, email, created_at, updated_at), UPDATE (email)
  ON staff_accounts, teacher_accounts TO online_school_runtime;
-- The first working day; the existing trigger accepts it only from a director and keeps it final.
GRANT INSERT (id, teacher_id, starts_at, basis, recorded_by_id, source_operation_id, created_at, updated_at)
  ON teacher_engagements TO online_school_runtime;

COMMIT;
