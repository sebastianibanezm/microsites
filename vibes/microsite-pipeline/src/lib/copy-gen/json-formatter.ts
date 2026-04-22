import Anthropic from '@anthropic-ai/sdk';
import { getSecret } from '@samsara-microsite/shared';

function stripCodeFences(text: string): string {
  return text.replace(/^```(?:json)?\n?/m, '').replace(/\n?```$/m, '').trim();
}

async function callClaude(
  anthropic: Anthropic,
  freeCopy: string,
  jsonSchema: string,
  sectionName: string,
  priorError?: string
): Promise<string> {
  const errorContext = priorError
    ? `\n\nIMPORTANT: Your previous response could not be parsed as JSON. Error: ${priorError}\nFix the JSON and respond with ONLY a valid JSON object — no markdown, no explanation.`
    : '';

  const prompt = `You are converting free-text marketing copy into a structured JSON object for a Samsara microsite section.

Section: ${sectionName}

JSON Schema (your output must match this structure exactly):
${jsonSchema}

Free-text copy to format:
${freeCopy}

Respond with ONLY a valid JSON object — no markdown code fences, no explanation, no preamble.${errorContext}`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 1024,
    messages: [{ role: 'user', content: prompt }],
  });

  return (response.content[0] as { type: 'text'; text: string }).text.trim();
}

export async function formatAsJson(params: {
  freeCopy: string;
  jsonSchema: string;
  sectionName: string;
}): Promise<Record<string, unknown>> {
  const { freeCopy, jsonSchema, sectionName } = params;
  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const rawText = await callClaude(anthropic, freeCopy, jsonSchema, sectionName);
  const cleaned = stripCodeFences(rawText);

  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch (firstError) {
    const errorMessage = firstError instanceof Error ? firstError.message : String(firstError);
    const retryText = await callClaude(anthropic, freeCopy, jsonSchema, sectionName, `JSON.parse failed: ${errorMessage}. Raw text was: ${cleaned}`);
    const retryCleaned = stripCodeFences(retryText);
    try {
      return JSON.parse(retryCleaned) as Record<string, unknown>;
    } catch {
      throw new Error(`Failed to format section JSON after retry for section "${sectionName}". Last output: ${retryCleaned}`);
    }
  }
}
