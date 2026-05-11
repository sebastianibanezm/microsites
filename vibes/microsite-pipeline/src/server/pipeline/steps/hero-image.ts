import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { getHeroImage } from '@samsara-microsite/shared';

export async function runHeroImage(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  log('info', `Looking up hero image for industry: "${report.industry}"`);
  let hero = await getHeroImage(report.industry, report.language ?? 'en-US', log);
  if (!hero && report.language !== 'en-US') {
    log('warn', 'No hero image for locale — falling back to en-US');
    hero = await getHeroImage(report.industry, 'en-US', log);
  }
  if (!hero) throw new Error('No hero image found for industry: ' + report.industry);
  log('info', `Hero image selected — contentful id: ${hero.contentful_id}`);
  return { hero_image_contentful_id: hero.contentful_id };
}
