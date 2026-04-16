jest.mock('../src/logo-compositor', () => ({
  compositeLogos: jest.fn().mockResolvedValue(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
}));

jest.mock('../src/contentful-uploader', () => ({
  uploadToContentful: jest.fn().mockResolvedValue('mock-asset-id-001'),
}));

jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn().mockImplementation(() => ({
    send: jest.fn().mockResolvedValue({
      Body: { transformToByteArray: async () => new Uint8Array([0x89, 0x50]) },
    }),
  })),
  GetObjectCommand: jest.fn(),
}));

jest.mock('@aws-sdk/client-dynamodb', () => ({
  DynamoDBClient: jest.fn().mockImplementation(() => ({
    send: jest.fn().mockResolvedValue({}),
  })),
  UpdateItemCommand: jest.fn(),
}));

jest.mock('@aws-sdk/client-secrets-manager', () => ({
  SecretsManagerClient: jest.fn().mockImplementation(() => ({
    send: jest.fn().mockResolvedValue({
      SecretString: JSON.stringify({ space_id: 'test-space', management_token: 'test-token' }),
    }),
  })),
  GetSecretValueCommand: jest.fn(),
}));

// Mock fs.readFileSync to avoid needing the real SVG at test time
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  readFileSync: jest.fn().mockReturnValue(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')),
}));

import { handler } from '../src/index';

describe('handler', () => {
  const baseEvent = {
    job_id: 'job-test-001',
    slack_user_id: 'U051G3MHCQ3',
    s3_logo_key: 'uploads/job-test-001/logo.png',
    account_name: 'CHS Transportation',
  };

  it('returns logo_asset_id and verified flag when gate is cleared', async () => {
    process.env.FIGMA_DIMENSIONS_CONFIRMED = 'true';
    const result = await handler(baseEvent);
    expect(result.logo_asset_id).toBe('mock-asset-id-001');
    expect(result.dimensions_verified).toBe(true);
  });

  it('returns logo_asset_id with unverified flag when gate is not cleared', async () => {
    process.env.FIGMA_DIMENSIONS_CONFIRMED = 'false';
    const result = await handler(baseEvent);
    expect(result.logo_asset_id).toBe('mock-asset-id-001');
    expect(result.dimensions_verified).toBe(false);
    expect(result.warning).toMatch(/unverified dimensions/i);
  });

  it('throws if s3_logo_key is missing from event', async () => {
    const badEvent = { ...baseEvent, s3_logo_key: undefined };
    await expect(handler(badEvent as any)).rejects.toThrow('s3_logo_key is required');
  });
});
