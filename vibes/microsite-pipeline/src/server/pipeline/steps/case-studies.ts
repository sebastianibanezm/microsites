import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { getCaseStudies } from '@samsara-microsite/shared';

export async function runCaseStudies(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  log('info', 'Fetching case studies from Airtable');
  const all = await getCaseStudies(log);
  const valid = all.filter(
    (cs: any) => cs.contentful_id_image && cs.contentful_id_logo && cs.contentful_id_logo_hover
  );
  if (valid.length === 0) throw new Error('No valid case studies in Airtable');
  log('info', `${valid.length} valid case studies — selecting 3 best`);

  const anthropic = new Anthropic();
  const listText = valid
    .map((cs: any, i: number) => `[${i + 1}] ${cs.title ?? cs.company}: ${(cs.text ?? cs.metric_title)?.slice(0, 100)}`)
    .join('\n');
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 32,
    messages: [{
      role: 'user',
      content: `Pick 3 case study numbers (comma-separated) most relevant to ${report.account_name} (${report.industry}):\n\n${listText}`,
    }],
  });
  const picks = (response.content[0] as any).text
    .split(',')
    .map((s: string) => parseInt(s.trim(), 10) - 1)
    .filter((i: number) => i >= 0 && i < valid.length)
    .slice(0, 3);
  if (picks.length < 3) {
    // Fill remaining slots with first unused valid entries
    for (let i = 0; i < valid.length && picks.length < 3; i++) {
      if (!picks.includes(i)) picks.push(i);
    }
  }
  const case_studies = picks.map((i: number) => valid[i]);
  log('info', '3 case studies selected');
  return { case_studies };
}
