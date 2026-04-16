import { getSession } from '@samsara-microsite/shared';
import { JobStatus, Session } from '@samsara-microsite/shared';

export type GuardResult =
  | { proceed: true; session: Session }
  | { proceed: false; reason: 'abandoned' | 'not_found' };

export async function sessionGuard(
  userId: string,
  jobId: string
): Promise<GuardResult> {
  const session = await getSession(userId, jobId);
  if (!session) return { proceed: false, reason: 'not_found' };
  if (session.status === JobStatus.Abandoned) return { proceed: false, reason: 'abandoned' };
  return { proceed: true, session };
}
