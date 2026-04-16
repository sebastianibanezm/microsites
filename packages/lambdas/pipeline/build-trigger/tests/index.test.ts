import { handler } from '../src/index';

const mockGetSession = jest.fn();
const mockUpdateSession = jest.fn();
const mockGetSecret = jest.fn();
const mockSendDM = jest.fn();
const mockRunBuildWithPolling = jest.fn();
const mockWriteAuditRecord = jest.fn();

jest.mock('@samsara-microsite/shared', () => ({
  getSession: (...args: unknown[]) => mockGetSession(...args),
  updateSession: (...args: unknown[]) => mockUpdateSession(...args),
  getSecret: (...args: unknown[]) => mockGetSecret(...args),
  sendDM: (...args: unknown[]) => mockSendDM(...args),
}));

jest.mock('../src/build-api-client', () => ({
  runBuildWithPolling: (...args: unknown[]) => mockRunBuildWithPolling(...args),
}));

jest.mock('../src/audit-writer', () => ({
  writeAuditRecord: (...args: unknown[]) => mockWriteAuditRecord(...args),
}));

jest.mock('../src/payload-assembler', () => ({
  assemblePayload: jest.fn().mockReturnValue({ workflow_type: 'abm', data: new Array(9).fill({}) }),
}));

const mockSession = {
  job_id: 'job-abc-123',
  status: 'active',
  slack_user_id: 'U051G3MHCQ3',
  slack_channel_id: 'D051G3MHCQ3',
  account_name: 'CHS Transportation and Logistics',
  hero_image_contentful_id: 'hero-cid-001',
  logo_asset_id: 'logo-cid-001',
  customer_quote_contentful_id: 'quote-cid-001',
  company_report: { language: 'en-US' },
  generated_sections: new Array(9).fill({ modular_row_id: 'row-x', content: {} }),
  section_images: { features: ['a', 'b', 'c', 'd'], change_mgmt: ['e', 'f', 'g', 'h'], ops_efficiency: ['i', 'j', 'k', 'l'] },
};

const mockEvent = { job_id: 'job-abc-123', slack_user_id: 'U051G3MHCQ3', slack_channel_id: 'D051G3MHCQ3' };

beforeEach(() => {
  jest.clearAllMocks();
  mockGetSession.mockResolvedValue(mockSession);
  mockGetSecret.mockResolvedValue({ token: 'test-token' });
  mockUpdateSession.mockResolvedValue(undefined);
  mockSendDM.mockResolvedValue(undefined);
  mockWriteAuditRecord.mockResolvedValue(undefined);
});

describe('handler', () => {
  it('success path: sends DM with staging URL and updates session to completed', async () => {
    mockRunBuildWithPolling.mockResolvedValue({
      staging_url: 'https://staging.samsara.com/microsites/chs',
      build_job_id: 'build-001',
    });

    await handler(mockEvent);

    expect(mockSendDM).toHaveBeenCalledWith(
      'D051G3MHCQ3',
      expect.stringContaining('🎉 Your microsite is ready!')
    );
    expect(mockSendDM).toHaveBeenCalledWith(
      'D051G3MHCQ3',
      expect.stringContaining('https://staging.samsara.com/microsites/chs')
    );
    expect(mockSendDM).toHaveBeenCalledWith(
      'D051G3MHCQ3',
      expect.stringContaining('9 sections')
    );

    expect(mockWriteAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        accountName: 'CHS Transportation and Logistics',
        status: 'completed',
        stagingUrl: 'https://staging.samsara.com/microsites/chs',
      })
    );

    const updateCalls = mockUpdateSession.mock.calls;
    const lastCall = updateCalls[updateCalls.length - 1];
    expect(lastCall).toEqual(['U051G3MHCQ3', 'job-abc-123', { status: 'completed' }]);
  });

  it('build failed path: sends failure DM and updates session to failed', async () => {
    mockRunBuildWithPolling.mockRejectedValue(new Error('Contentful API timeout'));

    await handler(mockEvent);

    expect(mockSendDM).toHaveBeenCalledWith(
      'D051G3MHCQ3',
      expect.stringContaining('❌ Build failed')
    );
    expect(mockSendDM).toHaveBeenCalledWith(
      'D051G3MHCQ3',
      expect.stringContaining('Contentful API timeout')
    );
    expect(mockSendDM).toHaveBeenCalledWith(
      'D051G3MHCQ3',
      expect.stringContaining('retry by starting a new request')
    );

    expect(mockWriteAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' })
    );

    const updateCalls = mockUpdateSession.mock.calls;
    const lastCall = updateCalls[updateCalls.length - 1];
    expect(lastCall).toEqual(['U051G3MHCQ3', 'job-abc-123', { status: 'failed' }]);
  });

  it('timeout path: sends timeout DM and writes audit with timeout status', async () => {
    mockRunBuildWithPolling.mockRejectedValue(new Error('Build slow-job timed out after 40 polls'));

    await handler(mockEvent);

    expect(mockSendDM).toHaveBeenCalledWith(
      'D051G3MHCQ3',
      expect.stringContaining('⏱️ Build is taking longer than expected')
    );

    expect(mockWriteAuditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'timeout' })
    );
  });

  it('session not found: throws with descriptive error', async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(handler(mockEvent)).rejects.toThrow('Session not found');
  });
});
