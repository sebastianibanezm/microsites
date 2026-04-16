import nock from 'nock';
import * as client from '../src/build-api-client';
import { submitBuild, pollBuild, runBuildWithPolling } from '../src/build-api-client';
import { BuildPayload } from '../src/payload-assembler';

const BASE = 'https://growth-api.samsara-staging.com';
const TOKEN = 'test-token';
const FAKE_PAYLOAD = { workflow_type: 'abm' } as unknown as BuildPayload;
const mockUpdateSession = jest.fn().mockResolvedValue(undefined);

beforeEach(() => {
  nock.cleanAll();
  jest.clearAllMocks();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (client as any).POLL_INTERVAL_MS = 0; // skip real delays
});

afterAll(() => nock.restore());

describe('submitBuild', () => {
  it('returns job_id on 200', async () => {
    nock(BASE)
      .post('/ai/contentful/builds')
      .reply(200, { job_id: 'job-001' });

    const result = await submitBuild(FAKE_PAYLOAD, TOKEN);
    expect(result).toBe('job-001');
  });

  it('throws on 401', async () => {
    nock(BASE)
      .post('/ai/contentful/builds')
      .reply(401, { error: 'Unauthorized' });

    await expect(submitBuild(FAKE_PAYLOAD, TOKEN)).rejects.toThrow('Build API POST failed: 401');
  });

  it('throws on 500', async () => {
    nock(BASE)
      .post('/ai/contentful/builds')
      .reply(500, { error: 'Internal Server Error' });

    await expect(submitBuild(FAKE_PAYLOAD, TOKEN)).rejects.toThrow('Build API POST failed: 500');
  });
});

describe('runBuildWithPolling', () => {
  it('idempotency: skips POST when existingBuildJobId present', async () => {
    nock(BASE)
      .get('/ai/contentful/builds/existing-job-123')
      .reply(200, { status: 'complete', staging_url: 'https://staging.samsara.com/microsites/chs' });

    const result = await runBuildWithPolling({
      payload: FAKE_PAYLOAD,
      slackUserId: 'U051',
      jobId: 'job-abc',
      token: TOKEN,
      updateSession: mockUpdateSession,
      existingBuildJobId: 'existing-job-123',
    });

    expect(result.staging_url).toBe('https://staging.samsara.com/microsites/chs');
    expect(mockUpdateSession).not.toHaveBeenCalled();
  });

  it('POST → write job_id → poll pending → poll building → poll complete', async () => {
    nock(BASE)
      .post('/ai/contentful/builds')
      .reply(200, { job_id: 'new-job-456' });

    nock(BASE)
      .get('/ai/contentful/builds/new-job-456')
      .reply(200, { status: 'pending' });

    nock(BASE)
      .get('/ai/contentful/builds/new-job-456')
      .reply(200, { status: 'building' });

    nock(BASE)
      .get('/ai/contentful/builds/new-job-456')
      .reply(200, { status: 'complete', staging_url: 'https://staging.samsara.com/microsites/acme' });

    const result = await runBuildWithPolling({
      payload: FAKE_PAYLOAD,
      slackUserId: 'U051',
      jobId: 'job-abc',
      token: TOKEN,
      updateSession: mockUpdateSession,
    });

    expect(result.staging_url).toBe('https://staging.samsara.com/microsites/acme');
    expect(mockUpdateSession).toHaveBeenCalledTimes(1);
    expect(mockUpdateSession).toHaveBeenCalledWith({ build_job_id: 'new-job-456' });
  });

  it('throws when build status is failed', async () => {
    nock(BASE)
      .post('/ai/contentful/builds')
      .reply(200, { job_id: 'fail-job' });

    nock(BASE)
      .get('/ai/contentful/builds/fail-job')
      .reply(200, { status: 'failed', error: 'Contentful timeout' });

    await expect(
      runBuildWithPolling({
        payload: FAKE_PAYLOAD,
        slackUserId: 'U051',
        jobId: 'job-abc',
        token: TOKEN,
        updateSession: mockUpdateSession,
      })
    ).rejects.toThrow('Contentful timeout');
  });

  it('throws timeout error after MAX_POLLS', async () => {
    nock(BASE)
      .post('/ai/contentful/builds')
      .reply(200, { job_id: 'slow-job' });

    nock(BASE)
      .get('/ai/contentful/builds/slow-job')
      .times(40)
      .reply(200, { status: 'building' });

    await expect(
      runBuildWithPolling({
        payload: FAKE_PAYLOAD,
        slackUserId: 'U051',
        jobId: 'job-abc',
        token: TOKEN,
        updateSession: mockUpdateSession,
      })
    ).rejects.toThrow('timed out after 40 polls');
  });

  it('sends Authorization header on POST and GET', async () => {
    nock(BASE)
      .post('/ai/contentful/builds')
      .matchHeader('authorization', 'Bearer test-token')
      .reply(200, { job_id: 'auth-job' });

    nock(BASE)
      .get('/ai/contentful/builds/auth-job')
      .matchHeader('authorization', 'Bearer test-token')
      .reply(200, { status: 'complete', staging_url: 'https://staging.samsara.com/microsites/auth' });

    await runBuildWithPolling({
      payload: FAKE_PAYLOAD,
      slackUserId: 'U051',
      jobId: 'job-abc',
      token: TOKEN,
      updateSession: mockUpdateSession,
    });

    expect(nock.pendingMocks()).toHaveLength(0);
  });
});
