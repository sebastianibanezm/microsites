import { runAccountPlanAnalysis } from '../../pipeline/steps/account-plan-analysis';
import { runWebResearch } from '../../pipeline/steps/web-research';
import type { JobContext } from '../../pipeline/runner';

// Mock the core Lambda modules. Paths must resolve to the same absolute path
// that the step files resolve to at runtime.
// Step files are at src/server/pipeline/steps/ (6 levels from monorepo root)
// Test files are at src/server/__tests__/steps/ (also 6 levels from monorepo root)
jest.mock('../../../../../../packages/lambdas/pipeline/intelligence/account-plan-analysis/src/plan-analyzer', () => ({
  analyzePlan: jest.fn().mockResolvedValue({ account_name: 'Acme', industry: 'Logistics' }),
}), { virtual: true });

jest.mock('../../../../../../packages/lambdas/pipeline/intelligence/web-research/src/tavily-client', () => ({
  searchTavily: jest.fn().mockResolvedValue([{ title: 'Acme News', url: 'http://x.com', content: 'content about acme' }]),
}), { virtual: true });

jest.mock('../../../../../../packages/lambdas/pipeline/intelligence/web-research/src/samsaragpt-client', () => ({
  querySamsaraGPT: jest.fn().mockResolvedValue({ samsaragpt_available: false }),
}), { virtual: true });

jest.mock('pdf-parse', () => jest.fn().mockResolvedValue({ text: 'pdf text content' }));
jest.mock('fs/promises', () => ({
  readFile: jest.fn().mockResolvedValue(Buffer.from('pdf bytes')),
}));

const ctx: JobContext = {
  job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane',
  pdf_path: '/tmp/j1/account-plan.pdf', logo_path: '/tmp/j1/logo.png',
};

it('runAccountPlanAnalysis returns account_plan_summary', async () => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  const result = await runAccountPlanAnalysis({ ...ctx });
  expect(result.account_plan_summary).toBeDefined();
});

it('runWebResearch returns web_research_summary and null samsaragpt when STUB is true', async () => {
  process.env.SAMSARAGPT_STUB = 'true';
  const result = await runWebResearch({ ...ctx });
  expect(result.web_research_summary).toBeTruthy();
  expect(result.samsaragpt_response).toBeNull();
});

it('runWebResearch formats Tavily results into a summary string', async () => {
  process.env.SAMSARAGPT_STUB = 'true';
  process.env.TAVILY_API_KEY = 'tavily-key';
  const result = await runWebResearch({ ...ctx });
  expect(typeof result.web_research_summary).toBe('string');
  expect(result.web_research_summary!.length).toBeGreaterThan(0);
});
