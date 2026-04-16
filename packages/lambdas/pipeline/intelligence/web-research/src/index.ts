import { searchTavily } from './tavily-client';
import { querySamsaraGPT } from './samsaragpt-client';
import type { TavilySearchResult, SamsaraGPTResponse } from '@samsara-microsite/shared';
import { createLogger } from '@samsara-microsite/shared';

interface PipelineEvent {
  pk: string;
  sk: string;
  job_id: string;
  account_name: string;
  slack_channel_id: string;
}

export async function handler(event: PipelineEvent): Promise<{
  web_research_summary: string;
  samsaragpt_response: SamsaraGPTResponse | null;
  samsaragpt_available: boolean;
}> {
  const log = createLogger({ job_id: event.job_id, slack_user_id: '', phase: 'web_research' });
  log.info('starting', { job_id: event.job_id });

  const tavilyKey = process.env.TAVILY_API_KEY!;
  const samsaraGPTToken = process.env.SAMSARAGPT_API_KEY!;
  const samsaraGPTUrl = process.env.SAMSARAGPT_API_URL!;

  const [tavilyResults, samsaragptResult] = await Promise.all([
    searchTavily(event.account_name, tavilyKey),
    querySamsaraGPT(event.account_name, 'full account profile', samsaraGPTToken, samsaraGPTUrl),
  ]);

  const samsaragptAvailable = !('samsaragpt_available' in samsaragptResult) || (samsaragptResult as { samsaragpt_available: false }).samsaragpt_available !== false;
  const samsaragptResponse = samsaragptAvailable ? (samsaragptResult as SamsaraGPTResponse) : null;

  const webResearchSummary = synthesizeTavilyResults(tavilyResults, event.account_name);

  if (!samsaragptAvailable) {
    await sendSlackProgress(event.slack_channel_id, '⚠️ SamsaraGPT unavailable — using public research only.');
  }

  log.info('complete', { job_id: event.job_id, samsaragptAvailable });

  return { web_research_summary: webResearchSummary, samsaragpt_response: samsaragptResponse, samsaragpt_available: samsaragptAvailable };
}

function synthesizeTavilyResults(results: TavilySearchResult[], accountName: string): string {
  if (results.length === 0) return `No public web research results found for ${accountName}.`;
  return results.slice(0, 3).map((r) => `[${r.title}](${r.url}): ${r.content.slice(0, 300)}`).join('\n\n');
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
