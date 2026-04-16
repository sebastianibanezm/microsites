jest.mock('../src/question-drafter', () => ({ draftQuestion: jest.fn() }));
jest.mock('../src/copy-writer', () => ({ writeCopy: jest.fn() }));
jest.mock('../src/json-formatter', () => ({ formatAsJson: jest.fn() }));
jest.mock('../src/samsaragpt-client', () => ({ querySamsaraGPT: jest.fn() }));
jest.mock('@samsara-microsite/shared', () => ({ getSecret: jest.fn() }));

import { draftQuestion } from '../src/question-drafter';
import { writeCopy } from '../src/copy-writer';
import { formatAsJson } from '../src/json-formatter';
import { querySamsaraGPT } from '../src/samsaragpt-client';
import { generateSection } from '../src/section-generator';

const baseTemplate = {
  airtable_record_id: 'rec1',
  section_name: 'Hero',
  copy_instructions: 'Focus on ROI',
  writing_guidelines: 'Be concise',
  json_schema: '{"Hero_Tagline": ""}',
  modular_row_id_staging: 'row-staging-1',
  modular_row_id_production: 'row-prod-1',
};

const baseReport = {
  account_name: 'Acme',
  industry: 'Logistics',
  segment: 'Enterprise',
  region: 'NA',
  country: 'US',
  language: 'en-US' as const,
  company_summary: '',
  key_initiatives: [],
  samsara_relevance: '',
  account_team: [],
  exec_sponsor: null,
  samsaragpt_available: true,
};

const baseSession = {
  customer_quote_contentful_id: 'cq123',
  team: [{ name: 'Jane', title: 'VP' }],
  case_studies: [
    { company: 'A', metric_title: 'M', metric_value: 'V', url: 'u', contentful_id_image: 'i', contentful_id_logo: 'l', contentful_id_logo_hover: 'lh', airtable_record_id: 'r1' },
    { company: 'B', metric_title: 'M2', metric_value: 'V2', url: 'u2', contentful_id_image: 'i2', contentful_id_logo: 'l2', contentful_id_logo_hover: 'lh2', airtable_record_id: 'r2' },
    { company: 'C', metric_title: 'M3', metric_value: 'V3', url: 'u3', contentful_id_image: 'i3', contentful_id_logo: 'l3', contentful_id_logo_hover: 'lh3', airtable_record_id: 'r3' },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('generateSection', () => {
  it('Hero — full creative flow invokes all four helpers in order', async () => {
    (draftQuestion as jest.Mock).mockResolvedValue('question?');
    (querySamsaraGPT as jest.Mock).mockResolvedValue('gpt context');
    (writeCopy as jest.Mock).mockResolvedValue('copy text');
    (formatAsJson as jest.Mock).mockResolvedValue({ Hero_Tagline: 'test' });

    const result = await generateSection({
      entry: { order: 1, name: 'Hero', dataOnly: false, isInnovation: false },
      template: baseTemplate,
      companyReport: baseReport,
      language: 'en-US',
      session: baseSession,
    });

    expect(draftQuestion).toHaveBeenCalledTimes(1);
    expect(querySamsaraGPT).toHaveBeenCalledTimes(1);
    expect(writeCopy).toHaveBeenCalledTimes(1);
    expect(formatAsJson).toHaveBeenCalledTimes(1);

    expect(result).toEqual({
      order: 1,
      name: 'Hero',
      section: 'Hero',
      modular_row_id: 'row-staging-1',
      content: { Hero_Tagline: 'test' },
    });
  });

  it('Innovation — no API calls, empty content', async () => {
    const result = await generateSection({
      entry: { order: 8, name: 'Innovation', dataOnly: false, isInnovation: true },
      template: { ...baseTemplate, section_name: 'Innovation' },
      companyReport: baseReport,
      language: 'en-US',
      session: baseSession,
    });

    expect(draftQuestion).not.toHaveBeenCalled();
    expect(querySamsaraGPT).not.toHaveBeenCalled();
    expect(writeCopy).not.toHaveBeenCalled();
    expect(formatAsJson).not.toHaveBeenCalled();
    expect(result.content).toEqual({});
  });

  it('Customer Quote — data only, uses contentful_id', async () => {
    (formatAsJson as jest.Mock).mockResolvedValue({ quote: 'text' });

    await generateSection({
      entry: { order: 2, name: 'Customer Quote', dataOnly: true, isInnovation: false },
      template: { ...baseTemplate, section_name: 'Customer Quote' },
      companyReport: baseReport,
      language: 'en-US',
      session: baseSession,
    });

    expect(draftQuestion).not.toHaveBeenCalled();
    expect(writeCopy).not.toHaveBeenCalled();
    const arg = (formatAsJson as jest.Mock).mock.calls[0][0];
    expect(arg.freeCopy).toContain('cq123');
  });

  it('Case Studies — data only, freeCopy contains all three companies', async () => {
    (formatAsJson as jest.Mock).mockResolvedValue({});

    await generateSection({
      entry: { order: 5, name: 'Case Studies', dataOnly: true, isInnovation: false },
      template: { ...baseTemplate, section_name: 'Case Studies' },
      companyReport: baseReport,
      language: 'en-US',
      session: baseSession,
    });

    expect(writeCopy).not.toHaveBeenCalled();
    const arg = (formatAsJson as jest.Mock).mock.calls[0][0];
    expect(arg.freeCopy).toContain('A');
    expect(arg.freeCopy).toContain('B');
    expect(arg.freeCopy).toContain('C');
  });

  it('The Team — data only, freeCopy contains team member name', async () => {
    (formatAsJson as jest.Mock).mockResolvedValue({});

    await generateSection({
      entry: { order: 3, name: 'The Team', dataOnly: true, isInnovation: false },
      template: { ...baseTemplate, section_name: 'The Team' },
      companyReport: baseReport,
      language: 'en-US',
      session: baseSession,
    });

    expect(writeCopy).not.toHaveBeenCalled();
    const arg = (formatAsJson as jest.Mock).mock.calls[0][0];
    expect(arg.freeCopy).toContain('Jane');
  });

  it('SamsaraGPT unavailable — falls back to empty context, does not throw', async () => {
    (draftQuestion as jest.Mock).mockResolvedValue('q?');
    (querySamsaraGPT as jest.Mock).mockRejectedValue(new Error('down'));
    (writeCopy as jest.Mock).mockResolvedValue('copy');
    (formatAsJson as jest.Mock).mockResolvedValue({ ok: true });

    const result = await generateSection({
      entry: { order: 1, name: 'Hero', dataOnly: false, isInnovation: false },
      template: baseTemplate,
      companyReport: baseReport,
      language: 'en-US',
      session: baseSession,
    });

    expect(writeCopy).toHaveBeenCalledTimes(1);
    const writeArg = (writeCopy as jest.Mock).mock.calls[0][0];
    expect(writeArg.samsaraGptResponse).toBe('');
    expect(result).toEqual({
      order: 1,
      name: 'Hero',
      section: 'Hero',
      modular_row_id: 'row-staging-1',
      content: { ok: true },
    });
  });
});
