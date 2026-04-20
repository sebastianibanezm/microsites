import type { JobContext } from '../runner';
import type { AccountPlanSummary, SamsaraGPTResponse } from '@samsara-microsite/shared';

const SYNTHESIZER_MODULE = '../../../../../../packages/lambdas/pipeline/intelligence/company-report/src/report-synthesizer';

export async function runCompanyReport(ctx: JobContext): Promise<Partial<JobContext>> {
  const { synthesizeReport } = await import(SYNTHESIZER_MODULE);

  const company_report = await synthesizeReport(
    ctx.account_plan_summary as AccountPlanSummary,
    ctx.samsaragpt_response as SamsaraGPTResponse | null,
    ctx.web_research_summary ?? '',
    ctx.samsaragpt_response !== null && ctx.samsaragpt_response !== undefined,
  );

  // exec_sponsor fallback: use ctx.exec_sponsor (the hint string) when SamsaraGPT
  // didn't resolve a sponsor. SamsaraGPT-enriched data always takes precedence.
  if (!company_report.exec_sponsor?.name && !company_report.exec_sponsor) {
    company_report.exec_sponsor = { name: ctx.exec_sponsor, title: '' };
  }

  return { company_report };
}
