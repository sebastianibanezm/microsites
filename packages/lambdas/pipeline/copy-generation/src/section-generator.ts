import { draftQuestion } from './question-drafter';
import { writeCopy } from './copy-writer';
import { formatAsJson } from './json-formatter';
import { querySamsaraGPT } from './samsaragpt-client';
import { CompanyReport, GeneratedSection, SectionTemplate, CaseStudy } from '@samsara-microsite/shared';

const SECTION_MANIFEST = [
  { order: 1, name: 'Hero',                   dataOnly: false, isInnovation: false },
  { order: 2, name: 'Customer Quote',         dataOnly: true,  isInnovation: false },
  { order: 3, name: 'The Team',               dataOnly: true,  isInnovation: false },
  { order: 4, name: 'Features',               dataOnly: false, isInnovation: false },
  { order: 5, name: 'Case Studies',           dataOnly: true,  isInnovation: false },
  { order: 6, name: 'Change Management',      dataOnly: false, isInnovation: false },
  { order: 7, name: 'Operational Efficiency', dataOnly: false, isInnovation: false },
  { order: 8, name: 'Innovation',             dataOnly: false, isInnovation: true  },
  { order: 9, name: 'Personas',               dataOnly: false, isInnovation: false },
] as const;

export type SectionManifestEntry = typeof SECTION_MANIFEST[number];

function buildDataCopy(sectionName: string, session: Record<string, unknown>): string {
  if (sectionName === 'Customer Quote') {
    const contentfulId = session.customer_quote_contentful_id as string | undefined;
    if (!contentfulId) throw new Error('Customer Quote contentful_id not found in session');
    return `Customer quote Contentful asset ID: ${contentfulId}`;
  }

  if (sectionName === 'The Team') {
    const team = session.team as Array<{ name: string; title: string }> | undefined;
    if (!team || team.length === 0) throw new Error('Team data not found in session');
    const lines = team.map((m) => `- ${m.name}, ${m.title}`).join('\n');
    return `Team members:\n${lines}`;
  }

  if (sectionName === 'Case Studies') {
    const cs = session.case_studies as CaseStudy[] | undefined;
    if (!cs || cs.length < 3) throw new Error('Case Studies data not found in session (need 3)');
    return cs.map((c, i) =>
      `Case Study ${i + 1}:\n- Company: ${c.company}\n- Metric: ${c.metric_title}: ${c.metric_value}\n- URL: ${c.url}`
    ).join('\n\n');
  }

  throw new Error(`buildDataCopy called for unexpected section: ${sectionName}`);
}

export async function generateSection(params: {
  entry: SectionManifestEntry;
  template: SectionTemplate;
  companyReport: CompanyReport;
  language: string;
  session: Record<string, unknown>;
}): Promise<GeneratedSection> {
  const { entry, template, companyReport, language, session } = params;

  if (entry.isInnovation) {
    return {
      order: entry.order,
      name: entry.name,
      section: entry.name,
      modular_row_id: template.modular_row_id_staging,
      content: {},
    };
  }

  if (entry.dataOnly) {
    const dataCopy = buildDataCopy(entry.name, session);
    const content = await formatAsJson({
      freeCopy: dataCopy,
      jsonSchema: template.json_schema,
      sectionName: entry.name,
    });
    return {
      order: entry.order,
      name: entry.name,
      section: entry.name,
      modular_row_id: template.modular_row_id_staging,
      content,
    };
  }

  const question = await draftQuestion({
    sectionName: entry.name,
    companyReport,
    copyInstructions: template.copy_instructions,
  });

  let samsaraGptResponse = '';
  try {
    samsaraGptResponse = await querySamsaraGPT(question, companyReport.account_name);
  } catch (err) {
    console.warn(`SamsaraGPT unavailable for section "${entry.name}":`, err);
  }

  const freeCopy = await writeCopy({
    companyReport,
    samsaraGptResponse,
    copyInstructions: template.copy_instructions,
    writingGuidelines: template.writing_guidelines,
    language,
    sectionName: entry.name,
  });

  const content = await formatAsJson({
    freeCopy,
    jsonSchema: template.json_schema,
    sectionName: entry.name,
  });

  return {
    order: entry.order,
    name: entry.name,
    section: entry.name,
    modular_row_id: template.modular_row_id_staging,
    content,
  };
}

export { SECTION_MANIFEST };
