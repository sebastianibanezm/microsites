import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { AwsSolutionsChecks } from 'cdk-nag';
import { Aspects } from 'aws-cdk-lib';
import { DatabaseStack } from '../lib/stacks/database-stack';

describe('DatabaseStack', () => {
  let app: cdk.App;
  let stack: DatabaseStack;
  let template: Template;

  beforeEach(() => {
    app = new cdk.App();
    stack = new DatabaseStack(app, 'TestDatabaseStack', {
      env: { account: '123456789012', region: 'us-west-2' },
    });
    Aspects.of(app).add(new AwsSolutionsChecks({ verbose: false }));
    template = Template.fromStack(stack);
  });

  // ── DynamoDB ──────────────────────────────────────────────────────────────

  test('creates sessions table with correct key schema', () => {
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      TableName: 'microsite-sessions',
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ],
      AttributeDefinitions: Match.arrayWith([
        { AttributeName: 'pk', AttributeType: 'S' },
        { AttributeName: 'sk', AttributeType: 'S' },
      ]),
      BillingMode: 'PAY_PER_REQUEST',
      TimeToLiveSpecification: {
        AttributeName: 'ttl',
        Enabled: true,
      },
    });
  });

  test('creates allowlist table with correct key schema', () => {
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      TableName: 'microsite-allowlist',
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ],
      BillingMode: 'PAY_PER_REQUEST',
    });
  });

  test('creates image_usage table with correct key schema', () => {
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      TableName: 'microsite-image-usage',
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
      ],
      BillingMode: 'PAY_PER_REQUEST',
    });
  });

  // ── S3 ────────────────────────────────────────────────────────────────────

  test('creates private S3 bucket with 24h lifecycle rule on uploads/ prefix', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      AccessControl: Match.absent(),
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      LifecycleConfiguration: {
        Rules: Match.arrayWith([
          Match.objectLike({
            Status: 'Enabled',
            Prefix: 'uploads/',
            ExpirationInDays: 1,
          }),
        ]),
      },
    });
  });

  test('S3 bucket has versioning disabled', () => {
    const buckets = template.findResources('AWS::S3::Bucket');
    const bucketValues = Object.values(buckets);
    expect(bucketValues.length).toBeGreaterThanOrEqual(1);
    const uploadsBucket = bucketValues.find(
      (b: any) => b.Properties?.LifecycleConfiguration !== undefined,
    );
    expect(uploadsBucket).toBeDefined();
    expect((uploadsBucket as any).Properties?.VersioningConfiguration).toBeUndefined();
  });

  // ── Secrets Manager ───────────────────────────────────────────────────────

  const expectedSecrets = [
    'microsite/slack',
    'microsite/claude',
    'microsite/samsaragpt',
    'microsite/airtable',
    'microsite/contentful',
    'microsite/tavily',
    'microsite/samsara-build-api',
  ];

  test.each(expectedSecrets)('creates Secrets Manager secret: %s', (secretName) => {
    template.hasResourceProperties('AWS::SecretsManager::Secret', {
      Name: secretName,
      SecretString: 'PLACEHOLDER',
    });
  });

  // ── Snapshot ─────────────────────────────────────────────────────────────

  test('matches snapshot', () => {
    expect(template.toJSON()).toMatchSnapshot();
  });
});
