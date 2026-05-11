import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { searchTavily } from '../../../lib/intelligence/tavily-client';
import { querySamsaraGPT } from '../../../lib/intelligence/samsaragpt-client';

export async function runWebResearch(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const tavilyKey = process.env.TAVILY_API_KEY!;
  const tavilyResults = await searchTavily(ctx.account_name, tavilyKey, log);

  const web_research_summary = tavilyResults.length === 0
    ? `No public web research results found for ${ctx.account_name}.`
    : tavilyResults.slice(0, 3)
        .map((r: { title: string; url: string; content: string }) =>
          `[${r.title}](${r.url}): ${r.content.slice(0, 300)}`
        )
        .join('\n\n');

  log('info', `Web research summary built from ${Math.min(tavilyResults.length, 3)} results`);

  let samsaragpt_response = null;
  if (process.env.SAMSARAGPT_STUB === 'true') {
    log('warn', 'SamsaraGPT skipped — SAMSARAGPT_STUB=true');
  } else {
    const raw = await querySamsaraGPT(
      ctx.account_name,
      'full account profile',
      process.env.SAMSARAGPT_API_KEY!,
      process.env.SAMSARAGPT_API_URL!,
      log
    );
    // querySamsaraGPT returns { samsaragpt_available: false } when unavailable
    const unavailable =
      'samsaragpt_available' in (raw as object) &&
      (raw as { samsaragpt_available: boolean }).samsaragpt_available === false;
    samsaragpt_response = unavailable ? null : raw;
  }

  return { web_research_summary, samsaragpt_response };
}
