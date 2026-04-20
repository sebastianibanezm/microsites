import { withRetry } from '../retry';

describe('withRetry', () => {
  let stderrSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    jest.useRealTimers();
    stderrSpy.mockRestore();
  });

  it('returns immediately on first success', async () => {
    const fn = jest.fn().mockResolvedValue('ok');
    const result = await withRetry(fn, 3, 100);
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries and returns on eventual success', async () => {
    const fn = jest
      .fn()
      .mockRejectedValueOnce(new Error('fail 1'))
      .mockRejectedValueOnce(new Error('fail 2'))
      .mockResolvedValue('success');

    const resultPromise = withRetry(fn, 3, 100);
    await jest.runAllTimersAsync();
    const result = await resultPromise;
    expect(result).toBe('success');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('throws last error after maxAttempts', async () => {
    expect.assertions(2);
    const errorToThrow = new Error('always fails');
    const fn = jest.fn(() => Promise.reject(errorToThrow));

    const errors: unknown[] = [];
    const resultPromise = withRetry(fn, 3, 100).catch((err) => {
      errors.push(err);
    });
    await jest.runAllTimersAsync();
    await resultPromise;
    expect(errors[0]).toBe(errorToThrow);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('does not retry on first attempt success even with 0 delay', async () => {
    const fn = jest.fn().mockResolvedValue(42);
    const result = await withRetry(fn, 5, 0);
    expect(result).toBe(42);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
