import * as https from 'https';
import Anthropic from '@anthropic-ai/sdk';
import {
  getCaseStudies,
  getSession,
  updateSession,
  sendProgressUpdate,
  getSecret,
} from '@samsara-microsite/shared';
import { AssetResolutionEvent, CaseStudy } from '@samsara-microsite/shared';

function isValidCaseStudy(cs: CaseStudy): boolean {
  return (
    cs.contentful_id_image.trim() !== '' &&
    cs.contentful_id_logo.trim() !== '' &&
    cs.contentful_id_logo_hover.trim() !== ''
  );
}

function httpsPost(url: string, body: string, headers: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            resolve(Buffer.concat(chunks).toString());
          } else {
            reject(new Error(`SamsaraGPT responded ${res.statusCode}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function querySamsaraGPT(accountName: string, industry: string): Promise<string> {
  const { api_key, base_url } = await getSecret('microsite/samsaragpt');
  const body = JSON.stringify({
    account_name: accountName,
    query: `Which 3 Samsara case studies are most relevant for this account in ${industry}?`,
  });
  const responseText = await httpsPost(
    `${base_url}/api/samsaragpt/query`,
    body,
    { Authorization: `Bearer ${api_key}` }
  );
  const data = JSON.parse(responseText) as { response: string };
  return data.response;
}

async function rankWithClaude(
  report: { account_name: string; industry: string; segment: string },
  candidates: CaseStudy[],
  needed: number,
  anthropic: Anthropic
): Promise<CaseStudy[]> {
  const candidatesText = candidates
    .map((cs, i) => `[${i + 1}] company: "${cs.company}" | metric: ${cs.metric_title}: ${cs.metric_value}`)
    .join('\n');

  const prompt = `You are selecting the most relevant Samsara case studies for a sales microsite.

Company Profile:
- Account: ${report.account_name}
- Industry: ${report.industry}
- Segment: ${report.segment}

Select the ${needed} most relevant case studies. Respond with ONLY valid JSON:
{
  "selected_indices": [<1-based indices of chosen case studies>]
}

Candidates:
${candidatesText}`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 256,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = (response.content[0] as { type: 'text'; text: string }).text.trim();
  const parsed = JSON.parse(text) as { selected_indices: number[] };
  return parsed.selected_indices.slice(0, needed).map((idx) => candidates[idx - 1]);
}

export async function selectCaseStudies(
  event: AssetResolutionEvent
): Promise<{ case_studies: CaseStudy[] }> {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const report = session.company_report!;
  const allCaseStudies = await getCaseStudies();
  const validCaseStudies = allCaseStudies.filter(isValidCaseStudy);

  if (validCaseStudies.length < 3) {
    throw new Error(
      `Not enough valid case studies: only ${validCaseStudies.length} have all required contentful IDs`
    );
  }

  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  let selected: CaseStudy[] = [];

  try {
    const gptResponse = await querySamsaraGPT(report.account_name, report.industry);
    const responseText = gptResponse.toLowerCase();
    const gptMatches = validCaseStudies.filter((cs) =>
      responseText.includes(cs.company.toLowerCase())
    );
    selected = gptMatches.slice(0, 3);
  } catch (err) {
    console.warn('SamsaraGPT unavailable for case study selection, falling back to Claude:', err);
  }

  if (selected.length < 3) {
    const alreadySelectedIds = new Set(selected.map((cs) => cs.airtable_record_id));
    const remaining = validCaseStudies.filter((cs) => !alreadySelectedIds.has(cs.airtable_record_id));
    const needed = 3 - selected.length;
    const claudeSelected = await rankWithClaude(report, remaining, needed, anthropic);
    selected = [...selected, ...claudeSelected];
  }

  await updateSession(slack_user_id, job_id, { case_studies: selected });
  await sendProgressUpdate(slack_channel_id, '✅', '3 case studies selected');

  return { case_studies: selected };
}
