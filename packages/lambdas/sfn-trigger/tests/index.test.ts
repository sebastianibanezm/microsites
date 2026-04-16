import { mockClient } from 'aws-sdk-client-mock';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import { handler } from '../src/index';
import { sessionGuard } from '../src/session-guard';
import { updateSession, JobStatus } from '@samsara-microsite/shared';
import type { SQSEvent } from 'aws-lambda';

const sfnMock = mockClient(SFNClient);

jest.mock('../src/session-guard', () => ({
  sessionGuard: jest.fn(),
}));

jest.mock('@samsara-microsite/shared', () => ({
  updateSession: jest.fn(),
  JobStatus: { Running: 'running', Abandoned: 'abandoned' },
}));

const mockSessionGuard = sessionGuard as jest.MockedFunction<typeof sessionGuard>;
const mockUpdateSession = updateSession as jest.MockedFunction<typeof updateSession>;

function makeSQSEvent(records: Array<{ job_id: string; slack_user_id: string }>): SQSEvent {
  return {
    Records: records.map((r) => ({
      messageId: r.job_id,
      receiptHandle: 'handle',
      body: JSON.stringify({
        job_id: r.job_id,
        slack_user_id: r.slack_user_id,
        slack_channel_id: 'channel1',
        event_type: 'message',
        event_ts: '12345.678',
      }),
      attributes: {} as any,
      messageAttributes: {},
      md5OfBody: '',
      eventSource: 'aws:sqs',
      eventSourceARN: 'arn:aws:sqs:us-east-1:123456789012:test',
      awsRegion: 'us-east-1',
    })),
  };
}

beforeAll(() => {
  process.env.STATE_MACHINE_ARN = 'arn:test:sfn';
});

beforeEach(() => {
  sfnMock.reset();
  jest.clearAllMocks();
});

describe('sfn-trigger handler', () => {
  it('starts SFN execution and updates session for an active session', async () => {
    const session = { pk: 'USER#user1', sk: 'SESSION#job1' } as any;
    mockSessionGuard.mockResolvedValue({ proceed: true, session });
    sfnMock.on(StartExecutionCommand).resolves({ executionArn: 'arn:test', $metadata: {} });
    mockUpdateSession.mockResolvedValue(undefined);

    await handler(makeSQSEvent([{ job_id: 'job1', slack_user_id: 'user1' }]), {} as any, jest.fn());

    const sfnCalls = sfnMock.commandCalls(StartExecutionCommand);
    expect(sfnCalls).toHaveLength(1);
    expect(sfnCalls[0].args[0].input).toMatchObject({
      stateMachineArn: 'arn:test:sfn',
      name: 'job1',
    });
    const parsedInput = JSON.parse(sfnCalls[0].args[0].input.input!);
    expect(parsedInput).toMatchObject({ job_id: 'job1', slack_user_id: 'user1' });

    expect(mockUpdateSession).toHaveBeenCalledWith('user1', 'job1', {
      status: JobStatus.Running,
      sfn_execution_arn: 'arn:test',
    });
  });

  it('skips SFN and updateSession for an abandoned session', async () => {
    mockSessionGuard.mockResolvedValue({ proceed: false, reason: 'abandoned' });

    await handler(makeSQSEvent([{ job_id: 'job2', slack_user_id: 'user2' }]), {} as any, jest.fn());

    expect(sfnMock.commandCalls(StartExecutionCommand)).toHaveLength(0);
    expect(mockUpdateSession).not.toHaveBeenCalled();
  });

  it('skips SFN for a missing session (not_found)', async () => {
    mockSessionGuard.mockResolvedValue({ proceed: false, reason: 'not_found' });

    await handler(makeSQSEvent([{ job_id: 'job3', slack_user_id: 'user3' }]), {} as any, jest.fn());

    expect(sfnMock.commandCalls(StartExecutionCommand)).toHaveLength(0);
  });

  it('processes active record and skips abandoned record in a batch', async () => {
    const session = { pk: 'USER#user1', sk: 'SESSION#job1' } as any;
    mockSessionGuard
      .mockResolvedValueOnce({ proceed: true, session })
      .mockResolvedValueOnce({ proceed: false, reason: 'abandoned' });
    sfnMock.on(StartExecutionCommand).resolves({ executionArn: 'arn:test', $metadata: {} });
    mockUpdateSession.mockResolvedValue(undefined);

    await handler(
      makeSQSEvent([
        { job_id: 'job1', slack_user_id: 'user1' },
        { job_id: 'job2', slack_user_id: 'user2' },
      ]),
      {} as any,
      jest.fn()
    );

    expect(sfnMock.commandCalls(StartExecutionCommand)).toHaveLength(1);
    expect(mockUpdateSession).toHaveBeenCalledTimes(1);
  });

  it('propagates SFN errors so SQS retries the message', async () => {
    const session = { pk: 'USER#user1', sk: 'SESSION#job1' } as any;
    mockSessionGuard.mockResolvedValue({ proceed: true, session });
    sfnMock.on(StartExecutionCommand).rejects(new Error('SFN unavailable'));

    await expect(
      handler(makeSQSEvent([{ job_id: 'job1', slack_user_id: 'user1' }]), {} as any, jest.fn())
    ).rejects.toThrow('SFN unavailable');
  });
});
