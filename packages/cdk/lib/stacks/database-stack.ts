import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export class DatabaseStack extends cdk.Stack {
  public readonly sessionsTable: dynamodb.Table;
  public readonly allowlistTable: dynamodb.Table;
  public readonly imageUsageTable: dynamodb.Table;
  public readonly uploadsBucket: s3.Bucket;

  public readonly slackSecret: secretsmanager.Secret;
  public readonly claudeSecret: secretsmanager.Secret;
  public readonly samsaragptSecret: secretsmanager.Secret;
  public readonly airtableSecret: secretsmanager.Secret;
  public readonly contentfulSecret: secretsmanager.Secret;
  public readonly tavilySecret: secretsmanager.Secret;
  public readonly samsaraBuildApiSecret: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    this.sessionsTable = new dynamodb.Table(this, 'SessionsTable', {
      tableName: 'microsite-sessions',
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      pointInTimeRecovery: true,
    });

    this.allowlistTable = new dynamodb.Table(this, 'AllowlistTable', {
      tableName: 'microsite-allowlist',
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      pointInTimeRecovery: true,
    });

    this.imageUsageTable = new dynamodb.Table(this, 'ImageUsageTable', {
      tableName: 'microsite-image-usage',
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    this.uploadsBucket = new s3.Bucket(this, 'UploadsBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: false,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      lifecycleRules: [
        {
          id: 'delete-uploads-after-24h',
          prefix: 'uploads/',
          expiration: cdk.Duration.days(1),
          enabled: true,
        },
      ],
    });

    const makeSecret = (id: string, name: string): secretsmanager.Secret =>
      new secretsmanager.Secret(this, id, {
        secretName: name,
        secretStringValue: cdk.SecretValue.unsafePlainText('PLACEHOLDER'),
        removalPolicy: cdk.RemovalPolicy.RETAIN,
      });

    this.slackSecret          = makeSecret('SlackSecret',        'microsite/slack');
    this.claudeSecret         = makeSecret('ClaudeSecret',       'microsite/claude');
    this.samsaragptSecret     = makeSecret('SamsaragptSecret',   'microsite/samsaragpt');
    this.airtableSecret       = makeSecret('AirtableSecret',     'microsite/airtable');
    this.contentfulSecret     = makeSecret('ContentfulSecret',   'microsite/contentful');
    this.tavilySecret         = makeSecret('TavilySecret',       'microsite/tavily');
    this.samsaraBuildApiSecret = makeSecret('SamsaraBuildApiSecret', 'microsite/samsara-build-api');

    new cdk.CfnOutput(this, 'SessionsTableName', { value: this.sessionsTable.tableName });
    new cdk.CfnOutput(this, 'AllowlistTableName', { value: this.allowlistTable.tableName });
    new cdk.CfnOutput(this, 'ImageUsageTableName', { value: this.imageUsageTable.tableName });
    new cdk.CfnOutput(this, 'UploadsBucketName', { value: this.uploadsBucket.bucketName });
  }
}
