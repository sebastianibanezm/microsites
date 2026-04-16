jest.mock('@samsara-microsite/shared', () => ({
  getSession: jest.fn(),
  updateSession: jest.fn(),
  sendProgressUpdate: jest.fn(),
  getSectionTemplates: jest.fn(),
}));
jest.mock('../src/section-generator', () => ({
  generateSection: jest.fn(),
  SECTION_MANIFEST: [
    { order: 1, name: 'Hero', dataOnly: false, isInnovation: false },
    { order: 2, name: 'Customer Quote', dataOnly: true, isInnovation: false },
    { order: 3, name: 'The Team', dataOnly: true, isInnovation: false },
    { order: 4, name: 'Features', dataOnly: false, isInnovation: false },
    { order: 5, name: 'Case Studies', dataOnly: true, isInnovation: false },
    { order: 6, name: 'Change Management', dataOnly: false, isInnovation: false },
    { order: 7, name: 'Operational Efficiency', dataOnly: false, isInnovation: false },
    { order: 8, name: 'Innovation', dataOnly: false, isInnovation: true },
    { order: 9, name: 'Personas', dataOnly: false, isInnovation: false },
  ],
}));

import { getSession, updateSession, sendProgressUpdate, getSectionTemplates } from '@samsara-microsite/shared';
import { generateSection } from '../src/section-generator';
import { handler } from '../src/index';

const makeTemplate = (name: string) => ({
  airtable_record_id: `rec-${name}`,
  section_name: name,
  copy_instructions: 'instr',
  writing_guidelines: 'guide',
  json_schema: '{}',
  modular_row_id_staging: `row-${name}`,
  modular_row_id_production: `row-prod-${name}`,
});

const ALL_TEMPLATE_NAMES = [
  'Hero', 'Customer Quote', 'The Team', 'Features', 'Case Studies',
  'Change Management', 'Operational Efficiency', 'Innovation', 'Personas',
];
const ALL_TEMPLATES = ALL_TEMPLATE_NAMES.map(makeTemplate);

const makeGenerated = (order: number, name: string) => ({
  order,
  name,
  section: name,
  modular_row_id: `row-${name}`,
  content: {},
});

const baseCompanyReport = {
  account_name: 'Acme',
  industry: 'Logistics',
  segment: 'Enterprise',
  region: 'NA',
  country: 'US',
  language: 'en-US',
};

const baseSession = {
  pk: 'USER#u1',
  sk: 'SESSION#j1',
  job_id: 'j1',
  slack_user_id: 'u1',
  slack_channel_id: 'c1',
  company_report: baseCompanyReport,
};

const event = { job_id: 'j1', slack_user_id: 'u1', slack_channel_id: 'c1' };

beforeEach(() => {
  jest.clearAllMocks();
});

describe('handler', () => {
  it('processes all 9 sections and writes generated_sections once', async () => {
    (getSession as jest.Mock).mockResolvedValue(baseSession);
    (getSectionTemplates as jest.Mock).mockResolvedValue(ALL_TEMPLATES);
    (generateSection as jest.Mock).mockImplementation(async ({ entry }) =>
      makeGenerated(entry.order, entry.name)
    );

    await handler(event);

    expect(generateSection).toHaveBeenCalledTimes(9);
    expect(updateSession).toHaveBeenCalledTimes(1);
    const updateArg = (updateSession as jest.Mock).mock.calls[0][2];
    expect(updateArg.generated_sections).toHaveLength(9);
    expect(sendProgressUpdate).toHaveBeenCalledTimes(1);
    expect(sendProgressUpdate).toHaveBeenCalledWith('c1', '✅', 'Copy generated for all 9 sections');
  });

  it('stores sections in order 1-9', async () => {
    (getSession as jest.Mock).mockResolvedValue(baseSession);
    (getSectionTemplates as jest.Mock).mockResolvedValue(ALL_TEMPLATES);
    (generateSection as jest.Mock).mockImplementation(async ({ entry }) =>
      makeGenerated(entry.order, entry.name)
    );

    await handler(event);

    const updateArg = (updateSession as jest.Mock).mock.calls[0][2];
    const orders = updateArg.generated_sections.map((s: { order: number }) => s.order);
    expect(orders).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('throws when a required section template is missing', async () => {
    (getSession as jest.Mock).mockResolvedValue(baseSession);
    (getSectionTemplates as jest.Mock).mockResolvedValue(
      ALL_TEMPLATES.filter((t) => t.section_name !== 'Personas')
    );
    (generateSection as jest.Mock).mockImplementation(async ({ entry }) =>
      makeGenerated(entry.order, entry.name)
    );

    await expect(handler(event)).rejects.toThrow('Section template not found');
  });

  it('propagates generateSection errors without partial write', async () => {
    (getSession as jest.Mock).mockResolvedValue(baseSession);
    (getSectionTemplates as jest.Mock).mockResolvedValue(ALL_TEMPLATES);

    let call = 0;
    (generateSection as jest.Mock).mockImplementation(async ({ entry }) => {
      call += 1;
      if (call === 4) throw new Error('gen failed');
      return makeGenerated(entry.order, entry.name);
    });

    await expect(handler(event)).rejects.toThrow('gen failed');
    expect(updateSession).not.toHaveBeenCalled();
  });
});
