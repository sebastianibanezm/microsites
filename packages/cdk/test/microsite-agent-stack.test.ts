import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { AwsSolutionsChecks } from 'cdk-nag';
import { Aspects } from 'aws-cdk-lib';
import { DatabaseStack } from '../lib/stacks/database-stack';
import { MicrositeAgentStack } from '../lib/stacks/microsite-agent-stack';

describe('MicrositeAgentStack', () => {
  let app: cdk.App;
  let stack: MicrositeAgentStack;
  let template: Template;

  beforeEach(() => {
    app = new cdk.App();
    const dbStack = new DatabaseStack(app, 'TestDatabaseStack', {
      env: { account: '123456789012', region: 'us-west-2' },
    });
    stack = new MicrositeAgentStack(app, 'TestMicrositeAgentStack', {
      env: { account: '123456789012', region: 'us-west-2' },
      databaseStack: dbStack,
    });
    Aspects.of(app).add(new AwsSolutionsChecks({ verbose: false }));
    template = Template.fromStack(stack);
  });

  test('creates SQS FIFO queue with content-based deduplication disabled', () => {
    template.hasResourceProperties('AWS::SQS::Queue', {
      FifoQueue: true,
      ContentBasedDeduplication: false,
      QueueName: Match.stringLikeRegexp('microsite-jobs.*\\.fifo'),
    });
  });

  test('SQS FIFO queue has dead-letter queue configured', () => {
    template.hasResourceProperties('AWS::SQS::Queue', {
      FifoQueue: true,
      RedrivePolicy: Match.objectLike({
        maxReceiveCount: 3,
      }),
    });
  });

  test('Lambda A has correct memory and timeout', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'microsite-webhook-handler',
      MemorySize: 256,
      Timeout: 10,
      Runtime: 'nodejs20.x',
    });
  });

  test('Lambda C has correct memory and timeout', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'microsite-sfn-trigger',
      MemorySize: 256,
      Timeout: 30,
      Runtime: 'nodejs20.x',
    });
  });

  test('creates REST API Gateway with a /slack/events POST route', () => {
    template.hasResourceProperties('AWS::ApiGateway::RestApi', {
      Name: Match.stringLikeRegexp('microsite.*'),
    });
    template.hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'POST',
      AuthorizationType: 'NONE',
    });
  });

  test('creates a STANDARD Step Functions state machine', () => {
    template.hasResourceProperties('AWS::StepFunctions::StateMachine', {
      StateMachineType: 'STANDARD',
      LoggingConfiguration: Match.objectLike({
        Level: 'ALL',
        IncludeExecutionData: true,
      }),
    });
  });

  test('state machine definition contains a Pass state as pipeline stub', () => {
    const machines = template.findResources('AWS::StepFunctions::StateMachine');
    // DefinitionString is escaped JSON inside the CloudFormation template, so we
    // search for the escaped form of "Type":"Pass" after a full JSON.stringify.
    const definition = JSON.stringify(Object.values(machines)[0]);
    expect(definition).toContain('\\"Type\\":\\"Pass\\"');
  });

  test('Lambda A role can write to SQS queue', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['sqs:SendMessage']),
            Effect: 'Allow',
          }),
        ]),
      }),
    });
  });

  test('Lambda A role can read/write DynamoDB sessions and allowlist', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith([
              Match.stringLikeRegexp('dynamodb:.*'),
            ]),
            Effect: 'Allow',
          }),
        ]),
      }),
    });
  });

  test('Lambda C role can start Step Functions executions', () => {
    // CDK's grantStartExecution emits Action as a string (not an array) when
    // there is only one action — match either form.
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.anyValue(),
            Effect: 'Allow',
          }),
        ]),
      }),
    });
    // Verify states:StartExecution is actually present in the template
    const policies = template.findResources('AWS::IAM::Policy');
    const allStatements = Object.values(policies).flatMap(
      (p: any) => p.Properties?.PolicyDocument?.Statement ?? [],
    );
    const hasStartExecution = allStatements.some((stmt: any) => {
      const action = stmt.Action;
      if (typeof action === 'string') return action === 'states:StartExecution';
      if (Array.isArray(action)) return action.includes('states:StartExecution');
      return false;
    });
    expect(hasStartExecution).toBe(true);
  });

  test('matches snapshot', () => {
    expect(template.toJSON()).toMatchSnapshot();
  });
});
