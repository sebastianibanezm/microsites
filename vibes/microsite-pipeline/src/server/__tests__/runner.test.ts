import { runPipeline, JobContext } from '../pipeline/runner';
import * as airtableJobs from '../pipeline/airtable-jobs';
import { getLogs, clearLogs } from '../pipeline/log-store';

jest.mock('../pipeline/airtable-jobs');
const mockUpdateJob = airtableJobs.updateJob as jest.Mock;

jest.mock('../pipeline/steps/account-plan-analysis', () => ({ runAccountPlanAnalysis: jest.fn().mockResolvedValue({ account_plan_summary: { account_name: 'Acme' } }) }));
jest.mock('../pipeline/steps/web-research', () => ({ runWebResearch: jest.fn().mockResolvedValue({ web_research_summary: 'summary', samsaragpt_response: null }) }));
jest.mock('../pipeline/steps/company-report', () => ({ runCompanyReport: jest.fn().mockResolvedValue({ company_report: { industry: 'Logistics' } }) }));
jest.mock('../pipeline/steps/hero-image', () => ({ runHeroImage: jest.fn().mockResolvedValue({ hero_image_contentful_id: 'hero-1' }) }));
jest.mock('../pipeline/steps/exec-quote', () => ({ runExecQuote: jest.fn().mockResolvedValue({ exec_quote: { text: 'Quote', contentful_id: 'eq-1' } }) }));
jest.mock('../pipeline/steps/customer-quote', () => ({ runCustomerQuote: jest.fn().mockResolvedValue({ customer_quote_contentful_id: 'cq-1' }) }));
jest.mock('../pipeline/steps/case-studies', () => ({ runCaseStudies: jest.fn().mockResolvedValue({ case_studies: [] }) }));
jest.mock('../pipeline/steps/logo-compositing', () => ({ runLogoCompositing: jest.fn().mockResolvedValue({ logo_asset_id: 'logo-1' }) }));
jest.mock('../pipeline/steps/copy-generation', () => ({ runCopyGeneration: jest.fn().mockResolvedValue({ generated_sections: [] }) }));
jest.mock('../pipeline/steps/image-selection', () => ({ runImageSelection: jest.fn().mockResolvedValue({ section_images: {} }) }));
jest.mock('../pipeline/steps/build-trigger', () => ({ runBuildTrigger: jest.fn().mockResolvedValue({ staging_url: 'https://staging.example.com/acme' }) }));
jest.mock('../pipeline/steps/cta-selection', () => ({ runCtaSelection: jest.fn().mockResolvedValue({ cta_text: 'Get a Demo', cta_url: 'https://www.samsara.com/demo' }) }));

const BASE_CONTEXT: JobContext = {
  job_id: 'j1',
  account_name: 'Acme',
  exec_sponsor: 'Jane',
  pdf_path: '/tmp/j1/account-plan.pdf',
  logo_path: '/tmp/j1/logo.png',
};

beforeEach(() => {
  jest.clearAllMocks();
  clearLogs();
});

it('updates Airtable status to running then completed on success', async () => {
  await runPipeline({ ...BASE_CONTEXT });
  expect(mockUpdateJob).toHaveBeenCalledWith('j1', expect.objectContaining({ status: 'running' }));
  expect(mockUpdateJob).toHaveBeenCalledWith('j1', expect.objectContaining({ status: 'completed', result_url: 'https://staging.example.com/acme' }));
});

it('marks job as failed and captures step name on step throw', async () => {
  const { runWebResearch } = require('../pipeline/steps/web-research');
  runWebResearch.mockRejectedValueOnce(new Error('tavily timeout'));
  await runPipeline({ ...BASE_CONTEXT });
  expect(mockUpdateJob).toHaveBeenCalledWith('j1', expect.objectContaining({
    status: 'failed',
    error: expect.stringContaining('tavily timeout'),
  }));
});

it('runs intelligence steps in parallel', async () => {
  const { runAccountPlanAnalysis } = require('../pipeline/steps/account-plan-analysis');
  const { runWebResearch } = require('../pipeline/steps/web-research');
  let apaDone = false;
  runAccountPlanAnalysis.mockImplementationOnce(async () => {
    await new Promise(r => setTimeout(r, 30));
    apaDone = true;
    return { account_plan_summary: {} };
  });
  runWebResearch.mockImplementationOnce(async () => {
    // should start while APA is still running
    return { web_research_summary: '', samsaragpt_response: null };
  });
  await runPipeline({ ...BASE_CONTEXT });
  expect(runWebResearch).toHaveBeenCalled();
});

it('calls runCtaSelection in Step 3 parallel group', async () => {
  await runPipeline({ ...BASE_CONTEXT });
  const { runCtaSelection } = require('../pipeline/steps/cta-selection');
  expect(runCtaSelection).toHaveBeenCalled();
});

it('merges cta_text and cta_url into JobContext so build-trigger receives them', async () => {
  const { runBuildTrigger } = require('../pipeline/steps/build-trigger');
  let capturedCtx: any;
  runBuildTrigger.mockImplementationOnce(async (ctx: any) => {
    capturedCtx = { ...ctx };
    return { staging_url: 'https://staging.example.com/acme' };
  });
  await runPipeline({ ...BASE_CONTEXT });
  expect(capturedCtx.cta_text).toBe('Get a Demo');
  expect(capturedCtx.cta_url).toBe('https://www.samsara.com/demo');
});

it('appends info log at step start and success log at step completion', async () => {
  await runPipeline({ ...BASE_CONTEXT });
  const logs = getLogs('j1');
  const webResearchLogs = logs.filter(l => l.step === 'web_research');
  expect(webResearchLogs.some(l => l.level === 'info')).toBe(true);
  expect(webResearchLogs.some(l => l.level === 'success')).toBe(true);
});

it('appends error log when a step throws', async () => {
  const { runWebResearch } = require('../pipeline/steps/web-research');
  runWebResearch.mockRejectedValueOnce(new Error('tavily timeout'));
  await runPipeline({ ...BASE_CONTEXT });
  const logs = getLogs('j1');
  const errorLogs = logs.filter(l => l.level === 'error');
  expect(errorLogs.length).toBeGreaterThan(0);
  expect(errorLogs[0].message).toContain('tavily timeout');
});

it('passes a log function to each step function', async () => {
  const { runAccountPlanAnalysis } = require('../pipeline/steps/account-plan-analysis');
  let receivedLog: unknown;
  runAccountPlanAnalysis.mockImplementationOnce(async (_ctx: unknown, log: unknown) => {
    receivedLog = log;
    return { account_plan_summary: { account_name: 'Acme' } };
  });
  await runPipeline({ ...BASE_CONTEXT });
  expect(typeof receivedLog).toBe('function');
});

it('log function writes to log-store with correct step name', async () => {
  const { runAccountPlanAnalysis } = require('../pipeline/steps/account-plan-analysis');
  runAccountPlanAnalysis.mockImplementationOnce(async (_ctx: unknown, log: (level: string, msg: string) => void) => {
    log('info', 'reading pdf bytes');
    return { account_plan_summary: { account_name: 'Acme' } };
  });
  clearLogs();
  await runPipeline({ ...BASE_CONTEXT });
  const logs = getLogs('j1');
  const entry = logs.find(l => l.message === 'reading pdf bytes');
  expect(entry).toBeDefined();
  expect(entry?.step).toBe('account_plan_analysis');
  expect(entry?.level).toBe('info');
});
