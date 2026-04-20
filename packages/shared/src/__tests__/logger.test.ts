import { createLogger } from '../logger';

describe('createLogger', () => {
  let stdoutSpy: jest.SpyInstance;

  beforeEach(() => {
    stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
  });

  const ctx = { job_id: 'job-123', slack_user_id: 'U123', phase: 'intelligence' };

  it('writes a JSON line for info with data', () => {
    const logger = createLogger(ctx);
    logger.info('test message', { key: 'value' });
    const line = JSON.parse(stdoutSpy.mock.calls[0][0] as string);
    expect(line.level).toBe('info');
    expect(line.message).toBe('test message');
    expect(line.job_id).toBe('job-123');
    expect(line.slack_user_id).toBe('U123');
    expect(line.phase).toBe('intelligence');
    expect(line.data).toEqual({ key: 'value' });
    expect(new Date(line.timestamp).toISOString()).toBe(line.timestamp);
  });

  it('omits data field when not provided', () => {
    const logger = createLogger(ctx);
    logger.warn('no data');
    const line = JSON.parse(stdoutSpy.mock.calls[0][0] as string);
    expect(line.data).toBeUndefined();
    expect(line.level).toBe('warn');
  });

  it('writes error level correctly', () => {
    const logger = createLogger(ctx);
    logger.error('something broke', { attempt: 2 });
    const line = JSON.parse(stdoutSpy.mock.calls[0][0] as string);
    expect(line.level).toBe('error');
    expect(line.data).toEqual({ attempt: 2 });
  });

  it('timestamp is valid ISO 8601', () => {
    const logger = createLogger(ctx);
    logger.info('ts check');
    const line = JSON.parse(stdoutSpy.mock.calls[0][0] as string);
    expect(() => new Date(line.timestamp).toISOString()).not.toThrow();
  });
});
