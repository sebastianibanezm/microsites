import type { JobContext } from '../runner';

export async function runBuildTrigger(_ctx: JobContext): Promise<Partial<JobContext>> {
  throw new Error('not implemented');
}
