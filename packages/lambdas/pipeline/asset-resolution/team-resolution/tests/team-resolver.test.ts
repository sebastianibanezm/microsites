import { resolveTeam } from '../src/team-resolver';

const mockGetSession = jest.fn();
const mockUpdateSession = jest.fn();
const mockSendDM = jest.fn();
const mockSendProgressUpdate = jest.fn();
const mockGetSecret = jest.fn();

jest.mock('@samsara-microsite/shared', () => ({
  getSession: (...args: unknown[]) => mockGetSession(...args),
  updateSession: (...args: unknown[]) => mockUpdateSession(...args),
  sendDM: (...args: unknown[]) => mockSendDM(...args),
  sendProgressUpdate: (...args: unknown[]) => mockSendProgressUpdate(...args),
  getSecret: (...args: unknown[]) => mockGetSecret(...args),
}));

const mockUsersInfo = jest.fn();

jest.mock('@slack/web-api', () => ({
  WebClient: jest.fn().mockImplementation(() => ({
    users: { info: mockUsersInfo },
  })),
}));

const baseEvent = {
  job_id: 'job-123',
  slack_user_id: 'U123',
  slack_channel_id: 'C123',
  taskToken: 'test-token',
};

const baseReport = {
  account_name: 'Acme',
  industry: 'Logistics',
  segment: 'Mid-Market',
  region: 'NA',
  country: 'US',
  language: 'en-US' as const,
  company_summary: 'summary',
  key_initiatives: [],
  samsara_relevance: 'relevant',
  samsaragpt_available: true,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockGetSecret.mockResolvedValue({ bot_token: 'xoxb-test' });
});

describe('resolveTeam', () => {
  test('both account_team and exec_sponsor present — resolves and marks initiator', async () => {
    const accountTeam = [{ name: 'Jane', title: 'VP', email: 'jane@test.com' }];
    const execSponsor = { name: 'Bob', title: 'CEO' };

    mockGetSession.mockResolvedValue({
      company_report: { ...baseReport, account_team: accountTeam, exec_sponsor: execSponsor },
    });
    mockUsersInfo.mockResolvedValue({ user: { profile: { email: 'jane@test.com' } } });
    mockUpdateSession.mockResolvedValue(undefined);
    mockSendProgressUpdate.mockResolvedValue(undefined);

    const result = await resolveTeam(baseEvent);

    expect(result).toEqual({ status: 'resolved' });
    expect(mockUpdateSession).toHaveBeenCalledWith(
      'U123',
      'job-123',
      expect.objectContaining({
        team: expect.arrayContaining([expect.objectContaining({ is_initiator: true })]),
        exec_sponsor: execSponsor,
        step: 'asset_resolution',
      })
    );
    expect(mockSendProgressUpdate).toHaveBeenCalledWith(
      'C123',
      '✅',
      'Team and exec sponsor identified'
    );
  });

  test('exec_sponsor missing, account_team present — stores token and asks for sponsor', async () => {
    const accountTeam = [{ name: 'Jane', title: 'VP', email: 'jane@test.com' }];

    mockGetSession.mockResolvedValue({
      company_report: { ...baseReport, account_team: accountTeam, exec_sponsor: null },
    });
    mockUsersInfo.mockResolvedValue({ user: { profile: { email: 'jane@test.com' } } });
    mockUpdateSession.mockResolvedValue(undefined);
    mockSendDM.mockResolvedValue(undefined);

    const result = await resolveTeam(baseEvent);

    expect(result).toEqual({ status: 'waiting_for_token' });
    expect(mockUpdateSession).toHaveBeenCalledWith(
      'U123',
      'job-123',
      expect.objectContaining({
        task_token: 'test-token',
        step: 'awaiting_exec_sponsor',
        team: expect.any(Array),
      })
    );
    expect(mockSendDM).toHaveBeenCalledWith(
      'C123',
      expect.stringContaining("couldn't find your exec sponsor")
    );
  });

  test('both missing — asks for account team message', async () => {
    mockGetSession.mockResolvedValue({
      company_report: { ...baseReport, account_team: [], exec_sponsor: null },
    });
    mockUsersInfo.mockResolvedValue({ user: { profile: { email: 'nobody@test.com' } } });
    mockUpdateSession.mockResolvedValue(undefined);
    mockSendDM.mockResolvedValue(undefined);

    const result = await resolveTeam(baseEvent);

    expect(result).toEqual({ status: 'waiting_for_token' });
    expect(mockSendDM).toHaveBeenCalledWith(
      'C123',
      expect.stringContaining("couldn't find your account team")
    );
  });

  test('Slack email match is case-insensitive', async () => {
    const accountTeam = [{ name: 'Jane', title: 'VP', email: 'user@test.com' }];
    const execSponsor = { name: 'Bob', title: 'CEO' };

    mockGetSession.mockResolvedValue({
      company_report: { ...baseReport, account_team: accountTeam, exec_sponsor: execSponsor },
    });
    mockUsersInfo.mockResolvedValue({ user: { profile: { email: 'USER@TEST.COM' } } });
    mockUpdateSession.mockResolvedValue(undefined);
    mockSendProgressUpdate.mockResolvedValue(undefined);

    await resolveTeam(baseEvent);

    expect(mockUpdateSession).toHaveBeenCalledWith(
      'U123',
      'job-123',
      expect.objectContaining({
        team: expect.arrayContaining([expect.objectContaining({ is_initiator: true })]),
      })
    );
  });
});
