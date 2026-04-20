import { runCompanyReport } from '../../pipeline/steps/company-report';
import type { JobContext } from '../../pipeline/runner';

// Mock path must match what the step file resolves at runtime.
// Step: src/server/pipeline/steps/company-report.ts → ../../../../../../packages/...
jest.mock('../../../../../../packages/lambdas/pipeline/intelligence/company-report/src/report-synthesizer', () => ({
  synthesizeReport: jest.fn().mockResolvedValue({
    account_name: 'Acme',
    industry: 'Logistics',
    segment: 'Enterprise',
    region: 'US',
    country: 'USA',
    language: 'en-US',
    company_summary: 'Acme is a logistics company.',
    key_initiatives: [],
    samsara_relevance: 'Fleet management',
    account_team: [],
    exec_sponsor: null,
    samsaragpt_available: false,
  }),
}), { virtual: true });

const baseCtx: JobContext = {
  job_id: 'j1',
  account_name: 'Acme',
  exec_sponsor: 'Jane Doe',
  pdf_path: '',
  logo_path: '',
  account_plan_summary: { account_name: 'Acme', region: 'US' },
  web_research_summary: 'web summary',
  samsaragpt_response: null,
};

it('calls synthesizeReport and returns company_report', async () => {
  const result = await runCompanyReport(baseCtx);
  expect(result.company_report).toBeDefined();
});

it('uses exec_sponsor hint when SamsaraGPT returns no exec_sponsor', async () => {
  const result = await runCompanyReport(baseCtx);
  const report = result.company_report as any;
  // synthesizeReport mock returns exec_sponsor: null — should fall back to ctx.exec_sponsor
  expect(report.exec_sponsor).toBeTruthy();
  expect(report.exec_sponsor.name).toBe('Jane Doe');
});

it('preserves exec_sponsor from synthesizeReport when present', async () => {
  const { synthesizeReport } = require('../../../../../../packages/lambdas/pipeline/intelligence/company-report/src/report-synthesizer');
  synthesizeReport.mockResolvedValueOnce({
    account_name: 'Acme',
    industry: 'Logistics',
    segment: 'Enterprise',
    region: 'US',
    country: 'USA',
    language: 'en-US',
    company_summary: 'Acme is a logistics company.',
    key_initiatives: [],
    samsara_relevance: 'Fleet management',
    account_team: [],
    exec_sponsor: { name: 'CEO Bob', title: 'Chief Executive Officer' },
    samsaragpt_available: true,
  });

  const result = await runCompanyReport({ ...baseCtx, exec_sponsor: 'Jane Doe' });
  const report = result.company_report as any;
  // SamsaraGPT result takes precedence
  expect(report.exec_sponsor.name).toBe('CEO Bob');
});
