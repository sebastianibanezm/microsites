import { resolveTeam } from './team-resolver';
import { AssetResolutionEvent } from '@samsara-microsite/shared';

export const handler = async (event: AssetResolutionEvent & { taskToken: string }) => {
  return resolveTeam(event);
};
