import { checkAllowlist } from '../src/allowlist';

jest.mock('@samsara-microsite/shared', () => ({
  getFromAllowlist: jest.fn(),
  getActiveSession: jest.fn(),
  updateSession: jest.fn(),
  putSession: jest.fn(),
  sendDM: jest.fn(),
  JobStatus: { Active: 'active', Running: 'running', Abandoned: 'abandoned', Completed: 'completed', Failed: 'failed' },
}));

import { getFromAllowlist } from '@samsara-microsite/shared';

const mockedGetFromAllowlist = getFromAllowlist as jest.MockedFunction<typeof getFromAllowlist>;

describe('checkAllowlist', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('resolves without error for an allowed user', async () => {
    mockedGetFromAllowlist.mockResolvedValueOnce(true);
    await expect(checkAllowlist('user-allowed')).resolves.toBeUndefined();
    expect(mockedGetFromAllowlist).toHaveBeenCalledWith('user-allowed');
  });

  it('throws with userId in message for an unauthorized user', async () => {
    mockedGetFromAllowlist.mockResolvedValueOnce(false);
    await expect(checkAllowlist('user-blocked')).rejects.toThrow('user-blocked');
  });
});
