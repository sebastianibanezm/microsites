import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { getQuotes } from '@samsara-microsite/shared';

export async function runCustomerQuote(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  const allQuotes = await getQuotes();
  let candidates = allQuotes.filter(
    (q: any) =>
      q.industry?.toLowerCase() === report.industry?.toLowerCase() &&
      q.segment?.toLowerCase() === report.segment?.toLowerCase()
  );
  if (candidates.length === 0) candidates = allQuotes;
  if (candidates.length === 0) throw new Error('No customer quotes in Airtable');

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
  return { customer_quote_contentful_id: chosen.entry_id_prod ?? chosen.contentful_id ?? '' };
}
