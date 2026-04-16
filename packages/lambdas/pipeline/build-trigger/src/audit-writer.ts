import { createRequest } from '@samsara-microsite/shared';

export interface AuditRecord {
  accountName: string;
  requesterSlackId: string;
  status: 'completed' | 'failed' | 'timeout';
  stagingUrl?: string;
  createdAt: string;
  completedAt?: string;
}

export async function writeAuditRecord(record: AuditRecord): Promise<void> {
  await createRequest({
    account_name: record.accountName,
    requester_slack_id: record.requesterSlackId,
    status: record.status === 'completed' ? 'complete' : 'failed',
    staging_url: record.stagingUrl,
    created_at: record.createdAt,
    completed_at: record.completedAt,
    job_id: '',
  });
}
