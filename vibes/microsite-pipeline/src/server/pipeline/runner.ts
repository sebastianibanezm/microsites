import fs from 'fs/promises';
import path from 'path';
import { updateJob, getJob } from './airtable-jobs';
import { appendLog, StepLogger } from './log-store';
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

async function step<T>(ctx: JobContext, stepName: string, fn: (log: StepLogger) => Promise<T>): Promise<T> {
  const log: StepLogger = (level, message) =>
    appendLog(ctx.job_id, { step: stepName, timestamp: new Date().toISOString(), message, level });
  await updateJob(ctx.job_id, { current_step: stepName });
  log('info', `Starting ${stepName}`);
  try {
    const result = await fn(log);
    log('success', `Completed ${stepName}`);
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log('error', msg);
    throw err;
  }
}

export async function runPipeline(ctx: JobContext): Promise<void> {
  await updateJob(ctx.job_id, { status: 'running', current_step: 'starting' });

  try {
    const [intelligenceA, intelligenceB] = await Promise.all([
      step(ctx, 'account_plan_analysis', (log) => runAccountPlanAnalysis(ctx, log)),
      step(ctx, 'web_research', (log) => runWebResearch(ctx, log)),
    ]);
    Object.assign(ctx, intelligenceA, intelligenceB);

    Object.assign(ctx, await step(ctx, 'company_report', (log) => runCompanyReport(ctx, log)));

    const assetResults = await Promise.all([
      step(ctx, 'hero_image', (log) => runHeroImage(ctx, log)),
      step(ctx, 'exec_quote', (log) => runExecQuote(ctx, log)),
      step(ctx, 'customer_quote', (log) => runCustomerQuote(ctx, log)),
      step(ctx, 'case_studies', (log) => runCaseStudies(ctx, log)),
      step(ctx, 'logo_compositing', (log) => runLogoCompositing(ctx, log)),
      step(ctx, 'cta_selection', (log) => runCtaSelection(ctx, log)),
    ]);
    for (const result of assetResults) Object.assign(ctx, result);

    Object.assign(ctx, await step(ctx, 'copy_generation', (log) => runCopyGeneration(ctx, log)));
    Object.assign(ctx, await step(ctx, 'image_selection', (log) => runImageSelection(ctx, log)));
    Object.assign(ctx, await step(ctx, 'build_trigger', (log) => runBuildTrigger(ctx, log)));

    await updateJob(ctx.job_id, { status: 'completed', result_url: ctx.staging_url });

    await fireCallback(ctx);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    let job: Awaited<ReturnType<typeof getJob>> = null;
    try { job = await getJob(ctx.job_id); } catch { /* ignore */ }
    const stepName = job?.current_step ?? 'pipeline';
    appendLog(ctx.job_id, { step: stepName, timestamp: new Date().toISOString(), message: `Fatal: ${msg}`, level: 'error' });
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
