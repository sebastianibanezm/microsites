import * as https from 'https';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const s3 = new S3Client({});

export async function uploadFileToS3(params: {
  slackFileUrl: string;
  s3Key: string;
  contentType: string;
  botToken: string;
}): Promise<void> {
  const { slackFileUrl, s3Key, contentType, botToken } = params;
  const bucket = process.env.S3_BUCKET!;

  const buffer = await downloadFromSlack(slackFileUrl, botToken);

  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: s3Key,
    Body: buffer,
    ContentType: contentType,
  }));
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
        reject(new Error(`Slack file download failed: HTTP ${res.statusCode}`));
        res.resume();
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject);
  });
}
