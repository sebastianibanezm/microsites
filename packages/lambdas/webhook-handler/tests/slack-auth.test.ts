import { createHmac } from 'crypto';
import { verifySlackSignature } from '../src/slack-auth';

jest.mock('../../../shared/src/secrets', () => ({
  getSecret: jest.fn().mockResolvedValue({
    signing_secret: 'test-signing-secret',
    bot_token: 'xoxb-test',
  }),
}));

const SIGNING_SECRET = 'test-signing-secret';
const BODY = 'test body content';

function makeSignature(timestamp: string, body: string, secret = SIGNING_SECRET): string {
  const baseString = `v0:${timestamp}:${body}`;
  return `v0=${createHmac('sha256', secret).update(baseString).digest('hex')}`;
}

function freshTimestamp(): string {
  return Math.floor(Date.now() / 1000).toString();
}

describe('verifySlackSignature', () => {
  it('passes with a valid signature', async () => {
    const timestamp = freshTimestamp();
    const signature = makeSignature(timestamp, BODY);

    await expect(
      verifySlackSignature(
        { 'x-slack-request-timestamp': timestamp, 'x-slack-signature': signature },
        BODY
      )
    ).resolves.toBeUndefined();
  });

  it('throws on an invalid signature', async () => {
    const timestamp = freshTimestamp();

    await expect(
      verifySlackSignature(
        {
          'x-slack-request-timestamp': timestamp,
          'x-slack-signature': 'v0=invalidsignature',
        },
        BODY
      )
    ).rejects.toThrow('Invalid Slack signature');
  });

  it('throws on a stale timestamp', async () => {
    const staleTimestamp = (Math.floor(Date.now() / 1000) - 6 * 60).toString();
    const signature = makeSignature(staleTimestamp, BODY);

    await expect(
      verifySlackSignature(
        { 'x-slack-request-timestamp': staleTimestamp, 'x-slack-signature': signature },
        BODY
      )
    ).rejects.toThrow('timestamp too old');
  });

  it('throws when x-slack-request-timestamp header is missing', async () => {
    const timestamp = freshTimestamp();
    const signature = makeSignature(timestamp, BODY);

    await expect(
      verifySlackSignature(
        { 'x-slack-signature': signature },
        BODY
      )
    ).rejects.toThrow('Missing Slack signature headers');
  });

  it('throws when x-slack-signature header is missing', async () => {
    const timestamp = freshTimestamp();

    await expect(
      verifySlackSignature(
        { 'x-slack-request-timestamp': timestamp },
        BODY
      )
    ).rejects.toThrow('Missing Slack signature headers');
  });

  it('throws when timestamp is non-numeric', async () => {
    await expect(
      verifySlackSignature(
        { 'x-slack-request-timestamp': 'not-a-number', 'x-slack-signature': 'v0=abc' },
        'body'
      )
    ).rejects.toThrow('timestamp too old');
  });
});
