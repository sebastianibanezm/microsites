import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { getImageBank } from '@samsara-microsite/shared';

const SECTION_GROUPS = [
  { group: 'features' }, { group: 'features' }, { group: 'features' }, { group: 'features' },
  { group: 'change_mgmt' }, { group: 'change_mgmt' }, { group: 'change_mgmt' }, { group: 'change_mgmt' },
  { group: 'ops_efficiency' }, { group: 'ops_efficiency' }, { group: 'ops_efficiency' }, { group: 'ops_efficiency' },
] as const;

export async function runImageSelection(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const imageBank = await getImageBank(log);
  log('info', `Image bank loaded — ${imageBank.length} images available`);
  const report = ctx.company_report as Record<string, unknown>;
  const anthropic = new Anthropic();

  const section_images: Record<string, string[]> = {
    features: [],
    change_mgmt: [],
    ops_efficiency: [],
  };
  const usedIds = new Set<string>();
  const total = SECTION_GROUPS.length;

  for (const [i, slot] of SECTION_GROUPS.entries()) {
    log('info', `Selecting image for slot ${i + 1}/${total}`);
    const available = imageBank.filter((img) => !usedIds.has(img.contentful_id));
    if (available.length === 0) break;

    const listText = available
      .slice(0, 20)
      .map((img, idx) => `[${idx + 1}] ${img.description?.slice(0, 80) ?? ''}`)
      .join('\n');

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 8,
      messages: [{
        role: 'user',
        content: `Pick 1 image number for ${report?.account_name ?? ''} (${report?.industry ?? ''}):\n${listText}`,
      }],
    });

    const idx = parseInt((response.content[0] as { type: string; text: string }).text.trim(), 10) - 1;
    const chosen = available[Math.max(0, Math.min(idx, available.length - 1))];
    log('info', `Slot ${i + 1} — selected contentful id: ${chosen.contentful_id}`);
    section_images[slot.group].push(chosen.contentful_id);
    usedIds.add(chosen.contentful_id);
  }

  return { section_images };
}
