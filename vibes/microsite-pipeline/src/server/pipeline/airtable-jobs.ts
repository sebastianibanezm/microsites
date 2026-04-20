import Airtable from 'airtable';

const TABLE_ID = 'tblkjWVD8uxnrJ6mj';

function table() {
  const base = new Airtable({ apiKey: process.env.AIRTABLE_API_KEY }).base(
    process.env.AIRTABLE_BASE_ID!
  );
  return base(TABLE_ID);
}

export interface JobRecord {
  job_id: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  current_step?: string;
  account_name: string;
  exec_sponsor: string;
  result_url?: string;
  error?: string;
  callback_url?: string;
  created_at?: string;
}

export async function createJob(
  job: Pick<JobRecord, 'job_id' | 'account_name' | 'exec_sponsor' | 'callback_url'>
): Promise<void> {
  await table().create([
    {
      fields: {
        job_id: job.job_id,
        status: 'pending',
        account_name: job.account_name,
        exec_sponsor: job.exec_sponsor,
        callback_url: job.callback_url ?? '',
        created_at: new Date().toISOString(),
      },
    },
  ]);
}

export async function updateJob(jobId: string, patch: Partial<JobRecord>): Promise<void> {
  const records = await table()
    .select({ filterByFormula: `{job_id} = "${jobId}"`, maxRecords: 1 })
    .firstPage();
  if (records.length === 0) return;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await table().update(records[0].id, patch as any);
}

export async function getJob(jobId: string): Promise<JobRecord | null> {
  const records = await table()
    .select({ filterByFormula: `{job_id} = "${jobId}"`, maxRecords: 1 })
    .firstPage();
  if (records.length === 0) return null;
  return records[0].fields as unknown as JobRecord;
}
