import * as https from 'https';
import type { StepLogger } from '../../server/pipeline/log-store';

export interface ContentfulCredentials {
  spaceId: string;
  managementToken: string;
}

// Exported mutable so tests can set to 0 to skip real delays.
// Use the module-level variable directly so the sleep function reads the current value.
// eslint-disable-next-line prefer-const
export let POLL_INTERVAL_MS = 10_000;

const MAX_RETRIES = 3;

function httpsRequest(options: https.RequestOptions, body?: Buffer | string): Promise<{ status: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf-8');
        let data: unknown;
        try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
        resolve({ status: res.statusCode ?? 0, data });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function uploadToContentful(
  pngBuffer: Buffer,
  fileName: string,
  creds: ContentfulCredentials,
  log?: StepLogger
): Promise<string> {
  log?.('info', `Uploading "${fileName}" to Contentful (${pngBuffer.length} bytes)`);

  // Step 1: Upload binary to Contentful upload endpoint
  const uploadRes = await httpsRequest(
    {
      hostname: 'upload.contentful.com',
      path: `/spaces/${creds.spaceId}/uploads`,
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${creds.managementToken}`,
        'Content-Type': 'application/octet-stream',
        'Content-Length': pngBuffer.length,
      },
    },
    pngBuffer
  );

  if (uploadRes.status !== 201) {
    throw new Error(`Contentful upload failed: ${uploadRes.status}`);
  }

  const uploadId = (uploadRes.data as { sys: { id: string } }).sys.id;

  // Step 2: Create asset record referencing the upload
  const assetBody = JSON.stringify({
    fields: {
      title: { 'en-US': fileName },
      file: {
        'en-US': {
          contentType: 'image/png',
          fileName,
          uploadFrom: {
            sys: {
              type: 'Link',
              linkType: 'Upload',
              id: uploadId,
            },
          },
        },
      },
    },
  });

  const assetRes = await httpsRequest(
    {
      hostname: 'api.contentful.com',
      path: `/spaces/${creds.spaceId}/assets`,
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${creds.managementToken}`,
        'Content-Type': 'application/vnd.contentful.management.v1+json',
        'Content-Length': Buffer.byteLength(assetBody),
      },
    },
    assetBody
  );

  if (assetRes.status !== 201) {
    throw new Error(`Contentful asset creation failed: ${assetRes.status}`);
  }

  const assetData = assetRes.data as { sys: { id: string; version: number } };
  const assetId = assetData.sys.id;
  const assetVersion = assetData.sys.version;

  log?.('info', `Asset created — id: ${assetId}`);

  // Step 3: Trigger file processing
  const processRes = await httpsRequest(
    {
      hostname: 'api.contentful.com',
      path: `/spaces/${creds.spaceId}/assets/${assetId}/files/en-US/process`,
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${creds.managementToken}`,
        'X-Contentful-Version': assetVersion,
      },
    }
  );

  if (processRes.status !== 204) {
    throw new Error(`Contentful processing trigger failed: ${processRes.status}`);
  }

  // Step 4: Poll until processed
  log?.('info', 'Processing asset…');

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    await sleep(POLL_INTERVAL_MS);

    const pollRes = await httpsRequest(
      {
        hostname: 'api.contentful.com',
        path: `/spaces/${creds.spaceId}/assets/${assetId}`,
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${creds.managementToken}`,
        },
      }
    );

    const pollData = pollRes.data as { sys: { id: string; status: string } };
    if (pollData?.sys?.status === 'processed') {
      log?.('info', `Asset processed — id: ${assetId}`);
      return assetId;
    }
  }

  throw new Error(`Contentful asset processing timed out after ${MAX_RETRIES} retries`);
}
