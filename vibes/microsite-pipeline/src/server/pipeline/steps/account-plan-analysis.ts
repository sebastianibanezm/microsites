import fs from 'fs/promises';
import pdfParse from 'pdf-parse';
import { analyzePlan } from '../../../lib/intelligence/plan-analyzer';
import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';

export async function runAccountPlanAnalysis(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const pdfBuffer = await fs.readFile(ctx.pdf_path);
  log('info', `PDF loaded — ${(pdfBuffer.length / 1024).toFixed(0)} KB`);
  const { text } = await pdfParse(pdfBuffer);
  log('info', `PDF text extracted — ${text.length} chars`);
  const account_plan_summary = await analyzePlan(text, ctx.account_name, log);
  return { account_plan_summary };
}
