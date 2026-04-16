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
  exec_sponsor_name?: string;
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

// ─── Airtable record shapes ───────────────────────────────────────────────

export interface AirtableImageRecord {
  id: string;
  name: string;
  description: string;
  in_depth_description: string;
  contentful_id: string;
  batch: string;
  specificity: number;
  tags: string[];
}

export interface AirtableQuoteRecord {
  id: string;
  quote_text: string;
  company: string;
  industry: string;
  segment: string;
  country: string;
  contentful_id: string;
}

export interface AirtableCaseStudyRecord {
  id: string;
  company: string;
  metric_title: string;
  metric_value: string;
  url: string;
  contentful_id_image: string;
  contentful_id_logo: string;
  contentful_id_logo_hover: string;
  industry: string;
  segment: string;
}

export interface AirtableHeroImageRecord {
  id: string;
  industry: string;
  language: string;
  contentful_id: string;
}

export interface AirtableExecutiveQuoteRecord {
  id: string;
  name: string;
  title: string;
  theme: string;
  quote_text: string;
}

export interface AirtableSectionTemplateRecord {
  id: string;
  section_name: string;
  order: number;
  copy_instructions: string;
  writing_guidelines: string;
  json_schema: object;
  modular_row_id_staging: string;
  modular_row_id_production: string;
}

export interface AirtableRequestRecord {
  id: string;
  account_name: string;
  requester_slack_id: string;
  status: 'building' | 'complete' | 'failed';
  staging_url?: string;
  created_at: string;
  completed_at?: string;
  job_id: string;
}

export interface AccountPlanSummary {
  account_name: string;
  industry: string;
  segment: string;
  region: string;
  key_initiatives: string[];
  pain_points: string[];
  current_products: string[];
  contract_value?: string;
  renewal_date?: string;
  notes: string;
}

export interface SamsaraGPTResponse {
  response: string;
  sources: string[];
  account_data?: {
    industry: string;
    segment: string;
    region: string;
    account_team: { name: string; title: string; email: string }[];
    exec_sponsor?: { name: string; title: string };
  };
}

export interface CompanyReport {
  account_name: string;
  industry: string;
  segment: string;
  region: string;
  country: string;
  language: 'en-US' | 'es-MX';
  company_summary: string;
  key_initiatives: string[];
  samsara_relevance: string;
  account_team: { name: string; title: string; email: string }[];
  exec_sponsor: { name: string; title: string } | null;
  samsaragpt_available: boolean;
}

export interface TavilySearchResult {
  url: string;
  title: string;
  content: string;
  score: number;
}

export interface TavilySearchResponse {
  results: TavilySearchResult[];
}
