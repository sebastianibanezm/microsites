import { WebClient } from '@slack/web-api';
import { getSecret } from './secrets';
import type { StepLogger } from '../../server/pipeline/log-store';

let _client: WebClient | null = null;

async function getClient(): Promise<WebClient> {
  if (!_client) {
    const { bot_token } = await getSecret('microsite/slack');
    _client = new WebClient(bot_token);
  }
  return _client;
}

export async function sendDM(channelId: string, text: string, log?: StepLogger): Promise<void> {
  log?.('info', `Sending Slack DM to ${channelId}`);
  const client = await getClient();
  await client.chat.postMessage({ channel: channelId, text });
  log?.('info', 'Slack DM sent');
}

export async function sendProgressUpdate(channelId: string, emoji: string, message: string, log?: StepLogger): Promise<void> {
  await sendDM(channelId, `${emoji} ${message}`, log);
}
