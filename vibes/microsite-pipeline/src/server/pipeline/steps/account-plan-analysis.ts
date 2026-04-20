import fs from 'fs/promises';
import type { JobContext } from '../runner';

// Module paths are outside rootDir so we use string variables to bypass TS module resolution.
// At runtime Node resolves them correctly; in tests they are mocked via jest.mock with { virtual: true }.
const PLAN_ANALYZER_MODULE =
  '../../../../../../packages/lambdas/pipeline/intelligence/account-plan-analysis/src/plan-analyzer';

export async function runAccountPlanAnalysis(ctx: JobContext): Promise<Partial<JobContext>> {
  // Dynamic imports bypass the Lambda handler (which calls getSecret/getSession/S3)
  // and call the core business logic directly
  const pdfParse = (await import('pdf-parse')).default;

  // Read PDF from local /tmp path instead of S3
  const pdfBuffer = await fs.readFile(ctx.pdf_path);
  const { text } = await pdfParse(pdfBuffer);

  // Import and call the core analyzer directly
  const { analyzePlan } = await import(PLAN_ANALYZER_MODULE);

  const account_plan_summary = await analyzePlan(text, ctx.account_name);
  return { account_plan_summary };
}
