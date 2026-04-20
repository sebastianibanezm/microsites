import { runCopyGeneration } from '../../pipeline/steps/copy-generation';

jest.mock('@samsara-microsite/shared', () => ({
  getSectionTemplates: jest.fn().mockResolvedValue([
    { section_name: 'Hero',                   copy_instructions: 'inst', writing_guidelines: 'guide', json_schema: '{}', airtable_record_id: 'r1', modular_row_id_staging: 'mr1', modular_row_id_production: 'mrp1' },
    { section_name: 'Customer Quote',         copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r2', modular_row_id_staging: 'mr2', modular_row_id_production: 'mrp2' },
    { section_name: 'The Team',               copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r3', modular_row_id_staging: 'mr3', modular_row_id_production: 'mrp3' },
    { section_name: 'Features',               copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r4', modular_row_id_staging: 'mr4', modular_row_id_production: 'mrp4' },
    { section_name: 'Case Studies',           copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r5', modular_row_id_staging: 'mr5', modular_row_id_production: 'mrp5' },
    { section_name: 'Change Management',      copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r6', modular_row_id_staging: 'mr6', modular_row_id_production: 'mrp6' },
    { section_name: 'Operational Efficiency', copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r7', modular_row_id_staging: 'mr7', modular_row_id_production: 'mrp7' },
    { section_name: 'Innovation',             copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r8', modular_row_id_staging: 'mr8', modular_row_id_production: 'mrp8' },
    { section_name: 'Personas',               copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r9', modular_row_id_staging: 'mr9', modular_row_id_production: 'mrp9' },
  ]),
}));

// Path must match the dynamic import string in the step implementation (6 levels up from steps/)
jest.mock('../../../../../../packages/lambdas/pipeline/copy-generation/src/section-generator', () => ({
  generateSection: jest.fn().mockResolvedValue({ order: 1, name: 'Hero', section: 'Hero', modular_row_id: 'mr1', content: { headline: 'Test' } }),
  SECTION_MANIFEST: [
    { order: 1, name: 'Hero',                   dataOnly: false, isInnovation: false },
    { order: 2, name: 'Customer Quote',         dataOnly: true,  isInnovation: false },
    { order: 3, name: 'The Team',               dataOnly: true,  isInnovation: false },
    { order: 4, name: 'Features',               dataOnly: false, isInnovation: false },
    { order: 5, name: 'Case Studies',           dataOnly: true,  isInnovation: false },
    { order: 6, name: 'Change Management',      dataOnly: false, isInnovation: false },
    { order: 7, name: 'Operational Efficiency', dataOnly: false, isInnovation: false },
    { order: 8, name: 'Innovation',             dataOnly: false, isInnovation: true  },
    { order: 9, name: 'Personas',               dataOnly: false, isInnovation: false },
  ],
}), { virtual: true });

const ctx: any = {
  job_id: 'j1',
  account_name: 'Acme',
  exec_sponsor: 'Jane',
  pdf_path: '',
  logo_path: '',
  company_report: { account_name: 'Acme', industry: 'Logistics', language: 'en-US' },
  exec_quote: { text: 'Great product!', contentful_id: 'eq-1' },
  case_studies: [],
  customer_quote_contentful_id: 'cq-1',
};

it('generates one section per SECTION_MANIFEST entry', async () => {
  const result = await runCopyGeneration(ctx);
  expect(result.generated_sections).toHaveLength(9);
});

it('throws if a section template is missing', async () => {
  const { getSectionTemplates } = require('@samsara-microsite/shared');
  getSectionTemplates.mockResolvedValueOnce([]); // no templates
  await expect(runCopyGeneration(ctx)).rejects.toThrow();
});
