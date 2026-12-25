# Foundation ERD

Generated from the reviewed Prisma schema. SQL-only guards are verified separately against PostgreSQL catalog metadata.

```mermaid
erDiagram
  academy_hours {
    String id PK
    DateTime valid_from
    Json week
    String basis
    String published_by_id
    String source_operation_id
    DateTime created_at
  }
  staff_accounts ||--o{ academy_hours : "fk_academy_hours_publisher"
  access_revocations {
    String id PK
    String account_id
    String session_id
    String revoked_by_account_id
    String reason
    String source
    DateTime revoked_at
    DateTime created_at
    DateTime updated_at
  }
  auth_accounts ||--o{ access_revocations : "fk_revocation_account"
  sessions o|--o{ access_revocations : "fk_revocation_session_owner"
  auth_accounts o|--o{ access_revocations : "fk_revocation_actor"
  assigned_managers {
    String id PK
    String manager_id
    String lead_id
    String student_id
    DateTime assigned_at
    DateTime ended_at
    DateTime created_at
    DateTime updated_at
  }
  staff_accounts ||--o{ assigned_managers : "fk_manager_staff"
  leads o|--o{ assigned_managers : "fk_manager_lead"
  students o|--o{ assigned_managers : "fk_manager_student"
  audit_events {
    String id PK
    String actor_id
    AuditActorKind actor_kind
    String system_actor_ref
    String action
    String resource_type
    String resource_id
    AuditResult result
    String request_id
    String source_operation_id
    String event_key
    Json metadata
    DateTime recorded_at
    DateTime created_at
    DateTime updated_at
  }
  auth_accounts o|--o{ audit_events : "fk_t04_audit_event_actor"
  auth_accounts {
    DateTime email_verified_at
    String id PK
    AccountKind kind
    String login_id
    String password_hash
    DateTime disabled_at
    Boolean recovery_registration_required
    DateTime created_at
    DateTime updated_at
  }
  auth_rate_limits {
    String id PK
    String bucket_key
    Int attempts
    DateTime window_started_at
    DateTime expires_at
    DateTime created_at
    DateTime updated_at
  }
  commission_adjustments {
    String id PK
    String charge_id
    Decimal delta
    String reason
    String financial_period_id
    String author_id
    DateTime effective_at
    String source_operation_id
    DateTime created_at
  }
  staff_accounts ||--o{ commission_adjustments : "author"
  commission_charges ||--o{ commission_adjustments : "charge"
  financial_periods ||--o{ commission_adjustments : "financial_period"
  commission_charges {
    String id PK
    String teacher_id
    String paid_right_id
    String lesson_occurrence_id
    String consumption_id
    String reason
    Decimal price
    Int points
    AccrualRateBasis share_basis
    Decimal share
    Decimal amount
    String currency
    String terms_contract_id
    String financial_period_id
    DateTime charged_at
    String reversed_by_id
    String source_operation_id
    DateTime created_at
  }
  entitlement_consumptions o|--o{ commission_charges : "consumption"
  financial_periods ||--o{ commission_charges : "financial_period"
  lesson_occurrences ||--o{ commission_charges : "lesson_occurrence"
  paid_rights ||--o{ commission_charges : "paid_right"
  commission_adjustments o|--o| commission_charges : "reversed_by"
  teacher_accounts ||--o{ commission_charges : "teacher"
  contracts ||--o{ commission_charges : "terms_contract"
  commission_disputes {
    String id PK
    String charge_id
    String reason
    DateTime opened_at
    DateTime resolved_at
    String resolved_by_id
    String resolution
    String adjustment_id
    String source_operation_id
  }
  commission_adjustments o|--o{ commission_disputes : "adjustment"
  commission_charges ||--o{ commission_disputes : "charge"
  staff_accounts o|--o{ commission_disputes : "resolved_by"
  commission_payment_allocations {
    String payment_id
    String statement_id
    Decimal amount
  }
  commission_payments ||--o{ commission_payment_allocations : "payment"
  commission_statements ||--o{ commission_payment_allocations : "statement"
  commission_payments {
    String id PK
    String teacher_id
    Decimal amount
    String currency
    DateTime received_at
    String bank_operation_ref
    String registered_by_id
    String confirmed_by_id
    DateTime confirmed_at
    String source_operation_id
    DateTime created_at
  }
  staff_accounts o|--o{ commission_payments : "confirmed_by"
  staff_accounts ||--o{ commission_payments : "registered_by"
  teacher_accounts o|--o{ commission_payments : "teacher"
  commission_statements {
    String id PK
    String teacher_id
    String financial_period_id
    Decimal charged
    Decimal adjusted
    Decimal disputed
    DateTime published_at
    DateTime answered_at
    String source_operation_id
  }
  financial_periods ||--o{ commission_statements : "financial_period"
  teacher_accounts ||--o{ commission_statements : "teacher"
  confirmed_payouts {
    String id PK
    String attempt_id
    Decimal amount
    String currency
    DateTime confirmed_at
    String confirmed_by_id
    String provider
    String provider_confirmation_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  payout_attempts ||--o| confirmed_payouts : "fk_t03_confirmed_payout_attempt"
  staff_accounts ||--o{ confirmed_payouts : "fk_t03_confirmed_payout_confirmed_by"
  contact_logs {
    String id PK
    String lead_id
    String student_id
    String representative_id
    String manager_id
    ContactChannel channel
    String outcome
    String teacher_id
    String task_id
    String corrects_id
    String result
    String next_action
    DateTime occurred_at
    DateTime created_at
    DateTime updated_at
  }
  leads o|--o{ contact_logs : "fk_contact_lead"
  students o|--o{ contact_logs : "fk_contact_student"
  representatives o|--o{ contact_logs : "fk_contact_representative"
  teacher_accounts o|--o{ contact_logs : "fk_contact_teacher"
  crm_tasks o|--o{ contact_logs : "fk_contact_task"
  contact_logs o|--o| contact_logs : "fk_contact_corrects"
  staff_accounts ||--o{ contact_logs : "fk_contact_staff"
  contract_revisions {
    String id PK
    ContractKind kind
    String revision
    String locale
    DateTime published_at
    String published_by_id
    String source_operation_id
    DateTime created_at
    String text_sha256
    String document_id
    String_array marks
    String_array required_marks
  }
  staff_accounts ||--o{ contract_revisions : "fk_contract_revision_publisher"
  private_documents o|--o| contract_revisions : "fk_contract_revision_document"
  contracts {
    String id PK
    ContractKind kind
    String revision_id
    String operator_version_id
    String teacher_id
    String representative_id
    String student_id
    String document_id
    DateTime signed_on
    DateTime valid_from
    String checked_by_id
    DateTime ended_at
    String end_reason
    String ended_by_id
    String end_document_id
    String end_checked_by_id
    DateTime end_checked_at
    String end_check_note
    String source_operation_id
    DateTime created_at
  }
  contract_revisions ||--o{ contracts : "fk_contract_revision"
  operator_versions o|--o{ contracts : "fk_contract_operator"
  teacher_accounts o|--o{ contracts : "fk_contract_teacher"
  representatives o|--o{ contracts : "fk_contract_representative"
  students o|--o{ contracts : "fk_contract_student"
  private_documents o|--o| contracts : "fk_contract_end_document"
  staff_accounts o|--o{ contracts : "fk_contract_end_checker"
  private_documents ||--o| contracts : "fk_contract_document"
  staff_accounts ||--o{ contracts : "fk_contract_checker"
  staff_accounts o|--o{ contracts : "fk_contract_ender"
  course_groups {
    String id PK
    String course_id
    String teacher_id
    CourseGroupStatus status
    DateTime started_at
    DateTime finished_at
    String source_operation_id
    DateTime created_at
  }
  courses ||--o{ course_groups : "fk_course_group_course"
  teacher_accounts o|--o{ course_groups : "fk_course_group_teacher"
  courses {
    String id PK
    String subject_id
    Int lesson_count
    Int lessons_per_month
    Int lesson_duration_min
    Int min_start_size
    Int max_size
    Int join_days
    DateTime archived_at
    String source_operation_id
    DateTime created_at
  }
  subjects ||--o{ courses : "fk_course_subject"
  crm_tasks {
    Boolean system_resolved
    Int version
    DateTime escalated_at
    Json decision
    String original_consumption_id
    String ledger_publication_id
    String dispute_resolution_key
    String lesson_id
    Json payload
    String id PK
    String lead_id
    String student_id
    String assigned_manager_id
    CrmTaskType type
    CrmTaskStatus status
    String title
    DateTime due_at
    DateTime resolved_at
    String resolved_by_staff_id
    String source_event_id
    String idempotency_key
    DateTime created_at
    DateTime updated_at
  }
  entitlement_consumptions o|--o{ crm_tasks : "original_consumption"
  ledger_entries o|--o| crm_tasks : "ledger_publication"
  lesson_occurrences o|--o{ crm_tasks : "fk_crm_task_lesson"
  leads o|--o{ crm_tasks : "fk_task_lead"
  students o|--o{ crm_tasks : "fk_task_student"
  staff_accounts o|--o{ crm_tasks : "fk_task_assigned_staff"
  staff_accounts o|--o{ crm_tasks : "fk_task_resolved_staff"
  outbox_events o|--o{ crm_tasks : "fk_t04_crm_source_event"
  discount_approvals {
    String id PK
    String student_id
    Int percent_bps
    String basis
    String note
    String status
    String sale_condition_id
    Int max_lessons
    String rules_version
    String requested_by_id
    String decided_by_id
    DateTime decided_at
    String decision_reason
    DateTime expires_at
    DateTime consumed_at
    String source_operation_id
    DateTime created_at
  }
  staff_accounts o|--o{ discount_approvals : "decided_by"
  staff_accounts ||--o{ discount_approvals : "requested_by"
  sale_conditions o|--o{ discount_approvals : "sale_condition"
  students ||--o{ discount_approvals : "student"
  document_counters {
    String series
    Int year
    Int last_number
  }
  document_templates {
    String id PK
    String kind
    Int version
    Json content
    Int retention_years
    String published_by_id
    DateTime published_at
    String source_operation_id
  }
  staff_accounts ||--o{ document_templates : "published_by"
  education_report_reads {
    String id PK
    String report_id
    String student_id
    String read_by
    DateTime read_at
  }
  education_reports ||--o{ education_report_reads : "report_ref"
  students ||--o{ education_report_reads : "student_ref"
  auth_accounts ||--o{ education_report_reads : "account_ref"
  education_reports {
    Int confirmed_lesson_count_snapshot
    String id PK
    String checkpoint_id
    String author_id
    Int version
    DateTime period_start
    DateTime period_end
    Json content
    EducationReportStatus status
    DateTime generated_at
    DateTime published_at
    String published_by
    String supersedes_report_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  progress_checkpoints ||--o{ education_reports : "fk_t04_education_report_checkpoint"
  teacher_accounts ||--o{ education_reports : "fk_t04_education_report_author"
  teacher_accounts o|--o{ education_reports : "fk_t04_education_report_published_by"
  education_reports o|--o| education_reports : "fk_t04_education_report_supersedes_report"
  entitlement_adjustments {
    String revocation_id
    String refund_id
    String id PK
    String grant_id
    String original_consumption_id
    EntitlementAdjustmentKind kind
    Int delta_quantity
    String author_id
    String reason
    DateTime effective_at
    String financial_period_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  payment_revocations o|--o{ entitlement_adjustments : "revocation"
  refund_records o|--o{ entitlement_adjustments : "refund"
  entitlement_grants ||--o{ entitlement_adjustments : "fk_t03_entitlement_adjustment_grant"
  entitlement_consumptions o|--o{ entitlement_adjustments : "fk_t03_entitlement_adjustment_original_consumption"
  staff_accounts ||--o{ entitlement_adjustments : "fk_t03_entitlement_adjustment_author"
  financial_periods ||--o{ entitlement_adjustments : "fk_t03_entitlement_adjustment_financial_period"
  entitlement_consumptions {
    String paid_right_id
    String id PK
    String grant_id
    String subscription_id
    String lesson_occurrence_id
    Int quantity
    ConsumptionBasis basis
    String reason
    String authorized_by_id
    DateTime consumed_at
    DateTime cancelled_at
    String cancellation_adjustment_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  paid_rights o|--o{ entitlement_consumptions : "paid_right"
  entitlement_grants ||--o{ entitlement_consumptions : "fk_t03_entitlement_consumption_grant"
  subscriptions ||--o{ entitlement_consumptions : "fk_t03_entitlement_consumption_subscription"
  lesson_occurrences ||--o{ entitlement_consumptions : "fk_t03_entitlement_consumption_lesson_occurrence"
  staff_accounts ||--o{ entitlement_consumptions : "fk_t03_entitlement_consumption_authorized_by"
  entitlement_adjustments o|--o| entitlement_consumptions : "fk_t03_entitlement_consumption_cancellation_adjustment"
  entitlement_grants {
    String id PK
    String subscription_id
    String payment_distribution_id
    Int quantity
    GrantBasis basis
    DateTime granted_at
    String authorized_by_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  subscriptions ||--o{ entitlement_grants : "fk_t03_entitlement_grant_subscription"
  payment_distributions ||--o{ entitlement_grants : "fk_t03_entitlement_grant_payment_distribution"
  staff_accounts ||--o{ entitlement_grants : "fk_t03_entitlement_grant_authorized_by"
  file_audit_logs {
    String id PK
    String s3_object_id
    String permission_id
    FileAuditAction action
    String actor_id
    DateTime at
    AuditResult result
    String request_id
    String event_key
    DateTime created_at
    DateTime updated_at
  }
  s3_objects ||--o{ file_audit_logs : "fk_t04_file_audit_log_s3_object"
  file_permissions o|--o{ file_audit_logs : "fk_t04_file_audit_log_permission"
  auth_accounts ||--o{ file_audit_logs : "fk_t04_file_audit_log_actor"
  file_permissions {
    String educational_subject_id
    String lesson_occurrence_id
    String lesson_title
    String id PK
    String s3_object_id
    String subject_id
    AccountKind subject_type
    String granted_by
    DateTime granted_at
    Boolean can_download
    DateTime expires_at
    DateTime revoked_at
    String revoked_by
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  subjects o|--o{ file_permissions : "fk_stu06_material_subject"
  lesson_occurrences o|--o{ file_permissions : "fk_stu06_material_lesson"
  s3_objects ||--o{ file_permissions : "fk_t04_file_permission_s3_object"
  auth_accounts ||--o{ file_permissions : "fk_t04_file_permission_granted_by"
  auth_accounts o|--o{ file_permissions : "fk_t04_file_permission_revoked_by"
  auth_accounts ||--o{ file_permissions : "fk_t04_permission_subject"
  financial_period_disputes {
    String id PK
    String period_id
    String lesson_id
    String task_id
    String report_id
    String source_entry_id
    String manager_id
    Int source_version
    String status_at_close
    DateTime registered_at
  }
  financial_periods ||--o{ financial_period_disputes : "fk_period_dispute_period"
  lesson_occurrences ||--o{ financial_period_disputes : "fk_period_dispute_lesson"
  crm_tasks o|--o{ financial_period_disputes : "fk_period_dispute_task"
  lesson_outcome_reports o|--o{ financial_period_disputes : "fk_period_dispute_report"
  ledger_entries o|--o{ financial_period_disputes : "fk_period_dispute_entry"
  staff_accounts o|--o{ financial_period_disputes : "fk_period_dispute_manager"
  financial_periods {
    String id PK
    DateTime starts_at
    DateTime ends_at
    DateTime closed_at
    String closed_by_id
    String closure_operation_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  staff_accounts o|--o{ financial_periods : "fk_t03_financial_period_closed_by"
  group_memberships {
    String id PK
    String group_id
    String enrollment_id
    DateTime joined_at
    DateTime left_at
    String leave_reason
    String source_operation_id
    DateTime created_at
  }
  course_groups ||--o{ group_memberships : "fk_group_membership_group"
  student_subject_enrollments ||--o{ group_memberships : "fk_group_membership_enrollment"
  group_sessions {
    String id PK
    String group_id
    Int number
    String teacher_id
    DateTime scheduled_at
    DateTime scheduled_end_at
    DateTime cancelled_at
    String source_operation_id
    DateTime created_at
  }
  course_groups ||--o{ group_sessions : "fk_group_session_group"
  teacher_accounts ||--o{ group_sessions : "fk_group_session_teacher"
  half_payment_approvals {
    String subscription_id PK
    DateTime rest_due_on
    String reason
    String approved_by_id
    DateTime approved_at
    String source_operation_id
  }
  staff_accounts ||--o{ half_payment_approvals : "approved_by"
  subscriptions ||--o| half_payment_approvals : "subscription"
  homework_assignment_attachments {
    String assignment_id
    String file_id
  }
  homework_assignments ||--o{ homework_assignment_attachments : "assignment"
  s3_objects ||--o{ homework_assignment_attachments : "file"
  homework_assignments {
    String id PK
    String subject_id
    String issued_by
    String title
    Json content
    DateTime due_at
    String lesson_occurrence_id
    DateTime archived_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  subjects ||--o{ homework_assignments : "fk_t04_homework_assignment_subject"
  teacher_accounts ||--o{ homework_assignments : "fk_t04_homework_assignment_issued_by"
  lesson_occurrences o|--o{ homework_assignments : "fk_t04_homework_assignment_lesson_occurrence"
  homework_deliveries {
    String id PK
    String assignment_id
    String enrollment_id
    String issued_by
    DateTime issued_at
    DateTime due_at
    DateTime cancelled_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  homework_assignments ||--o{ homework_deliveries : "fk_t04_homework_delivery_assignment"
  student_subject_enrollments ||--o{ homework_deliveries : "fk_t04_homework_delivery_enrollment"
  teacher_accounts ||--o{ homework_deliveries : "fk_t04_homework_delivery_issued_by"
  homework_drafts {
    String delivery_id PK
    String content
    DateTime expires_at
    DateTime updated_at
  }
  homework_deliveries ||--o| homework_drafts : "delivery"
  homework_submission_attachments {
    String submission_id
    String file_id
  }
  homework_submissions ||--o{ homework_submission_attachments : "submission"
  s3_objects ||--o{ homework_submission_attachments : "file"
  homework_submissions {
    String id PK
    String delivery_id
    String student_id
    DateTime submitted_at
    Int version
    Json content
    String supersedes_submission_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  homework_deliveries ||--o{ homework_submissions : "fk_t04_homework_submission_delivery"
  students ||--o{ homework_submissions : "fk_t04_homework_submission_student"
  homework_submissions o|--o| homework_submissions : "fk_t04_homework_submission_supersedes_submission"
  homework_uploads {
    String file_id PK
    String delivery_id
    String staging_key
    DateTime expires_at
    DateTime confirmed_at
  }
  s3_objects ||--o| homework_uploads : "file"
  homework_deliveries ||--o{ homework_uploads : "delivery"
  household_memberships {
    String id PK
    String household_id
    String student_id
    String representative_id
    MembershipStatus status
    DateTime valid_from
    DateTime valid_to
    String basis
    String recorded_by_staff_id
    DateTime created_at
    DateTime updated_at
  }
  households ||--o{ household_memberships : "fk_membership_household"
  students o|--o{ household_memberships : "fk_membership_student"
  representatives o|--o{ household_memberships : "fk_membership_representative"
  staff_accounts ||--o{ household_memberships : "fk_membership_recorder"
  households {
    String id PK
    String label
    DateTime archived_at
    String created_by_staff_id
    DateTime created_at
    DateTime updated_at
  }
  staff_accounts o|--o{ households : "fk_household_creator"
  idempotency_records {
    String id PK
    String scope
    String key
    String command_type
    String request_hash
    IdempotencyStatus status
    String result_hash
    Json result
    DateTime completed_at
    DateTime expires_at
    DateTime created_at
    DateTime updated_at
  }
  issued_document_files {
    String document_id
    String locale
    String bucket
    String object_key
    Int size_bytes
    String sha256
    DateTime stored_at
  }
  issued_documents ||--o{ issued_document_files : "document"
  issued_documents {
    String id PK
    String kind
    String series
    Int year
    Int number
    String template_id
    String contract_id
    String subscription_id
    String payment_id
    String student_id
    String teacher_id
    Json data
    String data_sha256
    DateTime retain_until
    String issued_by_id
    DateTime issued_at
    String source_operation_id
  }
  contracts ||--o{ issued_documents : "contract"
  staff_accounts ||--o{ issued_documents : "issued_by"
  payment_receipts o|--o{ issued_documents : "payment"
  students ||--o{ issued_documents : "student"
  subscriptions ||--o{ issued_documents : "subscription"
  teacher_accounts ||--o{ issued_documents : "teacher"
  document_templates ||--o{ issued_documents : "template"
  job_attempts {
    String id PK
    String job_id
    Int attempt_no
    DateTime started_at
    DateTime finished_at
    JobAttemptResult result
    String error
    String provider_request_id
    DateTime created_at
    DateTime updated_at
  }
  job_records ||--o{ job_attempts : "fk_t04_job_attempt_job"
  job_records {
    String id PK
    String type
    JobStatus status
    Json payload
    String source_operation_id
    String source_outbox_event_id
    String deduplication_key
    JobRetryPolicy retry_policy
    Int attempts
    Int max_attempts
    DateTime next_run_at
    String locked_by
    DateTime locked_until
    DateTime started_at
    DateTime finished_at
    String last_error_code
    DateTime created_at
    DateTime updated_at
  }
  outbox_events o|--o{ job_records : "fk_t04_job_record_source_outbox_event"
  lead_stage_events {
    String id PK
    String lead_id
    LeadStage from_stage
    LeadStage to_stage
    String actor
    String reason
    DateTime created_at
  }
  leads ||--o{ lead_stage_events : "lead"
  lead_student_links {
    String id PK
    String lead_id
    String student_id
    String checked_by_staff_id
    String basis
    DateTime linked_at
    DateTime unlinked_at
    DateTime created_at
    DateTime updated_at
  }
  leads ||--o{ lead_student_links : "fk_lead_link_lead"
  students ||--o{ lead_student_links : "fk_lead_link_student"
  staff_accounts ||--o{ lead_student_links : "fk_lead_link_staff"
  leads {
    String public_submission_id
    String public_submission_hash
    String public_privacy_notice
    Boolean public_duplicate_suspected
    DateTime archived_student_at
    LeadAudience audience
    String guardian_name
    String subject_id
    Int grade
    Int age_years
    String level
    String comment
    LeadLostReason lost_reason
    String lost_comment
    String trial_lesson_id
    Int version
    DateTime stage_changed_at
    DateTime converted_at
    String id PK
    LeadStage stage
    String full_name
    String phone
    String email
    String source
    DateTime archived_at
    DateTime created_at
    DateTime updated_at
  }
  subjects o|--o{ leads : "subject"
  lesson_occurrences o|--o| leads : "trial_lesson"
  learning_goal_history {
    String id PK
    String goal_id
    DateTime recorded_at
    Json before
    Json after
  }
  learning_goals ||--o{ learning_goal_history : "goal_ref"
  learning_goals {
    String id PK
    String enrollment_id
    String skill_id
    String text
    DateTime target_date
    LearningGoalStatus status
    String created_by
    String updated_by
    DateTime created_at
    DateTime updated_at
  }
  student_subject_enrollments ||--o{ learning_goals : "enrollment_ref"
  skill_entries o|--o{ learning_goals : "skill_ref"
  teacher_accounts ||--o{ learning_goals : "author_ref"
  teacher_accounts ||--o{ learning_goals : "editor_ref"
  ledger_documents {
    String commission_charge_id
    String commission_adjustment_id
    String commission_payment_id
    String refund_approval_id
    String refund_transfer_id
    String distribution_id
    String consumption_id
    String id PK
    String payment_id
    String refund_id
    String accrual_id
    String payout_id
    String correction_of_document_id
    String basis
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  commission_adjustments o|--o| ledger_documents : "commission_adjustment"
  commission_charges o|--o| ledger_documents : "commission_charge"
  commission_payments o|--o| ledger_documents : "commission_payment"
  refund_records o|--o| ledger_documents : "refund_approval"
  refund_transfers o|--o| ledger_documents : "refund_transfer"
  payment_distributions o|--o| ledger_documents : "fk_ledger_document_distribution"
  entitlement_consumptions o|--o| ledger_documents : "fk_ledger_document_consumption"
  payment_receipts o|--o| ledger_documents : "fk_t03_ledger_document_payment"
  refund_records o|--o| ledger_documents : "fk_t03_ledger_document_refund"
  teacher_accruals o|--o| ledger_documents : "fk_t03_ledger_document_accrual"
  confirmed_payouts o|--o| ledger_documents : "fk_t03_ledger_document_payout"
  ledger_documents o|--o{ ledger_documents : "fk_t03_ledger_document_correction_of_document"
  ledger_entries {
    Decimal entitlement_balance_before
    Decimal entitlement_balance_after
    String id PK
    String document_id
    String financial_period_id
    String currency
    DateTime effective_at
    DateTime balanced_at
    DateTime published_at
    String published_by_id
    String publication_operation_id
    Json balance_snapshot
    String reverses_entry_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  ledger_documents ||--o| ledger_entries : "fk_t03_ledger_entry_document"
  financial_periods ||--o{ ledger_entries : "fk_t03_ledger_entry_financial_period"
  staff_accounts o|--o{ ledger_entries : "fk_t03_ledger_entry_published_by"
  ledger_entries o|--o{ ledger_entries : "fk_t03_ledger_entry_reverses_entry"
  ledger_lines {
    String id PK
    String entry_id
    Int position
    LedgerAccountType account_type
    Decimal amount
    LedgerDirection direction
    String currency
    DateTime created_at
    DateTime updated_at
  }
  ledger_entries ||--o{ ledger_lines : "fk_t03_ledger_line_entry"
  lesson_actual_outcomes {
    String report_id
    String currency
    String id PK
    String lesson_occurrence_id
    String actual_teacher_id
    DateTime actual_started_at
    Int duration_min
    DateTime confirmed_at
    String confirmed_by_id
    String temporary_access_permission_id
    Decimal rate_snapshot
    Int points_snapshot
    AccrualRateBasis rate_basis
    String basis
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  lesson_outcome_reports o|--o| lesson_actual_outcomes : "fk_outcome_report"
  lesson_occurrences ||--o| lesson_actual_outcomes : "fk_t03_lesson_actual_outcome_lesson_occurrence"
  teacher_accounts ||--o{ lesson_actual_outcomes : "fk_t03_lesson_actual_outcome_actual_teacher"
  staff_accounts ||--o{ lesson_actual_outcomes : "fk_t03_lesson_actual_outcome_confirmed_by"
  temporary_access_permissions o|--o{ lesson_actual_outcomes : "fk_t03_lesson_actual_outcome_temporary_access_permission"
  lesson_admission_starts {
    String lesson_id PK
    String permission_id
    DateTime admitted_at
    String source_operation_id
  }
  lesson_occurrences ||--o| lesson_admission_starts : "lesson"
  temporary_access_permissions ||--o{ lesson_admission_starts : "permission"
  lesson_change_events {
    String id PK
    String lesson_occurrence_id
    String author_id
    Json old_values
    Json new_values
    String reason
    DateTime effective_at
    DateTime server_recorded_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  lesson_occurrences ||--o{ lesson_change_events : "fk_t03_lesson_change_event_lesson_occurrence"
  auth_accounts ||--o{ lesson_change_events : "fk_t03_lesson_change_event_author"
  lesson_occurrences {
    String group_session_id
    String trial_lead_id
    DateTime trial_started_at
    LessonKind kind
    String manager_subscription_id
    String google_meet_link
    Boolean meet_link_overridden
    Int student_reschedule_count
    Boolean reschedule_history_verified
    String confirmed_report_id
    DateTime occurrence_date
    Json rate_context_snapshot
    DateTime actual_start_at
    String actual_teacher_at_start_id
    Decimal rate_at_start_snapshot
    Int points_at_start_snapshot
    AccrualRateBasis rate_basis_at_start
    String rate_currency_at_start
    String id PK
    String enrollment_id
    String teaching_assignment_id
    String recurring_slot_id
    String scheduled_teacher_id
    DateTime original_scheduled_at
    DateTime scheduled_at
    DateTime scheduled_end_at
    LessonStatus status
    Int version
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  group_sessions o|--o{ lesson_occurrences : "fk_lesson_group_session"
  leads o|--o{ lesson_occurrences : "trial_source_lead"
  manager_subscriptions o|--o{ lesson_occurrences : "manager_subscription"
  lesson_outcome_reports o|--o| lesson_occurrences : "fk_lesson_confirmed_report"
  teacher_accounts o|--o{ lesson_occurrences : "fk_t03_lesson_start_teacher"
  student_subject_enrollments ||--o{ lesson_occurrences : "fk_t03_lesson_occurrence_enrollment"
  teaching_assignments ||--o{ lesson_occurrences : "fk_t03_lesson_occurrence_teaching_assignment"
  recurring_slots o|--o{ lesson_occurrences : "fk_t03_lesson_occurrence_recurring_slot"
  teacher_accounts ||--o{ lesson_occurrences : "fk_t03_lesson_occurrence_scheduled_teacher"
  lesson_outcome_dispute_decisions {
    String id PK
    String lesson_id
    String report_id
    String outcome_id
    String origin_period_id
    String director_id
    String result
    String evidence_reference
    String reason
    Boolean reconstructed_snapshot
    DateTime decided_at
    String source_operation_id
  }
  lesson_occurrences ||--o| lesson_outcome_dispute_decisions : "fk_lod_lesson"
  lesson_outcome_reports ||--o| lesson_outcome_dispute_decisions : "fk_lod_report"
  lesson_actual_outcomes o|--o| lesson_outcome_dispute_decisions : "fk_lod_outcome"
  financial_periods o|--o{ lesson_outcome_dispute_decisions : "fk_lod_period"
  staff_accounts ||--o{ lesson_outcome_dispute_decisions : "fk_lod_director"
  lesson_outcome_reports {
    Boolean student_no_show
    String id PK
    String lesson_occurrence_id
    String reported_by_id
    Int version
    Int lesson_version
    ReportedLessonResult result
    DateTime actual_started_at
    Int duration_min
    String note
    DateTime reported_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  lesson_occurrences ||--o{ lesson_outcome_reports : "fk_report_lesson"
  teacher_accounts ||--o{ lesson_outcome_reports : "fk_report_teacher"
  manager_availability {
    String manager_id PK
    String status
    DateTime changed_at
  }
  staff_accounts ||--o| manager_availability : "manager_availability_manager_id_fkey"
  manager_requests {
    String id PK
    String kind
    String student_id
    String subscription_id
    String requested_by_id
    String reason
    Int proposed_lessons
    DateTime proposed_until
    String status
    DateTime requested_at
    String decided_by_id
    DateTime decided_at
    String decision_note
    String permission_id
  }
  students ||--o{ manager_requests : "manager_requests_student_id_fkey"
  subscriptions ||--o{ manager_requests : "manager_requests_subscription_id_fkey"
  staff_accounts ||--o{ manager_requests : "manager_requests_requested_by_id_fkey"
  staff_accounts o|--o{ manager_requests : "manager_requests_decided_by_id_fkey"
  temporary_access_permissions o|--o{ manager_requests : "manager_requests_permission_id_fkey"
  manager_subscription_operations {
    String id PK
    String subscription_id
    ManagerSubscriptionOperationType type
    String distribution_id
    String ledger_publication_id
    Json payload
    String created_by_manager_id
    String source_operation_id
    DateTime created_at
  }
  manager_subscriptions ||--o{ manager_subscription_operations : "subscription"
  payment_distributions o|--o| manager_subscription_operations : "distribution"
  ledger_entries o|--o{ manager_subscription_operations : "ledger_publication"
  staff_accounts o|--o{ manager_subscription_operations : "manager"
  manager_subscription_periods {
    String financial_subscription_id PK
    String manager_subscription_id
    DateTime created_at
  }
  manager_subscriptions ||--o{ manager_subscription_periods : "subscription"
  subscriptions ||--o| manager_subscription_periods : "financial_subscription"
  manager_subscriptions {
    String id PK
    String enrollment_id
    String current_plan_id
    ManagerSubscriptionStatus status
    DateTime starts_at
    DateTime ends_at
    Int freeze_days_used
    String timezone
    DateTime created_at
    DateTime updated_at
  }
  student_subject_enrollments ||--o{ manager_subscriptions : "enrollment_ref"
  sale_conditions ||--o{ manager_subscriptions : "current_plan"
  mfa_challenges {
    String id PK
    String account_id
    String session_id
    MfaChallengePurpose purpose
    String challenge_hash
    String login_binding_hash
    DateTime expires_at
    DateTime used_at
    DateTime created_at
    DateTime updated_at
  }
  auth_accounts ||--o{ mfa_challenges : "fk_challenge_account"
  sessions o|--o{ mfa_challenges : "fk_challenge_session_owner"
  notification_dispatches {
    String lead_id
    String id PK
    String student_id
    String manager_id
    NotificationChannel channel
    StudentNotificationType template_code
    String locale
    Json variables
    String dedupe_key
    NotificationDeliveryStatus status
    String recipient_email
    String subject
    String body
    String source_id
    DateTime created_at
    DateTime sent_at
    DateTime first_attempt_at
    String failure_reason
    String provider_reference
    String account_id
    String retry_of_id
  }
  leads o|--o{ notification_dispatches : "lead"
  auth_accounts o|--o{ notification_dispatches : "fk_dispatch_account"
  notification_dispatches o|--o| notification_dispatches : "fk_dispatch_retry_of"
  students o|--o{ notification_dispatches : "student"
  staff_accounts o|--o{ notification_dispatches : "manager"
  student_notification_sources o|--o| notification_dispatches : "source"
  operator_versions {
    String id PK
    String legal_name
    String legal_form
    String registration_number
    DateTime valid_from
    DateTime valid_to
    String published_by_id
    String source_operation_id
    DateTime created_at
  }
  staff_accounts ||--o{ operator_versions : "fk_operator_version_publisher"
  outbox_events {
    String id PK
    OutboxStatus status
    String topic
    Int schema_version
    String aggregate_type
    String aggregate_id
    String source_operation_id
    String audit_event_id
    String event_key
    Json payload
    DateTime published_at
    Int attempts
    DateTime last_attempt_at
    DateTime next_attempt_at
    String locked_by
    DateTime locked_until
    String delivery_reference
    String last_error_code
    Int repeats
    DateTime created_at
    DateTime updated_at
  }
  audit_events ||--o{ outbox_events : "fk_t04_outbox_event_audit_event"
  paid_rights {
    String id PK
    String grant_id
    String subscription_id
    Int number
    Decimal list_price
    Decimal paid_price
    DateTime expires_at
    String retired_by_adjustment_id
    DateTime created_at
  }
  entitlement_grants ||--o{ paid_rights : "grant"
  entitlement_adjustments o|--o{ paid_rights : "retired_by_adjustment"
  subscriptions ||--o{ paid_rights : "subscription"
  payment_allocation_corrections {
    String id PK
    String source_distribution_id
    String target_subscription_id
    Decimal amount
    String reason
    String proposed_by_id
    DateTime proposed_at
    String source_operation_id
    AllocationCorrectionStatus status
    String decided_by_id
    DateTime decided_at
    String decision_reason
    String decision_operation_id
  }
  payment_distributions ||--o{ payment_allocation_corrections : "source_distribution"
  subscriptions o|--o{ payment_allocation_corrections : "target_subscription"
  staff_accounts ||--o{ payment_allocation_corrections : "proposer"
  staff_accounts o|--o{ payment_allocation_corrections : "decider"
  payment_distributions {
    String approved_by_staff_id
    Boolean manager_prepared
    String id PK
    String payment_id
    String subscription_id
    Decimal amount
    String currency
    String approved_by_director_id
    DateTime approved_at
    String approval_operation_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  staff_accounts o|--o{ payment_distributions : "approved_by_staff"
  payment_receipts ||--o{ payment_distributions : "fk_t03_payment_distribution_payment"
  subscriptions ||--o{ payment_distributions : "fk_t03_payment_distribution_subscription"
  staff_accounts o|--o{ payment_distributions : "fk_t03_payment_distribution_approved_by_director"
  payment_receipts {
    String executor_teacher_id
    String requisites_id
    String payer_id
    String receipt_document_id
    String bank_operation_ref
    String verified_by_id
    DateTime verified_at
    String verification_operation_id
    ManagerPaymentMethod method
    ManagerPaymentPurpose purpose
    DateTime received_at
    String manager_note
    DateTime approval_requested_at
    DateTime rejected_at
    String rejection_reason
    String rejected_by_staff_id
    String student_id
    String id PK
    Decimal amount
    String currency
    String registered_by_manager_id
    DateTime registered_at
    String confirmed_by_director_id
    DateTime confirmed_by_director_at
    String confirmation_operation_id
    String provider
    String external_reference
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  teacher_accounts o|--o{ payment_receipts : "executor_teacher"
  representatives o|--o{ payment_receipts : "payer"
  private_documents o|--o{ payment_receipts : "receipt_document"
  teacher_requisites o|--o{ payment_receipts : "requisites"
  staff_accounts o|--o{ payment_receipts : "verified_by"
  staff_accounts o|--o{ payment_receipts : "rejected_by_staff"
  students o|--o{ payment_receipts : "fk_payment_contact_student"
  staff_accounts ||--o{ payment_receipts : "fk_t03_payment_receipt_registered_by_manager"
  staff_accounts o|--o{ payment_receipts : "fk_t03_payment_receipt_confirmed_by_director"
  payment_revocations {
    String id PK
    String receipt_id
    String reason
    Int retired_rights
    Int used_rights
    String decided_by_id
    DateTime revoked_at
    String source_operation_id
  }
  staff_accounts ||--o{ payment_revocations : "decided_by"
  payment_receipts ||--o| payment_revocations : "receipt"
  payout_attempts {
    String id PK
    String obligation_id
    Decimal amount
    String currency
    PayoutAttemptStatus status
    String provider
    String provider_request_id
    String attempted_by_id
    DateTime attempted_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  payroll_obligations ||--o{ payout_attempts : "fk_t03_payout_attempt_obligation"
  staff_accounts ||--o{ payout_attempts : "fk_t03_payout_attempt_attempted_by"
  payroll_obligations {
    String id PK
    String accrual_id
    Decimal amount
    String currency
    DateTime recognized_at
    String recognition_entry_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  teacher_accruals ||--o| payroll_obligations : "fk_t03_payroll_obligation_accrual"
  ledger_entries o|--o| payroll_obligations : "fk_t03_payroll_obligation_recognition_entry"
  pdf_export_jobs {
    String id PK
    String student_id
    String requested_by
    DateTime requested_at
    String time_zone
    Json selection
    Json source_data
    DateTime source_as_of
    DateTime ready_at
    DateTime expires_at
    String bucket
    String object_key
    BigInt size_bytes
    String sha256
  }
  job_records ||--o| pdf_export_jobs : "job_ref"
  students ||--o{ pdf_export_jobs : "student_ref"
  auth_accounts ||--o{ pdf_export_jobs : "account_ref"
  private_documents {
    String id PK
    PrivateDocumentKind kind
    String staging_key
    DateTime expires_at
    DateTime confirmed_at
    DateTime created_at
  }
  s3_objects ||--o| private_documents : "fk_private_document_file"
  progress_checkpoints {
    String completed_by
    String teacher_summary
    String id PK
    String enrollment_id
    CheckpointType type
    Int confirmed_lesson_count
    String lesson_actual_outcome_id
    DateTime triggered_at
    DateTime completed_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  teacher_accounts o|--o{ progress_checkpoints : "completed_by_ref"
  student_subject_enrollments ||--o{ progress_checkpoints : "fk_t04_progress_checkpoint_enrollment"
  lesson_actual_outcomes ||--o{ progress_checkpoints : "fk_t04_progress_checkpoint_lesson_actual_outcome"
  pupil_archive_events {
    String id PK
    String student_id
    String kind
    String reason
    String author_id
    DateTime effective_at
    String source_operation_id
  }
  staff_accounts ||--o{ pupil_archive_events : "author"
  students ||--o{ pupil_archive_events : "student"
  receipt_cases {
    String id PK
    String receipt_id
    String kind
    String note
    String opened_by_id
    DateTime opened_at
    Boolean director_required
    String resolved_by_id
    DateTime resolved_at
    String resolution
    String source_operation_id
  }
  staff_accounts ||--o{ receipt_cases : "opened_by"
  payment_receipts ||--o{ receipt_cases : "receipt"
  staff_accounts o|--o{ receipt_cases : "resolved_by"
  recovery_authorizations {
    String id PK
    String subject_account_id
    String authorized_actor_id
    String identity_evidence_ref
    String owner_instruction_ref
    String reason
    DateTime verified_at
    DateTime expires_at
    DateTime created_at
    DateTime updated_at
  }
  auth_accounts ||--o{ recovery_authorizations : "fk_recovery_subject"
  auth_accounts ||--o{ recovery_authorizations : "fk_recovery_authorizer"
  recovery_requests {
    String id PK
    String authorization_id
    String command_operation_id
    String token_hash
    DateTime expires_at
    DateTime completed_at
    DateTime revoked_at
    DateTime created_at
    DateTime updated_at
  }
  recovery_authorizations ||--o| recovery_requests : "fk_recovery_request_authorization"
  recovery_states {
    String id PK
    String job_id
    Int attempt_no
    String operation_key
    String provider
    String provider_request_id
    String ext_resource_id
    RecoveryStatus status
    Int check_attempts
    String locked_by
    DateTime locked_until
    DateTime last_checked_at
    DateTime next_check_at
    DateTime reconciled_at
    String evidence_ref
    String reason_code
    DateTime created_at
    DateTime updated_at
  }
  job_records ||--o{ recovery_states : "fk_t04_recovery_state_job"
  recurring_slots {
    Int version
    String id PK
    String enrollment_id
    String teaching_assignment_id
    String rule
    String timezone
    DateTime active_from
    DateTime active_until
    Int duration_min
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  student_subject_enrollments ||--o{ recurring_slots : "fk_t03_recurring_slot_enrollment"
  teaching_assignments ||--o{ recurring_slots : "fk_t03_recurring_slot_teaching_assignment"
  refund_records {
    String request_id
    String prepared_by_id
    DateTime prepared_at
    Int version
    Json calculation_snapshot
    String quote_revision
    String approval_basis
    String declined_by_id
    DateTime declined_at
    String decline_reason
    String id PK
    String subscription_id
    Decimal calculated_amount
    Decimal original_paid_unit_price
    Int paid_unused_quantity
    String calculation_basis
    String currency
    Decimal approved_amount
    String approved_by_director_id
    DateTime approved_by_director_at
    String approval_operation_id
    Decimal executed_amount
    DateTime executed_at
    String execution_reference
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  manager_requests o|--o| refund_records : "request"
  staff_accounts o|--o{ refund_records : "prepared_by"
  staff_accounts o|--o{ refund_records : "declined_by"
  subscriptions ||--o{ refund_records : "fk_t03_refund_record_subscription"
  staff_accounts o|--o{ refund_records : "fk_t03_refund_record_approved_by_director"
  refund_transfers {
    String id PK
    String refund_id
    RefundTransferKind kind
    RefundTransferStatus status
    Decimal amount
    DateTime occurred_at
    String reference
    String channel
    String evidence
    String original_transfer_id
    String reported_by_id
    DateTime reported_at
    String reviewed_by_id
    DateTime reviewed_at
    String review_reason
    String source_operation_id
    String review_operation_id
  }
  refund_records ||--o{ refund_transfers : "refund"
  staff_accounts ||--o{ refund_transfers : "reported_by"
  staff_accounts o|--o{ refund_transfers : "reviewed_by"
  refund_transfers o|--o{ refund_transfers : "original_transfer"
  relationship_verifications {
    String id PK
    String link_id
    VerificationStatus result
    String basis
    String evidence_ref
    String verified_by_staff_id
    DateTime verified_at
    DateTime created_at
    DateTime updated_at
  }
  student_representative_links ||--o{ relationship_verifications : "fk_verification_link"
  staff_accounts ||--o{ relationship_verifications : "fk_verification_staff"
  representatives {
    String id PK
    String full_name
    String phone
    String email
    DateTime archived_at
    DateTime created_at
    DateTime updated_at
  }
  role_assignments {
    String id PK
    String account_id
    String role_id
    String assigned_by_staff_id
    DateTime valid_from
    DateTime valid_to
    DateTime created_at
    DateTime updated_at
  }
  auth_accounts ||--o{ role_assignments : "fk_role_assignment_account"
  roles ||--o{ role_assignments : "fk_role_assignment_role"
  staff_accounts o|--o{ role_assignments : "fk_role_assignment_staff"
  roles {
    String id PK
    RoleCode code
    DateTime created_at
    DateTime updated_at
  }
  runtime_heartbeats {
    String instance_id PK
    String component
    DateTime last_seen_at
    DateTime stopped_at
  }
  s3_objects {
    String file_name
    String id PK
    String bucket
    String key
    BigInt size
    String content_type
    S3ObjectStatus status
    DateTime uploaded_at
    DateTime verified_at
    String sha256
    String uploaded_by
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  auth_accounts ||--o{ s3_objects : "fk_t04_s3_object_uploaded_by"
  sale_conditions {
    SubjectCategory category
    Int lesson_duration_min
    String published_by_id
    String publication_basis
    String retired_by_id
    String retirement_basis
    Int duration_days
    String id PK
    String code
    Int version
    Int lesson_count
    Decimal list_price
    Decimal discount_amount
    Decimal price
    Decimal lesson_unit_price
    String currency
    DateTime valid_from
    DateTime valid_to
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  staff_accounts o|--o{ sale_conditions : "published_by"
  staff_accounts o|--o{ sale_conditions : "retired_by"
  schedule_change_approvals {
    String id PK
    String lesson_id
    Int lesson_version
    String request_hash
    Json payload
    String requested_by_id
    String approved_by_id
    DateTime approved_at
    DateTime consumed_at
    String source_operation_id
    DateTime created_at
  }
  lesson_occurrences ||--o{ schedule_change_approvals : "lesson"
  staff_accounts ||--o{ schedule_change_approvals : "requester"
  staff_accounts o|--o{ schedule_change_approvals : "director"
  schedule_change_requests {
    String id PK
    String lesson_occurrence_id
    String recurring_slot_id
    String teacher_id
    DateTime requested_start_at
    DateTime requested_end_at
    String reason
    ScheduleRequestStatus status
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  lesson_occurrences o|--o{ schedule_change_requests : "fk_schedule_request_lesson"
  recurring_slots o|--o{ schedule_change_requests : "fk_schedule_request_slot"
  teacher_accounts ||--o{ schedule_change_requests : "fk_schedule_request_teacher"
  sessions {
    String user_agent
    String ip_address
    String id PK
    String account_id
    String token_hash
    String csrf_token_hash
    DateTime expires_at
    DateTime revoked_at
    DateTime mfa_verified_at
    Boolean recovery_only
    DateTime last_seen_at
    DateTime created_at
    DateTime updated_at
  }
  auth_accounts ||--o{ sessions : "fk_session_account"
  skill_assessments {
    String public_comment
    String id PK
    String skill_id
    String enrollment_id
    String assessed_by
    DateTime assessed_at
    String lesson_ref
    SkillLevel level
    Int version
    String basis
    String supersedes_assessment_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  skill_entries ||--o{ skill_assessments : "fk_t04_skill_assessment_skill"
  student_subject_enrollments ||--o{ skill_assessments : "fk_t04_skill_assessment_enrollment"
  teacher_accounts ||--o{ skill_assessments : "fk_t04_skill_assessment_assessed_by"
  lesson_occurrences o|--o{ skill_assessments : "fk_t04_skill_assessment_lesson_ref"
  skill_assessments o|--o| skill_assessments : "fk_t04_skill_assessment_supersedes_assessment"
  skill_audit_logs {
    String id PK
    String assessment_id
    String enrollment_id
    String skill_id
    String teacher_id
    DateTime changed_at
    String skill_name
    String teacher_name
    StudentSkillStatus from_status
    StudentSkillStatus to_status
    String public_comment
  }
  skill_assessments ||--o| skill_audit_logs : "assessment_ref"
  student_subject_enrollments ||--o{ skill_audit_logs : "enrollment_ref"
  skill_entries ||--o{ skill_audit_logs : "skill_ref"
  teacher_accounts ||--o{ skill_audit_logs : "teacher_ref"
  skill_entries {
    String category
    String student_id
    String id PK
    String subject_id
    String code
    String label
    String description
    DateTime archived_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  students o|--o{ skill_entries : "student_ref"
  subjects ||--o{ skill_entries : "fk_t04_skill_entry_subject"
  skill_snapshots {
    String id PK
    String checkpoint_id
    String enrollment_id
    String subject_name
    DateTime created_at
    Int lesson_number
    Json skills
    String teacher_summary
  }
  progress_checkpoints ||--o| skill_snapshots : "checkpoint_ref"
  student_subject_enrollments ||--o{ skill_snapshots : "enrollment_ref"
  slot_change_events {
    String id PK
    String slot_id
    String author_id
    Json old_values
    Json new_values
    String reason
    DateTime effective_at
    DateTime server_recorded_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  recurring_slots ||--o{ slot_change_events : "fk_slot_change_slot"
  auth_accounts ||--o{ slot_change_events : "fk_slot_change_author"
  staff_accounts {
    String student_whatsapp_url
    String student_telegram_url
    String student_phone_e164
    String id PK
    String account_id
    AccountKind account_kind
    String full_name
    String phone
    String email
    DateTime deactivated_at
    DateTime created_at
    DateTime updated_at
  }
  auth_accounts ||--o| staff_accounts : "fk_staff_account_auth"
  staff_invitations {
    String id PK
    String account_id
    String token_hash
    String created_by_id
    DateTime created_at
    DateTime expires_at
    DateTime accepted_at
    DateTime revoked_at
  }
  auth_accounts ||--o{ staff_invitations : "fk_staff_invitation_account"
  staff_accounts ||--o{ staff_invitations : "fk_staff_invitation_author"
  student_accounts {
    String activation_distribution_id
    DateTime temporary_password_issued_at
    DateTime temporary_password_expires_at
    String timezone
    String id PK
    String student_id
    String account_id
    AccountKind account_kind
    StudentActivationBasis activation_basis
    Boolean must_change_password
    String activation_subscription_id
    String activation_payment_confirmation_id
    String activation_director_admission_id
    String activation_confirmed_by_staff_id
    DateTime activated_at
    DateTime deactivated_at
    DateTime created_at
    DateTime updated_at
  }
  payment_distributions o|--o{ student_accounts : "activation_distribution_ref"
  students ||--o{ student_accounts : "fk_student_account_student"
  auth_accounts ||--o| student_accounts : "fk_student_account_auth"
  staff_accounts ||--o{ student_accounts : "fk_student_activation_staff"
  subscriptions ||--o{ student_accounts : "fk_t03_activation_subscription"
  payment_receipts ||--o{ student_accounts : "fk_t03_activation_payment"
  temporary_access_permissions o|--o{ student_accounts : "fk_t03_activation_director"
  student_dashboard_revisions {
    String student_id PK
    BigInt revision
    DateTime updated_at
  }
  students ||--o| student_dashboard_revisions : "fk_dashboard_revision_student"
  student_email_changes {
    String id PK
    String account_id
    String student_id
    String new_email
    String otp_hash
    DateTime issued_at
    DateTime expires_at
    Int attempts
    DateTime sent_at
    DateTime used_at
    DateTime revoked_at
  }
  auth_accounts ||--o{ student_email_changes : "account_ref"
  students ||--o{ student_email_changes : "student_ref"
  student_notification_sources {
    String id PK
    String student_id
    StudentNotificationType type
    String event_key
    Json payload
    DateTime occurred_at
    DateTime delivered_at
  }
  students ||--o{ student_notification_sources : "student_ref"
  student_notifications {
    String id PK
    String student_id
    StudentNotificationType type
    String title
    String body
    Json payload
    DateTime created_at
    DateTime read_at
    DateTime archived_at
  }
  students ||--o{ student_notifications : "student_ref"
  student_notification_sources ||--o| student_notifications : "source_ref"
  student_representative_links {
    String id PK
    String student_id
    String representative_id
    RelationshipRole role
    String basis
    VerificationStatus verification_status
    DateTime verified_at
    String verified_by_staff_id
    DateTime valid_from
    DateTime valid_to
    DateTime created_at
    DateTime updated_at
  }
  students ||--o{ student_representative_links : "fk_relation_student"
  representatives ||--o{ student_representative_links : "fk_relation_representative"
  staff_accounts o|--o{ student_representative_links : "fk_relation_verifier"
  student_subject_enrollments {
    String id PK
    String student_id
    String subject_id
    EnrollmentStatus status
    DateTime valid_from
    DateTime valid_to
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  students ||--o{ student_subject_enrollments : "fk_t03_student_subject_enrollment_student"
  subjects ||--o{ student_subject_enrollments : "fk_t03_student_subject_enrollment_subject"
  students {
    String notification_locale
    Int version
    String manager_note
    String display_name
    String avatar_file_id
    String id PK
    String full_name
    DateTime birth_date
    String phone
    String email
    DateTime archived_at
    DateTime created_at
    DateTime updated_at
  }
  s3_objects o|--o{ students : "avatar_ref"
  subject_events {
    String id PK
    String enrollment_id
    String kind
    String reason
    DateTime return_on
    Int remaining_lessons
    String remainder
    Int cancelled_lessons
    String author_id
    DateTime effective_at
    String source_operation_id
  }
  staff_accounts ||--o{ subject_events : "author"
  student_subject_enrollments ||--o{ subject_events : "enrollment"
  subjects {
    SubjectCategory category
    String id PK
    String code
    String name
    DateTime archived_at
    DateTime created_at
    DateTime updated_at
  }
  submission_reviews {
    String id PK
    String submission_id
    String reviewer_id
    Int version
    HomeworkReviewResult result
    String grade
    String comment
    DateTime reviewed_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  homework_submissions ||--o{ submission_reviews : "fk_t04_submission_review_submission"
  teacher_accounts ||--o{ submission_reviews : "fk_t04_submission_review_reviewer"
  subscription_freeze_history {
    String id PK
    String subscription_id
    DateTime frozen_from
    DateTime frozen_until
    DateTime replaced_at
    DateTime created_at
    DateTime updated_at
  }
  subscriptions ||--o{ subscription_freeze_history : "fk_stu07_freeze_subscription"
  subscription_freezes {
    String id PK
    String subscription_id
    DateTime starts_on
    DateTime ends_on
    DateTime actual_ends_on
    DateTime starts_at
    DateTime ends_at
    DateTime actual_ends_at
    ManagerFreezeReason reason
    String comment
    DateTime created_at
  }
  manager_subscriptions ||--o{ subscription_freezes : "subscription"
  subscriptions {
    String executor_teacher_id
    String contract_id
    Decimal list_unit_price
    String discount_approval_id
    String id PK
    String enrollment_id
    String sale_condition_id
    Int lesson_count
    Decimal full_price
    Decimal initial_discount_amount
    Decimal original_paid_unit_price
    String currency
    DateTime valid_from
    DateTime valid_to
    DateTime frozen_from
    DateTime frozen_until
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  contracts o|--o{ subscriptions : "contract"
  discount_approvals o|--o| subscriptions : "discount_approval"
  teacher_accounts o|--o{ subscriptions : "executor_teacher"
  student_subject_enrollments ||--o{ subscriptions : "fk_t03_subscription_enrollment"
  sale_conditions ||--o{ subscriptions : "fk_t03_subscription_sale_condition"
  task_escalations {
    String id PK
    String task_id
    String primary_manager_id
    String reason
    String manager_status
    DateTime accept_due_at
    DateTime escalated_at
    String accepted_by_id
    DateTime accepted_at
  }
  crm_tasks ||--o| task_escalations : "task_escalations_task_id_fkey"
  staff_accounts o|--o{ task_escalations : "task_escalations_primary_manager_id_fkey"
  staff_accounts o|--o{ task_escalations : "task_escalations_accepted_by_id_fkey"
  teacher_accounts {
    Boolean admission_required
    String id PK
    String account_id
    AccountKind account_kind
    String full_name
    String phone
    String email
    DateTime deactivated_at
    DateTime created_at
    DateTime updated_at
  }
  auth_accounts ||--o| teacher_accounts : "fk_teacher_account_auth"
  teacher_accruals {
    String exception_authorized_by_id
    String id PK
    String lesson_actual_outcome_id
    String teacher_id
    Decimal rate_snapshot
    Int points_snapshot
    AccrualRateBasis rate_basis
    Decimal amount
    String currency
    String basis
    DateTime recognized_at
    String authorized_by_id
    String financial_period_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  staff_accounts o|--o{ teacher_accruals : "fk_accrual_exception_director"
  lesson_actual_outcomes ||--o| teacher_accruals : "fk_t03_teacher_accrual_lesson_actual_outcome"
  teacher_accounts ||--o{ teacher_accruals : "fk_t03_teacher_accrual_teacher"
  staff_accounts ||--o{ teacher_accruals : "fk_t03_teacher_accrual_authorized_by"
  financial_periods ||--o{ teacher_accruals : "fk_t03_teacher_accrual_financial_period"
  teacher_admissions {
    String id PK
    String teacher_id
    String executor_status_id
    String requisites_id
    String contract_id
    String note
    String admitted_by_id
    DateTime admitted_at
    String source_operation_id
    DateTime created_at
  }
  teacher_accounts ||--o| teacher_admissions : "fk_teacher_admission_teacher"
  teacher_executor_statuses ||--o{ teacher_admissions : "fk_teacher_admission_status"
  teacher_requisites ||--o{ teacher_admissions : "fk_teacher_admission_requisites"
  contracts ||--o{ teacher_admissions : "fk_teacher_admission_contract"
  staff_accounts ||--o{ teacher_admissions : "fk_teacher_admission_director"
  teacher_availabilities {
    String id PK
    String teacher_id
    DateTime starts_at
    DateTime ends_at
    String timezone
    DateTime cancelled_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  teacher_accounts ||--o{ teacher_availabilities : "fk_t03_teacher_availability_teacher"
  teacher_candidate_steps {
    String id PK
    String candidate_id
    String step
    Boolean passed
    String note
    DateTime held_at
    String recorded_by_id
    String source_operation_id
    DateTime created_at
  }
  teacher_candidates ||--o{ teacher_candidate_steps : "fk_candidate_step_candidate"
  staff_accounts ||--o{ teacher_candidate_steps : "fk_candidate_step_author"
  teacher_candidate_subjects {
    String candidate_id
    String subject_id
  }
  teacher_candidates ||--o{ teacher_candidate_subjects : "fk_candidate_subject_candidate"
  subjects ||--o{ teacher_candidate_subjects : "fk_candidate_subject_subject"
  teacher_candidates {
    String id PK
    String full_name
    String email
    String phone
    String experience
    String responsible_id
    String decision
    String decided_by_id
    DateTime decided_at
    String decision_reason
    String teacher_id
    String source_operation_id
    DateTime created_at
  }
  staff_accounts ||--o{ teacher_candidates : "fk_teacher_candidate_responsible"
  staff_accounts o|--o{ teacher_candidates : "fk_teacher_candidate_decider"
  teacher_accounts o|--o| teacher_candidates : "fk_teacher_candidate_teacher"
  teacher_engagements {
    String id PK
    String teacher_id
    DateTime starts_at
    DateTime ends_at
    String basis
    String recorded_by_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  teacher_accounts ||--o{ teacher_engagements : "fk_engagement_teacher"
  staff_accounts ||--o{ teacher_engagements : "fk_engagement_recorder"
  teacher_executor_statuses {
    String id PK
    String teacher_id
    String legal_form
    String activity
    String registration_number
    String document_id
    DateTime check_due_on
    String submitted_by_id
    String decision
    String decided_by_id
    DateTime decided_at
    String decision_reason
    DateTime valid_from
    DateTime valid_to
    String source_operation_id
    DateTime created_at
  }
  private_documents o|--o| teacher_executor_statuses : "fk_executor_status_document"
  teacher_accounts ||--o{ teacher_executor_statuses : "fk_executor_status_teacher"
  auth_accounts ||--o{ teacher_executor_statuses : "fk_executor_status_author"
  staff_accounts o|--o{ teacher_executor_statuses : "fk_executor_status_decider"
  teacher_meet_oauth_challenges {
    String teacher_id PK
    String session_id
    String state_hash
    String verifier_ciphertext
    Int grant_generation
    DateTime expires_at
    DateTime claimed_at
  }
  teacher_accounts ||--o| teacher_meet_oauth_challenges : "teacher"
  sessions ||--o{ teacher_meet_oauth_challenges : "session"
  teacher_meet_oauth_grants {
    String teacher_id PK
    String google_subject
    Int generation
    String refresh_ciphertext
    DateTime authorized_at
    DateTime disconnected_at
    DateTime provider_revoked_at
    String revocation_claim_id
    DateTime revocation_claimed_at
  }
  teacher_accounts ||--o| teacher_meet_oauth_grants : "teacher"
  teacher_meet_operations {
    String id PK
    String student_id
    String teacher_id
    String assignment_id
    Int grant_generation
    String google_subject
    TeacherMeetOperationKind kind
    TeacherMeetOperationState state
    String request_operation_id
    DateTime queued_at
    String dispatch_token
    DateTime finished_at
    String diagnostic_code
    DateTime retry_at
    String candidate_code
    String resolves_operation_id
    String space_id
    DateTime closed_at
    String closed_by_id
    String closure_basis
  }
  students ||--o{ teacher_meet_operations : "student"
  teacher_accounts ||--o{ teacher_meet_operations : "teacher"
  teaching_assignments ||--o{ teacher_meet_operations : "assignment"
  teacher_meet_spaces o|--o{ teacher_meet_operations : "space"
  teacher_meet_operations o|--o{ teacher_meet_operations : "resolves_operation"
  staff_accounts o|--o{ teacher_meet_operations : "closed_by"
  teacher_meet_spaces {
    String id PK
    String student_id
    String teacher_id
    String google_subject
    String resource_name
    String meeting_uri
    DateTime published_at
    DateTime last_verified_at
    DateTime retired_at
    String retired_by_id
    String retirement_basis
  }
  students ||--o{ teacher_meet_spaces : "student"
  teacher_accounts ||--o{ teacher_meet_spaces : "teacher"
  staff_accounts o|--o{ teacher_meet_spaces : "retired_by"
  teacher_month_points {
    String id PK
    String teacher_id
    DateTime month
    Int version
    Int eligible_months
    Int active_students
    Int tenure_points
    Int student_points
    String reason
    String author_id
    DateTime calculated_at
    String source_operation_id
  }
  staff_accounts o|--o{ teacher_month_points : "author"
  teacher_accounts ||--o{ teacher_month_points : "teacher"
  teacher_rate_promises {
    String id PK
    String teacher_id
    DateTime valid_from
    DateTime valid_to
    Decimal minimum_rate
    Decimal additive_rate
    String currency
    String basis
    String recorded_by_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  teacher_accounts ||--o{ teacher_rate_promises : "fk_rate_promise_teacher"
  staff_accounts ||--o{ teacher_rate_promises : "fk_rate_promise_recorder"
  teacher_requisites {
    String id PK
    String teacher_id
    String beneficiary_name
    String account_number
    String bank_name
    DateTime teacher_confirmed_at
    String submitted_by_id
    String decision
    String decided_by_id
    DateTime decided_at
    String decision_reason
    DateTime valid_from
    DateTime valid_to
    String source_operation_id
    DateTime created_at
  }
  teacher_accounts ||--o{ teacher_requisites : "fk_teacher_requisites_teacher"
  auth_accounts ||--o{ teacher_requisites : "fk_teacher_requisites_author"
  staff_accounts o|--o{ teacher_requisites : "fk_teacher_requisites_decider"
  teacher_tenure_credits {
    String id PK
    String engagement_id
    DateTime starts_on
    DateTime ends_on
    String basis
    String recorded_by_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  teacher_engagements ||--o{ teacher_tenure_credits : "fk_tenure_engagement"
  staff_accounts ||--o{ teacher_tenure_credits : "fk_tenure_recorder"
  teaching_assignments {
    String google_meet_link
    String id PK
    String enrollment_id
    String teacher_id
    DateTime valid_from
    DateTime valid_to
    String basis
    String assigned_by_id
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  student_subject_enrollments ||--o{ teaching_assignments : "fk_t03_teaching_assignment_enrollment"
  teacher_accounts ||--o{ teaching_assignments : "fk_t03_teaching_assignment_teacher"
  staff_accounts ||--o{ teaching_assignments : "fk_t03_teaching_assignment_assigned_by"
  temporary_access_permissions {
    String id PK
    String subscription_id
    String approved_by_director_id
    DateTime approved_at
    DateTime valid_from
    DateTime valid_to
    Int max_lessons
    String reason
    DateTime revoked_at
    String source_operation_id
    DateTime created_at
    DateTime updated_at
  }
  subscriptions ||--o{ temporary_access_permissions : "fk_t03_temporary_access_permission_subscription"
  staff_accounts ||--o{ temporary_access_permissions : "fk_t03_temporary_access_permission_approved_by_director"
  terms_acceptances {
    String id PK
    String revision_id
    String text_sha256
    String contract_id
    String teacher_id
    String_array marks
    DateTime accepted_at
    String recorded_by_id
    String source_operation_id
    DateTime created_at
  }
  contract_revisions ||--o{ terms_acceptances : "fk_terms_acceptance_revision"
  contracts o|--o| terms_acceptances : "fk_terms_acceptance_contract"
  teacher_accounts o|--o{ terms_acceptances : "fk_terms_acceptance_teacher"
  auth_accounts ||--o{ terms_acceptances : "fk_terms_acceptance_recorder"
  webauthn_credentials {
    String id PK
    String account_id
    String aaguid
    Bytes credential_id
    Bytes public_key
    BigInt sign_count
    String_array transports
    Boolean backup_eligible
    Boolean backed_up
    DateTime last_used_at
    DateTime revoked_at
    DateTime created_at
    DateTime updated_at
  }
  auth_accounts ||--o{ webauthn_credentials : "fk_credential_account"
```

Cardinality marks show the referenced-to-dependent direction. Nullable columns and compound FK columns are specified in `schema.contract.json`.
Financial immutability, exclusion constraints, partial unique indexes, RLS and runtime grants are additional SQL invariants, not ORM-only guarantees.
