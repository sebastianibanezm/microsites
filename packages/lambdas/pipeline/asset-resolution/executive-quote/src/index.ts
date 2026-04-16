import { selectExecutiveQuote } from './exec-quote-selector';
import { AssetResolutionEvent } from '@samsara-microsite/shared';

export const handler = async (event: AssetResolutionEvent) => {
  return selectExecutiveQuote(event);
};
