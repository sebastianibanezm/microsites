import { mockClient } from 'aws-sdk-client-mock';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { enqueueJob } from '../src/enqueue';
import { Session, JobStatus } from '@samsara-microsite/shared';

jest.mock('@samsara-microsite/shared', () => ({
  getFromAllowlist: jest.fn(),
  getActiveSession: jest.fn(),
  updateSession: jest.fn(),
  putSession: jest.fn(),
  sendDM: jest.fn(),
  JobStatus: { Active: 'active', Running: 'running', Abandoned: 'abandoned', Completed: 'completed', Failed: 'failed' },
}));

const sqsMock = mockClient(SQSClient);

beforeEach(() => {
  sqsMock.reset();
  process.env.SQS_QUEUE_URL = 'https://sqs.us-east-1.amazonaws.com/123456789/test-queue.fifo';
});

const mockSession: Session = {
  pk: 'USER#user-1',
  sk: 'SESSION#job-abc',
  job_id: 'job-abc',
  status: JobStatus.Active,
  step: 'awaiting_account_name',
  slack_user_id: 'user-1',
  slack_channel_id: 'channel-1',
  ttl: 9999999999,
};

describe('enqueueJob', () => {
  it('sends MessageGroupId equal to session.job_id', async () => {
    sqsMock.on(SendMessageCommand).resolves({});

    await enqueueJob(mockSession, 'message', '1234567890.123456');

    const calls = sqsMock.commandCalls(SendMessageCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0].input.MessageGroupId).toBe('job-abc');
  });

  it('sends MessageDeduplicationId equal to session.job_id', async () => {
    sqsMock.on(SendMessageCommand).resolves({});

    await enqueueJob(mockSession, 'message', '1234567890.123456');

    const calls = sqsMock.commandCalls(SendMessageCommand);
    expect(calls[0].args[0].input.MessageDeduplicationId).toBe('job-abc');
  });

  it('sends MessageBody as valid JSON with correct fields', async () => {
    sqsMock.on(SendMessageCommand).resolves({});

    await enqueueJob(mockSession, 'file_shared', '9876543210.654321');

    const calls = sqsMock.commandCalls(SendMessageCommand);
    const body = JSON.parse(calls[0].args[0].input.MessageBody!);

    expect(body.job_id).toBe('job-abc');
    expect(body.slack_user_id).toBe('user-1');
    expect(body.slack_channel_id).toBe('channel-1');
    expect(body.event_type).toBe('file_shared');
    expect(body.event_ts).toBe('9876543210.654321');
  });

  it('propagates SQS errors without swallowing them', async () => {
    sqsMock.on(SendMessageCommand).rejects(new Error('SQS service error'));

    await expect(enqueueJob(mockSession, 'message', '1234567890.123456')).rejects.toThrow('SQS service error');
  });
});
