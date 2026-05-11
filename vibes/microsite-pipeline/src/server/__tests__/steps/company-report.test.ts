import { runCompanyReport } from '../../pipeline/steps/company-report';
import type { JobContext } from '../../pipeline/runner';

jest.mock('../../../lib/intelligence/report-synthesizer', () => ({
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
}));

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

const noop = () => {};

it('calls synthesizeReport and returns company_report', async () => {
  const result = await runCompanyReport(baseCtx, noop);
  expect(result.company_report).toBeDefined();
});

it('uses exec_sponsor hint when SamsaraGPT returns no exec_sponsor', async () => {
  const result = await runCompanyReport(baseCtx, noop);
  const report = result.company_report as any;
  expect(report.exec_sponsor).toBeTruthy();
  expect(report.exec_sponsor.name).toBe('Jane Doe');
});

it('preserves exec_sponsor from synthesizeReport when present', async () => {
  const { synthesizeReport } = require('../../../lib/intelligence/report-synthesizer');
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

  const result = await runCompanyReport({ ...baseCtx, exec_sponsor: 'Jane Doe' }, noop);
  const report = result.company_report as any;
  expect(report.exec_sponsor.name).toBe('CEO Bob');
});
