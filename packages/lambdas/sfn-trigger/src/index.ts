import { SQSEvent } from 'aws-lambda';

/**
 * Lambda C: Step Functions Trigger stub
 * Phase 1: logs message, does nothing.
 * Phase 4 will add: session status check, StartExecution call.
 */
export const handler = async (event: SQSEvent): Promise<void> => {
  for (const record of event.Records) {
    console.log('Received SQS message:', record.body);
  }
};
