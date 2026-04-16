import { resolveTeam } from './team-resolver';
import { AssetResolutionEvent, createLogger } from '@samsara-microsite/shared';

export const handler = async (event: AssetResolutionEvent & { taskToken: string }) => {
  const log = createLogger({ job_id: event.job_id, slack_user_id: event.slack_user_id, phase: 'team_resolution' });
  log.info('starting');
  const result = await resolveTeam(event);
  log.info('complete');
  return result;
};
