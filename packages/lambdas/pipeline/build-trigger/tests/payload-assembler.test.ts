import { assemblePayload } from '../src/payload-assembler';

const mockSession = {
  account_name: 'CHS Transportation and Logistics',
  slack_channel_id: 'D051G3MHCQ3',
  slack_user_id: 'U051G3MHCQ3',
  hero_image_contentful_id: 'hero-cid-001',
  logo_asset_id: 'logo-cid-001',
  exec_quote_text: 'Samsara helps us move faster.',
  customer_quote_contentful_id: 'quote-cid-001',
  case_studies: [
    { company: 'Acme Freight', contentful_id_image: 'cs1-img', contentful_id_logo: 'cs1-logo', contentful_id_logo_hover: 'cs1-logo-hover' },
    { company: 'Blue Ridge Logistics', contentful_id_image: 'cs2-img', contentful_id_logo: 'cs2-logo', contentful_id_logo_hover: 'cs2-logo-hover' },
    { company: 'Riverfront Hauling', contentful_id_image: 'cs3-img', contentful_id_logo: 'cs3-logo', contentful_id_logo_hover: 'cs3-logo-hover' },
  ],
  team: [
    { name: 'Jane Smith', title: 'VP Operations', is_initiator: true },
    { name: 'Bob Jones', title: 'Account Executive' },
  ],
  company_report: { language: 'en-US' },
  generated_sections: [
    { modular_row_id: 'row-hero-001', content: { website_copy: { Hero_Tagline: 'Move smarter' } } },
    { modular_row_id: 'row-quote-001', content: { website_copy: { Quote_Text: 'Samsara changed everything.' } } },
    { modular_row_id: 'row-team-001', content: { website_copy: { Team_Section_Title: 'Your Samsara Team' } } },
    { modular_row_id: 'row-features-001', content: { website_copy: { Features_Carousel_Title: 'Purpose-built' } } },
    { modular_row_id: 'row-casestudies-001', content: { Case_Study_1_Company: 'Acme Freight' } },
    { modular_row_id: 'row-changemgmt-001', content: { website_copy: { Change_Mgmt_Title: 'Seamless onboarding' } } },
    { modular_row_id: 'row-opseff-001', content: { website_copy: { Ops_Title: 'Cut costs' } } },
    { modular_row_id: 'row-innovation-001', content: {} },
    { modular_row_id: 'row-personas-001', content: { website_copy: { Persona_1_Title: 'Fleet Manager' } } },
  ],
  section_images: {
    features: ['feat-img-1', 'feat-img-2', 'feat-img-3', 'feat-img-4'],
    change_mgmt: ['cm-img-1', 'cm-img-2', 'cm-img-3', 'cm-img-4'],
    ops_efficiency: ['oe-img-1', 'oe-img-2', 'oe-img-3', 'oe-img-4'],
  },
};

describe('assemblePayload', () => {
  it('sets correct top-level fields', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.workflow_type).toBe('abm');
    expect(payload.company_name).toBe('CHS Transportation and Logistics');
    expect(payload.locale).toBe('en-US');
    expect(payload.source).toBe('api');
  });

  it('sets correct communication_channel', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.communication_channel).toEqual({
      type: 'slack',
      channel: 'D051G3MHCQ3',
      thread_ts: null,
      user_id: 'U051G3MHCQ3',
    });
  });

  it('produces exactly 9 sections', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.data).toHaveLength(9);
  });

  it('section 1 Hero has correct fields and image_ids', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[0];
    expect(section.order).toBe(1);
    expect(section.name).toBe('Hero');
    expect(section.section).toBe('Hero');
    expect(section.modular_row_id).toBe('row-hero-001');
    expect((section.content.image_ids as Record<string, Record<string, string>>).position_1).toEqual({ content: 'hero-cid-001' });
    expect((section.content.image_ids as Record<string, Record<string, string>>).position_2).toEqual({ content: 'logo-cid-001' });
  });

  it('section 2 Customer Quote has correct image_ids', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[1];
    expect((section.content.image_ids as Record<string, Record<string, string>>).position_1).toEqual({ content: 'quote-cid-001' });
  });

  it('section 3 The Team passes content verbatim with no image_ids', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[2];
    expect(section.content).toEqual(mockSession.generated_sections[2].content);
    expect('image_ids' in section.content).toBe(false);
  });

  it('section 4 Features has media image_ids for all 4 positions', () => {
    const payload = assemblePayload(mockSession);
    const imageIds = payload.data[3].content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'feat-img-1' });
    expect(imageIds.position_2).toEqual({ media: 'feat-img-2' });
    expect(imageIds.position_3).toEqual({ media: 'feat-img-3' });
    expect(imageIds.position_4).toEqual({ media: 'feat-img-4' });
  });

  it('section 5 Case Studies passes content verbatim', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.data[4].content).toEqual(mockSession.generated_sections[4].content);
  });

  it('section 6 Change Management has all 4 media image_ids', () => {
    const payload = assemblePayload(mockSession);
    const imageIds = payload.data[5].content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'cm-img-1' });
    expect(imageIds.position_2).toEqual({ media: 'cm-img-2' });
    expect(imageIds.position_3).toEqual({ media: 'cm-img-3' });
    expect(imageIds.position_4).toEqual({ media: 'cm-img-4' });
  });

  it('section 7 Operational Efficiency has correct image_ids', () => {
    const payload = assemblePayload(mockSession);
    const imageIds = payload.data[6].content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'oe-img-1' });
    expect(imageIds.position_4).toEqual({ media: 'oe-img-4' });
  });

  it('section 8 Innovation has name Innovation and empty content', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[7];
    expect(section.name).toBe('Innovation');
    expect(section.content).toEqual({});
    expect(Object.keys(section.content)).toHaveLength(0);
  });

  it('section 9 Personas passes content verbatim from generated_sections[8]', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.data[8].content).toEqual(mockSession.generated_sections[8].content);
  });

  it('locale comes from company_report.language', () => {
    const session = { ...mockSession, company_report: { language: 'es-MX' } };
    const payload = assemblePayload(session);
    expect(payload.locale).toBe('es-MX');
  });

  it('throws if generated_sections does not have exactly 9 entries', () => {
    const session = {
      ...mockSession,
      generated_sections: mockSession.generated_sections.slice(0, 8),
    };
    expect(() => assemblePayload(session)).toThrow('Expected 9 generated sections');
  });
});
