import request from 'supertest';
import { app } from '../index';
import { v4 as uuidv4 } from 'uuid';

jest.mock('uuid', () => ({ v4: jest.fn().mockReturnValue('mock-uuid') }));
jest.mock('../pipeline/airtable-jobs', () => ({
  createJob: jest.fn().mockResolvedValue(undefined),
  getJob: jest.fn().mockResolvedValue({
    job_id: 'mock-uuid', status: 'running', current_step: 'web_research', result_url: null, error: null,
  }),
}));
jest.mock('../pipeline/runner', () => ({ runPipeline: jest.fn().mockResolvedValue(undefined) }));
jest.mock('fs/promises', () => ({
  mkdir: jest.fn().mockResolvedValue(undefined),
  writeFile: jest.fn().mockResolvedValue(undefined),
  rm: jest.fn().mockResolvedValue(undefined),
}));

const validBody = {
  account_name: 'Acme Corp',
  exec_sponsor: 'Jane Doe',
  pdf_base64: Buffer.from('fake-pdf').toString('base64'),
  logo_base64: Buffer.from('fake-png').toString('base64'),
};

describe('POST /api/run', () => {
  beforeAll(() => { process.env.API_KEY = 'test-secret'; });

  it('returns 202 with job_id', async () => {
    const res = await request(app)
      .post('/api/run')
      .set('X-Api-Key', 'test-secret')
      .send(validBody);
    expect(res.status).toBe(202);
    expect(res.body.job_id).toBe('mock-uuid');
  });

  it('returns 400 when account_name is missing', async () => {
    const { account_name, ...rest } = validBody;
    const res = await request(app)
      .post('/api/run')
      .set('X-Api-Key', 'test-secret')
      .send(rest);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('account_name');
  });

  it('returns 400 when pdf_base64 is missing', async () => {
    const { pdf_base64, ...rest } = validBody;
    const res = await request(app)
      .post('/api/run')
      .set('X-Api-Key', 'test-secret')
      .send(rest);
    expect(res.status).toBe(400);
  });

  it('returns 400 when logo_base64 is missing', async () => {
    const { logo_base64, ...rest } = validBody;
    const res = await request(app)
      .post('/api/run')
      .set('X-Api-Key', 'test-secret')
      .send(rest);
    expect(res.status).toBe(400);
  });

  it('returns 400 when exec_sponsor is missing', async () => {
    const { exec_sponsor, ...rest } = validBody;
    const res = await request(app)
      .post('/api/run')
      .set('X-Api-Key', 'test-secret')
      .send(rest);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('exec_sponsor');
  });

  it('returns 400 when pdf_base64 exceeds 20MB', async () => {
    // Create a buffer just over 20MB
    const oversizedPdf = Buffer.alloc(20 * 1024 * 1024 + 1).toString('base64');
    const res = await request(app)
      .post('/api/run')
      .set('X-Api-Key', 'test-secret')
      .send({ ...validBody, pdf_base64: oversizedPdf });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('20MB');
  });

  it('returns 400 when logo_base64 exceeds 5MB', async () => {
    const oversizedLogo = Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64');
    const res = await request(app)
      .post('/api/run')
      .set('X-Api-Key', 'test-secret')
      .send({ ...validBody, logo_base64: oversizedLogo });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('5MB');
  });
});

describe('GET /api/status/:jobId', () => {
  beforeAll(() => { process.env.API_KEY = 'test-secret'; });

  it('returns job state for known job', async () => {
    const res = await request(app)
      .get('/api/status/mock-uuid')
      .set('X-Api-Key', 'test-secret');
    expect(res.status).toBe(200);
    expect(res.body.job_id).toBe('mock-uuid');
    expect(res.body.status).toBe('running');
    expect(res.body.current_step).toBe('web_research');
  });

  it('returns 404 for unknown job', async () => {
    const { getJob } = require('../pipeline/airtable-jobs');
    getJob.mockResolvedValueOnce(null);
    const res = await request(app)
      .get('/api/status/unknown-id')
      .set('X-Api-Key', 'test-secret');
    expect(res.status).toBe(404);
  });
});

describe('GET /healthz', () => {
  it('returns 200 with status ok', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('X-Api-Key auth', () => {
  beforeAll(() => { process.env.API_KEY = 'test-secret'; });

  it('returns 401 when X-Api-Key is missing', async () => {
    const res = await request(app).get('/api/status/any-id');
    expect(res.status).toBe(401);
  });

  it('returns 401 when X-Api-Key is wrong', async () => {
    const res = await request(app)
      .get('/api/status/any-id')
      .set('X-Api-Key', 'wrong-key');
    expect(res.status).toBe(401);
  });

  it('does not require auth on /healthz', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
  });
});
