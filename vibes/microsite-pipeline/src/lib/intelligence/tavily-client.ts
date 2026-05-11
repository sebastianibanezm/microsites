import * as https from 'https';
import type { TavilySearchResult } from '@samsara-microsite/shared';
import type { StepLogger } from '../../server/pipeline/log-store';

export async function searchTavily(companyName: string, apiKey: string, log?: StepLogger): Promise<TavilySearchResult[]> {
  const query = `${companyName} industry news fleet management`;
  const requestBody = JSON.stringify({ query, max_results: 5, search_depth: 'advanced' });

  log?.('info', `Tavily search: "${query}"`);

  const data = await httpsPost('api.tavily.com', '/search', {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${apiKey}`,
    'Content-Length': Buffer.byteLength(requestBody).toString(),
  }, requestBody);

  const parsed = JSON.parse(data) as { results: TavilySearchResult[] };
  log?.('info', `Tavily returned ${parsed.results.length} result${parsed.results.length === 1 ? '' : 's'}`);
  return parsed.results;
}

function httpsPost(hostname: string, path: string, headers: Record<string, string>, body: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.request({ hostname, path, method: 'POST', headers }, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`Tavily search failed with status ${res.statusCode}`));
        res.resume();
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString()));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}
