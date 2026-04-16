import Anthropic from '@anthropic-ai/sdk';
import { getQuotes, getSession, updateSession, sendProgressUpdate, getSecret } from '@samsara-microsite/shared';
import { AssetResolutionEvent } from '@samsara-microsite/shared';

export async function selectCustomerQuote(event: AssetResolutionEvent): Promise<{ contentful_id: string }> {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const report = session.company_report!;
  const allQuotes = await getQuotes();

  let candidates = allQuotes.filter(
    (q) =>
      q.industry.toLowerCase() === report.industry.toLowerCase() &&
      q.segment.toLowerCase() === report.segment.toLowerCase()
  );

  if (candidates.length === 0) {
    candidates = allQuotes.filter(
      (q) => q.industry.toLowerCase() === report.industry.toLowerCase()
    );
  }

  if (candidates.length === 0) {
    throw new Error(
      `No customer quotes found for industry "${report.industry}" / segment "${report.segment}"`
    );
  }

  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const candidatesText = candidates
    .map(
      (q, i) =>
        `[${i + 1}] contentful_id: ${q.contentful_id}\n` +
        `Company: ${q.company} | Industry: ${q.industry} | Segment: ${q.segment} | Country: ${q.country}\n` +
        `Quote: "${q.quote_text}"`
    )
    .join('\n\n');

  const prompt = `You are selecting the most relevant customer quote for a sales microsite.

Company Profile:
- Account: ${report.account_name}
- Industry: ${report.industry}
- Segment: ${report.segment}
- Country: ${report.country}

Candidate quotes:
${candidatesText}

Select the single most relevant quote. Respond with ONLY valid JSON:
{
  "selected_contentful_id": "<contentful_id of chosen quote>",
  "rationale": "<one sentence explanation>"
}`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 256,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = (response.content[0] as { type: 'text'; text: string }).text.trim();

  let parsed: { selected_contentful_id: string; rationale: string };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Failed to parse Claude response for customer quote selection: ${text}`);
  }

  await updateSession(slack_user_id, job_id, {
    customer_quote_contentful_id: parsed.selected_contentful_id,
  });

  await sendProgressUpdate(
    slack_channel_id,
    '✅',
    `Customer quote selected (${report.industry} / ${report.segment} / ${report.country})`
  );

  return { contentful_id: parsed.selected_contentful_id };
}
