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

async function fetchCtas(): Promise<CtaRecord[]> {
  const base = new Airtable({ apiKey: process.env.AIRTABLE_API_KEY }).base(
    process.env.AIRTABLE_BASE_ID!
  );
  const records = await base(CTA_TABLE_ID).select().firstPage();
  return records
    .filter((r) => {
      const name = String(r.fields['Name'] ?? '').trim();
      const url = String(r.fields['URL'] ?? '').trim();
      return name !== '' && url !== '';
    })
    .map((r) => ({
      Name: String(r.fields['Name']).trim(),
      URL: String(r.fields['URL']).trim(),
    }));
}

export async function runCtaSelection(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>> {
  const ctas = await fetchCtas();
  if (ctas.length === 0) {
    throw new Error('no valid CTAs found after filtering blank fields');
  }

  const report = ctx.company_report as CompanyReport;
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

  return { cta_text, cta_url };
}
