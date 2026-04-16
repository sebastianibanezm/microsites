import { getHeroImage } from '@samsara-microsite/shared';
import { getSession, updateSession } from '@samsara-microsite/shared';
import { sendProgressUpdate } from '@samsara-microsite/shared';
import { AssetResolutionEvent } from '@samsara-microsite/shared';

export async function selectHeroImage(event: AssetResolutionEvent): Promise<{ contentful_id: string }> {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const report = session.company_report!;
  const { industry, language } = report;

  let hero = await getHeroImage(industry, language);

  if (!hero && language !== 'en-US') {
    hero = await getHeroImage(industry, 'en-US');
  }

  if (!hero) {
    throw new Error(`No hero image found for industry "${industry}" (language: ${language})`);
  }

  await updateSession(slack_user_id, job_id, {
    hero_image_contentful_id: hero.contentful_id,
  });

  await sendProgressUpdate(slack_channel_id, '✅', `Hero image selected (${industry})`);

  return { contentful_id: hero.contentful_id };
}
