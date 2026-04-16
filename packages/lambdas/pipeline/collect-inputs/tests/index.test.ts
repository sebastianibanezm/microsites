import { mockClient } from 'aws-sdk-client-mock';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import nock from 'nock';
import { handleCollectInputs } from '../src/index';

const s3Mock = mockClient(S3Client);
const sfnMock = mockClient(SFNClient);

beforeEach(() => {
  s3Mock.reset();
  sfnMock.reset();
  nock.cleanAll();
  process.env.S3_BUCKET = 'microsite-uploads-test';
  process.env.SFN_ARN = 'arn:aws:states:us-east-1:123456789012:stateMachine:microsite-pipeline';
  process.env.SLACK_BOT_TOKEN = 'xoxb-test-token';
});

describe('handleCollectInputs', () => {
  it('downloads PDF from Slack, uploads to S3, returns s3Key', async () => {
    nock('https://files.slack.com')
      .get('/test-account-plan.pdf')
      .matchHeader('authorization', 'Bearer xoxb-test-token')
      .reply(200, Buffer.from('%PDF-1.4 test content'), { 'content-type': 'application/pdf' });

    s3Mock.on(PutObjectCommand).resolves({});

    const result = await handleCollectInputs({
      action: 'upload_pdf',
      job_id: 'job-abc',
      slack_file_url: 'https://files.slack.com/test-account-plan.pdf',
      expected_s3_key: 'uploads/job-abc/account-plan.pdf',
    });

    expect(result.s3Key).toBe('uploads/job-abc/account-plan.pdf');

    const putCall = s3Mock.commandCalls(PutObjectCommand)[0];
    expect(putCall.args[0].input).toMatchObject({
      Bucket: 'microsite-uploads-test',
      Key: 'uploads/job-abc/account-plan.pdf',
      ContentType: 'application/pdf',
    });
  });

  it('downloads PNG logo from Slack, uploads to S3, returns s3Key', async () => {
    nock('https://files.slack.com')
      .get('/test-logo.png')
      .matchHeader('authorization', 'Bearer xoxb-test-token')
      .reply(200, Buffer.from('PNG content'), { 'content-type': 'image/png' });

    s3Mock.on(PutObjectCommand).resolves({});

    const result = await handleCollectInputs({
      action: 'upload_logo',
      job_id: 'job-abc',
      slack_file_url: 'https://files.slack.com/test-logo.png',
      expected_s3_key: 'uploads/job-abc/logo.png',
    });

    expect(result.s3Key).toBe('uploads/job-abc/logo.png');
    const putCall = s3Mock.commandCalls(PutObjectCommand)[0];
    expect(putCall.args[0].input.ContentType).toBe('image/png');
  });

  it('starts Step Functions execution with full session context', async () => {
    sfnMock.on(StartExecutionCommand).resolves({
      executionArn: 'arn:aws:states:us-east-1:123456789012:execution:microsite-pipeline:job-abc',
      startDate: new Date(),
    });

    const session = {
      job_id: 'job-abc',
      account_name: 'CHS Transportation',
      s3_pdf_key: 'uploads/job-abc/account-plan.pdf',
      s3_logo_key: 'uploads/job-abc/logo.png',
      notes: 'Focus on trailer utilization',
      slack_channel_id: 'D123',
      slack_user_id: 'U123',
    };

    const result = await handleCollectInputs({
      action: 'start_pipeline',
      session,
    });

    expect(result.executionArn).toMatch(/execution.*job-abc/);

    const sfnCall = sfnMock.commandCalls(StartExecutionCommand)[0];
    expect(sfnCall.args[0].input).toMatchObject({
      stateMachineArn: process.env.SFN_ARN,
      name: 'job-abc',
    });
    const inputPayload = JSON.parse(sfnCall.args[0].input.input!);
    expect(inputPayload).toMatchObject({
      job_id: 'job-abc',
      account_name: 'CHS Transportation',
      slack_channel_id: 'D123',
    });
  });

  it('throws if Slack file download returns non-200', async () => {
    nock('https://files.slack.com')
      .get('/missing.pdf')
      .reply(403, 'Forbidden');

    await expect(
      handleCollectInputs({
        action: 'upload_pdf',
        job_id: 'job-abc',
        slack_file_url: 'https://files.slack.com/missing.pdf',
        expected_s3_key: 'uploads/job-abc/account-plan.pdf',
      })
    ).rejects.toThrow(/Failed to download.*403/);
  });
});
