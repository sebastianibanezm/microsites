import { APIGatewayProxyEvent } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { SFNClient, SendTaskSuccessCommand } from '@aws-sdk/client-sfn';

jest.mock('../src/slack-auth', () => ({ verifySlackSignature: jest.fn() }));
jest.mock('../src/allowlist', () => ({ checkAllowlist: jest.fn() }));
jest.mock('../src/session', () => ({ resolveSession: jest.fn(), findActiveSession: jest.fn() }));
jest.mock('../src/enqueue', () => ({ enqueueJob: jest.fn() }));
jest.mock('@samsara-microsite/shared', () => ({ sendDM: jest.fn(), updateSession: jest.fn() }));

import { verifySlackSignature } from '../src/slack-auth';
import { checkAllowlist } from '../src/allowlist';
import { resolveSession, findActiveSession } from '../src/session';
import { enqueueJob } from '../src/enqueue';
import { sendDM, updateSession } from '@samsara-microsite/shared';
import { handler } from '../src/index';
import type { Session } from '@samsara-microsite/shared';

const sfnMock = mockClient(SFNClient);

const mockedVerify = verifySlackSignature as jest.MockedFunction<typeof verifySlackSignature>;
const mockedCheckAllowlist = checkAllowlist as jest.MockedFunction<typeof checkAllowlist>;
const mockedResolveSession = resolveSession as jest.MockedFunction<typeof resolveSession>;
const mockedFindActiveSession = findActiveSession as jest.MockedFunction<typeof findActiveSession>;
const mockedEnqueueJob = enqueueJob as jest.MockedFunction<typeof enqueueJob>;
const mockedSendDM = sendDM as jest.MockedFunction<typeof sendDM>;
const mockedUpdateSession = updateSession as jest.MockedFunction<typeof updateSession>;

function makeEvent(body: object, extraHeaders: Record<string, string> = {}): APIGatewayProxyEvent {
  return {
    body: JSON.stringify(body),
    headers: {
      'x-slack-request-timestamp': '12345',
      'x-slack-signature': 'v0=valid',
      ...extraHeaders,
    },
  } as any;
}

const mockSession: Session = {
  pk: 'USER#U123',
  sk: 'SESSION#job-1',
  job_id: 'job-1',
  status: 'active' as any,
  step: 'awaiting_account_name',
  slack_user_id: 'U123',
  slack_channel_id: 'C123',
  ttl: 9999999999,
};

beforeEach(() => {
  jest.clearAllMocks();
  sfnMock.reset();
  sfnMock.on(SendTaskSuccessCommand).resolves({});
  // Default: signature passes, allowlist passes
  mockedVerify.mockResolvedValue(undefined);
  mockedCheckAllowlist.mockResolvedValue(undefined);
  mockedFindActiveSession.mockResolvedValue(null);
  mockedResolveSession.mockResolvedValue(mockSession);
  mockedEnqueueJob.mockResolvedValue(undefined);
  mockedSendDM.mockResolvedValue(undefined);
  mockedUpdateSession.mockResolvedValue(undefined);
});

describe('handler', () => {
  it('returns { challenge } for url_verification and does not call checkAllowlist', async () => {
    const event = makeEvent({ type: 'url_verification', challenge: 'xyz' });
    const result = await handler(event, {} as any, {} as any) as any;

    expect(result.statusCode).toBe(200);
    expect(result.body).toBe(JSON.stringify({ challenge: 'xyz' }));
    expect(mockedCheckAllowlist).not.toHaveBeenCalled();
  });

  it('returns 401 when signature verification fails', async () => {
    mockedVerify.mockRejectedValueOnce(new Error('bad sig'));
    const event = makeEvent({ type: 'url_verification', challenge: 'xyz' });
    const result = await handler(event, {} as any, {} as any) as any;

    expect(result.statusCode).toBe(401);
    expect(result.body).toBe('Unauthorized');
  });

  it('returns 200 for non-JSON body (parsed as url-encoded form)', async () => {
    (verifySlackSignature as jest.MockedFunction<typeof verifySlackSignature>).mockResolvedValue(undefined);
    // non-JSON is now parsed as url-encoded; an unrecognised payload returns 200 OK
    const event = { body: 'not-valid-json', headers: {} } as any;
    const result = await handler(event, {} as any, () => {});
    expect(result).toMatchObject({ statusCode: 200 });
  });

  it('sends DM to unauthorized user and returns 200', async () => {
    mockedCheckAllowlist.mockRejectedValueOnce(new Error('not allowed'));
    const event = makeEvent({
      event: { type: 'message', channel_type: 'im', user: 'U999', channel: 'C999', text: 'hi', ts: '1' },
    });
    const result = await handler(event, {} as any, {} as any) as any;

    expect(result.statusCode).toBe(200);
    expect(mockedSendDM).toHaveBeenCalledWith(
      'C999',
      "Sorry, you're not authorized to use this bot. Contact the Growth team to request access."
    );
  });

  it('handles new message event: resolveSession, enqueueJob, and sendDM greeting', async () => {
    const event = makeEvent({
      event: { type: 'message', channel_type: 'im', user: 'U123', channel: 'C123', text: 'hello', ts: '111' },
    });
    const result = await handler(event, {} as any, {} as any) as any;

    expect(result.statusCode).toBe(200);
    expect(mockedResolveSession).toHaveBeenCalledWith('U123', 'C123');
    expect(mockedEnqueueJob).toHaveBeenCalledWith(mockSession, 'message', '111');
    expect(mockedSendDM).toHaveBeenCalledWith('C123', "Ready to build your microsite. What's the account name?");
  });

  it('resumes mid-pipeline session via SFN SendTaskSuccess', async () => {
    const waitingSession: Session = {
      ...mockSession,
      step: 'awaiting_account_name',
      sfn_execution_arn: 'arn:aws:states:us-east-1:123:execution:MyMachine:run-1',
      task_token: 'token123',
    };
    mockedFindActiveSession.mockResolvedValueOnce(waitingSession);

    const event = makeEvent({
      event: { type: 'message', channel_type: 'im', user: 'U123', channel: 'C123', text: 'Acme Corp', ts: '222' },
    });
    const result = await handler(event, {} as any, {} as any) as any;

    expect(result.statusCode).toBe(200);

    const calls = sfnMock.commandCalls(SendTaskSuccessCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0].input).toMatchObject({
      taskToken: 'token123',
      output: JSON.stringify({ reply: 'Acme Corp' }),
    });

    expect(mockedUpdateSession).toHaveBeenCalledWith('U123', 'job-1', { task_token: undefined });
    // Should NOT start a new request
    expect(mockedResolveSession).not.toHaveBeenCalled();
    expect(mockedEnqueueJob).not.toHaveBeenCalled();
  });

  it('handles file_shared event: updates session with file_id', async () => {
    mockedFindActiveSession.mockResolvedValueOnce(mockSession);

    const event = makeEvent({
      event: { type: 'file_shared', user_id: 'U123', channel_id: 'C123', file_id: 'F001' },
    });
    const result = await handler(event, {} as any, {} as any) as any;

    expect(result.statusCode).toBe(200);
    expect(mockedUpdateSession).toHaveBeenCalledWith('U123', 'job-1', { file_F001: 'F001' });
  });

  it('returns 200 with no side effects for unknown event type', async () => {
    const event = makeEvent({
      event: { type: 'app_mention', user: 'U123', channel: 'C123' },
    });
    const result = await handler(event, {} as any, {} as any) as any;

    expect(result.statusCode).toBe(200);
    expect(mockedResolveSession).not.toHaveBeenCalled();
    expect(mockedEnqueueJob).not.toHaveBeenCalled();
    expect(mockedSendDM).not.toHaveBeenCalled();
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });
});
