// Job status lifecycle
export enum JobStatus {
  Active = 'active',
  Running = 'running',
  Abandoned = 'abandoned',
  Completed = 'completed',
  Failed = 'failed',
}

// DynamoDB session record shape
export interface Session {
  pk: string;              // USER#<slack_user_id>
  sk: string;              // SESSION#<job_id>
  job_id: string;
  status: JobStatus;
  step: string;            // e.g. "awaiting_account_name"
  slack_user_id: string;
  slack_channel_id: string;
  account_name?: string;
  s3_pdf_key?: string;
  s3_logo_key?: string;
  notes?: string;
  sfn_execution_arn?: string;
  task_token?: string;     // stored for waitForTaskToken resume
  build_job_id?: string;
  ttl: number;             // Unix epoch seconds, now + 86400
}

// Slack event types
export interface SlackMessageEvent {
  type: 'message';
  user: string;
  text: string;
  channel: string;
  ts: string;
  channel_type: 'im' | 'channel' | 'group';
}

export interface SlackFileSharedEvent {
  type: 'file_shared';
  user_id: string;
  file_id: string;
  channel_id: string;
}

export type SlackEvent = SlackMessageEvent | SlackFileSharedEvent;

// SQS job message payload
export interface SQSJobMessage {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
  event_type: 'message' | 'file_shared';
  event_ts: string;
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
