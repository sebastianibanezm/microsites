import { mockClient } from 'aws-sdk-client-mock';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  getSession,
  getActiveSession,
  putSession,
  updateSession,
  getFromAllowlist,
} from '../dynamodb-client';
import { JobStatus, Session } from '../types';

const ddbMock = mockClient(DynamoDBDocumentClient);

beforeEach(() => {
  ddbMock.reset();
  process.env.SESSIONS_TABLE = 'sessions-table';
  process.env.ALLOWLIST_TABLE = 'allowlist-table';
});

const baseSession: Session = {
  pk: 'USER#u1',
  sk: 'SESSION#j1',
  job_id: 'j1',
  status: JobStatus.Active,
  step: 'awaiting_account_name',
  slack_user_id: 'u1',
  slack_channel_id: 'c1',
  ttl: 9999999,
};

describe('getSession', () => {
  it('returns session when item found', async () => {
    ddbMock.on(GetCommand).resolves({ Item: baseSession });
    const result = await getSession('u1', 'j1');
    expect(result).toEqual(baseSession);
  });

  it('returns null when item not found', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });
    const result = await getSession('u1', 'j1');
    expect(result).toBeNull();
  });
});

describe('getActiveSession', () => {
  it('returns session when active session exists', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [baseSession] });
    const result = await getActiveSession('u1');
    expect(result).toEqual(baseSession);
  });

  it('returns null when no active sessions', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });
    const result = await getActiveSession('u1');
    expect(result).toBeNull();
  });
});

describe('putSession', () => {
  it('calls PutCommand with correct Item', async () => {
    ddbMock.on(PutCommand).resolves({});
    await putSession(baseSession);

    const calls = ddbMock.commandCalls(PutCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0].input).toMatchObject({
      TableName: 'sessions-table',
      Item: baseSession,
    });
  });
});

describe('updateSession', () => {
  it('builds correct UpdateExpression and skips pk/sk', async () => {
    ddbMock.on(UpdateCommand).resolves({});
    await updateSession('u1', 'j1', {
      pk: 'USER#u1',      // should be skipped
      sk: 'SESSION#j1',  // should be skipped
      step: 'pdf_uploaded',
      status: JobStatus.Running,
    });

    const calls = ddbMock.commandCalls(UpdateCommand);
    expect(calls).toHaveLength(1);

    const input = calls[0].args[0].input;
    expect(input.Key).toEqual({ pk: 'USER#u1', sk: 'SESSION#j1' });
    expect(input.UpdateExpression).toMatch(/^SET /);
    // pk and sk should not appear in expression attribute names
    expect(Object.values(input.ExpressionAttributeNames!)).not.toContain('pk');
    expect(Object.values(input.ExpressionAttributeNames!)).not.toContain('sk');
    // step and status should be present
    expect(Object.values(input.ExpressionAttributeNames!)).toContain('step');
    expect(Object.values(input.ExpressionAttributeNames!)).toContain('status');
    expect(Object.values(input.ExpressionAttributeValues!)).toContain('pdf_uploaded');
    expect(Object.values(input.ExpressionAttributeValues!)).toContain(JobStatus.Running);
  });

  it('returns early without calling UpdateCommand when fields is empty after removing pk/sk', async () => {
    ddbMock.on(UpdateCommand).resolves({});
    await updateSession('u1', 'j1', { pk: 'USER#u1', sk: 'SESSION#j1' });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });
});

describe('getFromAllowlist', () => {
  it('returns true when user is on allowlist', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { pk: 'ALLOWLIST#users', sk: 'USER#u1' } });
    const result = await getFromAllowlist('u1');
    expect(result).toBe(true);
  });

  it('returns false when user is not on allowlist', async () => {
    ddbMock.on(GetCommand).resolves({ Item: undefined });
    const result = await getFromAllowlist('u1');
    expect(result).toBe(false);
  });
});
