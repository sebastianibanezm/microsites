import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as lambdaEventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import { Construct } from 'constructs';
import { DatabaseStack } from './database-stack';
import { SlackWebhookApi } from '../constructs/slack-webhook-api';
import { PipelineQueue } from '../constructs/pipeline-queue';
import { PipelineStateMachine } from '../constructs/pipeline-state-machine';

export interface MicrositeAgentStackProps extends cdk.StackProps {
  databaseStack: DatabaseStack;
}

export class MicrositeAgentStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: MicrositeAgentStackProps) {
    super(scope, id, props);

    const { databaseStack } = props;

    const pipelineQueue = new PipelineQueue(this, 'PipelineQueue');

    new SlackWebhookApi(this, 'SlackWebhookApi', {
      sessionsTable: databaseStack.sessionsTable,
      allowlistTable: databaseStack.allowlistTable,
      jobQueue: pipelineQueue.queue,
      slackSecret: databaseStack.slackSecret,
    });

    const pipelineStateMachine = new PipelineStateMachine(this, 'PipelineStateMachine');

    const sfnTrigger = new lambdaNodejs.NodejsFunction(this, 'SfnTrigger', {
      functionName: 'microsite-sfn-trigger',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(
        __dirname,
        '../../../lambdas/sfn-trigger/src/index.ts',
      ),
      handler: 'handler',
      memorySize: 256,
      timeout: cdk.Duration.seconds(30),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        STATE_MACHINE_ARN: pipelineStateMachine.stateMachine.stateMachineArn,
      },
      bundling: {
        externalModules: ['@aws-sdk/*'],
        minify: false,
        sourceMap: true,
      },
    });

    databaseStack.sessionsTable.grantReadData(sfnTrigger);
    pipelineStateMachine.stateMachine.grantStartExecution(sfnTrigger);

    sfnTrigger.addEventSource(
      new lambdaEventSources.SqsEventSource(pipelineQueue.queue, {
        batchSize: 1,
        reportBatchItemFailures: true,
      }),
    );

    new cdk.CfnOutput(this, 'SfnTriggerFunctionName', {
      value: sfnTrigger.functionName,
    });
    new cdk.CfnOutput(this, 'StateMachineArn', {
      value: pipelineStateMachine.stateMachine.stateMachineArn,
    });
    new cdk.CfnOutput(this, 'JobQueueUrl', {
      value: pipelineQueue.queue.queueUrl,
    });
  }
}
