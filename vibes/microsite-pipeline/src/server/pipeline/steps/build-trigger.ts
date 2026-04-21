import type { JobContext } from '../runner';

const ASSEMBLER_MODULE =
  '../../../../../../packages/lambdas/pipeline/build-trigger/src/payload-assembler';
const CLIENT_MODULE =
  '../../../../../../packages/lambdas/pipeline/build-trigger/src/build-api-client';

export async function runBuildTrigger(ctx: JobContext): Promise<Partial<JobContext>> {
  const { assemblePayload } = await import(ASSEMBLER_MODULE);
  const { runBuildWithPolling } = await import(CLIENT_MODULE);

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
  const token = process.env.SAMSARA_BUILD_API_TOKEN!;

  const result = await runBuildWithPolling({
    payload,
    slackUserId: ctx.job_id,
    jobId: ctx.job_id,
    token,
    updateSession: async () => {},
    existingBuildJobId: undefined,
  });

  return { staging_url: result.staging_url };
}
