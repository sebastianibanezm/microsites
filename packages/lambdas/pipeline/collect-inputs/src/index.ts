import * as https from 'https';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';

const s3 = new S3Client({});
const sfn = new SFNClient({});

type UploadAction = {
  action: 'upload_pdf' | 'upload_logo';
  job_id: string;
  slack_file_url: string;
  expected_s3_key: string;
};

type StartPipelineAction = {
  action: 'start_pipeline';
  session: {
    job_id: string;
    account_name: string;
    s3_pdf_key: string;
    s3_logo_key: string;
    notes: string | null;
    slack_channel_id: string;
    slack_user_id: string;
  };
};

type CollectInputsInput = UploadAction | StartPipelineAction;

type CollectInputsResult = { s3Key?: string; executionArn?: string };

export async function handleCollectInputs(input: CollectInputsInput): Promise<CollectInputsResult> {
  if (input.action === 'start_pipeline') {
    return startPipeline(input);
  }
  return uploadFile(input);
}

async function uploadFile(input: UploadAction): Promise<CollectInputsResult> {
  const { slack_file_url, expected_s3_key, action } = input;
  const contentType = action === 'upload_pdf' ? 'application/pdf' : 'image/png';
  const bucket = process.env.S3_BUCKET!;
  const botToken = process.env.SLACK_BOT_TOKEN!;

  const fileBuffer = await downloadFromSlack(slack_file_url, botToken);

  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: expected_s3_key,
    Body: fileBuffer,
    ContentType: contentType,
  }));

  return { s3Key: expected_s3_key };
}

function downloadFromSlack(url: string, botToken: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const options = {
      hostname: parsedUrl.hostname,
      path: parsedUrl.pathname + parsedUrl.search,
      headers: { Authorization: `Bearer ${botToken}` },
    };

    https.get(options, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`Failed to download file from Slack: ${res.statusCode}`));
        res.resume();
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject);
  });
}

async function startPipeline(input: StartPipelineAction): Promise<CollectInputsResult> {
  const { session } = input;
  const sfnArn = process.env.SFN_ARN!;

  const result = await sfn.send(new StartExecutionCommand({
    stateMachineArn: sfnArn,
    name: session.job_id,
    input: JSON.stringify({
      job_id: session.job_id,
      account_name: session.account_name,
      s3_pdf_key: session.s3_pdf_key,
      s3_logo_key: session.s3_logo_key,
      notes: session.notes,
      slack_channel_id: session.slack_channel_id,
      slack_user_id: session.slack_user_id,
    }),
  }));

  return { executionArn: result.executionArn! };
}

export const handler = async (event: { session: StartPipelineAction['session'] }) =>
  startPipeline({ action: 'start_pipeline', session: event.session });
