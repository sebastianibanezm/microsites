/**
 * Integration tests — require live Airtable credentials.
 * Run with: npm run test:integration
 * Skipped automatically when AIRTABLE_API_TOKEN or AIRTABLE_BASE_ID env vars are absent.
 */

import {
  getImageBank,
  getQuotes,
  getCaseStudies,
  getHeroImage,
  getExecutiveQuotes,
  getSectionTemplates,
} from '../../airtable-client';

const SKIP = !process.env.AIRTABLE_API_TOKEN || !process.env.AIRTABLE_BASE_ID;

(SKIP ? describe.skip : describe)('Airtable client (integration)', () => {
  it('getImageBank returns ≥200 records, all with contentful_id, sorted by specificity desc', async () => {
    const records = await getImageBank();
    expect(records.length).toBeGreaterThanOrEqual(200);
    expect(records.every(r => r.contentful_id !== '')).toBe(true);
    for (let i = 0; i < records.length - 1; i++) {
      expect(records[i].specificity ?? 0).toBeGreaterThanOrEqual(records[i + 1].specificity ?? 0);
    }
  }, 30000);

  it('getQuotes returns ≥90 records, all with contentful_id', async () => {
    const records = await getQuotes();
    expect(records.length).toBeGreaterThanOrEqual(90);
    expect(records.every(r => r.contentful_id !== '')).toBe(true);
  }, 30000);

  it('getCaseStudies returns ≥50 records, all with 3 contentful IDs', async () => {
    const records = await getCaseStudies();
    expect(records.length).toBeGreaterThanOrEqual(50);
    expect(records.every(r => r.contentful_id_image && r.contentful_id_logo && r.contentful_id_logo_hover)).toBe(true);
  }, 30000);

  it('getHeroImage returns correct record for Transportation + en', async () => {
    const record = await getHeroImage('Transportation', 'en');
    expect(record).not.toBeNull();
    expect(record!.contentful_id).toBeTruthy();
  }, 10000);

  it('getHeroImage returns null for unknown industry', async () => {
    const record = await getHeroImage('UnknownIndustry99', 'en');
    expect(record).toBeNull();
  }, 10000);

  it('getExecutiveQuotes returns 8 records', async () => {
    const records = await getExecutiveQuotes();
    expect(records).toHaveLength(8);
    expect(records.every(r => r.quote_text !== '')).toBe(true);
  }, 10000);

  it('getSectionTemplates returns 9 records sorted by order, json_schema is parsed object', async () => {
    const records = await getSectionTemplates();
    expect(records).toHaveLength(9);
    expect(records[0].order).toBe(1);
    expect(records[8].order).toBe(9);
    expect(typeof records[0].json_schema).toBe('object');
  }, 10000);
});
