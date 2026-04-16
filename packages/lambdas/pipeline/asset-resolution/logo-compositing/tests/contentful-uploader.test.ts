import nock from 'nock';
import * as uploader from '../src/contentful-uploader';
import { uploadToContentful, ContentfulCredentials } from '../src/contentful-uploader';

const CREDS: ContentfulCredentials = { spaceId: 'test-space-id', managementToken: 'test-mgmt-token' };
const FAKE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore – ts-jest compiles to CJS where named exports are writable; this is intentional for test speed
beforeAll(() => { uploader.POLL_INTERVAL_MS = 0; });
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
afterAll(() => { uploader.POLL_INTERVAL_MS = 10_000; });
afterEach(() => nock.cleanAll());

describe('uploadToContentful', () => {
  it('uploads binary, creates asset, triggers processing, polls until processed, returns asset ID', async () => {
    const uploadId = 'upload-abc-123';
    const assetId = 'asset-xyz-789';

    nock('https://upload.contentful.com')
      .post(`/spaces/${CREDS.spaceId}/uploads`)
      .reply(201, { sys: { id: uploadId } });

    nock('https://api.contentful.com')
      .post(`/spaces/${CREDS.spaceId}/assets`)
      .reply(201, { sys: { id: assetId, version: 1 } });

    nock('https://api.contentful.com')
      .put(`/spaces/${CREDS.spaceId}/assets/${assetId}/files/en-US/process`)
      .reply(204);

    nock('https://api.contentful.com')
      .get(`/spaces/${CREDS.spaceId}/assets/${assetId}`)
      .reply(200, { sys: { id: assetId, status: 'processed' } });

    const result = await uploadToContentful(FAKE_PNG, 'samsara-x-test.png', CREDS);
    expect(result).toBe(assetId);
  });

  it('retries polling up to 3 times if not yet processed, then returns asset ID', async () => {
    const uploadId = 'upload-retry-001';
    const assetId = 'asset-retry-001';

    nock('https://upload.contentful.com')
      .post(`/spaces/${CREDS.spaceId}/uploads`)
      .reply(201, { sys: { id: uploadId } });

    nock('https://api.contentful.com')
      .post(`/spaces/${CREDS.spaceId}/assets`)
      .reply(201, { sys: { id: assetId, version: 1 } });

    nock('https://api.contentful.com')
      .put(`/spaces/${CREDS.spaceId}/assets/${assetId}/files/en-US/process`)
      .reply(204);

    nock('https://api.contentful.com')
      .get(`/spaces/${CREDS.spaceId}/assets/${assetId}`)
      .reply(200, { sys: { id: assetId, status: 'processing' } })
      .get(`/spaces/${CREDS.spaceId}/assets/${assetId}`)
      .reply(200, { sys: { id: assetId, status: 'processing' } })
      .get(`/spaces/${CREDS.spaceId}/assets/${assetId}`)
      .reply(200, { sys: { id: assetId, status: 'processed' } });

    const result = await uploadToContentful(FAKE_PNG, 'samsara-x-retry.png', CREDS);
    expect(result).toBe(assetId);
  });

  it('throws after 3 failed polls', async () => {
    const uploadId = 'upload-fail-001';
    const assetId = 'asset-fail-001';

    nock('https://upload.contentful.com')
      .post(`/spaces/${CREDS.spaceId}/uploads`)
      .reply(201, { sys: { id: uploadId } });

    nock('https://api.contentful.com')
      .post(`/spaces/${CREDS.spaceId}/assets`)
      .reply(201, { sys: { id: assetId, version: 1 } });

    nock('https://api.contentful.com')
      .put(`/spaces/${CREDS.spaceId}/assets/${assetId}/files/en-US/process`)
      .reply(204);

    nock('https://api.contentful.com')
      .get(`/spaces/${CREDS.spaceId}/assets/${assetId}`)
      .times(3)
      .reply(200, { sys: { id: assetId, status: 'processing' } });

    await expect(uploadToContentful(FAKE_PNG, 'samsara-x-fail.png', CREDS))
      .rejects.toThrow('Contentful asset processing timed out after 3 retries');
  });

  it('throws on non-201 upload response', async () => {
    nock('https://upload.contentful.com')
      .post(`/spaces/${CREDS.spaceId}/uploads`)
      .reply(422, { message: 'Unprocessable Entity' });

    await expect(uploadToContentful(FAKE_PNG, 'samsara-x-error.png', CREDS))
      .rejects.toThrow('Contentful upload failed: 422');
  });
});
