import Anthropic from '@anthropic-ai/sdk';
import { getSecret, CompanyReport } from '@samsara-microsite/shared';

export async function writeCopy(params: {
  companyReport: CompanyReport;
  samsaraGptResponse: string;
  copyInstructions: string;
  writingGuidelines: string;
  language: string;
  sectionName: string;
}): Promise<string> {
  const { companyReport, samsaraGptResponse, copyInstructions, writingGuidelines, language, sectionName } = params;
  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const systemPrompt = `Write compelling B2B marketing copy for a Samsara custom microsite. Write in ${language}. Follow the writing guidelines exactly. Be specific to this account.`;

  const userMessage = `You are writing copy for the "${sectionName}" section of a custom Samsara microsite.

Company Profile:
- Account: ${companyReport.account_name}
- Industry: ${companyReport.industry}
- Segment: ${companyReport.segment}
- Region: ${companyReport.region}
- Language: ${language}

Copy Instructions:
${copyInstructions}

Writing Guidelines:
${writingGuidelines}

SamsaraGPT Product Context:
${samsaraGptResponse || '(No SamsaraGPT context available — use general Samsara product knowledge for this industry.)'}

Write the copy for this section in free-text markdown. Be specific to this account. Follow the writing guidelines exactly.`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 1024,
    system: systemPrompt,
    messages: [{ role: 'user', content: userMessage }],
  });

  return (response.content[0] as { type: 'text'; text: string }).text.trim();
}
