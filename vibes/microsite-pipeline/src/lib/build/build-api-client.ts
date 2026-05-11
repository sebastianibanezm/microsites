import * as https from 'https';
import { BuildPayload } from './payload-assembler';
import type { StepLogger } from '../../server/pipeline/log-store';

// Exported mutable so tests can set to 0 to skip real delays
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export let POLL_INTERVAL_MS: number = 15_000;
const MAX_POLLS = 40;

function httpsRequest(
  options: https.RequestOptions & { hostname: string; path: string; method: string },
  body?: string | Buffer
): Promise<{ status: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf-8');
        let data: unknown;
        try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
        resolve({ status: res.statusCode ?? 0, data });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type BuildStatus = 'pending' | 'building' | 'complete' | 'failed';

export interface PollResponse {
  status: BuildStatus;
  staging_url?: string;
  error?: string;
}

export async function submitBuild(payload: BuildPayload, token: string): Promise<string> {
  const body = JSON.stringify(payload);
  const res = await httpsRequest({
    hostname: 'growth-api.samsara-staging.com',
    path: '/ai/contentful/builds',
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    },
  }, body);

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Build API POST failed: ${res.status}`);
  }

  return (res.data as { job_id: string }).job_id;
}

export async function pollBuild(jobId: string, token: string): Promise<PollResponse> {
  const res = await httpsRequest({
    hostname: 'growth-api.samsara-staging.com',
    path: `/ai/contentful/builds/${jobId}`,
    method: 'GET',
    headers: { 'Authorization': `Bearer ${token}` },
  });

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Build API poll failed: ${res.status}`);
  }

  return res.data as PollResponse;
}

export async function runBuildWithPolling(opts: {
  payload: BuildPayload;
  slackUserId: string;
  jobId: string;
  token: string;
  updateSession: (fields: Record<string, unknown>) => Promise<void>;
  existingBuildJobId?: string;
  log?: StepLogger;
}): Promise<{ staging_url: string; build_job_id: string }> {
  const { payload, token, updateSession, existingBuildJobId, log } = opts;

  let buildJobId: string;
  if (existingBuildJobId) {
    buildJobId = existingBuildJobId;
  } else {
    log?.('info', 'Submitting build payload to Growth API');
    buildJobId = await submitBuild(payload, token);
    log?.('info', `Build job created — id: ${buildJobId}`);
    await updateSession({ build_job_id: buildJobId });
  }

  for (let attempt = 1; attempt <= MAX_POLLS; attempt++) {
    await sleep(POLL_INTERVAL_MS);
    log?.('info', `Polling build status (attempt ${attempt})`);
    const result = await pollBuild(buildJobId, token);

    if (result.status === 'complete') {
      if (!result.staging_url) throw new Error(`Build ${buildJobId} complete but no staging_url`);
      log?.('info', `Build complete — staging URL: ${result.staging_url}`);
      return { staging_url: result.staging_url, build_job_id: buildJobId };
    }

    if (result.status === 'failed') {
      log?.('error', `Build failed: ${result.error ?? 'unknown error'}`);
      throw new Error(`Build ${buildJobId} failed: ${result.error ?? 'unknown error'}`);
    }
  }

  throw new Error(`Build ${buildJobId} timed out after ${MAX_POLLS} polls`);
}
