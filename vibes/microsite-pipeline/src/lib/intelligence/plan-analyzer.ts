import Anthropic from '@anthropic-ai/sdk';
import type { AccountPlanSummary } from '@samsara-microsite/shared';

const client = new Anthropic();

const SYSTEM_PROMPT = `You are an AI assistant helping Samsara sales reps build custom microsites for enterprise prospects. Always respond with valid JSON matching the requested schema.`;

export async function analyzePlan(pdfText: string, accountName: string): Promise<AccountPlanSummary> {
  const userPrompt = `Analyze the following account plan for "${accountName}" and extract structured information.

Account plan text:
---
${pdfText}
---

Return a JSON object with exactly this shape:
{
  "account_name": string,
  "industry": string,
  "segment": "Enterprise" | "Mid-Market" | "SMB",
  "region": string,
  "key_initiatives": string[],
  "pain_points": string[],
  "current_products": string[],
  "contract_value": string | undefined,
  "renewal_date": string | undefined,
  "notes": string
}`;

  const response = await client.messages.create({
    model: 'claude-sonnet-4-5',
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: userPrompt }],
  });

  const text = response.content[0].type === 'text' ? response.content[0].text : '';
  return JSON.parse(text) as AccountPlanSummary;
}
