// Session status lifecycle
export type SessionStatus = 'active' | 'completed' | 'abandoned' | 'failed';

// Pipeline step identifiers — matches DynamoDB session.step field
export type PipelineStep =
  | 'awaiting_account_name'
  | 'awaiting_pdf'
  | 'awaiting_logo'
  | 'awaiting_notes'
  | 'awaiting_exec_sponsor'
  | 'pipeline_running'
  | 'complete';

// DynamoDB session record shape
export interface Session {
  pk: string;              // USER#<slack_user_id>
  sk: string;              // SESSION#<job_id>
  job_id: string;
  status: SessionStatus;
  step: PipelineStep;
  slack_channel_id: string;
  account_name?: string;
  s3_pdf_key?: string;
  s3_logo_key?: string;
  notes?: string;
  company_report?: string;
  build_job_id?: string;
  task_token?: string;     // waitForTaskToken stored here during human-in-the-loop pauses
  ttl: number;             // Unix epoch seconds; DynamoDB TTL attribute
}

// DynamoDB allowlist record
export interface AllowlistEntry {
  pk: 'ALLOWLIST#users';
  sk: string;              // USER#<slack_user_id>
}

// DynamoDB image usage record
export interface ImageUsage {
  pk: string;              // IMAGE#<airtable_record_id>
  usage_count: number;
}

// SQS job message payload — what Lambda A enqueues, Lambda C consumes
export interface JobMessage {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
  timestamp: string;       // ISO 8601
}

// Step Functions execution input — what Lambda C passes to StartExecution
export interface PipelineInput {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
}
