import * as fs from 'fs';
import * as path from 'path';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { compositeLogos, CompositingDimensions } from './logo-compositor';
import { uploadToContentful } from './contentful-uploader';

const s3 = new S3Client({});
const dynamo = new DynamoDBClient({});
const secrets = new SecretsManagerClient({});

const PLACEHOLDER_DIMS: CompositingDimensions = {
  canvasWidth: 1200, canvasHeight: 400,
  samsaraZone: { left: 40, top: 80, width: 480, height: 240 },
  separator: { x: 600, height: 320, color: '#E0E0E0' },
  companyZone: { left: 680, top: 80, width: 480, height: 240 },
  background: '#FFFFFF',
};

const CONFIRMED_DIMS: CompositingDimensions = {
  canvasWidth: 1200, canvasHeight: 400,
  samsaraZone: { left: 40, top: 80, width: 480, height: 240 },
  separator: { x: 600, height: 320, color: '#E0E0E0' },
  companyZone: { left: 680, top: 80, width: 480, height: 240 },
  background: '#FFFFFF',
};

interface HandlerEvent {
  job_id: string;
  slack_user_id: string;
  s3_logo_key: string;
  account_name: string;
}

interface HandlerResult {
  logo_asset_id: string;
  dimensions_verified: boolean;
  warning?: string;
}

export async function handler(event: HandlerEvent): Promise<HandlerResult> {
  if (!event.s3_logo_key) throw new Error('s3_logo_key is required');

  const dimensionsConfirmed = process.env.FIGMA_DIMENSIONS_CONFIRMED === 'true';
  const dims = dimensionsConfirmed ? CONFIRMED_DIMS : PLACEHOLDER_DIMS;
  const s3Bucket = process.env.S3_BUCKET ?? 'microsite-uploads';
  const contentfulSecretId = process.env.CONTENTFUL_SECRET_ID ?? 'microsite/contentful';

  const samsaraSvgPath = path.join(__dirname, '../../../../../../assets/samsara-wordmark.svg');
  const samsaraSvg = fs.readFileSync(samsaraSvgPath);

  const s3Res = await s3.send(new GetObjectCommand({ Bucket: s3Bucket, Key: event.s3_logo_key }));
  const bytes = await (s3Res.Body as any).transformToByteArray();
  const companyLogo = Buffer.from(bytes);

  const compositedPng = await compositeLogos(samsaraSvg, companyLogo, dims);

  const secretRes = await secrets.send(new GetSecretValueCommand({ SecretId: contentfulSecretId }));
  const contentfulCreds = JSON.parse(secretRes.SecretString ?? '{}');
  const fileName = `samsara-x-${event.account_name.toLowerCase().replace(/\s+/g, '-')}.png`;

  const assetId = await uploadToContentful(compositedPng, fileName, {
    spaceId: contentfulCreds.space_id,
    managementToken: contentfulCreds.management_token,
  });

  await dynamo.send(new UpdateItemCommand({
    TableName: process.env.SESSIONS_TABLE ?? 'microsite-sessions',
    Key: { pk: { S: `USER#${event.slack_user_id}` }, sk: { S: `SESSION#${event.job_id}` } },
    UpdateExpression: 'SET logo_asset_id = :assetId',
    ExpressionAttributeValues: { ':assetId': { S: assetId } },
  }));

  const result: HandlerResult = { logo_asset_id: assetId, dimensions_verified: dimensionsConfirmed };
  if (!dimensionsConfirmed) {
    result.warning = 'unverified dimensions — please confirm with Growth team (see Phase 8 gate check)';
  }
  return result;
}
