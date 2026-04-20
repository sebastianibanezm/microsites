import type { JobContext } from '../runner';
import { getHeroImage } from '@samsara-microsite/shared';

export async function runHeroImage(ctx: JobContext): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  let hero = await getHeroImage(report.industry, report.language ?? 'en-US');
  if (!hero && report.language !== 'en-US') {
    hero = await getHeroImage(report.industry, 'en-US');
  }
  if (!hero) throw new Error('No hero image found for industry: ' + report.industry);
  return { hero_image_contentful_id: hero.contentful_id };
}
