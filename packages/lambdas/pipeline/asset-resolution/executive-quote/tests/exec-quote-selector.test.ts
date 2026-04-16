import Anthropic from '@anthropic-ai/sdk';
import { getSession, updateSession, sendProgressUpdate, getExecutiveQuotes, getSecret } from '@samsara-microsite/shared';

jest.mock('@anthropic-ai/sdk');
jest.mock('@samsara-microsite/shared', () => ({
  getSession: jest.fn(),
  updateSession: jest.fn(),
  sendProgressUpdate: jest.fn(),
  getExecutiveQuotes: jest.fn(),
  getSecret: jest.fn(),
}));

const mockCreate = jest.fn();
(Anthropic as unknown as jest.Mock).mockImplementation(() => ({
  messages: { create: mockCreate },
}));

import { selectExecutiveQuote } from '../src/exec-quote-selector';

const mockGetSession = getSession as jest.Mock;
const mockUpdateSession = updateSession as jest.Mock;
const mockSendProgressUpdate = sendProgressUpdate as jest.Mock;
const mockGetExecutiveQuotes = getExecutiveQuotes as jest.Mock;
const mockGetSecret = getSecret as jest.Mock;

const MOCK_EVENT = {
  job_id: 'job-123',
  slack_user_id: 'U123',
  slack_channel_id: 'C456',
};

const MOCK_SESSION = {
  company_report: {
    account_name: 'ACME',
    industry: 'Logistics',
    segment: 'Enterprise',
    region: 'NA',
  },
};

const MOCK_QUOTES = [
  { name: 'Exec A', theme: 'Safety', quote_text: 'Safety is our top priority.' },
  { name: 'Exec B', theme: 'Efficiency', quote_text: 'Efficiency drives growth.' },
  { name: 'Exec C', theme: 'Innovation', quote_text: 'Innovation transforms industries.' },
];

beforeEach(() => {
  jest.clearAllMocks();
  mockGetSecret.mockResolvedValue({ api_key: 'test-key' });
  mockUpdateSession.mockResolvedValue(undefined);
  mockSendProgressUpdate.mockResolvedValue(undefined);
});

describe('selectExecutiveQuote', () => {
  it('selects the most relevant quote via Claude and persists the result', async () => {
    mockGetSession.mockResolvedValue(MOCK_SESSION);
    mockGetExecutiveQuotes.mockResolvedValue(MOCK_QUOTES);
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify({ selected_quote_text: 'quote text here', rationale: 'matches industry' }) }],
    });

    const result = await selectExecutiveQuote(MOCK_EVENT as any);

    expect(result).toEqual({ quote_text: 'quote text here' });
    expect(mockUpdateSession).toHaveBeenCalledWith('U123', 'job-123', {
      exec_quote_text: 'quote text here',
      exec_quote_rationale: 'matches industry',
    });
    expect(mockSendProgressUpdate).toHaveBeenCalledWith('C456', '✅', 'Executive quote selected');
  });

  it('throws when Claude returns invalid JSON', async () => {
    mockGetSession.mockResolvedValue(MOCK_SESSION);
    mockGetExecutiveQuotes.mockResolvedValue(MOCK_QUOTES);
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: 'Not valid JSON' }],
    });

    await expect(selectExecutiveQuote(MOCK_EVENT as any)).rejects.toThrow('Failed to parse Claude response');
  });

  it('throws when Airtable returns an empty quote list', async () => {
    mockGetSession.mockResolvedValue(MOCK_SESSION);
    mockGetExecutiveQuotes.mockResolvedValue([]);

    await expect(selectExecutiveQuote(MOCK_EVENT as any)).rejects.toThrow('No executive quotes available');
  });
});
