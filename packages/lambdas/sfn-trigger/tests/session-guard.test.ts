import { sessionGuard } from '../src/session-guard';
import { getSession, JobStatus, Session } from '@samsara-microsite/shared';

jest.mock('@samsara-microsite/shared', () => ({
  getSession: jest.fn(),
  JobStatus: {
    Active: 'active',
    Running: 'running',
    Abandoned: 'abandoned',
    Completed: 'completed',
    Failed: 'failed',
  },
}));

const mockGetSession = getSession as jest.MockedFunction<typeof getSession>;

const baseSession: Session = {
  pk: 'USER#user1',
  sk: 'SESSION#job1',
  job_id: 'job1',
  status: JobStatus.Active,
  step: 'awaiting_account_name',
  slack_user_id: 'user1',
  slack_channel_id: 'channel1',
  ttl: 9999999999,
};

describe('sessionGuard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns proceed:true with session for an active session', async () => {
    mockGetSession.mockResolvedValue(baseSession);

    const result = await sessionGuard('user1', 'job1');

    expect(result).toEqual({ proceed: true, session: baseSession });
  });

  it('returns proceed:false with reason "abandoned" for an abandoned session', async () => {
    const abandonedSession: Session = { ...baseSession, status: JobStatus.Abandoned };
    mockGetSession.mockResolvedValue(abandonedSession);

    const result = await sessionGuard('user1', 'job1');

    expect(result).toEqual({ proceed: false, reason: 'abandoned' });
  });

  it('returns proceed:false with reason "not_found" when getSession returns null', async () => {
    mockGetSession.mockResolvedValue(null);

    const result = await sessionGuard('user1', 'job1');

    expect(result).toEqual({ proceed: false, reason: 'not_found' });
  });
});
