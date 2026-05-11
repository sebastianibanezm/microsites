import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { generateSection, SECTION_MANIFEST } from '../../../lib/copy-gen/section-generator';
import { getSectionTemplates } from '@samsara-microsite/shared';

export async function runCopyGeneration(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  log('info', 'Loading section templates from Airtable');
  const allTemplates = await getSectionTemplates(log);
  const generated_sections = [];
  const total = SECTION_MANIFEST.length;
  log('info', `${total} sections to generate`);

  for (const [i, entry] of SECTION_MANIFEST.entries()) {
    log('info', `Generating section: ${entry.name} (${i + 1}/${total})`);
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

  log('info', `All ${generated_sections.length} sections generated`);
  return { generated_sections };
}
