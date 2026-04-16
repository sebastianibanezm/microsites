import { selectImages } from './image-selector';
import { AssetResolutionEvent } from '@samsara-microsite/shared';

export const handler = async (event: AssetResolutionEvent) => {
  return selectImages(event);
};
