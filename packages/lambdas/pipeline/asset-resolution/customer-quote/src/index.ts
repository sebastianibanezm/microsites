import { selectCustomerQuote } from './quote-selector';
import { AssetResolutionEvent } from '@samsara-microsite/shared';

export const handler = async (event: AssetResolutionEvent) => {
  return selectCustomerQuote(event);
};
