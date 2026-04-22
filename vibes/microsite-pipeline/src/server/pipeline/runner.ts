import fs from 'fs/promises';
import path from 'path';
import { updateJob, getJob } from './airtable-jobs';
import { appendLog } from './log-store';
import { runAccountPlanAnalysis } from './steps/account-plan-analysis';
import { runWebResearch } from './steps/web-research';
import { runCompanyReport } from './steps/company-report';
import { runHeroImage } from './steps/hero-image';
import { runExecQuote } from './steps/exec-quote';
import { runCustomerQuote } from './steps/customer-quote';
import { runCaseStudies } from './steps/case-studies';
import { runLogoCompositing } from './steps/logo-compositing';
import { runCtaSelection } from './steps/cta-selection';
import { runCopyGeneration } from './steps/copy-generation';
import { runImageSelection } from './steps/image-selection';
import { runBuildTrigger } from './steps/build-trigger';

export interface JobContext {
  job_id: string;
  account_name: string;
  exec_sponsor: string;
  pdf_path: string;
  logo_path: string;
  account_plan_summary?: unknown;
  web_research_summary?: string;
  samsaragpt_response?: unknown;
  company_report?: unknown;
  hero_image_contentful_id?: string;
  exec_quote?: { text: string; contentful_id: string };
  customer_quote_contentful_id?: string;
  case_studies?: unknown[];
  logo_asset_id?: string;
  generated_sections?: unknown[];
  section_images?: unknown;
  cta_text?: string;
  cta_url?: string;
  staging_url?: string;
}

async function step<T>(ctx: JobContext, stepName: string, fn: () => Promise<T>): Promise<T> {
  await updateJob(ctx.job_id, { current_step: stepName });
  appendLog(ctx.job_id, {
    step: stepName,
    timestamp: new Date().toISOString(),
    message: `Starting ${stepName}`,
    level: 'info',
  });
  try {
    const result = await fn();
    appendLog(ctx.job_id, {
      step: stepName,
      timestamp: new Date().toISOString(),
      message: `Completed ${stepName}`,
      level: 'success',
    });
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendLog(ctx.job_id, {
      step: stepName,
      timestamp: new Date().toISOString(),
      message: msg,
      level: 'error',
    });
    throw err;
  }
}

export async function runPipeline(ctx: JobContext): Promise<void> {
  await updateJob(ctx.job_id, { status: 'running', current_step: 'starting' });

  try {
    const [intelligenceA, intelligenceB] = await Promise.all([
      step(ctx, 'account_plan_analysis', () => runAccountPlanAnalysis(ctx)),
      step(ctx, 'web_research', () => runWebResearch(ctx)),
    ]);
    Object.assign(ctx, intelligenceA, intelligenceB);

    Object.assign(ctx, await step(ctx, 'company_report', () => runCompanyReport(ctx)));

    const assetResults = await Promise.all([
      step(ctx, 'hero_image', () => runHeroImage(ctx)),
      step(ctx, 'exec_quote', () => runExecQuote(ctx)),
      step(ctx, 'customer_quote', () => runCustomerQuote(ctx)),
      step(ctx, 'case_studies', () => runCaseStudies(ctx)),
      step(ctx, 'logo_compositing', () => runLogoCompositing(ctx)),
      step(ctx, 'cta_selection', () => runCtaSelection(ctx)),
    ]);
    for (const result of assetResults) Object.assign(ctx, result);

    Object.assign(ctx, await step(ctx, 'copy_generation', () => runCopyGeneration(ctx)));
    Object.assign(ctx, await step(ctx, 'image_selection', () => runImageSelection(ctx)));
    Object.assign(ctx, await step(ctx, 'build_trigger', () => runBuildTrigger(ctx)));

    await updateJob(ctx.job_id, { status: 'completed', result_url: ctx.staging_url });

    await fireCallback(ctx);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    let job: Awaited<ReturnType<typeof getJob>> = null;
    try { job = await getJob(ctx.job_id); } catch { /* ignore */ }
    const stepName = job?.current_step ?? 'unknown';
    await updateJob(ctx.job_id, { status: 'failed', error: `${stepName}: ${msg}` });
    await fireCallback(ctx, msg);
  } finally {
    await fs.rm(path.dirname(ctx.pdf_path), { recursive: true, force: true }).catch(() => {});
  }
}

async function fireCallback(ctx: JobContext, error?: string): Promise<void> {
  let job: Awaited<ReturnType<typeof getJob>> = null;
  try { job = await getJob(ctx.job_id); } catch { /* ignore */ }
  const callbackUrl = job?.callback_url;
  if (!callbackUrl) return;
  try {
    await fetch(callbackUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        job_id: ctx.job_id,
        result_url: ctx.staging_url ?? null,
        error: error ?? null,
      }),
    });
  } catch {
    // callback failure is non-fatal
  }
}
