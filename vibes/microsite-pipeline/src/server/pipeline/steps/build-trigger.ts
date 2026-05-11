import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { assemblePayload } from '../../../lib/build/payload-assembler';
import { runBuildWithPolling } from '../../../lib/build/build-api-client';

export async function runBuildTrigger(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  log('info', 'Assembling build payload');
  const sessionLike = {
    account_name: ctx.account_name,
    generated_sections: ctx.generated_sections,
    section_images: ctx.section_images,
    logo_asset_id: ctx.logo_asset_id,
    hero_image_contentful_id: ctx.hero_image_contentful_id,
    exec_quote_contentful_id: (ctx.exec_quote as { contentful_id?: string } | undefined)?.contentful_id,
    exec_quote_text: (ctx.exec_quote as { text?: string } | undefined)?.text,
    customer_quote_contentful_id: ctx.customer_quote_contentful_id,
    case_studies: ctx.case_studies,
    company_report: ctx.company_report,
    cta_text: ctx.cta_text,
    cta_url: ctx.cta_url,
  };

  const payload = assemblePayload(sessionLike);
  log('info', `Payload assembled — ${Object.keys(payload).length} fields`);
  const token = process.env.SAMSARA_BUILD_API_TOKEN!;

  const result = await runBuildWithPolling({
    payload,
    slackUserId: ctx.job_id,
    jobId: ctx.job_id,
    token,
    updateSession: async () => {},
    existingBuildJobId: undefined,
    log,
  });

  return { staging_url: result.staging_url };
}
