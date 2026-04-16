import { getSectionTemplates, getSession, updateSession, sendProgressUpdate, CompanyReport, GeneratedSection, CopyGenerationEvent, createLogger } from '@samsara-microsite/shared';
import { generateSection, SECTION_MANIFEST } from './section-generator';

export const handler = async (event: CopyGenerationEvent): Promise<void> => {
  const { job_id, slack_user_id, slack_channel_id } = event;
  const log = createLogger({ job_id, slack_user_id, phase: 'copy_generation' });
  log.info('starting', { job_id });

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const companyReport = session.company_report as CompanyReport;
  const language: string = companyReport.language ?? 'en-US';

  const allTemplates = await getSectionTemplates();

  const generatedSections: GeneratedSection[] = [];

  for (const entry of SECTION_MANIFEST) {
    const template = allTemplates.find(
      (t) => t.section_name.toLowerCase() === entry.name.toLowerCase()
    );

    if (!template) {
      throw new Error(
        `Section template not found in Airtable for section "${entry.name}".`
      );
    }

    const generated = await generateSection({
      entry,
      template,
      companyReport,
      language,
      session: session as unknown as Record<string, unknown>,
    });

    generatedSections.push(generated);
  }

  await updateSession(slack_user_id, job_id, { generated_sections: generatedSections });
  await sendProgressUpdate(slack_channel_id, '✅', 'Copy generated for all 9 sections');
  log.info('complete', { job_id, sectionCount: generatedSections.length });
};
