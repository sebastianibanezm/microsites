import express from 'express';

export const app = express();
app.use(express.json({ limit: '30mb' }));

app.get('/healthz', (_req, res) => {
  res.json({ status: 'ok' });
});

if (process.env.NODE_ENV !== 'test') {
  const port = process.env.PORT ?? 3000;
  app.listen(port, () => console.log(`microsite-pipeline vibe running on port ${port}`));
}
