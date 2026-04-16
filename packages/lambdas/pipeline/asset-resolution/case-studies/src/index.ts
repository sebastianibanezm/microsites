import { selectCaseStudies } from './case-study-selector';
import { AssetResolutionEvent, createLogger } from '@samsara-microsite/shared';

export const handler = async (event: AssetResolutionEvent) => {
  const log = createLogger({ job_id: event.job_id, slack_user_id: event.slack_user_id, phase: 'case_studies' });
  log.info('starting');
  const result = await selectCaseStudies(event);
  log.info('complete');
  return result;
};
