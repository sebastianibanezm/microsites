import Anthropic from '@anthropic-ai/sdk';
jest.mock('@anthropic-ai/sdk');
const mockCreate = jest.fn();
(Anthropic as unknown as jest.Mock).mockImplementation(() => ({ messages: { create: mockCreate } }));

jest.mock('@samsara-microsite/shared', () => ({
  getSecret: jest.fn().mockResolvedValue({ api_key: 'test-key' }),
}));
import { getSecret } from '@samsara-microsite/shared';
import { draftQuestion } from '../src/question-drafter';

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
});

describe('draftQuestion', () => {
  it('prompt contains section name and company report context', async () => {
    mockCreate.mockResolvedValue({ content: [{ type: 'text', text: 'Q?' }] });
    await draftQuestion({
      sectionName: 'Features',
      companyReport: baseReport,
      copyInstructions: 'Focus on fleet visibility',
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const call = mockCreate.mock.calls[0][0];
    const content = call.messages[0].content as string;
    expect(content).toContain('Features');
    expect(content).toContain('Acme Corp');
    expect(content).toContain('Logistics');
    expect(content).toContain('Focus on fleet visibility');
  });

  it('returns the question string from Claude', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: 'What challenges does Acme face?' }],
    });
    const result = await draftQuestion({
      sectionName: 'Features',
      companyReport: baseReport,
      copyInstructions: 'ins',
    });
    expect(result).toBe('What challenges does Acme face?');
  });

  it('propagates Claude API errors', async () => {
    mockCreate.mockRejectedValue(new Error('boom'));
    await expect(
      draftQuestion({ sectionName: 'Features', companyReport: baseReport, copyInstructions: 'ins' })
    ).rejects.toThrow('boom');
  });
});
