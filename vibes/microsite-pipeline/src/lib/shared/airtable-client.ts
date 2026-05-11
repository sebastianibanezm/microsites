import Airtable, { FieldSet, Base } from 'airtable';
import AirtableRecord from 'airtable/lib/record';
import {
  AirtableSectionTemplateRecord,
  AirtableRequestRecord,
  HeroImage,
  ExecutiveQuote,
  CustomerQuote,
  CaseStudy,
  ImageBankRecord,
  SectionTemplate,
} from './types';
import { getSecret } from './secrets';
import type { StepLogger } from '../../server/pipeline/log-store';

let _client: Base | null = null;

async function getClient(): Promise<Base> {
  if (_client) return _client;
  const { api_key, base_id } = await getSecret('microsite/airtable');
  const airtable = new Airtable({ apiKey: api_key });
  _client = airtable.base(base_id);
  return _client;
}

function fetchAll(
  base: Base,
  tableName: string,
  options: Airtable.SelectOptions<FieldSet> = {}
): Promise<AirtableRecord<FieldSet>[]> {
  return new Promise((resolve, reject) => {
    const results: AirtableRecord<FieldSet>[] = [];
    base(tableName)
      .select(options)
      .eachPage(
        (records, fetchNextPage) => {
          results.push(...records);
          fetchNextPage();
        },
        (err) => {
          if (err) reject(err);
          else resolve(results);
        }
      );
  });
}

export async function getImageBank(log?: StepLogger): Promise<ImageBankRecord[]> {
  log?.('info', 'Fetching image_bank from Airtable');
  const base = await getClient();
  const records = await fetchAll(base, 'image_bank', {
    sort: [{ field: 'specificity', direction: 'desc' }],
  });
  const results = records
    .filter((r) => !!r.fields['contentful_id'])
    .map((r) => ({
      airtable_record_id: r.id,
      name: String(r.fields['name'] ?? ''),
      description: String(r.fields['description'] ?? ''),
      in_depth_description: String(r.fields['in_depth_description'] ?? ''),
      contentful_id: String(r.fields['contentful_id']),
      batch: String(r.fields['batch'] ?? '') || undefined,
      specificity: r.fields['specificity'] != null ? Number(r.fields['specificity']) : undefined,
    }));
  log?.('info', `image_bank loaded — ${results.length} records`);
  return results;
}

export async function getQuotes(log?: StepLogger): Promise<CustomerQuote[]> {
  log?.('info', 'Fetching quotes from Airtable');
  const base = await getClient();
  const records = await fetchAll(base, 'quotes');
  const results = records
    .filter((r) => !!r.fields['contentful_id'])
    .map((r) => ({
      airtable_record_id: r.id,
      quote_text: String(r.fields['quote_text'] ?? ''),
      company: String(r.fields['company'] ?? ''),
      industry: String(r.fields['industry'] ?? ''),
      segment: String(r.fields['segment'] ?? ''),
      country: String(r.fields['country'] ?? ''),
      contentful_id: String(r.fields['contentful_id']),
    }));
  log?.('info', `quotes loaded — ${results.length} records`);
  return results;
}

export async function getCaseStudies(log?: StepLogger): Promise<CaseStudy[]> {
  log?.('info', 'Fetching case_studies from Airtable');
  const base = await getClient();
  const records = await fetchAll(base, 'case_studies');
  const results = records
    .filter(
      (r) =>
        !!r.fields['contentful_id_image'] &&
        !!r.fields['contentful_id_logo'] &&
        !!r.fields['contentful_id_logo_hover']
    )
    .map((r) => ({
      airtable_record_id: r.id,
      company: String(r.fields['company'] ?? ''),
      metric_title: String(r.fields['metric_title'] ?? ''),
      metric_value: String(r.fields['metric_value'] ?? ''),
      url: String(r.fields['url'] ?? ''),
      contentful_id_image: String(r.fields['contentful_id_image']),
      contentful_id_logo: String(r.fields['contentful_id_logo']),
      contentful_id_logo_hover: String(r.fields['contentful_id_logo_hover']),
    }));
  log?.('info', `case_studies loaded — ${results.length} records`);
  return results;
}

export async function getHeroImage(
  industry: string,
  language: string,
  log?: StepLogger
): Promise<HeroImage | null> {
  log?.('info', 'Fetching hero_images from Airtable');
  const base = await getClient();
  const records = await fetchAll(base, 'hero_images', {
    filterByFormula: `AND({industry}="${industry}", {language}="${language}")`,
  });
  if (records.length === 0) {
    log?.('info', 'hero_images loaded — 0 records');
    return null;
  }
  log?.('info', `hero_images loaded — ${records.length} records`);
  const r = records[0];
  return {
    industry: String(r.fields['industry'] ?? ''),
    language: String(r.fields['language'] ?? ''),
    contentful_id: String(r.fields['contentful_id'] ?? ''),
  };
}

export async function getExecutiveQuotes(log?: StepLogger): Promise<ExecutiveQuote[]> {
  log?.('info', 'Fetching executive_quotes from Airtable');
  const base = await getClient();
  const records = await fetchAll(base, 'executive_quotes');
  const results = records.map((r) => ({
    name: String(r.fields['name'] ?? ''),
    theme: String(r.fields['theme'] ?? ''),
    quote_text: String(r.fields['quote_text'] ?? ''),
  }));
  log?.('info', `executive_quotes loaded — ${results.length} records`);
  return results;
}

export async function getSectionTemplates(log?: StepLogger): Promise<SectionTemplate[]> {
  log?.('info', 'Fetching section_templates from Airtable');
  const base = await getClient();
  const records = await fetchAll(base, 'section_templates', {
    sort: [{ field: 'order', direction: 'asc' }],
  });
  const results = records.map((r) => ({
    airtable_record_id: r.id,
    section_name: String(r.fields['section_name'] ?? ''),
    copy_instructions: String(r.fields['copy_instructions'] ?? ''),
    writing_guidelines: String(r.fields['writing_guidelines'] ?? ''),
    json_schema: String(r.fields['json_schema'] ?? '{}'),
    modular_row_id_staging: String(r.fields['modular_row_id_staging'] ?? ''),
    modular_row_id_production: String(r.fields['modular_row_id_production'] ?? ''),
  }));
  log?.('info', `section_templates loaded — ${results.length} records`);
  return results;
}

export async function createRequest(
  data: Omit<AirtableRequestRecord, 'id'>
): Promise<string> {
  const base = await getClient();
  return new Promise((resolve, reject) => {
    base('requests').create(
      [
        {
          fields: {
            account_name: data.account_name,
            requester_slack_id: data.requester_slack_id,
            status: data.status,
            staging_url: data.staging_url ?? '',
            created_at: data.created_at,
            completed_at: data.completed_at ?? '',
            job_id: data.job_id,
          },
        },
      ],
      (err: Error | null, records?: any) => {
        if (err || !records) return reject(err ?? new Error('No record returned'));
        resolve(records[0].id);
      }
    );
  });
}

export async function updateRequest(
  recordId: string,
  updates: Partial<Omit<AirtableRequestRecord, 'id'>>
): Promise<void> {
  const base = await getClient();
  return new Promise((resolve, reject) => {
    base('requests').update(
      [{ id: recordId, fields: updates as FieldSet }],
      (err: Error | null) => {
        if (err) return reject(err);
        resolve();
      }
    );
  });
}

/** Resets the cached client — for testing only. */
export function _resetClient(): void {
  _client = null;
}
