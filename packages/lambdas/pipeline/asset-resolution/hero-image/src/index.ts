import { selectHeroImage } from './hero-selector';
import { AssetResolutionEvent } from '@samsara-microsite/shared';

export const handler = async (event: AssetResolutionEvent) => {
  return selectHeroImage(event);
};
