import { selectExecutiveQuote } from './exec-quote-selector';
import { AssetResolutionEvent, createLogger } from '@samsara-microsite/shared';

export const handler = async (event: AssetResolutionEvent) => {
  const log = createLogger({ job_id: event.job_id, slack_user_id: event.slack_user_id, phase: 'executive_quote' });
  log.info('starting');
  const result = await selectExecutiveQuote(event);
  log.info('complete');
  return result;
};
