import fs from 'fs/promises';
import path from 'path';
import type { JobContext } from '../runner';
import type { StepLogger } from '../log-store';
import { compositeLogos } from '../../../lib/assets/logo-compositor';
import { uploadToContentful } from '../../../lib/assets/contentful-uploader';

// Canvas layout for the composited logo image
const DIMS = {
  canvasWidth: 600,
  canvasHeight: 200,
  samsaraZone: { left: 0, top: 0, width: 280, height: 200 },
  separator: { x: 299, height: 120, color: '#cccccc' },
  companyZone: { left: 320, top: 0, width: 280, height: 200 },
  background: '#ffffff',
};

// 4 levels up from src/server/pipeline/steps/ → vibe root, then into assets/
const WORDMARK_PATH = path.resolve(__dirname, '../../../../assets/samsara-wordmark.svg');

export async function runLogoCompositing(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>> {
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
