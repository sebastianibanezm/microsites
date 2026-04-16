import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export interface SlackWebhookApiProps {
  sessionsTable: dynamodb.Table;
  allowlistTable: dynamodb.Table;
  jobQueue: sqs.Queue;
  slackSecret: secretsmanager.Secret;
}

export class SlackWebhookApi extends Construct {
  public readonly api: apigateway.RestApi;
  public readonly webhookHandler: lambdaNodejs.NodejsFunction;

  constructor(scope: Construct, id: string, props: SlackWebhookApiProps) {
    super(scope, id);

    const { sessionsTable, allowlistTable, jobQueue, slackSecret } = props;

    this.webhookHandler = new lambdaNodejs.NodejsFunction(this, 'WebhookHandler', {
      functionName: 'microsite-webhook-handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(
        __dirname,
        '../../../lambdas/webhook-handler/src/index.ts',
      ),
      handler: 'handler',
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      environment: {
        SESSIONS_TABLE: sessionsTable.tableName,
        ALLOWLIST_TABLE: allowlistTable.tableName,
        JOB_QUEUE_URL: jobQueue.queueUrl,
        SLACK_SECRET_ARN: slackSecret.secretArn,
      },
      bundling: {
        externalModules: ['@aws-sdk/*'],
        minify: false,
        sourceMap: true,
      },
    });

    slackSecret.grantRead(this.webhookHandler);
    jobQueue.grantSendMessages(this.webhookHandler);
    sessionsTable.grantReadWriteData(this.webhookHandler);
    allowlistTable.grantReadData(this.webhookHandler);

    this.api = new apigateway.RestApi(this, 'MicrositeApi', {
      restApiName: 'microsite-slack-webhook',
      description: 'Slack event subscription endpoint for Samsara Microsite Agent',
      deployOptions: {
        stageName: 'prod',
        throttlingRateLimit: 100,
        throttlingBurstLimit: 50,
      },
      defaultCorsPreflightOptions: undefined,
    });

    const slackResource = this.api.root.addResource('slack');
    const eventsResource = slackResource.addResource('events');
    eventsResource.addMethod(
      'POST',
      new apigateway.LambdaIntegration(this.webhookHandler, {
        proxy: true,
      }),
      {
        authorizationType: apigateway.AuthorizationType.NONE,
        requestParameters: {},
      },
    );

    new cdk.CfnOutput(scope, 'SlackWebhookUrl', {
      value: `${this.api.url}slack/events`,
      description: 'Paste this URL into the Slack App Event Subscriptions settings',
    });
  }
}
