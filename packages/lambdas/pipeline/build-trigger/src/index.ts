import { getSession, updateSession, getSecret, sendDM, createLogger } from '@samsara-microsite/shared';
import type { Session } from '@samsara-microsite/shared';
import { assemblePayload } from './payload-assembler';
import { runBuildWithPolling } from './build-api-client';
import { writeAuditRecord } from './audit-writer';

interface BuildTriggerEvent {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
}

export const handler = async (event: BuildTriggerEvent): Promise<void> => {
  const { job_id, slack_user_id, slack_channel_id } = event;
  const log = createLogger({ job_id, slack_user_id, phase: 'build_trigger' });
  log.info('starting', { job_id });
  const startTime = Date.now();

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const secretData = await getSecret('microsite/samsara-build-api');
  const token = (secretData as { token: string }).token;

  const payload = assemblePayload(session as unknown as Record<string, unknown>);

  try {
    const result = await runBuildWithPolling({
      payload,
      slackUserId: slack_user_id,
      jobId: job_id,
      token,
      updateSession: (fields) => updateSession(slack_user_id, job_id, fields),
      existingBuildJobId: session.build_job_id,
    });

    const elapsedSec = Math.floor((Date.now() - startTime) / 1000);
    const minutes = Math.floor(elapsedSec / 60);
    const seconds = elapsedSec % 60;

    log.info('build complete', { staging_url: result.staging_url });
    await sendDM(
      slack_channel_id,
      `🎉 Your microsite is ready!\n👉 ${result.staging_url}\n\nBuilt in ${minutes}m ${seconds}s · 9 sections · 0 manual steps required`
    );

    await writeAuditRecord({
      accountName: session.account_name as string,
      requesterSlackId: slack_user_id,
      status: 'completed',
      stagingUrl: result.staging_url,
      createdAt: new Date(startTime).toISOString(),
      completedAt: new Date().toISOString(),
    });

    await updateSession(slack_user_id, job_id, { status: 'completed' as Session['status'] });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    const isTimeout = errorMessage.includes('timed out after');
    const buildStatus = isTimeout ? 'timeout' : 'failed';

    log.error('build error', { error: errorMessage, isTimeout });
    if (isTimeout) {
      await sendDM(slack_channel_id, `⏱️ Build is taking longer than expected. Check back later or start a new request if this persists.`);
    } else {
      await sendDM(slack_channel_id, `❌ Build failed: ${errorMessage}. You can retry by starting a new request.`);
    }

    await writeAuditRecord({
      accountName: session.account_name as string,
      requesterSlackId: slack_user_id,
      status: buildStatus,
      createdAt: new Date(startTime).toISOString(),
      completedAt: new Date().toISOString(),
    });

    await updateSession(slack_user_id, job_id, { status: 'failed' as Session['status'] });
  }
};
