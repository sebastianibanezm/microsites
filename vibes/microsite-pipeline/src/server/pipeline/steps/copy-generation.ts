import type { JobContext } from '../runner';

const SECTION_GENERATOR_MODULE = '../../../../../../packages/lambdas/pipeline/copy-generation/src/section-generator';

export async function runCopyGeneration(ctx: JobContext): Promise<Partial<JobContext>> {
  const { generateSection, SECTION_MANIFEST } = await import(SECTION_GENERATOR_MODULE);
  const { getSectionTemplates } = await import('@samsara-microsite/shared');

  const report = ctx.company_report as any;
  const allTemplates = await getSectionTemplates();
  const generated_sections = [];

  for (const entry of SECTION_MANIFEST) {
    const template = allTemplates.find(
      (t: any) => t.section_name.toLowerCase() === entry.name.toLowerCase()
    );
    if (!template) throw new Error(`Section template not found: "${entry.name}"`);

    const generated = await generateSection({
      entry,
      template,
      companyReport: report,
      language: report?.language ?? 'en-US',
      session: {
        exec_quote_text: ctx.exec_quote?.text,
        case_studies: ctx.case_studies,
        customer_quote_contentful_id: ctx.customer_quote_contentful_id,
      },
    });
    generated_sections.push(generated);
  }

  return { generated_sections };
}
