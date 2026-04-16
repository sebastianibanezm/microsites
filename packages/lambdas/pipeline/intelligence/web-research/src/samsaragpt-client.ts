import * as https from 'https';
import type { SamsaraGPTResponse } from '@samsara-microsite/shared';

export type SamsaraGPTResult = SamsaraGPTResponse | { samsaragpt_available: false; account_data?: never };

const STUB_RESPONSE: SamsaraGPTResponse = {
  response: 'CHS Transportation and Logistics is a large enterprise fleet operator with 2,400 vehicles across the US Midwest and Southeast. They are focused on reducing trailer idle time and improving detention analytics. Key pain points include lack of real-time visibility and manual detention billing.',
  sources: ['salesforce://accounts/CHS-001', 'samsaragpt://knowledge-base'],
  account_data: {
    industry: 'Transportation & Logistics',
    segment: 'Enterprise',
    region: 'US - Central',
    account_team: [
      { name: 'Jordan Ellis', title: 'Account Executive', email: 'jellis@samsara.com' },
      { name: 'Maria Chen', title: 'Customer Success Manager', email: 'mchen@samsara.com' },
      { name: 'Derek Okafor', title: 'Solutions Engineer', email: 'dokafor@samsara.com' },
    ],
    exec_sponsor: { name: 'Priya Nair', title: 'VP of Sales, Enterprise' },
  },
};

export async function querySamsaraGPT(
  accountName: string,
  query: string,
  apiToken: string,
  apiUrl: string
): Promise<SamsaraGPTResult> {
  if (process.env.SAMSARAGPT_STUB === 'true') {
    return STUB_RESPONSE;
  }

  const requestBody = JSON.stringify({ account_name: accountName, query });
  const parsedUrl = new URL(apiUrl);

  try {
    const data = await httpsPost(parsedUrl.hostname, '/api/samsaragpt/query', {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiToken}`,
      'Content-Length': Buffer.byteLength(requestBody).toString(),
    }, requestBody);
    return JSON.parse(data) as SamsaraGPTResponse;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`SamsaraGPT unavailable: ${message}`);
    return { samsaragpt_available: false };
  }
}

function httpsPost(hostname: string, path: string, headers: Record<string, string>, body: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.request({ hostname, path, method: 'POST', headers }, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`SamsaraGPT returned ${res.statusCode}`));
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
