import Anthropic from '@anthropic-ai/sdk';
import { getSecret, CompanyReport } from '@samsara-microsite/shared';

export async function draftQuestion(params: {
  sectionName: string;
  companyReport: CompanyReport;
  copyInstructions: string;
}): Promise<string> {
  const { sectionName, companyReport, copyInstructions } = params;
  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const prompt = `You are preparing a targeted question to query SamsaraGPT about a specific microsite section.

Company Profile:
- Account: ${companyReport.account_name}
- Industry: ${companyReport.industry}
- Segment: ${companyReport.segment}
- Region: ${companyReport.region}

Section: ${sectionName}
Copy instructions for this section: ${copyInstructions}

Draft a single, specific question to ask SamsaraGPT that will return the most useful product and account context for writing compelling copy for the "${sectionName}" section of this microsite.

Respond with ONLY the question — no preamble, no quotes, no explanation.`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 256,
    messages: [{ role: 'user', content: prompt }],
  });

  return (response.content[0] as { type: 'text'; text: string }).text.trim();
}
