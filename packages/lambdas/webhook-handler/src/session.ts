import { getActiveSession, updateSession, putSession, sendDM, Session, JobStatus } from '@samsara-microsite/shared';
import { v4 as uuidv4 } from 'uuid';

export async function findActiveSession(userId: string): Promise<Session | null> {
  return getActiveSession(userId);
}

export async function abandonSession(session: Session, channelId: string): Promise<void> {
  await updateSession(session.slack_user_id, session.job_id, { status: JobStatus.Abandoned });
  await sendDM(channelId, "Starting a new request — your previous one has been cancelled.");
}

export async function createSession(userId: string, channelId: string): Promise<Session> {
  const job_id = uuidv4();
  const session: Session = {
    pk: `USER#${userId}`,
    sk: `SESSION#${job_id}`,
    job_id,
    status: JobStatus.Active,
    step: 'awaiting_account_name',
    slack_user_id: userId,
    slack_channel_id: channelId,
    ttl: Math.floor(Date.now() / 1000) + 86400,
  };
  await putSession(session);
  return session;
}

export async function resolveSession(userId: string, channelId: string): Promise<Session> {
  const existingSession = await findActiveSession(userId);
  if (existingSession) {
    await abandonSession(existingSession, channelId);
  }
  return createSession(userId, channelId);
}
