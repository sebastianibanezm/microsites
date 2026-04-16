/**
 * One-time migration script.
 * Reads from the old Airtable base (appTpFVLZiUx9cPuL) and writes to the new one.
 *
 * Usage:
 *   OLD_BASE_ID=appTpFVLZiUx9cPuL \
 *   NEW_BASE_ID=appXXXXXXXXXXXXXX \
 *   AIRTABLE_API_TOKEN=patXXXXXX \
 *   ts-node packages/scripts/migrate-airtable.ts
 */

import Airtable, { FieldSet, Base } from 'airtable';

const OLD_BASE_ID = process.env.OLD_BASE_ID!;
const NEW_BASE_ID = process.env.NEW_BASE_ID!;
const TOKEN = process.env.AIRTABLE_API_TOKEN!;

if (!OLD_BASE_ID || !NEW_BASE_ID || !TOKEN) {
  console.error('Missing required env vars: OLD_BASE_ID, NEW_BASE_ID, AIRTABLE_API_TOKEN');
  process.exit(1);
}

const airtable = new Airtable({ apiKey: TOKEN });
const oldBase = airtable.base(OLD_BASE_ID);
const newBase = airtable.base(NEW_BASE_ID);

type AirtableRecord = Airtable.Record<FieldSet>;

async function fetchAll(base: Base, tableId: string): Promise<AirtableRecord[]> {
  return new Promise((resolve, reject) => {
    const all: AirtableRecord[] = [];
    base(tableId)
      .select()
      .eachPage(
        (records, next) => { records.forEach(r => all.push(r)); next(); },
        (err) => (err ? reject(err) : resolve(all))
      );
  });
}

async function batchCreate(base: Base, tableName: string, records: FieldSet[]): Promise<void> {
  for (let i = 0; i < records.length; i += 10) {
    const chunk = records.slice(i, i + 10);
    await new Promise<void>((resolve, reject) => {
      base(tableName).create(
        chunk.map((fields) => ({ fields })),
        (err) => (err ? reject(err) : resolve())
      );
    });
    console.log(`  Created records ${i + 1}–${Math.min(i + 10, records.length)} of ${records.length}`);
  }
}

async function migrateImageBank() {
  console.log('\n[image_bank] Fetching from old base (tbleGIgmZvNb8IHxT)...');
  const raw = await fetchAll(oldBase, 'tbleGIgmZvNb8IHxT');
  const filtered = raw.filter((r) => !!r.fields['contentful_id']);
  console.log(`  Found ${raw.length} total, ${filtered.length} with contentful_id`);
  const mapped: FieldSet[] = filtered.map((r) => ({
    name: r.fields['name'] ?? '',
    description: r.fields['description'] ?? '',
    in_depth_description: r.fields['in_depth_description'] ?? '',
    contentful_id: r.fields['contentful_id'],
    batch: r.fields['batch'] ?? '',
    specificity: r.fields['specificity'] ?? 0,
    tags: r.fields['tags'] ?? [],
  }));
  console.log(`  Writing ${mapped.length} records to new base...`);
  await batchCreate(newBase, 'image_bank', mapped);
  console.log('[image_bank] Done.');
}

async function migrateQuotes() {
  console.log('\n[quotes] Fetching from old base (tblQRnb4bj6IjcSlO)...');
  const raw = await fetchAll(oldBase, 'tblQRnb4bj6IjcSlO');
  const filtered = raw.filter(
    (r) => !!r.fields['contentful_id'] && !r.fields['is_executive_quote']
  );
  console.log(`  Found ${raw.length} total, ${filtered.length} customer quotes with contentful_id`);
  const mapped: FieldSet[] = filtered.map((r) => ({
    quote_text: r.fields['quote_text'] ?? '',
    company: r.fields['company'] ?? '',
    industry: r.fields['industry'] ?? '',
    segment: r.fields['segment'] ?? '',
    country: r.fields['country'] ?? '',
    contentful_id: r.fields['contentful_id'],
  }));
  console.log(`  Writing ${mapped.length} records to new base...`);
  await batchCreate(newBase, 'quotes', mapped);
  console.log('[quotes] Done.');
}

async function migrateExecutiveQuotes() {
  console.log('\n[executive_quotes] Fetching from old base (tblQRnb4bj6IjcSlO)...');
  const raw = await fetchAll(oldBase, 'tblQRnb4bj6IjcSlO');
  const filtered = raw.filter(
    (r) => !!r.fields['is_executive_quote'] || !!r.fields['executive_name']
  );
  console.log(`  Found ${filtered.length} executive quotes`);
  const mapped: FieldSet[] = filtered.map((r) => ({
    name: r.fields['name'] ?? r.fields['executive_name'] ?? '',
    title: r.fields['title'] ?? r.fields['executive_title'] ?? '',
    theme: r.fields['theme'] ?? '',
    quote_text: r.fields['quote_text'] ?? '',
  }));
  console.log(`  Writing ${mapped.length} records to new base...`);
  await batchCreate(newBase, 'executive_quotes', mapped);
  console.log('[executive_quotes] Done.');
}

async function migrateCaseStudies() {
  console.log('\n[case_studies] Fetching from old base (tblTwTO9nNUprPnUw)...');
  const raw = await fetchAll(oldBase, 'tblTwTO9nNUprPnUw');
  const filtered = raw.filter(
    (r) =>
      !!r.fields['contentful_id_image'] &&
      !!r.fields['contentful_id_logo'] &&
      !!r.fields['contentful_id_logo_hover']
  );
  console.log(`  Found ${raw.length} total, ${filtered.length} with all 3 contentful IDs`);
  const mapped: FieldSet[] = filtered.map((r) => ({
    company: r.fields['company'] ?? '',
    metric_title: r.fields['metric_title'] ?? '',
    metric_value: r.fields['metric_value'] ?? '',
    url: r.fields['url'] ?? '',
    contentful_id_image: r.fields['contentful_id_image'],
    contentful_id_logo: r.fields['contentful_id_logo'],
    contentful_id_logo_hover: r.fields['contentful_id_logo_hover'],
    industry: r.fields['industry'] ?? '',
    segment: r.fields['segment'] ?? '',
  }));
  console.log(`  Writing ${mapped.length} records to new base...`);
  await batchCreate(newBase, 'case_studies', mapped);
  console.log('[case_studies] Done.');
}

async function migrateHeroImages() {
  console.log('\n[hero_images] Fetching from old base (tbl1U80ux8AYh6Y65)...');
  const raw = await fetchAll(oldBase, 'tbl1U80ux8AYh6Y65');
  console.log(`  Found ${raw.length} records`);
  const mapped: FieldSet[] = raw.map((r) => ({
    industry: r.fields['industry'] ?? '',
    language: r.fields['language'] ?? '',
    contentful_id: r.fields['contentful_id'] ?? '',
  }));
  console.log(`  Writing ${mapped.length} records to new base...`);
  await batchCreate(newBase, 'hero_images', mapped);
  console.log('[hero_images] Done.');
}

async function main() {
  console.log('=== Airtable Migration ===');
  console.log(`Old base: ${OLD_BASE_ID}`);
  console.log(`New base: ${NEW_BASE_ID}`);
  await migrateImageBank();
  await migrateQuotes();
  await migrateExecutiveQuotes();
  await migrateCaseStudies();
  await migrateHeroImages();
  console.log('\n=== Migration complete ===');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
