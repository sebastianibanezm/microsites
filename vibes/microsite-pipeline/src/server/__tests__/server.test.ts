import request from 'supertest';
import { app } from '../index';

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
