import { selectImages } from './image-selector';
import { AssetResolutionEvent, createLogger } from '@samsara-microsite/shared';

export const handler = async (event: AssetResolutionEvent) => {
  const log = createLogger({ job_id: event.job_id, slack_user_id: event.slack_user_id, phase: 'image_selection' });
  log.info('starting');
  const result = await selectImages(event);
  log.info('complete');
  return result;
};
