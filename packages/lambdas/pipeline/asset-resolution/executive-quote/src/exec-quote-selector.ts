import Anthropic from '@anthropic-ai/sdk';
import { getExecutiveQuotes, getSession, updateSession, sendProgressUpdate, getSecret } from '@samsara-microsite/shared';
import { AssetResolutionEvent } from '@samsara-microsite/shared';

export async function selectExecutiveQuote(event: AssetResolutionEvent): Promise<{ quote_text: string }> {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const report = session.company_report!;
  const quotes = await getExecutiveQuotes();

  if (quotes.length === 0) throw new Error('No executive quotes available in Airtable');

  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const quotesText = quotes
    .map((q, i) => `[${i + 1}] Theme: ${q.theme}\nQuote: "${q.quote_text}"`)
    .join('\n\n');

  const prompt = `You are selecting the most relevant executive quote for a sales microsite.

Company Profile:
- Account: ${report.account_name}
- Industry: ${report.industry}
- Segment: ${report.segment}
- Region: ${report.region}

Available executive quotes:
${quotesText}

Select the single most relevant quote given this company profile.
Respond with ONLY valid JSON in this exact shape:
{
  "selected_quote_text": "<exact quote text>",
  "rationale": "<one sentence explanation>"
}`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 512,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = (response.content[0] as { type: 'text'; text: string }).text.trim();

  let parsed: { selected_quote_text: string; rationale: string };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Failed to parse Claude response for exec quote selection: ${text}`);
  }

  await updateSession(slack_user_id, job_id, {
    exec_quote_text: parsed.selected_quote_text,
    exec_quote_rationale: parsed.rationale,
  });

  await sendProgressUpdate(slack_channel_id, '✅', 'Executive quote selected');

  return { quote_text: parsed.selected_quote_text };
}
