import nock from 'nock';
import { querySamsaraGPT } from '../src/samsaragpt-client';

describe('querySamsaraGPT (stub mode)', () => {
  beforeAll(() => { process.env.SAMSARAGPT_STUB = 'true'; });
  afterAll(() => { delete process.env.SAMSARAGPT_STUB; });

  it('returns mock data without making HTTP calls', async () => {
    const result = await querySamsaraGPT('CHS Transportation', 'full account profile', 'any-token', 'https://samsaragpt.internal');
    expect(result.account_data).toBeDefined();
    expect(result.account_data!.account_team).toHaveLength(3);
    expect(result.account_data!.exec_sponsor).toBeDefined();
    expect(result.account_data!.segment).toBe('Enterprise');
  });
});

describe('querySamsaraGPT (real mode)', () => {
  beforeAll(() => { process.env.SAMSARAGPT_STUB = 'false'; });
  afterAll(() => { delete process.env.SAMSARAGPT_STUB; nock.cleanAll(); });

  const MOCK_RESPONSE = {
    response: 'CHS is a large fleet operator',
    sources: ['salesforce://accounts/CHS-001'],
    account_data: {
      industry: 'Transportation & Logistics',
      segment: 'Enterprise',
      region: 'US - Central',
      account_team: [{ name: 'Jordan Ellis', title: 'Account Executive', email: 'jellis@samsara.com' }],
      exec_sponsor: { name: 'Priya Nair', title: 'VP of Sales' },
    },
  };

  it('calls the real API and returns account data', async () => {
    nock('https://samsaragpt.internal')
      .post('/api/samsaragpt/query')
      .reply(200, MOCK_RESPONSE);

    const result = await querySamsaraGPT('CHS Transportation', 'full account profile', 'real-token', 'https://samsaragpt.internal');
    expect(result.account_data!.industry).toBe('Transportation & Logistics');
  });

  it('returns { samsaragpt_available: false } on network error — does not throw', async () => {
    nock('https://samsaragpt.internal')
      .post('/api/samsaragpt/query')
      .replyWithError('connect ECONNREFUSED');

    const result = await querySamsaraGPT('ACME', 'full account profile', 'token', 'https://samsaragpt.internal');
    expect((result as { samsaragpt_available: false }).samsaragpt_available).toBe(false);
  });
});
