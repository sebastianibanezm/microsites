import type { JobContext } from '../runner';

// Module paths are outside rootDir so we use string variables to bypass TS module resolution.
// At runtime Node resolves them correctly; in tests they are mocked via jest.mock with { virtual: true }.
const TAVILY_CLIENT_MODULE =
  '../../../../../../packages/lambdas/pipeline/intelligence/web-research/src/tavily-client';
const SAMSARAGPT_CLIENT_MODULE =
  '../../../../../../packages/lambdas/pipeline/intelligence/web-research/src/samsaragpt-client';

export async function runWebResearch(ctx: JobContext): Promise<Partial<JobContext>> {
  const { searchTavily } = await import(TAVILY_CLIENT_MODULE);

  const tavilyKey = process.env.TAVILY_API_KEY!;
  const tavilyResults = await searchTavily(ctx.account_name, tavilyKey);

  const web_research_summary = tavilyResults.length === 0
    ? `No public web research results found for ${ctx.account_name}.`
    : tavilyResults.slice(0, 3)
        .map((r: { title: string; url: string; content: string }) =>
          `[${r.title}](${r.url}): ${r.content.slice(0, 300)}`
        )
        .join('\n\n');

  let samsaragpt_response = null;
  if (process.env.SAMSARAGPT_STUB !== 'true') {
    const { querySamsaraGPT } = await import(SAMSARAGPT_CLIENT_MODULE);
    const raw = await querySamsaraGPT(
      ctx.account_name,
      'full account profile',
      process.env.SAMSARAGPT_API_KEY!,
      process.env.SAMSARAGPT_API_URL!
    );
    // querySamsaraGPT returns { samsaragpt_available: false } when unavailable
    const unavailable =
      'samsaragpt_available' in (raw as object) &&
      (raw as { samsaragpt_available: boolean }).samsaragpt_available === false;
    samsaragpt_response = unavailable ? null : raw;
  }

  return { web_research_summary, samsaragpt_response };
}
