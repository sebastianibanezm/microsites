import { assemblePayload } from '../src/payload-assembler';

const mockSession = {
  account_name: 'CHS Transportation and Logistics',
  slack_channel_id: 'D051G3MHCQ3',
  slack_user_id: 'U051G3MHCQ3',
  hero_image_contentful_id: 'hero-cid-001',
  logo_asset_id: 'logo-cid-001',
  exec_quote_text: 'Samsara helps us move faster.',
  customer_quote_contentful_id: 'quote-cid-001',
  cta_text: 'EXPLORE OUR SOLUTIONS',
  cta_url: 'https://www.samsara.com/solutions',
  case_studies: [
    { company: 'Acme Freight', contentful_id_image: 'cs1-img', contentful_id_logo: 'cs1-logo', contentful_id_logo_hover: 'cs1-logo-hover' },
    { company: 'Blue Ridge Logistics', contentful_id_image: 'cs2-img', contentful_id_logo: 'cs2-logo', contentful_id_logo_hover: 'cs2-logo-hover' },
    { company: 'Riverfront Hauling', contentful_id_image: 'cs3-img', contentful_id_logo: 'cs3-logo', contentful_id_logo_hover: 'cs3-logo-hover' },
  ],
  company_report: { language: 'en-US' },
  // 8 sections: Hero[0], CustomerQuote[1], TheTeam[2], Features[3],
  // CaseStudies[4], ChangeMgmt[5], OpsEff[6], Innovation[7]
  generated_sections: [
    { modular_row_id: 'row-hero-001',       content: { website_copy: { Hero_Tagline: 'Move smarter' } } },
    { modular_row_id: 'row-quote-001',      content: { website_copy: { Quote_Text: 'Samsara changed everything.' } } },
    { modular_row_id: 'row-team-001',       content: { website_copy: { Team_Section_Title: 'Your Samsara Team' } } },
    { modular_row_id: 'row-features-001',   content: { website_copy: { Features_Carousel_Title: 'Purpose-built' } } },
    { modular_row_id: 'row-casestudies-001', content: { website_copy: { Case_Study_1_Title: '74%+', Case_Study_1_Text: 'Speeding Cut' } } },
    { modular_row_id: 'row-changemgmt-001', content: { website_copy: { Change_Mgmt_Title: 'Seamless onboarding' } } },
    { modular_row_id: 'row-opseff-001',     content: { website_copy: { Ops_Title: 'Cut costs' } } },
    { modular_row_id: 'row-innovation-001', content: { someField: 'ignored' } },  // assembler hardcodes { website_copy: {} }, never reads this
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

  it('produces exactly 8 sections', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.data).toHaveLength(8);
  });

  it('does not emit any section with order 5', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.data.find((s) => s.order === 5)).toBeUndefined();
  });

  it('does not emit any section named Personas', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.data.find((s) => s.name === 'Personas')).toBeUndefined();
  });

  // Hero (order 1, data[0])
  it('Hero has correct order and image_ids', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[0];
    expect(section.order).toBe(1);
    expect(section.name).toBe('Hero');
    expect(section.modular_row_id).toBe('row-hero-001');
    const imageIds = section.content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ content: 'hero-cid-001' });
    expect(imageIds.position_2).toEqual({ content: 'logo-cid-001' });
  });

  it('Hero website_copy includes CTA_Text and CTA_URL from session', () => {
    const payload = assemblePayload(mockSession);
    const wc = payload.data[0].content.website_copy as Record<string, string>;
    expect(wc.CTA_Text).toBe('EXPLORE OUR SOLUTIONS');
    expect(wc.CTA_URL).toBe('https://www.samsara.com/solutions');
  });

  it('Hero website_copy omits CTA fields when session.cta_text is absent', () => {
    const session = { ...mockSession, cta_text: undefined, cta_url: undefined };
    const payload = assemblePayload(session);
    const wc = payload.data[0].content.website_copy as Record<string, string>;
    expect('CTA_Text' in wc).toBe(false);
    expect('CTA_URL' in wc).toBe(false);
  });

  // Customer Quote (order 2, data[1])
  it('Customer Quote image_ids uses media key (not content)', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[1];
    expect(section.order).toBe(2);
    const imageIds = section.content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'quote-cid-001' });
    expect('content' in imageIds.position_1).toBe(false);
  });

  // The Team (order 3, data[2])
  it('The Team passes content verbatim with no image_ids', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[2];
    expect(section.order).toBe(3);
    expect(section.content).toEqual(mockSession.generated_sections[2].content);
    expect('image_ids' in section.content).toBe(false);
  });

  // Features (order 4, data[3])
  it('Features has media image_ids for all 4 positions', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[3];
    expect(section.order).toBe(4);
    const imageIds = section.content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'feat-img-1' });
    expect(imageIds.position_2).toEqual({ media: 'feat-img-2' });
    expect(imageIds.position_3).toEqual({ media: 'feat-img-3' });
    expect(imageIds.position_4).toEqual({ media: 'feat-img-4' });
  });

  it('Features with only 2 section_images emits only position_1 and position_2', () => {
    const session = {
      ...mockSession,
      section_images: {
        ...mockSession.section_images,
        features: ['feat-img-1', 'feat-img-2'],
      },
    };
    const payload = assemblePayload(session);
    const imageIds = payload.data[3].content.image_ids as Record<string, Record<string, string>>;
    expect(Object.keys(imageIds)).toHaveLength(2);
    expect(imageIds.position_1).toEqual({ media: 'feat-img-1' });
    expect(imageIds.position_2).toEqual({ media: 'feat-img-2' });
    expect(imageIds.position_3).toBeUndefined();
  });

  // Change Management (order 6, data[4])
  it('Change Management is at payload order 6 and uses generatedSections[5]', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[4];
    expect(section.order).toBe(6);
    expect(section.name).toBe('Change Management');
    expect(section.modular_row_id).toBe('row-changemgmt-001');
    const imageIds = section.content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'cm-img-1' });
    expect(imageIds.position_4).toEqual({ media: 'cm-img-4' });
  });

  // Operational Efficiency (order 7, data[5])
  it('Operational Efficiency is at payload order 7 and uses generatedSections[6]', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[5];
    expect(section.order).toBe(7);
    expect(section.name).toBe('Operational Efficiency');
    expect(section.modular_row_id).toBe('row-opseff-001');
    const imageIds = section.content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'oe-img-1' });
    expect(imageIds.position_4).toEqual({ media: 'oe-img-4' });
  });

  // Innovation (order 8, data[6]) — assembler hardcodes content, never passes through generated content
  it('Innovation is at payload order 8 with hardcoded content { website_copy: {} } regardless of generated section', () => {
    // generated_sections[7].content is { someField: 'ignored' } — proves assembler ignores it
    const payload = assemblePayload(mockSession);
    const section = payload.data[6];
    expect(section.order).toBe(8);
    expect(section.name).toBe('Innovation');
    expect(section.content).toEqual({ website_copy: {} });
    expect('someField' in section.content).toBe(false);
  });

  // Case Studies (order 9, data[7]) — emitted last using generatedSections[4]
  it('Case Studies is at payload order 9 (last) using generatedSections[4]', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[7];
    expect(section.order).toBe(9);
    expect(section.name).toBe('Case Studies');
    expect(section.modular_row_id).toBe('row-casestudies-001');
  });

  it('Case Studies has correct image_ids with image/logo/logoHover keys', () => {
    const payload = assemblePayload(mockSession);
    const imageIds = payload.data[7].content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ image: 'cs1-img', logo: 'cs1-logo', logoHover: 'cs1-logo-hover' });
    expect(imageIds.position_2).toEqual({ image: 'cs2-img', logo: 'cs2-logo', logoHover: 'cs2-logo-hover' });
    expect(imageIds.position_3).toEqual({ image: 'cs3-img', logo: 'cs3-logo', logoHover: 'cs3-logo-hover' });
  });

  it('Case Studies with 2 entries emits only position_1 and position_2', () => {
    const session = {
      ...mockSession,
      case_studies: mockSession.case_studies.slice(0, 2),
    };
    const payload = assemblePayload(session);
    const imageIds = payload.data[7].content.image_ids as Record<string, Record<string, string>>;
    expect(Object.keys(imageIds)).toHaveLength(2);
    expect(imageIds.position_1).toBeDefined();
    expect(imageIds.position_2).toBeDefined();
    expect(imageIds.position_3).toBeUndefined();
  });

  it('Case Studies with no case_studies in session emits section without image_ids key', () => {
    const session = { ...mockSession, case_studies: undefined };
    const payload = assemblePayload(session);
    expect('image_ids' in payload.data[7].content).toBe(false);
  });

  it('locale comes from company_report.language', () => {
    const session = { ...mockSession, company_report: { language: 'es-MX' } };
    const payload = assemblePayload(session);
    expect(payload.locale).toBe('es-MX');
  });

  it('throws if generated_sections does not have exactly 8 entries', () => {
    const session = {
      ...mockSession,
      generated_sections: mockSession.generated_sections.slice(0, 7),
    };
    expect(() => assemblePayload(session)).toThrow('Expected 8 generated sections');
  });
});
