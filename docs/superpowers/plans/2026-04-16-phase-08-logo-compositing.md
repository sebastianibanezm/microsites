# Phase 8: Logo Compositing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Sharp-based logo compositing (Samsara wordmark + company logo → co-branded lockup PNG), upload to Contentful Management API, store returned Asset ID in DynamoDB.

**⛔ GATE:** This phase is blocked until a Growth team member extracts canvas dimensions and compositing rules from the Figma Make source file (`imports/Frame1618874126.tsx` in Figma file `Lc26yqAdzLgkVPfRHGxhJv`). The first task in this plan is the gate check. Do NOT implement Tasks 3+ until the gate is cleared.

**Architecture:** Single Lambda function downloads company logo PNG from S3, composites it with the Samsara wordmark SVG using Sharp, uploads the result to Contentful via Management API, polls for processing completion, and stores the Asset ID. Falls back to placeholder dimensions if gate is not cleared before Phase 9 begins (see fallback task).

**Tech Stack:** sharp (Lambda layer), @aws-sdk/client-s3, node-fetch (Contentful Management API), Jest

---

## Prerequisites

Phases 1–7 must be complete. Verify:

```bash
aws cloudformation describe-stacks --stack-name MicrositeAgentStack --query 'Stacks[0].StackStatus'
# Expected: "CREATE_COMPLETE" or "UPDATE_COMPLETE"
```

All of the following must exist:

- DynamoDB table `microsite-sessions` with `s3_logo_key` stored at `SESSION#<job_id>`
- S3 bucket for logo uploads with pre-signed URL access from the Lambda role
- Step Functions state machine with `LogoCompositing` Lambda stub in the `AssetResolution` Parallel state
- Secrets Manager secrets:
  - `microsite/contentful` — keys: `space_id`, `management_token`
- Lambda execution role with `s3:GetObject` on the uploads bucket and `secretsmanager:GetSecretValue` on `microsite/contentful`

---

## File Map

```
packages/
  lambdas/
    pipeline/
      asset-resolution/
        logo-compositing/
          src/
            index.ts                     ← CREATE: Lambda handler entry point
            logo-compositor.ts           ← CREATE: Sharp compositing logic
            contentful-uploader.ts       ← CREATE: Contentful Management API upload + poll
          tests/
            logo-compositor.test.ts      ← CREATE
            contentful-uploader.test.ts  ← CREATE
            index.test.ts                ← CREATE
assets/
  samsara-wordmark.svg                   ← CREATE: Samsara wordmark SVG (bundled with Lambda)
infra/
  lib/
    stacks/
      microsite-agent-stack.ts           ← MODIFY: add Sharp Lambda layer + architecture
```

---

## Task 1 — ⛔ GATE CHECK: Extract Figma canvas dimensions

**This task must be completed and signed off before any code is written (Tasks 3+).**

- [ ] Open Figma file `Lc26yqAdzLgkVPfRHGxhJv` (Image Replacement Tool)
- [ ] Navigate to component `imports/Frame1618874126.tsx` inside the Figma file
- [ ] Inspect each layer to extract the following values and fill in the table below:

  ```
  Canvas: TBD × TBD px
  Samsara logo: left=TBD, top=TBD, width=TBD, height=TBD
  Separator: x=TBD, height=TBD, color=TBD (or "none")
  Company logo: right=TBD, top=TBD, width=TBD, height=TBD
  Background: TBD
  Padding: TBD
  ```

- [ ] Confirm the following with the Growth team member reviewing:
  - Canvas background color (hex)
  - Whether the separator is a visual line element or implied whitespace
  - Whether logos should be padded relative to the separator or the canvas edges
  - Target output PNG resolution (1x vs 2x — i.e., is `1200×400` the logical or physical pixel size?)
- [ ] Have a Growth team member **sign off** on the extracted values (Slack message or comment in this file is sufficient)
- [ ] Update the `FIGMA_DIMENSIONS_CONFIRMED` environment variable in CDK to `"true"` after sign-off

**Placeholder values (used if gate is not cleared before Phase 9):**

```
Canvas:        1200 × 400 px
Samsara logo:  left=40px, top=auto (vertically centered), width=480px (40% of canvas), height=auto
Separator:     x=600px (center), height=320px, color=#E0E0E0
Company logo:  left=680px, top=auto (vertically centered), width=480px (40% of canvas), height=auto
Background:    #FFFFFF
Padding:       40px
```

**Gate is NOT cleared until the table above is filled in with real Figma values and a Growth team member has confirmed.**

---

## Task 2 — Add Sharp Lambda layer to CDK

**File:** `infra/lib/stacks/microsite-agent-stack.ts`

- [ ] Install CDK layer construct dependency:

  ```bash
  cd infra && npm install @shelf/lambda-layer-sharp
  # Expected output: added 1 package
  ```

- [ ] Add the Sharp layer and attach it to the logo compositing Lambda:

  ```typescript
  import * as lambda from 'aws-cdk-lib/aws-lambda';

  // Sharp Lambda layer (x86_64, Node 20, sharp@0.33.x)
  const sharpLayer = new lambda.LayerVersion(this, 'SharpLayer', {
    code: lambda.Code.fromAsset(
      path.join(__dirname, '../../../node_modules/@shelf/lambda-layer-sharp')
    ),
    compatibleRuntimes: [lambda.Runtime.NODEJS_20_X],
    compatibleArchitectures: [lambda.Architecture.X86_64],
    description: 'Sharp image processing — x86_64, Node 20',
  });

  const logoCompositingLambda = new lambda.Function(this, 'LogoCompositingLambda', {
    runtime: lambda.Runtime.NODEJS_20_X,
    architecture: lambda.Architecture.X86_64,  // MUST match layer architecture
    handler: 'index.handler',
    code: lambda.Code.fromAsset(
      path.join(__dirname, '../../../packages/lambdas/pipeline/asset-resolution/logo-compositing')
    ),
    layers: [sharpLayer],
    environment: {
      FIGMA_DIMENSIONS_CONFIRMED: 'false',  // Set to 'true' once gate is cleared
      CONTENTFUL_SECRET_ID: 'microsite/contentful',
    },
    timeout: cdk.Duration.seconds(60),
    memorySize: 512,
  });
  ```

- [ ] Deploy and verify the layer is attached:

  ```bash
  cd infra && npx cdk deploy --require-approval never 2>&1 | tail -20
  # Expected: logoCompositingLambda updated, no errors
  aws lambda get-function-configuration --function-name <LogoCompositingLambdaName> \
    --query 'Layers[*].Arn'
  # Expected: array with one ARN containing "SharpLayer"
  ```

---

## Task 3 — Write failing tests for `logo-compositor.ts`

**File:** `packages/lambdas/pipeline/asset-resolution/logo-compositing/tests/logo-compositor.test.ts`

- [ ] Create the test file:

  ```typescript
  import * as fs from 'fs';
  import * as path from 'path';
  import { compositeLogos } from '../src/logo-compositor';

  // Use placeholder dimensions (gate not yet cleared)
  const PLACEHOLDER_DIMS = {
    canvasWidth: 1200,
    canvasHeight: 400,
    samsaraZone: { left: 40, top: 80, width: 480, height: 240 },
    separator: { x: 600, height: 320, color: '#E0E0E0' },
    companyZone: { left: 680, top: 80, width: 480, height: 240 },
    background: '#FFFFFF',
  };

  describe('compositeLogos', () => {
    const samsaraSvgPath = path.join(__dirname, '../../../../assets/samsara-wordmark.svg');
    const fixtureLogoPath = path.join(__dirname, 'fixtures/test-logo.png');

    beforeAll(() => {
      // Create a minimal test PNG fixture (1px white)
      if (!fs.existsSync(path.dirname(fixtureLogoPath))) {
        fs.mkdirSync(path.dirname(fixtureLogoPath), { recursive: true });
      }
    });

    it('returns a PNG buffer', async () => {
      const samsaraSvg = fs.readFileSync(samsaraSvgPath);
      const companyLogo = fs.readFileSync(fixtureLogoPath);
      const result = await compositeLogos(samsaraSvg, companyLogo, PLACEHOLDER_DIMS);
      // PNG magic bytes: 89 50 4E 47
      expect(result[0]).toBe(0x89);
      expect(result[1]).toBe(0x50);
      expect(result[2]).toBe(0x4e);
      expect(result[3]).toBe(0x47);
    });

    it('output dimensions match canvas spec', async () => {
      const sharp = require('sharp');
      const samsaraSvg = fs.readFileSync(samsaraSvgPath);
      const companyLogo = fs.readFileSync(fixtureLogoPath);
      const result = await compositeLogos(samsaraSvg, companyLogo, PLACEHOLDER_DIMS);
      const metadata = await sharp(result).metadata();
      expect(metadata.width).toBe(PLACEHOLDER_DIMS.canvasWidth);
      expect(metadata.height).toBe(PLACEHOLDER_DIMS.canvasHeight);
    });

    it('throws if Samsara SVG buffer is empty', async () => {
      const companyLogo = fs.readFileSync(fixtureLogoPath);
      await expect(
        compositeLogos(Buffer.alloc(0), companyLogo, PLACEHOLDER_DIMS)
      ).rejects.toThrow('samsaraSvg buffer is empty');
    });

    it('throws if company logo buffer is empty', async () => {
      const samsaraSvg = fs.readFileSync(samsaraSvgPath);
      await expect(
        compositeLogos(samsaraSvg, Buffer.alloc(0), PLACEHOLDER_DIMS)
      ).rejects.toThrow('companyLogo buffer is empty');
    });
  });
  ```

- [ ] Run the tests — they must fail (module does not exist yet):

  ```bash
  cd packages/lambdas/pipeline/asset-resolution/logo-compositing && npx jest tests/logo-compositor.test.ts 2>&1 | tail -10
  # Expected: "Cannot find module '../src/logo-compositor'" — correct, tests are failing as intended
  ```

---

## Task 4 — Implement `logo-compositor.ts`

**File:** `packages/lambdas/pipeline/asset-resolution/logo-compositing/src/logo-compositor.ts`

- [ ] Create the module:

  ```typescript
  import sharp from 'sharp';

  export interface CompositingDimensions {
    canvasWidth: number;
    canvasHeight: number;
    samsaraZone: { left: number; top: number; width: number; height: number };
    separator?: { x: number; height: number; color: string } | null;
    companyZone: { left: number; top: number; width: number; height: number };
    background: string;
  }

  function hexToRgb(hex: string): { r: number; g: number; b: number } {
    const clean = hex.replace('#', '');
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }

  export async function compositeLogos(
    samsaraSvg: Buffer,
    companyLogo: Buffer,
    dims: CompositingDimensions
  ): Promise<Buffer> {
    if (!samsaraSvg.length) throw new Error('samsaraSvg buffer is empty');
    if (!companyLogo.length) throw new Error('companyLogo buffer is empty');

    const bg = hexToRgb(dims.background);

    // Step 1: create blank canvas
    const canvas = sharp({
      create: {
        width: dims.canvasWidth,
        height: dims.canvasHeight,
        channels: 4,
        background: { r: bg.r, g: bg.g, b: bg.b, alpha: 1 },
      },
    });

    // Step 2: resize Samsara wordmark SVG to fit left zone (preserve aspect ratio)
    const samsaraResized = await sharp(samsaraSvg)
      .resize(dims.samsaraZone.width, dims.samsaraZone.height, {
        fit: 'inside',
        withoutEnlargement: false,
      })
      .png()
      .toBuffer();

    const samsaraMeta = await sharp(samsaraResized).metadata();
    const samsaraLeft =
      dims.samsaraZone.left +
      Math.floor((dims.samsaraZone.width - (samsaraMeta.width ?? 0)) / 2);
    const samsaraTop =
      dims.samsaraZone.top +
      Math.floor((dims.samsaraZone.height - (samsaraMeta.height ?? 0)) / 2);

    // Step 3: resize company logo PNG to fit right zone (preserve aspect ratio)
    const companyResized = await sharp(companyLogo)
      .resize(dims.companyZone.width, dims.companyZone.height, {
        fit: 'inside',
        withoutEnlargement: false,
      })
      .png()
      .toBuffer();

    const companyMeta = await sharp(companyResized).metadata();
    const companyLeft =
      dims.companyZone.left +
      Math.floor((dims.companyZone.width - (companyMeta.width ?? 0)) / 2);
    const companyTop =
      dims.companyZone.top +
      Math.floor((dims.companyZone.height - (companyMeta.height ?? 0)) / 2);

    // Step 4: build composite layers
    const composites: sharp.OverlayOptions[] = [
      { input: samsaraResized, left: samsaraLeft, top: samsaraTop },
      { input: companyResized, left: companyLeft, top: companyTop },
    ];

    // Step 5: optionally add separator line
    if (dims.separator) {
      const sep = dims.separator;
      const sepColor = hexToRgb(sep.color);
      const separatorBuffer = await sharp({
        create: {
          width: 1,
          height: sep.height,
          channels: 4,
          background: { r: sepColor.r, g: sepColor.g, b: sepColor.b, alpha: 1 },
        },
      })
        .png()
        .toBuffer();

      const sepTop = Math.floor((dims.canvasHeight - sep.height) / 2);
      composites.push({ input: separatorBuffer, left: sep.x, top: sepTop });
    }

    // Step 6: composite and output PNG
    return canvas.composite(composites).png().toBuffer();
  }
  ```

- [ ] Add `assets/samsara-wordmark.svg` — obtain the actual Samsara wordmark SVG from the brand assets repo or design team. Placeholder SVG for testing:

  ```bash
  mkdir -p /path/to/repo/assets
  cat > /path/to/repo/assets/samsara-wordmark.svg << 'EOF'
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60" width="200" height="60">
    <!-- PLACEHOLDER: replace with official Samsara wordmark SVG from brand assets -->
    <text x="10" y="45" font-family="sans-serif" font-size="40" fill="#1A1A2E">Samsara</text>
  </svg>
  EOF
  ```

  **Action required:** Replace `assets/samsara-wordmark.svg` with the official Samsara wordmark before Phase 9. File must be committed to the repo so it is bundled inside the Lambda zip.

---

## Task 5 — Pass compositor tests

- [ ] Run the compositor tests:

  ```bash
  cd packages/lambdas/pipeline/asset-resolution/logo-compositing && npx jest tests/logo-compositor.test.ts --verbose 2>&1
  # Expected:
  #   PASS  tests/logo-compositor.test.ts
  #     compositeLogos
  #       ✓ returns a PNG buffer
  #       ✓ output dimensions match canvas spec
  #       ✓ throws if Samsara SVG buffer is empty
  #       ✓ throws if company logo buffer is empty
  ```

- [ ] If any test fails, debug Sharp layer resolution first: run `require('sharp')` in a Node REPL inside the Lambda package directory to verify the package resolves correctly.

---

## Task 6 — Write failing tests for `contentful-uploader.ts`

**File:** `packages/lambdas/pipeline/asset-resolution/logo-compositing/tests/contentful-uploader.test.ts`

- [ ] Install `nock` for mocking:

  ```bash
  cd packages/lambdas/pipeline/asset-resolution/logo-compositing && npm install --save-dev nock
  ```

- [ ] Create the test file:

  ```typescript
  import nock from 'nock';
  import { uploadToContentful, ContentfulCredentials } from '../src/contentful-uploader';

  const CREDS: ContentfulCredentials = {
    spaceId: 'test-space-id',
    managementToken: 'test-mgmt-token',
  };

  const FAKE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  afterEach(() => nock.cleanAll());

  describe('uploadToContentful', () => {
    it('uploads binary, creates asset, triggers processing, polls until processed, returns asset ID', async () => {
      const uploadId = 'upload-abc-123';
      const assetId = 'asset-xyz-789';

      // Step 1: POST /spaces/{spaceId}/uploads → upload binary
      nock('https://upload.contentful.com')
        .post(`/spaces/${CREDS.spaceId}/uploads`)
        .reply(201, { sys: { id: uploadId } });

      // Step 2: POST /spaces/{spaceId}/assets → create asset record
      nock('https://api.contentful.com')
        .post(`/spaces/${CREDS.spaceId}/assets`)
        .reply(201, { sys: { id: assetId, version: 1 } });

      // Step 3: PUT /spaces/{spaceId}/assets/{assetId}/files/en-US/process → trigger processing
      nock('https://api.contentful.com')
        .put(`/spaces/${CREDS.spaceId}/assets/${assetId}/files/en-US/process`)
        .reply(204);

      // Step 4: GET /spaces/{spaceId}/assets/{assetId} → poll until processed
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

      // First two polls return "processing", third returns "processed"
      nock('https://api.contentful.com')
        .get(`/spaces/${CREDS.spaceId}/assets/${assetId}`)
        .reply(200, { sys: { id: assetId, status: 'processing' } })
        .get(`/spaces/${CREDS.spaceId}/assets/${assetId}`)
        .reply(200, { sys: { id: assetId, status: 'processing' } })
        .get(`/spaces/${CREDS.spaceId}/assets/${assetId}`)
        .reply(200, { sys: { id: assetId, status: 'processed' } });

      const result = await uploadToContentful(FAKE_PNG, 'samsara-x-retry.png', CREDS);
      expect(result).toBe(assetId);
    }, 40000); // allow up to 40s for polling delays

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

      await expect(
        uploadToContentful(FAKE_PNG, 'samsara-x-fail.png', CREDS)
      ).rejects.toThrow('Contentful asset processing timed out after 3 retries');
    }, 40000);

    it('throws on non-201 upload response', async () => {
      nock('https://upload.contentful.com')
        .post(`/spaces/${CREDS.spaceId}/uploads`)
        .reply(422, { message: 'Unprocessable Entity' });

      await expect(
        uploadToContentful(FAKE_PNG, 'samsara-x-error.png', CREDS)
      ).rejects.toThrow('Contentful upload failed: 422');
    });
  });
  ```

- [ ] Run the tests — they must fail:

  ```bash
  npx jest tests/contentful-uploader.test.ts 2>&1 | tail -10
  # Expected: "Cannot find module '../src/contentful-uploader'" — correct
  ```

---

## Task 7 — Implement `contentful-uploader.ts`

**File:** `packages/lambdas/pipeline/asset-resolution/logo-compositing/src/contentful-uploader.ts`

- [ ] Create the module:

  ```typescript
  import fetch from 'node-fetch';

  export interface ContentfulCredentials {
    spaceId: string;
    managementToken: string;
  }

  const POLL_INTERVAL_MS = 10_000;
  const MAX_RETRIES = 3;

  async function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  export async function uploadToContentful(
    pngBuffer: Buffer,
    fileName: string,
    creds: ContentfulCredentials
  ): Promise<string> {
    const { spaceId, managementToken } = creds;
    const authHeader = `Bearer ${managementToken}`;

    // Step 1: upload binary
    const uploadRes = await fetch(
      `https://upload.contentful.com/spaces/${spaceId}/uploads`,
      {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/octet-stream',
        },
        body: pngBuffer,
      }
    );
    if (uploadRes.status !== 201) {
      throw new Error(`Contentful upload failed: ${uploadRes.status}`);
    }
    const uploadData = (await uploadRes.json()) as { sys: { id: string } };
    const uploadId = uploadData.sys.id;

    // Step 2: create asset record referencing the upload
    const createRes = await fetch(
      `https://api.contentful.com/spaces/${spaceId}/assets`,
      {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/vnd.contentful.management.v1+json',
        },
        body: JSON.stringify({
          fields: {
            title: { 'en-US': fileName.replace('.png', '') },
            file: {
              'en-US': {
                contentType: 'image/png',
                fileName,
                uploadFrom: {
                  sys: { type: 'Link', linkType: 'Upload', id: uploadId },
                },
              },
            },
          },
        }),
      }
    );
    if (createRes.status !== 201) {
      throw new Error(`Contentful asset creation failed: ${createRes.status}`);
    }
    const createData = (await createRes.json()) as { sys: { id: string; version: number } };
    const assetId = createData.sys.id;

    // Step 3: trigger processing
    const processRes = await fetch(
      `https://api.contentful.com/spaces/${spaceId}/assets/${assetId}/files/en-US/process`,
      {
        method: 'PUT',
        headers: {
          Authorization: authHeader,
          'X-Contentful-Version': String(createData.sys.version),
        },
      }
    );
    if (processRes.status !== 204) {
      throw new Error(`Contentful processing trigger failed: ${processRes.status}`);
    }

    // Step 4: poll for processed status (max 3 retries × 10s = 30s)
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      await sleep(POLL_INTERVAL_MS);
      const pollRes = await fetch(
        `https://api.contentful.com/spaces/${spaceId}/assets/${assetId}`,
        { headers: { Authorization: authHeader } }
      );
      const pollData = (await pollRes.json()) as { sys: { id: string; status: string } };
      if (pollData.sys.status === 'processed') {
        return assetId;
      }
      if (attempt === MAX_RETRIES) {
        throw new Error(
          `Contentful asset processing timed out after ${MAX_RETRIES} retries`
        );
      }
    }

    // Unreachable, satisfies TypeScript
    throw new Error('Contentful polling loop exited unexpectedly');
  }
  ```

---

## Task 8 — Pass uploader tests

- [ ] Run the uploader tests:

  ```bash
  cd packages/lambdas/pipeline/asset-resolution/logo-compositing && npx jest tests/contentful-uploader.test.ts --verbose 2>&1
  # Expected:
  #   PASS  tests/contentful-uploader.test.ts
  #     uploadToContentful
  #       ✓ uploads binary, creates asset, triggers processing, polls until processed, returns asset ID
  #       ✓ retries polling up to 3 times if not yet processed, then returns asset ID
  #       ✓ throws after 3 failed polls
  #       ✓ throws on non-201 upload response
  ```

- [ ] If polling tests time out in CI, mock `sleep` with `jest.spyOn(global, 'setTimeout')` — do not change the actual implementation.

---

## Task 9 — Write failing test for `index.ts` handler

**File:** `packages/lambdas/pipeline/asset-resolution/logo-compositing/tests/index.test.ts`

- [ ] Create the test file:

  ```typescript
  import { handler } from '../src/index';

  // Mock compositeLogos
  jest.mock('../src/logo-compositor', () => ({
    compositeLogos: jest.fn().mockResolvedValue(
      Buffer.from([0x89, 0x50, 0x4e, 0x47]) // minimal PNG header
    ),
  }));

  // Mock uploadToContentful
  jest.mock('../src/contentful-uploader', () => ({
    uploadToContentful: jest.fn().mockResolvedValue('mock-asset-id-001'),
  }));

  // Mock AWS SDK clients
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
        SecretString: JSON.stringify({
          space_id: 'test-space',
          management_token: 'test-token',
        }),
      }),
    })),
    GetSecretValueCommand: jest.fn(),
  }));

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
  ```

- [ ] Run the tests — they must fail:

  ```bash
  npx jest tests/index.test.ts 2>&1 | tail -10
  # Expected: "Cannot find module '../src/index'" — correct
  ```

---

## Task 10 — Implement `index.ts` handler

**File:** `packages/lambdas/pipeline/asset-resolution/logo-compositing/src/index.ts`

- [ ] Create the handler:

  ```typescript
  import * as fs from 'fs';
  import * as path from 'path';
  import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
  import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
  import {
    SecretsManagerClient,
    GetSecretValueCommand,
  } from '@aws-sdk/client-secrets-manager';
  import { compositeLogos, CompositingDimensions } from './logo-compositor';
  import { uploadToContentful } from './contentful-uploader';

  const s3 = new S3Client({});
  const dynamo = new DynamoDBClient({});
  const secrets = new SecretsManagerClient({});

  const CONFIRMED_DIMS: CompositingDimensions = {
    // TODO: replace TBDs with real values once Figma gate is cleared (Task 1)
    canvasWidth: 1200,
    canvasHeight: 400,
    samsaraZone: { left: 0, top: 0, width: 480, height: 240 },    // TBD from gate
    separator: { x: 600, height: 320, color: '#E0E0E0' },          // TBD from gate
    companyZone: { left: 680, top: 0, width: 480, height: 240 },   // TBD from gate
    background: '#FFFFFF',                                           // TBD from gate
  };

  const PLACEHOLDER_DIMS: CompositingDimensions = {
    canvasWidth: 1200,
    canvasHeight: 400,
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

  async function getSecret(secretId: string): Promise<Record<string, string>> {
    const res = await secrets.send(new GetSecretValueCommand({ SecretId: secretId }));
    return JSON.parse(res.SecretString ?? '{}');
  }

  async function downloadFromS3(bucket: string, key: string): Promise<Buffer> {
    const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const bytes = await (res.Body as any).transformToByteArray();
    return Buffer.from(bytes);
  }

  export async function handler(event: HandlerEvent): Promise<HandlerResult> {
    if (!event.s3_logo_key) throw new Error('s3_logo_key is required');

    const dimensionsConfirmed =
      process.env.FIGMA_DIMENSIONS_CONFIRMED === 'true';
    const dims = dimensionsConfirmed ? CONFIRMED_DIMS : PLACEHOLDER_DIMS;
    const s3Bucket = process.env.S3_BUCKET ?? 'microsite-uploads';
    const contentfulSecretId =
      process.env.CONTENTFUL_SECRET_ID ?? 'microsite/contentful';

    // Load Samsara wordmark SVG (bundled in Lambda zip)
    const samsaraSvgPath = path.join(__dirname, '../../../assets/samsara-wordmark.svg');
    const samsaraSvg = fs.readFileSync(samsaraSvgPath);

    // Download company logo from S3
    const companyLogo = await downloadFromS3(s3Bucket, event.s3_logo_key);

    // Composite logos
    const compositedPng = await compositeLogos(samsaraSvg, companyLogo, dims);

    // Upload to Contentful
    const contentfulCreds = await getSecret(contentfulSecretId);
    const fileName = `samsara-x-${event.account_name
      .toLowerCase()
      .replace(/\s+/g, '-')}.png`;

    const assetId = await uploadToContentful(compositedPng, fileName, {
      spaceId: contentfulCreds.space_id,
      managementToken: contentfulCreds.management_token,
    });

    // Store Asset ID in DynamoDB session
    await dynamo.send(
      new UpdateItemCommand({
        TableName: 'microsite-sessions',
        Key: {
          pk: { S: `USER#${event.slack_user_id}` },
          sk: { S: `SESSION#${event.job_id}` },
        },
        UpdateExpression: 'SET logo_asset_id = :assetId',
        ExpressionAttributeValues: { ':assetId': { S: assetId } },
      })
    );

    const result: HandlerResult = {
      logo_asset_id: assetId,
      dimensions_verified: dimensionsConfirmed,
    };

    if (!dimensionsConfirmed) {
      result.warning =
        'unverified dimensions — please confirm with Growth team (see Phase 8 gate check)';
    }

    return result;
  }
  ```

---

## Task 11 — Pass handler tests

- [ ] Run all tests in the package:

  ```bash
  cd packages/lambdas/pipeline/asset-resolution/logo-compositing && npx jest --verbose 2>&1
  # Expected:
  #   PASS  tests/logo-compositor.test.ts
  #   PASS  tests/contentful-uploader.test.ts
  #   PASS  tests/index.test.ts
  #   Test Suites: 3 passed, 3 total
  #   Tests:       11 passed, 11 total
  ```

---

## Task 12 — Deploy updated Lambda

- [ ] Build the Lambda package:

  ```bash
  cd packages/lambdas/pipeline/asset-resolution/logo-compositing && npm run build
  # Expected: dist/ directory created with compiled JS, no TypeScript errors
  ```

- [ ] Deploy via CDK:

  ```bash
  cd infra && npx cdk deploy --require-approval never 2>&1 | grep -E "(UPDATE_COMPLETE|LogoCompositing|Error)"
  # Expected: UPDATE_COMPLETE for MicrositeAgentStack, no errors
  ```

- [ ] Verify Lambda deployed with correct layer:

  ```bash
  LAMBDA_NAME=$(aws lambda list-functions --query "Functions[?contains(FunctionName, 'LogoCompositing')].FunctionName" --output text)
  aws lambda get-function-configuration --function-name "$LAMBDA_NAME" \
    --query '{Handler: Handler, Runtime: Runtime, Layers: Layers[*].Arn, Env: Environment.Variables}'
  # Expected:
  # {
  #   "Handler": "index.handler",
  #   "Runtime": "nodejs20.x",
  #   "Layers": ["arn:aws:lambda:...:SharpLayer:..."],
  #   "Env": { "FIGMA_DIMENSIONS_CONFIRMED": "false", "CONTENTFUL_SECRET_ID": "microsite/contentful" }
  # }
  ```

---

## Task 13 — End-to-end test

**Use a real PNG logo and real Samsara wordmark.**

- [ ] Upload a test company logo to S3:

  ```bash
  aws s3 cp /path/to/test-logo.png s3://microsite-uploads/uploads/e2e-test-001/logo.png
  # Expected: upload: /path/to/test-logo.png to s3://...
  ```

- [ ] Invoke the Lambda directly with a test payload:

  ```bash
  aws lambda invoke \
    --function-name "$LAMBDA_NAME" \
    --payload '{"job_id":"e2e-test-001","slack_user_id":"U_TEST","s3_logo_key":"uploads/e2e-test-001/logo.png","account_name":"E2E Test Company"}' \
    --cli-binary-format raw-in-base64-out \
    /tmp/logo-compositing-e2e-result.json
  cat /tmp/logo-compositing-e2e-result.json
  # Expected:
  # { "logo_asset_id": "some-contentful-asset-id", "dimensions_verified": false, "warning": "unverified dimensions..." }
  ```

- [ ] Verify the Asset ID exists in Contentful:

  ```bash
  SPACE_ID=$(aws secretsmanager get-secret-value --secret-id microsite/contentful \
    --query 'SecretString' --output text | jq -r '.space_id')
  MGMT_TOKEN=$(aws secretsmanager get-secret-value --secret-id microsite/contentful \
    --query 'SecretString' --output text | jq -r '.management_token')
  ASSET_ID=$(cat /tmp/logo-compositing-e2e-result.json | jq -r '.logo_asset_id')
  curl -s -H "Authorization: Bearer $MGMT_TOKEN" \
    "https://api.contentful.com/spaces/$SPACE_ID/assets/$ASSET_ID" | jq '.sys.status'
  # Expected: "processed"
  ```

- [ ] Verify the Asset ID was written to DynamoDB:

  ```bash
  aws dynamodb get-item \
    --table-name microsite-sessions \
    --key '{"pk":{"S":"USER#U_TEST"},"sk":{"S":"SESSION#e2e-test-001"}}' \
    --query 'Item.logo_asset_id'
  # Expected: {"S": "<same asset ID from Contentful>"}
  ```

- [ ] Visually inspect the composited PNG by downloading the Contentful asset URL and opening it — verify:
  - Canvas dimensions match expected (1200×400px placeholder)
  - Samsara wordmark appears on the left
  - Company logo appears on the right
  - Separator line (if enabled) is visible
  - No clipping, no artifacts

---

## Task 14 — Confirm Figma dimensions with Growth team

**Only needed if gate was not cleared before Task 3.**

- [ ] Share the composited PNG output from Task 13 with a Growth team member
- [ ] Have them compare against the Figma frame `imports/Frame1618874126.tsx` in file `Lc26yqAdzLgkVPfRHGxhJv`
- [ ] Fill in the real values in the Task 1 gate table (above)
- [ ] Update `CONFIRMED_DIMS` in `index.ts` with the real pixel values from Figma
- [ ] Update the CDK stack environment variable:

  ```typescript
  // infra/lib/stacks/microsite-agent-stack.ts
  environment: {
    FIGMA_DIMENSIONS_CONFIRMED: 'true',  // gate cleared
    ...
  }
  ```

- [ ] Redeploy:

  ```bash
  cd infra && npx cdk deploy --require-approval never
  ```

- [ ] Re-run the end-to-end test from Task 13 and verify the Slack progress message reads:
  `✅ Logo composited and uploaded` (no `⚠️` warning)

---

## Task 15 — Commit

- [ ] Stage all new files:

  ```bash
  git add \
    packages/lambdas/pipeline/asset-resolution/logo-compositing/ \
    assets/samsara-wordmark.svg \
    infra/lib/stacks/microsite-agent-stack.ts
  ```

- [ ] Commit:

  ```bash
  git commit -m "phase 8: logo compositing Lambda with Sharp + Contentful upload

  Implements co-branded logo lockup generation using Sharp (Lambda layer),
  uploads result to Contentful Management API with processing poll,
  and stores asset ID in DynamoDB. Gate check task included for Figma
  dimension confirmation before confirmed dimensions are wired in."
  ```

---

## Slack progress message mapping

| State | Message sent to Slack |
|---|---|
| `dimensions_verified: true` | `✅ Logo composited and uploaded` |
| `dimensions_verified: false` | `✅ Logo composited (⚠️ unverified dimensions — please confirm with Growth team)` |
| Lambda error (any) | `❌ Logo compositing failed: <error message>` |

The Step Functions state machine should map `result.warning` to the Slack update payload in the `LogoCompositing` state's `ResultPath` configuration.

---

## Common failure modes

| Symptom | Likely cause | Fix |
|---|---|---|
| `sharp` module not found at runtime | Lambda architecture mismatch (arm64 vs x86_64) | Confirm Lambda construct uses `Architecture.X86_64` to match the Sharp layer |
| `sharp` version mismatch error | Layer uses sharp@0.33.x but package.json pins different version | Lock `"sharp": "0.33.x"` in package.json and reinstall |
| Contentful 422 on asset creation | `uploadFrom` link type wrong or upload ID expired | Uploads expire after 1 hour — ensure creation step runs immediately after upload |
| `processed` status never reached | Contentful processing backlog | Increase `MAX_RETRIES` to 6 and `POLL_INTERVAL_MS` to 15000 for production |
| PNG looks correct but logo is clipped | Zone dimensions too small for high-res company logo | Verify `fit: 'inside'` is used in Sharp resize (not `cover`) |
| Samsara wordmark missing from Lambda zip | SVG not bundled in code asset path | Ensure `assets/samsara-wordmark.svg` is included in the CDK `Code.fromAsset()` path |
