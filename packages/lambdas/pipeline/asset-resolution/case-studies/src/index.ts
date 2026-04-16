import { selectCaseStudies } from './case-study-selector';
import { AssetResolutionEvent } from '@samsara-microsite/shared';

export const handler = async (event: AssetResolutionEvent) => {
  return selectCaseStudies(event);
};
