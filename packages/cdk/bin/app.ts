#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { DatabaseStack } from '../lib/stacks/database-stack';
import { MicrositeAgentStack } from '../lib/stacks/microsite-agent-stack';

const app = new cdk.App();

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION ?? 'us-west-2',
};

const databaseStack = new DatabaseStack(app, 'MicrositeAgentDatabase', { env });

new MicrositeAgentStack(app, 'MicrositeAgent', {
  env,
  databaseStack,
});
