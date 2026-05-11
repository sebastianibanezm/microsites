import { runAccountPlanAnalysis } from '../../pipeline/steps/account-plan-analysis';
import { runWebResearch } from '../../pipeline/steps/web-research';
import type { JobContext } from '../../pipeline/runner';

jest.mock('../../../lib/intelligence/plan-analyzer', () => ({
  analyzePlan: jest.fn().mockResolvedValue({ account_name: 'Acme', industry: 'Logistics' }),
}));

jest.mock('../../../lib/intelligence/tavily-client', () => ({
  searchTavily: jest.fn().mockResolvedValue([{ title: 'Acme News', url: 'http://x.com', content: 'content about acme' }]),
}));

jest.mock('../../../lib/intelligence/samsaragpt-client', () => ({
  querySamsaraGPT: jest.fn().mockResolvedValue({ samsaragpt_available: false }),
}));

jest.mock('pdf-parse', () => jest.fn().mockResolvedValue({ text: 'pdf text content' }));
jest.mock('fs/promises', () => ({
  readFile: jest.fn().mockResolvedValue(Buffer.from('pdf bytes')),
}));

const ctx: JobContext = {
  job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane',
  pdf_path: '/tmp/j1/account-plan.pdf', logo_path: '/tmp/j1/logo.png',
};

const noop = () => {};

it('runAccountPlanAnalysis returns account_plan_summary', async () => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  const result = await runAccountPlanAnalysis({ ...ctx }, noop);
  expect(result.account_plan_summary).toBeDefined();
});

it('runWebResearch returns web_research_summary and null samsaragpt when STUB is true', async () => {
  process.env.SAMSARAGPT_STUB = 'true';
  const result = await runWebResearch({ ...ctx }, noop);
  expect(result.web_research_summary).toBeTruthy();
  expect(result.samsaragpt_response).toBeNull();
});

it('runWebResearch formats Tavily results into a summary string', async () => {
  process.env.SAMSARAGPT_STUB = 'true';
  process.env.TAVILY_API_KEY = 'tavily-key';
  const result = await runWebResearch({ ...ctx }, noop);
  expect(typeof result.web_research_summary).toBe('string');
  expect(result.web_research_summary!.length).toBeGreaterThan(0);
});
