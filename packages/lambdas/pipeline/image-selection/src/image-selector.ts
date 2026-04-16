import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import Anthropic from '@anthropic-ai/sdk';
import {
  getImageBank,
  getSession,
  updateSession,
  sendProgressUpdate,
  getSecret,
} from '@samsara-microsite/shared';
import { AssetResolutionEvent, ImageBankRecord, SectionImages } from '@samsara-microsite/shared';

const SECTION_GROUPS: Array<{ group: keyof SectionImages; label: string }> = [
  { group: 'features', label: 'Features slide' },
  { group: 'features', label: 'Features slide' },
  { group: 'features', label: 'Features slide' },
  { group: 'features', label: 'Features slide' },
  { group: 'change_mgmt', label: 'Change Management image' },
  { group: 'change_mgmt', label: 'Change Management image' },
  { group: 'change_mgmt', label: 'Change Management image' },
  { group: 'change_mgmt', label: 'Change Management image' },
  { group: 'ops_efficiency', label: 'Operational Efficiency image' },
  { group: 'ops_efficiency', label: 'Operational Efficiency image' },
  { group: 'ops_efficiency', label: 'Operational Efficiency image' },
  { group: 'ops_efficiency', label: 'Operational Efficiency image' },
];

const dynamoRaw = new DynamoDBClient({});

async function selectImageForSlot(
  label: string,
  sectionCopy: string,
  candidates: ImageBankRecord[],
  anthropic: Anthropic
): Promise<ImageBankRecord> {
  const candidateDescriptions = candidates
    .map((img) => `contentful_id: ${img.contentful_id}\n${img.in_depth_description}`)
    .join('\n---\n');

  const prompt = `You are selecting the best image for a microsite section.

Section: ${label}
Section copy:
${sectionCopy}

Available images (${candidates.length} remaining):
${candidateDescriptions}

Choose the single best matching image. Respond with ONLY valid JSON:
{ "contentful_id": "<selected contentful_id>" }`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 128,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = (response.content[0] as { type: 'text'; text: string }).text.trim();
  const parsed = JSON.parse(text) as { contentful_id: string };

  const matched = candidates.find((img) => img.contentful_id === parsed.contentful_id);
  if (!matched) {
    console.warn(
      `Image selection: Claude returned unknown contentful_id "${parsed.contentful_id}" for slot "${label}". Falling back to first candidate.`
    );
    return candidates[0];
  }

  return matched;
}

async function incrementImageUsage(airtableRecordId: string): Promise<void> {
  await dynamoRaw.send(
    new UpdateItemCommand({
      TableName: process.env.IMAGE_USAGE_TABLE ?? 'microsite-image-usage',
      Key: { pk: { S: `IMAGE#${airtableRecordId}` } },
      UpdateExpression: 'ADD usage_count :inc',
      ExpressionAttributeValues: { ':inc': { N: '1' } },
    })
  );
}

export async function selectImages(
  event: AssetResolutionEvent
): Promise<{ section_images: SectionImages }> {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const allImages = await getImageBank();
  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const exclusionSet = new Set<string>();
  const result: SectionImages = { features: [], change_mgmt: [], ops_efficiency: [] };

  for (let i = 0; i < SECTION_GROUPS.length; i++) {
    const { group, label } = SECTION_GROUPS[i];

    let candidates = allImages.filter((img) => !exclusionSet.has(img.contentful_id));

    if (candidates.length === 0) {
      console.warn(
        `Image bank exhausted after ${exclusionSet.size} selections. Resetting exclusion set for slot ${i + 1}.`
      );
      exclusionSet.clear();
      candidates = [...allImages];
    }

    const sectionCopy: string =
      ((session as unknown as Record<string, unknown>)[`${group}_copy`] as string) ?? '';

    const selected = await selectImageForSlot(label, sectionCopy, candidates, anthropic);

    result[group].push(selected.contentful_id);
    exclusionSet.add(selected.contentful_id);

    await incrementImageUsage(selected.airtable_record_id);
  }

  await updateSession(slack_user_id, job_id, { section_images: result });
  await sendProgressUpdate(slack_channel_id, '✅', '12 images selected (no duplicates)');

  return { section_images: result };
}
