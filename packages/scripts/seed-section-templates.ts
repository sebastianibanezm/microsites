/**
 * Seeds the section_templates table with all 9 sections.
 * Run once after creating the new Airtable base.
 *
 * Usage:
 *   NEW_BASE_ID=appXXXXXXXXXXXXXX \
 *   AIRTABLE_API_TOKEN=patXXXXXX \
 *   ts-node packages/scripts/seed-section-templates.ts
 */

import Airtable, { FieldSet } from 'airtable';

const BASE_ID = process.env.NEW_BASE_ID!;
const TOKEN = process.env.AIRTABLE_API_TOKEN!;

if (!BASE_ID || !TOKEN) {
  console.error('Missing required env vars: NEW_BASE_ID, AIRTABLE_API_TOKEN');
  process.exit(1);
}

const base = new Airtable({ apiKey: TOKEN }).base(BASE_ID);

interface SectionTemplate {
  section_name: string;
  order: number;
  copy_instructions: string;
  writing_guidelines: string;
  json_schema: object;
  modular_row_id_staging: string;
  modular_row_id_production: string;
}

const SECTION_TEMPLATES: SectionTemplate[] = [
  {
    section_name: 'Hero',
    order: 1,
    copy_instructions: 'Write a punchy 8–12 word tagline tailored to the prospect\'s industry and known pain points. The tagline should feel like it was written specifically for this company — not generic. CTA_Text should be "Explore Your Custom Plan". CTA_URL should be left as a placeholder token <CTA_URL>.',
    writing_guidelines: 'Tone: confident, direct, outcome-focused. Avoid jargon. Use active voice. Reference the industry vertical explicitly if it helps specificity. No exclamation marks. Target reading level: executive.',
    json_schema: { order: 1, name: 'Hero', section: 'Hero', modular_row_id: '<from section_templates.modular_row_id>', content: { website_copy: { Hero_Tagline: 'string', CTA_Text: 'string', CTA_URL: 'string' }, image_ids: { position_1: { content: '<hero_image_contentful_id>' }, position_2: { content: '<samsara_x_logo_contentful_id>' } } } },
    modular_row_id_staging: '',
    modular_row_id_production: '',
  },
  {
    section_name: 'Customer Quote',
    order: 2,
    copy_instructions: 'This section is data-driven — the quote text, company name, and attribution are pulled directly from the selected Airtable quote record. No copy generation needed beyond formatting. Quote_Attribution should be "Name, Title, Company" format if available; otherwise "Company".',
    writing_guidelines: 'Do not paraphrase or alter the quote text. Preserve the original wording exactly. Format the attribution as provided in the quote record.',
    json_schema: { order: 2, name: 'Customer Quote', section: 'Customer Quote', modular_row_id: '<from section_templates.modular_row_id>', content: { website_copy: { Quote_Text: 'string', Quote_Attribution: 'string', Quote_Company: 'string' }, image_ids: { position_1: { content: '<quote_logo_contentful_id>' } } } },
    modular_row_id_staging: '',
    modular_row_id_production: '',
  },
  {
    section_name: 'The Team',
    order: 3,
    copy_instructions: 'List the Samsara account team members. Person 1 is always the Slack initiator (the rep). Include name, title, and a 1-sentence bio emphasizing their industry expertise. Bio should be 15–20 words. If exec sponsor is known, include them as the final person.',
    writing_guidelines: 'Professional, warm, and personable. Bios should feel human, not like a LinkedIn headline. Use first name in the bio where natural. Keep consistent length across team members.',
    json_schema: { order: 3, name: 'The Team', section: 'The Team', modular_row_id: '<from section_templates.modular_row_id>', content: { website_copy: { Team_Section_Title: 'string', Team_Member_1_Name: 'string', Team_Member_1_Title: 'string', Team_Member_1_Bio: 'string', Team_Member_2_Name: 'string', Team_Member_2_Title: 'string', Team_Member_2_Bio: 'string', Team_Member_3_Name: 'string', Team_Member_3_Title: 'string', Team_Member_3_Bio: 'string' }, image_ids: {} } },
    modular_row_id_staging: '',
    modular_row_id_production: '',
  },
  {
    section_name: 'Features',
    order: 4,
    copy_instructions: 'Write 4 feature slides tailored to the prospect\'s industry, segment, and key use cases identified in the account plan. Each slide has a label (2–3 words), title (5–8 words), and description (20–30 words). Prioritize features most relevant to the account\'s stated pain points. The carousel title should frame the value prop for this specific company.',
    writing_guidelines: 'Features_Carousel_Title: 6–10 words, outcome-focused. Labels: concise capability names (e.g. "Real-Time Tracking", "Driver Safety"). Titles: action-oriented, specific to the feature. Descriptions: plain language, concrete benefit, no acronyms without definition.',
    json_schema: { order: 4, name: 'Features', section: 'Features', modular_row_id: '<from section_templates.modular_row_id>', content: { website_copy: { Features_Carousel_Title: 'string', Features_Slide_1_Label: 'string', Features_Slide_1_Title: 'string', Features_Slide_1_Description: 'string', Features_Slide_2_Label: 'string', Features_Slide_2_Title: 'string', Features_Slide_2_Description: 'string', Features_Slide_3_Label: 'string', Features_Slide_3_Title: 'string', Features_Slide_3_Description: 'string', Features_Slide_4_Label: 'string', Features_Slide_4_Title: 'string', Features_Slide_4_Description: 'string' }, image_ids: { position_1: { media: '<contentful_id>' }, position_2: { media: '<contentful_id>' }, position_3: { media: '<contentful_id>' }, position_4: { media: '<contentful_id>' } } } },
    modular_row_id_staging: '',
    modular_row_id_production: '',
  },
  {
    section_name: 'Case Studies',
    order: 5,
    copy_instructions: 'This section uses 3 selected case study records from Airtable. Each case study provides company name, metric title, metric value, and URL. The section title should call out the prospect\'s industry and the tangible outcomes Samsara delivers.',
    writing_guidelines: 'Section_Title: 6–10 words connecting Samsara to measurable outcomes in their industry. Do not alter metric values — use them exactly as stored. URL field must be the case study URL from Airtable (not generated).',
    json_schema: { order: 5, name: 'Case Studies', section: 'Case Studies', modular_row_id: '<from section_templates.modular_row_id>', content: { website_copy: { Case_Studies_Section_Title: 'string', Case_Study_1_Company: 'string', Case_Study_1_Metric_Title: 'string', Case_Study_1_Metric_Value: 'string', Case_Study_1_URL: 'string', Case_Study_2_Company: 'string', Case_Study_2_Metric_Title: 'string', Case_Study_2_Metric_Value: 'string', Case_Study_2_URL: 'string', Case_Study_3_Company: 'string', Case_Study_3_Metric_Title: 'string', Case_Study_3_Metric_Value: 'string', Case_Study_3_URL: 'string' }, image_ids: { cs1_image: { content: '<contentful_id_image>' }, cs1_logo: { content: '<contentful_id_logo>' }, cs1_logo_hover: { content: '<contentful_id_logo_hover>' }, cs2_image: { content: '<contentful_id_image>' }, cs2_logo: { content: '<contentful_id_logo>' }, cs2_logo_hover: { content: '<contentful_id_logo_hover>' }, cs3_image: { content: '<contentful_id_image>' }, cs3_logo: { content: '<contentful_id_logo>' }, cs3_logo_hover: { content: '<contentful_id_logo_hover>' } } } },
    modular_row_id_staging: '',
    modular_row_id_production: '',
  },
  {
    section_name: 'Change Management',
    order: 6,
    copy_instructions: 'Write content addressing how Samsara supports the prospect through implementation and adoption. Focus on reducing internal friction for rolling out Samsara to drivers, dispatchers, and managers. Draw on any implementation concerns mentioned in the account plan. 4 image slots — content managed separately via image selection phase.',
    writing_guidelines: 'Section_Title: reassuring, partnership-oriented, 6–10 words. Body copy: 30–50 words. Speak to the operational stakeholder, not the economic buyer. Avoid buzzwords like "seamless" or "turnkey". Be specific about what support looks like.',
    json_schema: { order: 6, name: 'Change Management', section: 'Change Management', modular_row_id: '<from section_templates.modular_row_id>', content: { website_copy: { Change_Mgmt_Section_Title: 'string', Change_Mgmt_Body: 'string', Change_Mgmt_Stat_1_Value: 'string', Change_Mgmt_Stat_1_Label: 'string', Change_Mgmt_Stat_2_Value: 'string', Change_Mgmt_Stat_2_Label: 'string' }, image_ids: { position_1: { media: '<contentful_id>' }, position_2: { media: '<contentful_id>' }, position_3: { media: '<contentful_id>' }, position_4: { media: '<contentful_id>' } } } },
    modular_row_id_staging: '',
    modular_row_id_production: '',
  },
  {
    section_name: 'Operational Efficiency',
    order: 7,
    copy_instructions: 'Write content focused on operational ROI — cost savings, fuel efficiency, route optimization, or compliance improvements relevant to this account\'s industry and segment. Reference specific metrics or KPIs from the account plan where available. 4 image slots — content managed separately via image selection phase.',
    writing_guidelines: 'Section_Title: 6–10 words, outcomes-focused and industry-specific. Body: 30–50 words. Use numbers where possible. Stats should reflect Samsara\'s documented customer outcomes in this vertical. If specific account data is available, tailor the stats framing to their context.',
    json_schema: { order: 7, name: 'Operational Efficiency', section: 'Operational Efficiency', modular_row_id: '<from section_templates.modular_row_id>', content: { website_copy: { Ops_Efficiency_Section_Title: 'string', Ops_Efficiency_Body: 'string', Ops_Efficiency_Stat_1_Value: 'string', Ops_Efficiency_Stat_1_Label: 'string', Ops_Efficiency_Stat_2_Value: 'string', Ops_Efficiency_Stat_2_Label: 'string', Ops_Efficiency_Stat_3_Value: 'string', Ops_Efficiency_Stat_3_Label: 'string' }, image_ids: { position_1: { media: '<contentful_id>' }, position_2: { media: '<contentful_id>' }, position_3: { media: '<contentful_id>' }, position_4: { media: '<contentful_id>' } } } },
    modular_row_id_staging: '',
    modular_row_id_production: '',
  },
  {
    section_name: 'Innovation',
    order: 8,
    copy_instructions: 'This section is fully static — no copy generation needed. Content is managed entirely within the Contentful modular row and does not vary per microsite. Send an empty content object.',
    writing_guidelines: 'No copy generation required for this section.',
    json_schema: { order: 8, name: 'Innovation', section: 'Innovation', modular_row_id: '<from section_templates.modular_row_id>', content: {} },
    modular_row_id_staging: '',
    modular_row_id_production: '',
  },
  {
    section_name: 'Personas',
    order: 9,
    copy_instructions: 'Write content for 3 buyer personas relevant to this account\'s industry and segment. Each persona has a role title and a 25–35 word description of how Samsara addresses their specific challenges. Base personas on the account\'s org structure and key stakeholders identified in the account plan. Typical personas: Operations Manager, Fleet Manager, Safety Director — adjust for the specific account.',
    writing_guidelines: 'Section_Title: 6–10 words, addressing "your team" not "your company". Persona_Title: specific job title relevant to this account type. Persona_Description: challenges first, then Samsara\'s solution. One sentence each. Avoid generic language — each persona should feel role-specific.',
    json_schema: { order: 9, name: 'Personas', section: 'Personas', modular_row_id: '<from section_templates.modular_row_id>', content: { website_copy: { Personas_Section_Title: 'string', Persona_1_Title: 'string', Persona_1_Description: 'string', Persona_2_Title: 'string', Persona_2_Description: 'string', Persona_3_Title: 'string', Persona_3_Description: 'string' }, image_ids: {} } },
    modular_row_id_staging: '',
    modular_row_id_production: '',
  },
];

async function seed() {
  console.log('=== Seeding section_templates ===');
  for (const template of SECTION_TEMPLATES) {
    const fields: FieldSet = {
      section_name: template.section_name,
      order: template.order,
      copy_instructions: template.copy_instructions,
      writing_guidelines: template.writing_guidelines,
      json_schema: JSON.stringify(template.json_schema, null, 2),
      modular_row_id_staging: template.modular_row_id_staging,
      modular_row_id_production: template.modular_row_id_production,
    };
    await new Promise<void>((resolve, reject) => {
      base('section_templates').create([{ fields }], (err) => {
        if (err) return reject(err);
        resolve();
      });
    });
    console.log(`  Created: ${template.section_name} (order ${template.order})`);
  }
  console.log('=== Seeding complete — 9 records created ===');
}

seed().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});
