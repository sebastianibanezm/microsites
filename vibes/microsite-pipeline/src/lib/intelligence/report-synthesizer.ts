import Anthropic from '@anthropic-ai/sdk';
import type { AccountPlanSummary, SamsaraGPTResponse, CompanyReport } from '@samsara-microsite/shared';
import type { StepLogger } from '../../server/pipeline/log-store';

const client = new Anthropic();

const SYSTEM_PROMPT = `You are an AI assistant helping Samsara sales reps build custom microsites for enterprise prospects. Always respond with valid JSON matching the requested schema.`;

function inferLanguage(region: string): 'en-US' | 'es-MX' {
  const normalized = region.toLowerCase();
  if (normalized.includes('mexico') || normalized.includes('mx') || normalized.includes('es')) {
    return 'es-MX';
  }
  return 'en-US';
}

export async function synthesizeReport(
  accountPlan: AccountPlanSummary,
  samsaragpt: SamsaraGPTResponse | null,
  webResearchSummary: string,
  samsaragptAvailable: boolean,
  log?: StepLogger
): Promise<CompanyReport> {
  const language = inferLanguage(accountPlan.region);

  const userPrompt = `Synthesize a Company Report from the following data sources.

## Account Plan Summary
${JSON.stringify(accountPlan, null, 2)}

## SamsaraGPT Response
${samsaragpt ? JSON.stringify(samsaragpt, null, 2) : 'Unavailable'}

## Web Research
${webResearchSummary}

## Language
The account is in region: "${accountPlan.region}". Inferred language: "${language}".

Return a JSON object with exactly this shape:
{
  "account_name": string,
  "industry": string,
  "segment": string,
  "region": string,
  "country": string,
  "language": "${language}",
  "company_summary": string,
  "key_initiatives": string[],
  "samsara_relevance": string,
  "account_team": [{ "name": string, "title": string, "email": string }],
  "exec_sponsor": { "name": string, "title": string } | null,
  "samsaragpt_available": ${samsaragptAvailable}
}`;

  log?.('info', `Synthesizing company report — SamsaraGPT: ${samsaragptAvailable ? 'available' : 'unavailable'}`);
  log?.('info', 'Calling Claude for report synthesis');

  const response = await client.messages.create({
    model: 'claude-sonnet-4-5',
    max_tokens: 2048,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: userPrompt }],
  });

  log?.('info', 'Report synthesis complete');

  const text = response.content[0].type === 'text' ? response.content[0].text : '';
  return JSON.parse(text) as CompanyReport;
}
