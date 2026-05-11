import { runCtaSelection } from '../pipeline/steps/cta-selection';
import type { JobContext } from '../pipeline/runner';

// Mock Airtable — firstPage returns records
const mockFirstPage = jest.fn();
const mockSelect = jest.fn(() => ({ firstPage: mockFirstPage }));
const mockTableFn = jest.fn(() => ({ select: mockSelect }));

jest.mock('airtable', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    base: () => mockTableFn,
  })),
}));

// Mock Anthropic
const mockMessagesCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    messages: { create: mockMessagesCreate },
  })),
}));

const BASE_CTX: JobContext = {
  job_id: 'j1',
  account_name: 'Acme Corp',
  exec_sponsor: 'Jane',
  pdf_path: '/tmp/j1/account-plan.pdf',
  logo_path: '/tmp/j1/logo.png',
  company_report: { company_summary: 'Acme is a trucking company in the US.' } as any,
};

const MOCK_CTA_RECORDS = [
  { fields: { Name: 'Get a Demo', URL: 'https://www.samsara.com/demo' } },
  { fields: { Name: 'Explore Solutions', URL: 'https://www.samsara.com/solutions' } },
  { fields: { Name: 'Contact Sales', URL: 'https://www.samsara.com/contact' } },
];

const noop = () => {};

beforeEach(() => jest.clearAllMocks());

it('returns cta_text and cta_url when Claude returns plain JSON', async () => {
  mockFirstPage.mockResolvedValueOnce(MOCK_CTA_RECORDS);
  mockMessagesCreate.mockResolvedValueOnce({
    content: [{ text: '{"cta_text": "Get a Demo", "cta_url": "https://www.samsara.com/demo"}' }],
  });
  const result = await runCtaSelection(BASE_CTX, noop);
  expect(result.cta_text).toBe('Get a Demo');
  expect(result.cta_url).toBe('https://www.samsara.com/demo');
});

it('parses Claude response wrapped in markdown fences', async () => {
  mockFirstPage.mockResolvedValueOnce(MOCK_CTA_RECORDS);
  mockMessagesCreate.mockResolvedValueOnce({
    content: [{ text: '```json\n{"cta_text": "Explore Solutions", "cta_url": "https://www.samsara.com/solutions"}\n```' }],
  });
  const result = await runCtaSelection(BASE_CTX, noop);
  expect(result.cta_text).toBe('Explore Solutions');
  expect(result.cta_url).toBe('https://www.samsara.com/solutions');
});

it('throws when Claude response contains no JSON object', async () => {
  mockFirstPage.mockResolvedValueOnce(MOCK_CTA_RECORDS);
  mockMessagesCreate.mockResolvedValueOnce({
    content: [{ text: 'I cannot determine the best CTA for this account.' }],
  });
  await expect(runCtaSelection(BASE_CTX, noop)).rejects.toThrow('failed to parse CTA response');
});

it('filters out records with blank Name and passes only valid CTAs to Claude', async () => {
  mockFirstPage.mockResolvedValueOnce([
    { fields: { Name: '', URL: 'https://www.samsara.com/solutions' } },      // blank Name — filtered
    { fields: { Name: 'Explore Solutions', URL: 'https://www.samsara.com/solutions' } }, // valid
  ]);
  mockMessagesCreate.mockResolvedValueOnce({
    content: [{ text: '{"cta_text": "Explore Solutions", "cta_url": "https://www.samsara.com/solutions"}' }],
  });
  await runCtaSelection(BASE_CTX, noop);
  const promptContent = mockMessagesCreate.mock.calls[0][0].messages[0].content as string;
  // Blank-Name record is filtered; only the valid CTA appears in the prompt
  const ctaLines = promptContent.split('\n').filter((l: string) => l.includes(' | '));
  expect(ctaLines).toHaveLength(1);
  expect(ctaLines[0]).toContain('Explore Solutions');
});

it('throws when all CTA records have blank fields', async () => {
  mockFirstPage.mockResolvedValueOnce([
    { fields: { Name: '', URL: '' } },
    { fields: { Name: '   ', URL: 'https://www.samsara.com/contact' } },
  ]);
  await expect(runCtaSelection(BASE_CTX, noop)).rejects.toThrow(
    'no valid CTAs found after filtering blank fields'
  );
});
