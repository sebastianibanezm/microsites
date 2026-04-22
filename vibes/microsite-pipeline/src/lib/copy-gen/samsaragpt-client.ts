import { getSecret } from '@samsara-microsite/shared';

export async function querySamsaraGPT(question: string, accountName: string): Promise<string> {
  const { api_key, base_url } = await getSecret('microsite/samsaragpt');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(`${base_url}/api/samsaragpt/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${api_key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ account_name: accountName, query: question }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`SamsaraGPT unavailable: ${res.status}`);
    const data = (await res.json()) as { response: string };
    return data.response;
  } finally {
    clearTimeout(timeout);
  }
}
