import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { requireApiKey } from './middleware/auth';
import { createJob, getJob } from './pipeline/airtable-jobs';
import { getLogs } from './pipeline/log-store';
import { runPipeline } from './pipeline/runner';

export const app = express();
app.use(express.json({ limit: '30mb' }));

app.get('/healthz', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api', requireApiKey);

const REQUIRED_FIELDS = ['account_name', 'exec_sponsor', 'pdf_base64', 'logo_base64'] as const;
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_LOGO_BYTES = 5 * 1024 * 1024;

app.post('/api/run', async (req, res) => {
  for (const field of REQUIRED_FIELDS) {
    if (!req.body[field]) {
      res.status(400).json({ error: `missing field: ${field}` });
      return;
    }
  }

  const pdfBuffer = Buffer.from(req.body.pdf_base64 as string, 'base64');
  const logoBuffer = Buffer.from(req.body.logo_base64 as string, 'base64');
  if (pdfBuffer.length > MAX_PDF_BYTES) { res.status(400).json({ error: 'pdf_base64 exceeds 20MB' }); return; }
  if (logoBuffer.length > MAX_LOGO_BYTES) { res.status(400).json({ error: 'logo_base64 exceeds 5MB' }); return; }

  const job_id = uuidv4();
  const tmpDir = `/tmp/${job_id}`;
  const pdf_path = path.join(tmpDir, 'account-plan.pdf');
  const logo_path = path.join(tmpDir, 'logo.png');

  await fs.mkdir(tmpDir, { recursive: true });
  await Promise.all([
    fs.writeFile(pdf_path, pdfBuffer),
    fs.writeFile(logo_path, logoBuffer),
  ]);

  await createJob({
    job_id,
    account_name: req.body.account_name as string,
    exec_sponsor: req.body.exec_sponsor as string,
    callback_url: req.body.callback_url as string | undefined,
  });

  // Fire and forget — pipeline runs async
  runPipeline({
    job_id,
    account_name: req.body.account_name as string,
    exec_sponsor: req.body.exec_sponsor as string,
    pdf_path,
    logo_path,
  }).catch(() => {});

  res.status(202).json({ job_id });
});

app.get('/api/status/:jobId', async (req, res) => {
  const job = await getJob(req.params.jobId);
  if (!job) { res.status(404).json({ error: 'job not found' }); return; }
  res.json({
    job_id: job.job_id,
    status: job.status,
    current_step: job.current_step ?? null,
    result_url: job.result_url ?? null,
    error: job.error ?? null,
  });
});

app.get('/api/logs/:jobId', (req, res) => {
  res.json(getLogs(req.params.jobId));
});

if (process.env.NODE_ENV !== 'test') {
  app.use(express.static(path.join(__dirname, '../../dist')));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(__dirname, '../../dist/index.html'));
  });
  const port = process.env.PORT ?? 3000;
  app.listen(port, () => console.log(`microsite-pipeline vibe running on port ${port}`));
}
