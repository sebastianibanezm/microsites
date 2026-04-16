import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as lambdaEventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatchActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as snsSubscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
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

    const heroImageFn = new lambdaNodejs.NodejsFunction(this, 'HeroImage', {
      functionName: 'microsite-pipeline-hero-image',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/asset-resolution/hero-image/src/index.ts'),
      handler: 'handler',
      memorySize: 256,
      timeout: cdk.Duration.minutes(5),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
      },
      bundling: { externalModules: ['@aws-sdk/*'], minify: false, sourceMap: true },
    });

    const executiveQuoteFn = new lambdaNodejs.NodejsFunction(this, 'ExecutiveQuote', {
      functionName: 'microsite-pipeline-executive-quote',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/asset-resolution/executive-quote/src/index.ts'),
      handler: 'handler',
      memorySize: 256,
      timeout: cdk.Duration.minutes(5),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        ANTHROPIC_API_KEY: 'placeholder',
      },
      bundling: { externalModules: ['@aws-sdk/*'], minify: false, sourceMap: true },
    });

    const customerQuoteFn = new lambdaNodejs.NodejsFunction(this, 'CustomerQuote', {
      functionName: 'microsite-pipeline-customer-quote',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/asset-resolution/customer-quote/src/index.ts'),
      handler: 'handler',
      memorySize: 256,
      timeout: cdk.Duration.minutes(5),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        ANTHROPIC_API_KEY: 'placeholder',
      },
      bundling: { externalModules: ['@aws-sdk/*'], minify: false, sourceMap: true },
    });

    const caseStudiesFn = new lambdaNodejs.NodejsFunction(this, 'CaseStudies', {
      functionName: 'microsite-pipeline-case-studies',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/asset-resolution/case-studies/src/index.ts'),
      handler: 'handler',
      memorySize: 256,
      timeout: cdk.Duration.minutes(5),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        ANTHROPIC_API_KEY: 'placeholder',
      },
      bundling: { externalModules: ['@aws-sdk/*'], minify: false, sourceMap: true },
    });

    const logoCompositingFn = new lambdaNodejs.NodejsFunction(this, 'LogoCompositing', {
      functionName: 'microsite-pipeline-logo-compositing',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/asset-resolution/logo-compositing/src/index.ts'),
      handler: 'handler',
      memorySize: 512,
      timeout: cdk.Duration.seconds(60),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        S3_BUCKET: databaseStack.uploadsBucket.bucketName,
        CONTENTFUL_SECRET_ID: 'microsite/contentful',
        FIGMA_DIMENSIONS_CONFIRMED: 'false',
      },
      bundling: {
        externalModules: ['@aws-sdk/*', 'sharp'],
        minify: false,
        sourceMap: true,
      },
    });

    const copyGenerationFn = new lambdaNodejs.NodejsFunction(this, 'CopyGenerationFn', {
      functionName: 'microsite-pipeline-copy-generation',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/copy-generation/src/index.ts'),
      handler: 'handler',
      memorySize: 512,
      timeout: cdk.Duration.minutes(15),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        ANTHROPIC_API_KEY: 'placeholder',
      },
      bundling: { externalModules: ['@aws-sdk/*'], minify: false, sourceMap: true },
    });

    const imageSelectionFn = new lambdaNodejs.NodejsFunction(this, 'ImageSelection', {
      functionName: 'microsite-pipeline-image-selection',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/image-selection/src/index.ts'),
      handler: 'handler',
      memorySize: 512,
      timeout: cdk.Duration.minutes(10),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        IMAGE_USAGE_TABLE: 'microsite-image-usage',
        ANTHROPIC_API_KEY: 'placeholder',
      },
      bundling: { externalModules: ['@aws-sdk/*'], minify: false, sourceMap: true },
    });

    const buildTriggerFn = new lambdaNodejs.NodejsFunction(this, 'BuildTrigger', {
      functionName: 'microsite-pipeline-build-trigger',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/build-trigger/src/index.ts'),
      handler: 'handler',
      memorySize: 512,
      timeout: cdk.Duration.minutes(14),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
      },
      bundling: { externalModules: ['@aws-sdk/*'], minify: false, sourceMap: true },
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

    const teamResolutionFn = new lambdaNodejs.NodejsFunction(this, 'TeamResolution', {
      functionName: 'microsite-pipeline-team-resolution',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(__dirname, '../../../lambdas/pipeline/asset-resolution/team-resolution/src/index.ts'),
      handler: 'handler',
      memorySize: 256,
      timeout: cdk.Duration.minutes(10),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
      },
      bundling: { externalModules: ['@aws-sdk/*'], minify: false, sourceMap: true },
    });

    teamResolutionFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['states:SendTaskSuccess'],
      resources: ['*'],
    }));

    databaseStack.sessionsTable.grantReadWriteData(buildTriggerFn);
    buildTriggerFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['secretsmanager:GetSecretValue'],
      resources: [
        'arn:aws:secretsmanager:*:*:secret:microsite/samsara-build-api*',
        'arn:aws:secretsmanager:*:*:secret:microsite/airtable*',
        'arn:aws:secretsmanager:*:*:secret:microsite/slack*',
      ],
    }));

    databaseStack.sessionsTable.grantReadWriteData(teamResolutionFn);
    databaseStack.sessionsTable.grantReadWriteData(heroImageFn);
    databaseStack.sessionsTable.grantReadWriteData(executiveQuoteFn);
    databaseStack.sessionsTable.grantReadWriteData(customerQuoteFn);
    databaseStack.sessionsTable.grantReadWriteData(caseStudiesFn);
    databaseStack.sessionsTable.grantReadWriteData(imageSelectionFn);
    databaseStack.sessionsTable.grantReadWriteData(copyGenerationFn);
    databaseStack.sessionsTable.grantReadWriteData(logoCompositingFn);
    databaseStack.uploadsBucket.grantRead(logoCompositingFn);
    databaseStack.slackSecret.grantRead(logoCompositingFn);
    logoCompositingFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['secretsmanager:GetSecretValue'],
      resources: ['arn:aws:secretsmanager:*:*:secret:microsite/contentful*'],
    }));

    const { stateMachine } = new PipelineStateMachine(this, 'Pipeline', {
      accountPlanAnalysisLambda: accountPlanAnalysisFn,
      webResearchLambda: webResearchFn,
      companyReportLambda: companyReportFn,
      heroImageLambda: heroImageFn,
      executiveQuoteLambda: executiveQuoteFn,
      customerQuoteLambda: customerQuoteFn,
      caseStudiesLambda: caseStudiesFn,
      logoCompositingLambda: logoCompositingFn,
      copyGenerationLambda: copyGenerationFn,
      imageSelectionLambda: imageSelectionFn,
      buildTriggerLambda: buildTriggerFn,
      notifyLambda: notifyStubFn,
      errorNotifyLambda: errorNotifyStubFn,
      teamResolutionLambda: teamResolutionFn,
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

    // CloudWatch log groups with 30-day retention for all pipeline Lambdas
    const pipelineLambdas: Array<[string, lambda.IFunction]> = [
      ['AccountPlanAnalysis', accountPlanAnalysisFn],
      ['WebResearch', webResearchFn],
      ['CompanyReport', companyReportFn],
      ['HeroImage', heroImageFn],
      ['ExecutiveQuote', executiveQuoteFn],
      ['CustomerQuote', customerQuoteFn],
      ['CaseStudies', caseStudiesFn],
      ['LogoCompositing', logoCompositingFn],
      ['CopyGeneration', copyGenerationFn],
      ['ImageSelection', imageSelectionFn],
      ['BuildTrigger', buildTriggerFn],
      ['SfnTrigger', sfnTrigger],
    ];

    for (const [name, fn] of pipelineLambdas) {
      new logs.LogGroup(this, `${name}LogGroup`, {
        logGroupName: `/aws/lambda/${fn.functionName}`,
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.RETAIN,
      });
    }

    // SNS topic for growth team alerts
    const alertsTopic = new sns.Topic(this, 'GrowthAlertsTopic', {
      topicName: 'microsite-growth-alerts',
      displayName: 'Microsite Growth Alerts',
    });
    alertsTopic.addSubscription(
      new snsSubscriptions.EmailSubscription('sebastian.ibanez@samsara.com'),
    );

    // DLQ alarm — triggers when any message lands in the dead-letter queue
    const dlqAlarm = new cloudwatch.Alarm(this, 'PipelineDLQAlarm', {
      alarmName: 'microsite-pipeline-dlq-messages',
      alarmDescription: 'Messages appeared in the pipeline dead-letter queue',
      metric: pipelineQueue.deadLetterQueue.metricNumberOfMessagesSent({
        period: cdk.Duration.minutes(5),
        statistic: 'Sum',
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    dlqAlarm.addAlarmAction(new cloudwatchActions.SnsAction(alertsTopic));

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
