import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { getQuotes } from '@samsara-microsite/shared';

export async function runCustomerQuote(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  log('info', 'Fetching customer quotes from Airtable');
  const allQuotes = await getQuotes(log);
  let candidates = allQuotes.filter(
    (q: any) =>
      q.industry?.toLowerCase() === report.industry?.toLowerCase() &&
      q.segment?.toLowerCase() === report.segment?.toLowerCase()
  );
  if (candidates.length === 0) candidates = allQuotes;
  if (candidates.length === 0) throw new Error('No customer quotes in Airtable');
  log('info', `${candidates.length} candidate quotes — selecting best match`);

  const anthropic = new Anthropic();
  const quotesText = candidates
    .map((q: any, i: number) => `[${i + 1}] ${q.account ?? q.company}: "${q.quote ?? q.quote_text}"`)
    .join('\n\n');
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 16,
    messages: [{
      role: 'user',
      content: `Pick the most relevant customer quote number for ${report.account_name} (${report.industry}):\n\n${quotesText}`,
    }],
  });
  const idx = parseInt((response.content[0] as any).text.trim(), 10) - 1;
  const chosen = candidates[Math.max(0, Math.min(idx, candidates.length - 1))] as any;
  const contentfulId = chosen.entry_id_prod ?? chosen.contentful_id ?? '';
  log('info', `Customer quote selected — contentful id: ${contentfulId}`);
  return { customer_quote_contentful_id: contentfulId };
}
