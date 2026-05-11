import Airtable from 'airtable';
import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { CompanyReport } from '@samsara-microsite/shared';

const CTA_TABLE_ID = 'tblOO4uMsKOxhbLvS';

interface CtaRecord {
  Name: string;
  URL: string;
}

async function fetchCtas(log?: StepLogger): Promise<CtaRecord[]> {
  log?.('info', 'Fetching CTAs from Airtable');
  const base = new Airtable({ apiKey: process.env.AIRTABLE_API_KEY }).base(
    process.env.AIRTABLE_BASE_ID!
  );
  const records = await base(CTA_TABLE_ID).select().firstPage();
  const results = records
    .filter((r) => {
      const name = String(r.fields['Name'] ?? '').trim();
      const url = String(r.fields['URL'] ?? '').trim();
      return name !== '' && url !== '';
    })
    .map((r) => ({
      Name: String(r.fields['Name']).trim(),
      URL: String(r.fields['URL']).trim(),
    }));
  log?.('info', `${results.length} CTAs loaded`);
  return results;
}

export async function runCtaSelection(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const ctas = await fetchCtas(log);
  if (ctas.length === 0) {
    throw new Error('no valid CTAs found after filtering blank fields');
  }

  const report = ctx.company_report as CompanyReport;
  log('info', `Selecting CTA for ${ctx.account_name} from ${ctas.length} options`);
  const ctaList = ctas.map((c) => `${c.Name} | ${c.URL}`).join('\n');
  const prompt = `You are selecting a Call to Action for a microsite targeting ${ctx.account_name}.

Company summary:
${report.company_summary}

Available CTAs:
${ctaList}

Select the single most appropriate CTA for this account. Respond with valid JSON only:
{"cta_text": "...", "cta_url": "..."}`;

  const anthropic = new Anthropic();
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 64,
    messages: [{ role: 'user', content: prompt }],
  });

  const raw = (response.content[0] as { text: string }).text;
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('failed to parse CTA response: no JSON object found');
  const { cta_text, cta_url } = JSON.parse(match[0]);
  if (!cta_text || !cta_url) {
    throw new Error('failed to parse CTA response: missing cta_text or cta_url');
  }
  log('info', `CTA selected — text: "${cta_text}"`);

  return { cta_text, cta_url };
}
