export interface BuildPayloadSection {
  order: number;
  name: string;
  section: string;
  modular_row_id: string;
  content: Record<string, unknown>;
}

export interface BuildPayload {
  workflow_type: 'abm';
  company_name: string;
  locale: string;
  source: 'api';
  communication_channel: {
    type: 'slack';
    channel: string;
    thread_ts: null;
    user_id: string;
  };
  data: BuildPayloadSection[];
}

export function assemblePayload(session: Record<string, unknown>): BuildPayload {
  const generatedSections = session.generated_sections as Array<{
    modular_row_id: string;
    content: Record<string, unknown>;
  }>;

  if (!Array.isArray(generatedSections) || generatedSections.length !== 8) {
    throw new Error(
      `Expected 8 generated sections, got ${Array.isArray(generatedSections) ? generatedSections.length : 'non-array'}`
    );
  }

  const sectionImages = session.section_images as {
    features: string[];
    change_mgmt: string[];
    ops_efficiency: string[];
  };

  const makeImageIds = (
    ids: string[],
    wrapper: 'content' | 'media'
  ): Record<string, Record<string, string>> => {
    const result: Record<string, Record<string, string>> = {};
    ids.slice(0, 4).forEach((id, i) => {
      if (id != null) {
        result[`position_${i + 1}`] = { [wrapper]: id };
      }
    });
    return result;
  };

  // Build case study image_ids — emit only positions that have entries
  const caseStudies = (session.case_studies as Array<{
    contentful_id_image: string;
    contentful_id_logo: string;
    contentful_id_logo_hover: string;
  }> | undefined) ?? [];

  const caseStudyImageIds: Record<string, Record<string, string>> = {};
  caseStudies.slice(0, 3).forEach((cs, i) => {
    caseStudyImageIds[`position_${i + 1}`] = {
      image: cs.contentful_id_image,
      logo: cs.contentful_id_logo,
      logoHover: cs.contentful_id_logo_hover,
    };
  });

  // Build Hero website_copy — merge CTA if present
  const heroWebsiteCopy: Record<string, unknown> = {
    ...(generatedSections[0].content.website_copy as Record<string, unknown>),
  };
  if (session.cta_text && session.cta_url) {
    heroWebsiteCopy.CTA_Text = session.cta_text;
    heroWebsiteCopy.CTA_URL = session.cta_url;
  }

  const data: BuildPayloadSection[] = [
    {
      order: 1, name: 'Hero', section: 'Hero',
      modular_row_id: generatedSections[0].modular_row_id,
      content: {
        website_copy: heroWebsiteCopy,
        image_ids: {
          position_1: { content: session.hero_image_contentful_id as string },
          position_2: { content: session.logo_asset_id as string },
        },
      },
    },
    {
      order: 2, name: 'Customer Quote', section: 'Customer Quote',
      modular_row_id: generatedSections[1].modular_row_id,
      content: {
        website_copy: generatedSections[1].content.website_copy,
        image_ids: {
          position_1: { media: session.customer_quote_contentful_id as string },
        },
      },
    },
    {
      order: 3, name: 'The Team', section: 'The Team',
      modular_row_id: generatedSections[2].modular_row_id,
      content: generatedSections[2].content,
    },
    {
      order: 4, name: 'Features', section: 'Features',
      modular_row_id: generatedSections[3].modular_row_id,
      content: {
        website_copy: generatedSections[3].content.website_copy,
        image_ids: makeImageIds(sectionImages.features, 'media'),
      },
    },
    // order 5 intentionally absent — Build API schema has no section at position 5
    {
      order: 6, name: 'Change Management', section: 'Change Management',
      modular_row_id: generatedSections[5].modular_row_id,
      content: {
        website_copy: generatedSections[5].content.website_copy,
        image_ids: makeImageIds(sectionImages.change_mgmt, 'media'),
      },
    },
    {
      order: 7, name: 'Operational Efficiency', section: 'Operational Efficiency',
      modular_row_id: generatedSections[6].modular_row_id,
      content: {
        website_copy: generatedSections[6].content.website_copy,
        image_ids: makeImageIds(sectionImages.ops_efficiency, 'media'),
      },
    },
    {
      order: 8, name: 'Innovation', section: 'Innovation',
      modular_row_id: generatedSections[7].modular_row_id,
      content: { website_copy: {} },
    },
    {
      // generatedSections[4] = Case Studies; emitted last at order 9
      order: 9, name: 'Case Studies', section: 'Case Studies',
      modular_row_id: generatedSections[4].modular_row_id,
      content: {
        website_copy: generatedSections[4].content.website_copy,
        ...(Object.keys(caseStudyImageIds).length > 0 ? { image_ids: caseStudyImageIds } : {}),
      },
    },
  ];

  return {
    workflow_type: 'abm',
    company_name: session.account_name as string,
    locale: (session.company_report as { language: string }).language,
    source: 'api',
    communication_channel: {
      type: 'slack',
      channel: session.slack_channel_id as string,
      thread_ts: null,
      user_id: session.slack_user_id as string,
    },
    data,
  };
}
