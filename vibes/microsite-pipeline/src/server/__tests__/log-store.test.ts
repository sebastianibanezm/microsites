import { appendLog, getLogs, clearLogs } from '../pipeline/log-store';
import request from 'supertest';
import { app } from '../index';

beforeEach(() => {
  clearLogs();
  process.env.API_KEY = 'test-secret';
});

describe('getLogs', () => {
  it('returns empty array for unknown jobId', () => {
    expect(getLogs('unknown')).toEqual([]);
  });

  it('returns entries in insertion order', () => {
    appendLog('j1', { step: 'web_research', timestamp: '2026-04-22T09:00:01Z', message: 'start', level: 'info' });
    appendLog('j1', { step: 'web_research', timestamp: '2026-04-22T09:00:05Z', message: 'done', level: 'success' });
    const logs = getLogs('j1');
    expect(logs).toHaveLength(2);
    expect(logs[0].message).toBe('start');
    expect(logs[1].message).toBe('done');
  });

  it('keeps jobs isolated', () => {
    appendLog('j1', { step: 'web_research', timestamp: '2026-04-22T09:00:01Z', message: 'j1', level: 'info' });
    appendLog('j2', { step: 'company_report', timestamp: '2026-04-22T09:00:02Z', message: 'j2', level: 'info' });
    expect(getLogs('j1')).toHaveLength(1);
    expect(getLogs('j2')).toHaveLength(1);
  });

  it('caps per-job entries at 2000, dropping oldest', () => {
    for (let i = 0; i < 2001; i++) {
      appendLog('j1', { step: 'copy_generation', timestamp: '2026-04-22T09:00:00Z', message: `msg-${i}`, level: 'info' });
    }
    const logs = getLogs('j1');
    expect(logs).toHaveLength(2000);
    expect(logs[0].message).toBe('msg-1');
    expect(logs[1999].message).toBe('msg-2000');
  });
});

describe('GET /api/logs/:jobId', () => {
  it('returns 401 without API key', async () => {
    const res = await request(app).get('/api/logs/j1');
    expect(res.status).toBe(401);
  });

  it('returns empty array for unknown job', async () => {
    const res = await request(app)
      .get('/api/logs/unknown-job')
      .set('X-Api-Key', 'test-secret');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns log entries written by appendLog', async () => {
    appendLog('j99', { step: 'web_research', timestamp: '2026-04-22T09:00:01Z', message: 'hello', level: 'info' });
    const res = await request(app)
      .get('/api/logs/j99')
      .set('X-Api-Key', 'test-secret');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].message).toBe('hello');
  });
});
