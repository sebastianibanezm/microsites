import { synthesizeReport } from './report-synthesizer';
import type { AccountPlanSummary, SamsaraGPTResponse, CompanyReport } from '@samsara-microsite/shared';
import { createLogger } from '@samsara-microsite/shared';

interface PipelineEvent {
  pk: string;
  sk: string;
  job_id: string;
  slack_channel_id: string;
  account_plan_summary: AccountPlanSummary;
  web_research_summary: string;
  samsaragpt_response: SamsaraGPTResponse | null;
  samsaragpt_available: boolean;
}

export async function handler(event: PipelineEvent): Promise<{ company_report: CompanyReport }> {
  const log = createLogger({ job_id: event.job_id, slack_user_id: '', phase: 'company_report' });
  log.info('starting', { job_id: event.job_id });

  const report = await synthesizeReport(
    event.account_plan_summary,
    event.samsaragpt_response,
    event.web_research_summary,
    event.samsaragpt_available
  );

  await sendSlackProgress(event.slack_channel_id, '✅ Company research complete');

  log.info('complete', { job_id: event.job_id });
  return { company_report: report };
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
