function jitter(ms: number): number {
  return Math.round(ms * (0.9 + Math.random() * 0.2));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts: number,
  baseDelayMs: number
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        const waitMs = jitter(baseDelayMs * Math.pow(2, attempt - 1));
        process.stderr.write(
          `[retry] attempt ${attempt}/${maxAttempts} failed: ${(err as Error).message}. Retrying in ${waitMs}ms\n`
        );
        await delay(waitMs);
      }
    }
  }
  throw lastError;
}
