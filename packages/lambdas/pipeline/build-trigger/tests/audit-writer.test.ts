import { writeAuditRecord } from '../src/audit-writer';

const mockCreateRequest = jest.fn();
const mockGetSecret = jest.fn();

jest.mock('@samsara-microsite/shared', () => ({
  getSecret: (...args: unknown[]) => mockGetSecret(...args),
  createRequest: (...args: unknown[]) => mockCreateRequest(...args),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockGetSecret.mockResolvedValue({ api_key: 'test-key', base_id: 'appTest123' });
  mockCreateRequest.mockResolvedValue('rec-new-001');
});

describe('writeAuditRecord', () => {
  it('writes correct fields for completed status', async () => {
    await writeAuditRecord({
      accountName: 'CHS Transportation',
      requesterSlackId: 'U051',
      status: 'completed',
      stagingUrl: 'https://staging.samsara.com/microsites/chs',
      createdAt: '2026-04-16T00:00:00Z',
      completedAt: '2026-04-16T00:04:32Z',
    });

    expect(mockCreateRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        account_name: 'CHS Transportation',
        requester_slack_id: 'U051',
        staging_url: 'https://staging.samsara.com/microsites/chs',
        status: 'complete',
        created_at: '2026-04-16T00:00:00Z',
        completed_at: '2026-04-16T00:04:32Z',
      })
    );
  });

  it('throws when createRequest throws', async () => {
    mockCreateRequest.mockRejectedValue(new Error('Airtable rate limit'));

    await expect(
      writeAuditRecord({
        accountName: 'CHS Transportation',
        requesterSlackId: 'U051',
        status: 'completed',
        createdAt: '2026-04-16T00:00:00Z',
      })
    ).rejects.toThrow('Airtable rate limit');
  });

  it('maps status failed to "failed"', async () => {
    await writeAuditRecord({
      accountName: 'CHS Transportation',
      requesterSlackId: 'U051',
      status: 'failed',
      createdAt: '2026-04-16T00:00:00Z',
    });

    expect(mockCreateRequest).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' })
    );
  });

  it('passes stagingUrl as undefined when not provided', async () => {
    await writeAuditRecord({
      accountName: 'CHS Transportation',
      requesterSlackId: 'U051',
      status: 'failed',
      createdAt: '2026-04-16T00:00:00Z',
    });

    const callArg = mockCreateRequest.mock.calls[0][0] as Record<string, unknown>;
    expect(callArg.staging_url).toBeUndefined();
  });
});
