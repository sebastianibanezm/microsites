import { createHmac, timingSafeEqual } from 'crypto';
import { getSecret } from '@samsara-microsite/shared';

const FIVE_MINUTES = 5 * 60;

export async function verifySlackSignature(
  headers: Record<string, string | undefined>,
  rawBody: string
): Promise<void> {
  const timestamp = headers['x-slack-request-timestamp'];
  const signature = headers['x-slack-signature'];

  if (!timestamp || !signature) {
    throw new Error('Missing Slack signature headers');
  }

  const now = Math.floor(Date.now() / 1000);
  const ts = parseInt(timestamp, 10);
  if (isNaN(ts) || Math.abs(now - ts) > FIVE_MINUTES) {
    throw new Error('Slack request timestamp too old — possible replay attack');
  }

  const { signing_secret } = await getSecret('microsite/slack');
  const baseString = `v0:${timestamp}:${rawBody}`;
  const expected = `v0=${createHmac('sha256', signing_secret).update(baseString).digest('hex')}`;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signature, 'utf8');

  if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    throw new Error('Invalid Slack signature');
  }
}
