import Anthropic from '@anthropic-ai/sdk';

jest.mock('@anthropic-ai/sdk');

const mockCreate = jest.fn();
(Anthropic as unknown as jest.Mock).mockImplementation(() => ({
  messages: { create: mockCreate },
}));

import { analyzePlan } from '../src/plan-analyzer';

const MOCK_SUMMARY = {
  account_name: 'CHS Transportation',
  industry: 'Transportation & Logistics',
  segment: 'Enterprise',
  region: 'US - Central',
  key_initiatives: ['Trailer utilization', 'Detention analytics'],
  pain_points: ['Manual billing', 'No real-time visibility'],
  current_products: ['Samsara Vehicle Telematics'],
  contract_value: '$280,000',
  renewal_date: '2026-09-01',
  notes: 'Strong expansion opportunity in trailer tracking.',
};

beforeEach(() => jest.clearAllMocks());

describe('analyzePlan', () => {
  it('returns structured AccountPlanSummary from Claude', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify(MOCK_SUMMARY) }],
    });

    const result = await analyzePlan('Full account plan text for CHS Transportation...', 'CHS Transportation');

    expect(result.account_name).toBe('CHS Transportation');
    expect(result.industry).toBe('Transportation & Logistics');
    expect(result.segment).toBe('Enterprise');
    expect(result.key_initiatives).toContain('Trailer utilization');
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it('calls Claude with correct system prompt and model', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify(MOCK_SUMMARY) }],
    });

    await analyzePlan('plan text', 'CHS Transportation');

    const call = mockCreate.mock.calls[0][0];
    expect(call.model).toBe('claude-sonnet-4-5');
    expect(call.system).toContain('Samsara sales reps');
    expect(call.system).toContain('valid JSON');
  });

  it('throws when Claude returns non-JSON', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: 'Sorry, I cannot do that.' }],
    });

    await expect(analyzePlan('plan text', 'ACME')).rejects.toThrow();
  });
});
