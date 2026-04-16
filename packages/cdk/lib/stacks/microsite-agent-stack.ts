import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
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

    const accountPlanAnalysisFn = new lambdaNodejs.NodejsFunction(this, 'AccountPlanAnalysis', {
      functionName: 'microsite-pipeline-account-plan-analysis',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/intelligence/account-plan-analysis/src/index.ts'),
      handler: 'handler',
      memorySize: 512,
      timeout: cdk.Duration.minutes(5),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        SLACK_BOT_TOKEN: 'placeholder',
        ANTHROPIC_API_KEY: 'placeholder',
      },
      bundling: {
        externalModules: ['@aws-sdk/*'],
        minify: false,
        sourceMap: true,
      },
    });

    const webResearchFn = new lambdaNodejs.NodejsFunction(this, 'WebResearch', {
      functionName: 'microsite-pipeline-web-research',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/intelligence/web-research/src/index.ts'),
      handler: 'handler',
      memorySize: 512,
      timeout: cdk.Duration.minutes(5),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        SLACK_BOT_TOKEN: 'placeholder',
        TAVILY_API_KEY: 'placeholder',
        SAMSARAGPT_API_KEY: 'placeholder',
        SAMSARAGPT_API_URL: 'placeholder',
        SAMSARAGPT_STUB: 'true',
      },
      bundling: {
        externalModules: ['@aws-sdk/*'],
        minify: false,
        sourceMap: true,
      },
    });

    const companyReportFn = new lambdaNodejs.NodejsFunction(this, 'CompanyReport', {
      functionName: 'microsite-pipeline-company-report',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/intelligence/company-report/src/index.ts'),
      handler: 'handler',
      memorySize: 512,
      timeout: cdk.Duration.minutes(5),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        SLACK_BOT_TOKEN: 'placeholder',
        ANTHROPIC_API_KEY: 'placeholder',
      },
      bundling: {
        externalModules: ['@aws-sdk/*'],
        minify: false,
        sourceMap: true,
      },
    });

    databaseStack.sessionsTable.grantReadWriteData(accountPlanAnalysisFn);
    databaseStack.sessionsTable.grantReadWriteData(webResearchFn);
    databaseStack.sessionsTable.grantReadWriteData(companyReportFn);

    const assetResolutionStubFn = new lambda.Function(this, 'AssetResolutionStub', {
      functionName: 'microsite-pipeline-asset-resolution',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset('../../packages/lambdas/pipeline/stubs/asset-resolution/src'),
      timeout: cdk.Duration.seconds(30),
    });

    const copyGenerationStubFn = new lambda.Function(this, 'CopyGenerationStub', {
      functionName: 'microsite-pipeline-copy-generation',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset('../../packages/lambdas/pipeline/stubs/copy-generation/src'),
      timeout: cdk.Duration.seconds(30),
    });

    const imageSelectionStubFn = new lambda.Function(this, 'ImageSelectionStub', {
      functionName: 'microsite-pipeline-image-selection',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset('../../packages/lambdas/pipeline/stubs/image-selection/src'),
      timeout: cdk.Duration.seconds(30),
    });

    const buildTriggerStubFn = new lambda.Function(this, 'BuildTriggerStub', {
      functionName: 'microsite-pipeline-build-trigger',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset('../../packages/lambdas/pipeline/stubs/build-trigger/src'),
      timeout: cdk.Duration.seconds(30),
    });

    const notifyStubFn = new lambda.Function(this, 'NotifyStub', {
      functionName: 'microsite-pipeline-notify',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline(`exports.handler = async (e) => { console.log(JSON.stringify(e)); return { status: 'ok' }; }`),
      timeout: cdk.Duration.seconds(10),
    });

    const errorNotifyStubFn = new lambda.Function(this, 'ErrorNotifyStub', {
      functionName: 'microsite-pipeline-error-notify',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline(`exports.handler = async (e) => { console.error(JSON.stringify(e)); return { status: 'error_logged' }; }`),
      timeout: cdk.Duration.seconds(10),
    });

    const teamResolutionStubFn = new lambda.Function(this, 'TeamResolutionStub', {
      functionName: 'microsite-pipeline-team-resolution',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline(`
    const { SFNClient, SendTaskSuccessCommand } = require('@aws-sdk/client-sfn');
    const sfn = new SFNClient({});
    exports.handler = async (event) => {
      await sfn.send(new SendTaskSuccessCommand({
        taskToken: event.taskToken,
        output: JSON.stringify({ status: 'ok', team: [] }),
      }));
    };
  `),
      timeout: cdk.Duration.seconds(30),
    });

    teamResolutionStubFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['states:SendTaskSuccess'],
      resources: ['*'],
    }));

    const { stateMachine } = new PipelineStateMachine(this, 'Pipeline', {
      accountPlanAnalysisLambda: accountPlanAnalysisFn,
      webResearchLambda: webResearchFn,
      companyReportLambda: companyReportFn,
      assetResolutionLambda: assetResolutionStubFn,
      copyGenerationLambda: copyGenerationStubFn,
      imageSelectionLambda: imageSelectionStubFn,
      buildTriggerLambda: buildTriggerStubFn,
      notifyLambda: notifyStubFn,
      errorNotifyLambda: errorNotifyStubFn,
      teamResolutionLambda: teamResolutionStubFn,
    });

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
        STATE_MACHINE_ARN: stateMachine.stateMachineArn,
      },
      bundling: {
        externalModules: ['@aws-sdk/*'],
        minify: false,
        sourceMap: true,
      },
    });

    databaseStack.sessionsTable.grantReadData(sfnTrigger);
    stateMachine.grantStartExecution(sfnTrigger);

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
      value: stateMachine.stateMachineArn,
    });
    new cdk.CfnOutput(this, 'JobQueueUrl', {
      value: pipelineQueue.queue.queueUrl,
    });
  }
}
