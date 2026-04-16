import { SQSHandler } from 'aws-lambda';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import { sessionGuard } from './session-guard';
import { updateSession } from '@samsara-microsite/shared';
import { JobStatus, SQSJobMessage } from '@samsara-microsite/shared';

const sfn = new SFNClient({});

export const handler: SQSHandler = async (event) => {
  const STATE_MACHINE_ARN = process.env.STATE_MACHINE_ARN!;

  for (const record of event.Records) {
    const message = JSON.parse(record.body) as SQSJobMessage;
    const { job_id, slack_user_id } = message;

    const guard = await sessionGuard(slack_user_id, job_id);

    if (!guard.proceed) {
      console.log(`Skipping job ${job_id}: ${guard.reason}`);
      continue;
    }

    const { executionArn } = await sfn.send(new StartExecutionCommand({
      stateMachineArn: STATE_MACHINE_ARN,
      name: job_id,
      input: JSON.stringify(message),
    }));

    await updateSession(slack_user_id, job_id, {
      status: JobStatus.Running,
      sfn_execution_arn: executionArn,
    });

    console.log(`Started SFN execution ${executionArn} for job ${job_id}`);
  }
};
