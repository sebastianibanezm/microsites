import fs from 'fs/promises';
import pdfParse from 'pdf-parse';
import { analyzePlan } from '../../../lib/intelligence/plan-analyzer';
import type { JobContext } from '../runner';

export async function runAccountPlanAnalysis(ctx: JobContext): Promise<Partial<JobContext>> {
  const pdfBuffer = await fs.readFile(ctx.pdf_path);
  const { text } = await pdfParse(pdfBuffer);
  const account_plan_summary = await analyzePlan(text, ctx.account_name);
  return { account_plan_summary };
}
