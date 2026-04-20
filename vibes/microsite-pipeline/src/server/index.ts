import express from 'express';
import { requireApiKey } from './middleware/auth';

export const app = express();
app.use(express.json({ limit: '30mb' }));

app.get('/healthz', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api', requireApiKey);
// placeholder — replaced in Task 12 with the real handler
app.get('/api/status/:jobId', (_req, res) => res.status(404).json({ error: 'not found' }));

if (process.env.NODE_ENV !== 'test') {
  const port = process.env.PORT ?? 3000;
  app.listen(port, () => console.log(`microsite-pipeline vibe running on port ${port}`));
}
