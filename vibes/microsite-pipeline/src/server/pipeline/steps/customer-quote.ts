import type { JobContext } from '../runner';

export async function runCustomerQuote(_ctx: JobContext): Promise<Partial<JobContext>> {
  throw new Error('not implemented');
}
