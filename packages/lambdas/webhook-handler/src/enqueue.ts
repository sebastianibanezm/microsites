import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { Session, SQSJobMessage } from '@samsara-microsite/shared';

const sqs = new SQSClient({});
const QUEUE_URL = process.env.SQS_QUEUE_URL!;

export async function enqueueJob(
  session: Session,
  eventType: 'message' | 'file_shared',
  eventTs: string
): Promise<void> {
  const body: SQSJobMessage = {
    job_id: session.job_id,
    slack_user_id: session.slack_user_id,
    slack_channel_id: session.slack_channel_id,
    event_type: eventType,
    event_ts: eventTs,
  };

  await sqs.send(new SendMessageCommand({
    QueueUrl: QUEUE_URL,
    MessageBody: JSON.stringify(body),
    MessageGroupId: session.job_id,
    MessageDeduplicationId: session.job_id,
  }));
}
