import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import type { AccountPlanSummary, SamsaraGPTResponse } from '@samsara-microsite/shared';
import { synthesizeReport } from '../../../lib/intelligence/report-synthesizer';

export async function runCompanyReport(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  log('info', 'Synthesizing report from account plan + web research + SamsaraGPT');
  const company_report = await synthesizeReport(
    ctx.account_plan_summary as AccountPlanSummary,
    ctx.samsaragpt_response as SamsaraGPTResponse | null,
    ctx.web_research_summary ?? '',
    ctx.samsaragpt_response !== null && ctx.samsaragpt_response !== undefined,
    log
  );

  // exec_sponsor fallback: use ctx.exec_sponsor (the hint string) when SamsaraGPT
  // didn't resolve a sponsor. SamsaraGPT-enriched data always takes precedence.
  if (!company_report.exec_sponsor?.name && !company_report.exec_sponsor) {
    log('warn', `exec_sponsor not resolved by SamsaraGPT — using hint: "${ctx.exec_sponsor}"`);
    company_report.exec_sponsor = { name: ctx.exec_sponsor, title: '' };
  }

  return { company_report };
}
