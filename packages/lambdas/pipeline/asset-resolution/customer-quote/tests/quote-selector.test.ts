import { CustomerQuote } from '@samsara-microsite/shared';

jest.mock('@samsara-microsite/shared', () => ({
  getSession: jest.fn(),
  updateSession: jest.fn(),
  sendProgressUpdate: jest.fn(),
  getQuotes: jest.fn(),
  getSecret: jest.fn(),
}));

jest.mock('@anthropic-ai/sdk');

import Anthropic from '@anthropic-ai/sdk';
import { getSession, updateSession, sendProgressUpdate, getQuotes, getSecret } from '@samsara-microsite/shared';
import { selectCustomerQuote } from '../src/quote-selector';

const mockCreate = jest.fn();
(Anthropic as unknown as jest.Mock).mockImplementation(() => ({
  messages: { create: mockCreate },
}));

const makeQuote = (overrides = {}): CustomerQuote => ({
  airtable_record_id: 'rec1',
  quote_text: 'Great platform',
  company: 'ACME',
  industry: 'Transportation',
  segment: 'Enterprise',
  country: 'US',
  contentful_id: 'cq001',
  ...overrides,
});

const baseEvent = {
  job_id: 'job123',
  slack_user_id: 'U123',
  slack_channel_id: 'C456',
  asset_type: 'customer-quote' as const,
};

const baseSession = {
  company_report: {
    account_name: 'Test Corp',
    industry: 'Transportation',
    segment: 'Enterprise',
    country: 'US',
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  (getSecret as jest.Mock).mockResolvedValue({ api_key: 'test-key' });
  (updateSession as jest.Mock).mockResolvedValue(undefined);
  (sendProgressUpdate as jest.Mock).mockResolvedValue(undefined);
});

test('industry + segment match found, Claude selects', async () => {
  (getSession as jest.Mock).mockResolvedValue(baseSession);
  (getQuotes as jest.Mock).mockResolvedValue([
    makeQuote({ contentful_id: 'cq789', company: 'TruckCo' }),
    makeQuote({ contentful_id: 'cq790', company: 'FleetCo' }),
    makeQuote({ contentful_id: 'cq999', industry: 'Healthcare', segment: 'Enterprise' }),
  ]);
  mockCreate.mockResolvedValue({
    content: [{ type: 'text', text: JSON.stringify({ selected_contentful_id: 'cq789', rationale: 'best match' }) }],
  });

  const result = await selectCustomerQuote(baseEvent);

  expect(result).toEqual({ contentful_id: 'cq789' });
  expect(updateSession).toHaveBeenCalledWith('U123', 'job123', { customer_quote_contentful_id: 'cq789' });
  expect(sendProgressUpdate).toHaveBeenCalledWith('C456', '✅', expect.stringContaining('Transportation'));
});

test('no industry+segment match, broadens to industry only', async () => {
  (getSession as jest.Mock).mockResolvedValue(baseSession);
  (getQuotes as jest.Mock).mockResolvedValue([
    makeQuote({ contentful_id: 'cq111', segment: 'SMB' }),
    makeQuote({ contentful_id: 'cq112', segment: 'SMB' }),
  ]);
  mockCreate.mockResolvedValue({
    content: [{ type: 'text', text: JSON.stringify({ selected_contentful_id: 'cq111', rationale: 'only option' }) }],
  });

  await selectCustomerQuote(baseEvent);

  expect(mockCreate).toHaveBeenCalled();
  expect(updateSession).toHaveBeenCalledWith('U123', 'job123', { customer_quote_contentful_id: 'cq111' });
});

test('no match at all throws', async () => {
  (getSession as jest.Mock).mockResolvedValue(baseSession);
  (getQuotes as jest.Mock).mockResolvedValue([
    makeQuote({ industry: 'Healthcare', segment: 'SMB', contentful_id: 'cq500' }),
  ]);

  await expect(selectCustomerQuote(baseEvent)).rejects.toThrow('No customer quotes found');
});

test('Claude returns invalid JSON throws', async () => {
  (getSession as jest.Mock).mockResolvedValue(baseSession);
  (getQuotes as jest.Mock).mockResolvedValue([makeQuote()]);
  mockCreate.mockResolvedValue({
    content: [{ type: 'text', text: 'not json' }],
  });

  await expect(selectCustomerQuote(baseEvent)).rejects.toThrow('Failed to parse Claude response');
});
