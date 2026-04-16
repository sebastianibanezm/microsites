import Anthropic from '@anthropic-ai/sdk';
import type { AccountPlanSummary, SamsaraGPTResponse, CompanyReport } from '@samsara-microsite/shared';

jest.mock('@anthropic-ai/sdk');

const mockCreate = jest.fn();
(Anthropic as unknown as jest.Mock).mockImplementation(() => ({
  messages: { create: mockCreate },
}));

import { synthesizeReport } from '../src/report-synthesizer';

const MOCK_ACCOUNT_PLAN: AccountPlanSummary = {
  account_name: 'CHS Transportation',
  industry: 'Transportation & Logistics',
  segment: 'Enterprise',
  region: 'US - Central',
  key_initiatives: ['Trailer utilization', 'Detention analytics'],
  pain_points: ['Manual billing', 'No real-time visibility'],
  current_products: ['Samsara Vehicle Telematics'],
  notes: 'Expansion opportunity in trailer tracking.',
};

const MOCK_SAMSARAGPT: SamsaraGPTResponse = {
  response: 'CHS is a large fleet operator',
  sources: [],
  account_data: {
    industry: 'Transportation & Logistics',
    segment: 'Enterprise',
    region: 'US - Central',
    account_team: [{ name: 'Jordan Ellis', title: 'Account Executive', email: 'jellis@samsara.com' }],
    exec_sponsor: { name: 'Priya Nair', title: 'VP of Sales' },
  },
};

const MOCK_REPORT: CompanyReport = {
  account_name: 'CHS Transportation',
  industry: 'Transportation & Logistics',
  segment: 'Enterprise',
  region: 'US - Central',
  country: 'United States',
  language: 'en-US',
  company_summary: 'CHS Transportation is a leading logistics company operating 2,400 vehicles across the Midwest.',
  key_initiatives: ['Trailer utilization', 'Detention analytics'],
  samsara_relevance: "Samsara's trailer tracking and detention analytics directly address CHS's core pain points.",
  account_team: [{ name: 'Jordan Ellis', title: 'Account Executive', email: 'jellis@samsara.com' }],
  exec_sponsor: { name: 'Priya Nair', title: 'VP of Sales' },
  samsaragpt_available: true,
};

beforeEach(() => jest.clearAllMocks());

describe('synthesizeReport', () => {
  it('returns a CompanyReport from Claude given all inputs', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify(MOCK_REPORT) }],
    });

    const result = await synthesizeReport(MOCK_ACCOUNT_PLAN, MOCK_SAMSARAGPT, 'CHS expands Midwest...', true);

    expect(result.account_name).toBe('CHS Transportation');
    expect(result.language).toBe('en-US');
    expect(result.samsaragpt_available).toBe(true);
    expect(result.account_team).toHaveLength(1);
    expect(result.exec_sponsor).not.toBeNull();
  });

  it('infers es-MX language for Mexico region', async () => {
    const mexicoReport = { ...MOCK_REPORT, language: 'es-MX' as const };
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify(mexicoReport) }],
    });

    const mexicoPlan = { ...MOCK_ACCOUNT_PLAN, region: 'Mexico - Central' };
    const result = await synthesizeReport(mexicoPlan, MOCK_SAMSARAGPT, 'research', true);

    expect(result.language).toBe('es-MX');
  });

  it('sets samsaragpt_available=false when SamsaraGPT was unavailable', async () => {
    const noGPTReport = { ...MOCK_REPORT, samsaragpt_available: false, account_team: [], exec_sponsor: null };
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify(noGPTReport) }],
    });

    const result = await synthesizeReport(MOCK_ACCOUNT_PLAN, null, 'research only', false);

    expect(result.samsaragpt_available).toBe(false);
    expect(result.exec_sponsor).toBeNull();
  });

  it('uses correct model and system prompt', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify(MOCK_REPORT) }],
    });

    await synthesizeReport(MOCK_ACCOUNT_PLAN, MOCK_SAMSARAGPT, 'research', true);

    const call = mockCreate.mock.calls[0][0];
    expect(call.model).toBe('claude-sonnet-4-5');
    expect(call.system).toContain('Samsara sales reps');
    expect(call.system).toContain('valid JSON');
  });
});
