import { extractPdfText } from './pdf-extractor';
import { analyzePlan } from './plan-analyzer';
import type { AccountPlanSummary } from '@samsara-microsite/shared';
import { createLogger } from '@samsara-microsite/shared';

interface PipelineEvent {
  pk: string;
  sk: string;
  job_id: string;
  account_name: string;
  s3_pdf_key: string;
  s3_bucket: string;
  slack_channel_id: string;
}

export async function handler(event: PipelineEvent): Promise<{ account_plan_summary: AccountPlanSummary }> {
  const log = createLogger({ job_id: event.job_id, slack_user_id: '', phase: 'account_plan_analysis' });
  log.info('starting', { job_id: event.job_id });

  const { text, warning } = await extractPdfText(event.s3_bucket, event.s3_pdf_key);
  if (warning) log.warn('PDF extraction warning', { warning });

  const summary = await analyzePlan(text, event.account_name);

  await sendSlackProgress(event.slack_channel_id, '✅ Account plan analyzed');

  log.info('complete', { job_id: event.job_id });
  return { account_plan_summary: summary };
}

async function sendSlackProgress(channelId: string, text: string): Promise<void> {
  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) return;
  const res = await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ channel: channelId, text }),
  });
  if (!res.ok) console.error('Slack progress update failed', await res.text());
}
