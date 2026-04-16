import Anthropic from '@anthropic-ai/sdk';
jest.mock('@anthropic-ai/sdk');
const mockCreate = jest.fn();
(Anthropic as unknown as jest.Mock).mockImplementation(() => ({ messages: { create: mockCreate } }));

jest.mock('@samsara-microsite/shared', () => ({
  getSecret: jest.fn().mockResolvedValue({ api_key: 'test-key' }),
}));
import { getSecret } from '@samsara-microsite/shared';
import { writeCopy } from '../src/copy-writer';

const baseReport = {
  account_name: 'Acme Corp',
  industry: 'Logistics',
  segment: 'Enterprise',
  region: 'NA',
  country: 'US',
  language: 'en-US' as const,
  company_summary: '',
  key_initiatives: [],
  samsara_relevance: '',
  account_team: [],
  exec_sponsor: null,
  samsaragpt_available: true,
};

beforeEach(() => {
  jest.clearAllMocks();
  (getSecret as jest.Mock).mockResolvedValue({ api_key: 'test-key' });
  mockCreate.mockResolvedValue({ content: [{ type: 'text', text: 'copy' }] });
});

describe('writeCopy', () => {
  it('system prompt contains the language', async () => {
    await writeCopy({
      companyReport: baseReport,
      samsaraGptResponse: 'ctx',
      copyInstructions: 'ins',
      writingGuidelines: 'guide',
      language: 'es-MX',
      sectionName: 'Hero',
    });
    const call = mockCreate.mock.calls[0][0];
    expect(call.system).toContain('es-MX');
  });

  it('user message includes samsaraGptResponse', async () => {
    await writeCopy({
      companyReport: baseReport,
      samsaraGptResponse: 'special-gpt-context-xyz',
      copyInstructions: 'ins',
      writingGuidelines: 'guide',
      language: 'en-US',
      sectionName: 'Hero',
    });
    const call = mockCreate.mock.calls[0][0];
    expect(call.messages[0].content).toContain('special-gpt-context-xyz');
  });

  it('user message includes company report fields', async () => {
    await writeCopy({
      companyReport: baseReport,
      samsaraGptResponse: 'ctx',
      copyInstructions: 'ins',
      writingGuidelines: 'guide',
      language: 'en-US',
      sectionName: 'Hero',
    });
    const call = mockCreate.mock.calls[0][0];
    expect(call.messages[0].content).toContain('Acme Corp');
    expect(call.messages[0].content).toContain('Logistics');
  });

  it('handles empty samsaraGptResponse without throwing', async () => {
    await expect(
      writeCopy({
        companyReport: baseReport,
        samsaraGptResponse: '',
        copyInstructions: 'ins',
        writingGuidelines: 'guide',
        language: 'en-US',
        sectionName: 'Hero',
      })
    ).resolves.toBeDefined();
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it('returns Claude response text', async () => {
    mockCreate.mockResolvedValue({ content: [{ type: 'text', text: 'the copy output' }] });
    const result = await writeCopy({
      companyReport: baseReport,
      samsaraGptResponse: 'ctx',
      copyInstructions: 'ins',
      writingGuidelines: 'guide',
      language: 'en-US',
      sectionName: 'Hero',
    });
    expect(result).toBe('the copy output');
  });
});
