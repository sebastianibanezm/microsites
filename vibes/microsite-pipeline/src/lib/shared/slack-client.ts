import { WebClient } from '@slack/web-api';
import { getSecret } from './secrets';

let _client: WebClient | null = null;

async function getClient(): Promise<WebClient> {
  if (!_client) {
    const { bot_token } = await getSecret('microsite/slack');
    _client = new WebClient(bot_token);
  }
  return _client;
}

export async function sendDM(channelId: string, text: string): Promise<void> {
  const client = await getClient();
  await client.chat.postMessage({ channel: channelId, text });
}

export async function sendProgressUpdate(channelId: string, emoji: string, message: string): Promise<void> {
  await sendDM(channelId, `${emoji} ${message}`);
}
