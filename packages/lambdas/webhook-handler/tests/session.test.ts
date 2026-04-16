import { resolveSession, createSession, abandonSession, findActiveSession } from '../src/session';

jest.mock('@samsara-microsite/shared', () => ({
  getFromAllowlist: jest.fn(),
  getActiveSession: jest.fn(),
  updateSession: jest.fn(),
  putSession: jest.fn(),
  sendDM: jest.fn(),
  JobStatus: { Active: 'active', Running: 'running', Abandoned: 'abandoned', Completed: 'completed', Failed: 'failed' },
}));

jest.mock('uuid', () => ({ v4: jest.fn().mockReturnValue('test-job-id') }));

import { getActiveSession, updateSession, putSession, sendDM, JobStatus, Session } from '@samsara-microsite/shared';

const mockedGetActiveSession = getActiveSession as jest.MockedFunction<typeof getActiveSession>;
const mockedUpdateSession = updateSession as jest.MockedFunction<typeof updateSession>;
const mockedPutSession = putSession as jest.MockedFunction<typeof putSession>;
const mockedSendDM = sendDM as jest.MockedFunction<typeof sendDM>;

const mockExistingSession: Session = {
  pk: 'USER#user-1',
  sk: 'SESSION#old-job-id',
  job_id: 'old-job-id',
  status: JobStatus.Active,
  step: 'awaiting_account_name',
  slack_user_id: 'user-1',
  slack_channel_id: 'channel-1',
  ttl: 9999999999,
};

describe('resolveSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedPutSession.mockResolvedValue(undefined);
    mockedUpdateSession.mockResolvedValue(undefined);
    mockedSendDM.mockResolvedValue(undefined);
  });

  it('creates a new session when no prior session exists', async () => {
    mockedGetActiveSession.mockResolvedValueOnce(null);

    const session = await resolveSession('user-1', 'channel-1');

    expect(mockedPutSession).toHaveBeenCalledTimes(1);
    expect(session.job_id).toBe('test-job-id');
    expect(session.slack_user_id).toBe('user-1');
    expect(session.slack_channel_id).toBe('channel-1');
    expect(session.status).toBe(JobStatus.Active);
    expect(session.step).toBe('awaiting_account_name');
    expect(session.pk).toBe('USER#user-1');
    expect(session.sk).toBe('SESSION#test-job-id');
    expect(mockedUpdateSession).not.toHaveBeenCalled();
    expect(mockedSendDM).not.toHaveBeenCalled();
  });

  it('abandons an existing active session and creates a new one', async () => {
    mockedGetActiveSession.mockResolvedValueOnce(mockExistingSession);

    const session = await resolveSession('user-1', 'channel-1');

    expect(mockedUpdateSession).toHaveBeenCalledWith('user-1', 'old-job-id', { status: JobStatus.Abandoned });
    expect(mockedSendDM).toHaveBeenCalledWith(
      'channel-1',
      "Starting a new request — your previous one has been cancelled."
    );
    expect(mockedPutSession).toHaveBeenCalledTimes(1);
    expect(session.job_id).toBe('test-job-id');
  });
});

describe('createSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedPutSession.mockResolvedValue(undefined);
  });

  it('sets TTL to approximately now + 86400 seconds', async () => {
    const before = Math.floor(Date.now() / 1000);
    const session = await createSession('user-1', 'channel-1');
    const after = Math.floor(Date.now() / 1000);

    expect(session.ttl).toBeGreaterThanOrEqual(before + 86400);
    expect(session.ttl).toBeLessThanOrEqual(after + 86400 + 5);
  });
});

describe('abandonSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedUpdateSession.mockResolvedValue(undefined);
    mockedSendDM.mockResolvedValue(undefined);
  });

  it('calls updateSession with Abandoned status and sendDM with cancel message', async () => {
    await abandonSession(mockExistingSession, 'channel-1');

    expect(mockedUpdateSession).toHaveBeenCalledWith('user-1', 'old-job-id', { status: JobStatus.Abandoned });
    expect(mockedSendDM).toHaveBeenCalledWith(
      'channel-1',
      "Starting a new request — your previous one has been cancelled."
    );
  });
});
