import fs from 'fs/promises';
import path from 'path';
import type { JobContext } from '../runner';

const COMPOSITOR_MODULE =
  '../../../../../packages/lambdas/pipeline/asset-resolution/logo-compositing/src/logo-compositor';
const UPLOADER_MODULE =
  '../../../../../packages/lambdas/pipeline/asset-resolution/logo-compositing/src/contentful-uploader';

// Canvas layout for the composited logo image
const DIMS = {
  canvasWidth: 600,
  canvasHeight: 200,
  samsaraZone: { left: 0, top: 0, width: 280, height: 200 },
  separator: { x: 299, height: 120, color: '#cccccc' },
  companyZone: { left: 320, top: 0, width: 280, height: 200 },
  background: '#ffffff',
};

// Path to Samsara wordmark relative to this file at runtime
const WORDMARK_PATH = path.resolve(
  __dirname,
  '../../../../../../assets/samsara-wordmark.svg',
);

export async function runLogoCompositing(ctx: JobContext): Promise<Partial<JobContext>> {
  const { compositeLogos } = await import(COMPOSITOR_MODULE);
  const { uploadToContentful } = await import(UPLOADER_MODULE);

  const [samsaraSvg, companyLogo] = await Promise.all([
    fs.readFile(WORDMARK_PATH),
    fs.readFile(ctx.logo_path),
  ]);

  const composited = await compositeLogos(samsaraSvg, companyLogo, DIMS);

  const fileName = `${ctx.account_name.toLowerCase().replace(/\s+/g, '-')}-logo.png`;

  const logo_asset_id = await uploadToContentful(composited, fileName, {
    spaceId: process.env.CONTENTFUL_SPACE_ID!,
    managementToken: process.env.CONTENTFUL_MANAGEMENT_TOKEN!,
  });

  return { logo_asset_id };
}
