import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { getExecutiveQuotes } from '@samsara-microsite/shared';

export async function runExecQuote(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  const resolvedSponsorName = report.exec_sponsor?.name ?? ctx.exec_sponsor;
  log('info', 'Fetching executive quotes from Airtable');
  const quotes = await getExecutiveQuotes(log);
  if (quotes.length === 0) throw new Error('No executive quotes in Airtable');
  log('info', `${quotes.length} quotes available — selecting best match`);

  const anthropic = new Anthropic();
  const quotesText = quotes
    .map((q: any, i: number) => `[${i + 1}] Theme: ${q.theme}\nQuote: "${q.quote_text}"`)
    .join('\n\n');
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 16,
    messages: [{
      role: 'user',
      content: `Select the most relevant exec quote number (respond with just the number) for ${report.account_name} (${report.industry}, ${report.segment}). Exec sponsor: ${resolvedSponsorName}.\n\n${quotesText}`,
    }],
  });
  const idx = parseInt((response.content[0] as any).text.trim(), 10) - 1;
  const chosen = quotes[Math.max(0, Math.min(idx, quotes.length - 1))] as any;
  log('info', `Selected exec quote ${idx + 1}/${quotes.length}`);
  return { exec_quote: { text: chosen.quote_text, contentful_id: chosen.contentful_id ?? '' } };
}
