import nock from 'nock';
import { searchTavily } from '../src/tavily-client';

const MOCK_RESULTS = [
  { url: 'https://example.com/article', title: 'CHS Transportation Q1 2026', content: 'CHS Transportation reported...', score: 0.91 },
  { url: 'https://freightwaves.com/chs', title: 'CHS expands Midwest', content: 'CHS Transportation expanding...', score: 0.87 },
];

afterEach(() => nock.cleanAll());

describe('searchTavily', () => {
  it('returns search results for a company query', async () => {
    nock('https://api.tavily.com')
      .post('/search')
      .reply(200, { results: MOCK_RESULTS });

    const results = await searchTavily('CHS Transportation', 'test-tavily-key');
    expect(results).toHaveLength(2);
    expect(results[0].url).toBe('https://example.com/article');
    expect(results[0].score).toBeGreaterThan(0.8);
  });

  it('sends correct auth header and search_depth', async () => {
    let capturedBody = '';
    let capturedAuth = '';

    nock('https://api.tavily.com')
      .post('/search', (body) => { capturedBody = JSON.stringify(body); return true; })
      .reply(function(uri, body) {
        capturedAuth = this.req.headers['authorization'] as string;
        return [200, { results: MOCK_RESULTS }];
      });

    await searchTavily('ACME Corp', 'my-tavily-key');

    expect(capturedAuth).toBe('Bearer my-tavily-key');
    const parsed = JSON.parse(capturedBody);
    expect(parsed.search_depth).toBe('advanced');
    expect(parsed.max_results).toBe(5);
  });

  it('throws when Tavily returns non-200', async () => {
    nock('https://api.tavily.com')
      .post('/search')
      .reply(401, { error: 'Unauthorized' });

    await expect(searchTavily('ACME', 'bad-key')).rejects.toThrow(/401/);
  });
});
