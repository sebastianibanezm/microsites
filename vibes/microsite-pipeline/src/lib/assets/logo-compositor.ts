import sharp from 'sharp';
import type { StepLogger } from '../../server/pipeline/log-store';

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
  dims: CompositingDimensions,
  log?: StepLogger
): Promise<Buffer> {
  if (!samsaraSvg.length) throw new Error('samsaraSvg buffer is empty');
  if (!companyLogo.length) throw new Error('companyLogo buffer is empty');

  log?.('info', 'Compositing Samsara + company logo');

  const bg = hexToRgb(dims.background);
  const canvas = sharp({
    create: {
      width: dims.canvasWidth,
      height: dims.canvasHeight,
      channels: 4,
      background: { r: bg.r, g: bg.g, b: bg.b, alpha: 1 },
    },
  });

  const samsaraResized = await sharp(samsaraSvg)
    .resize(dims.samsaraZone.width, dims.samsaraZone.height, { fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer();

  const samsaraMeta = await sharp(samsaraResized).metadata();
  const samsaraLeft = dims.samsaraZone.left + Math.floor((dims.samsaraZone.width - (samsaraMeta.width ?? 0)) / 2);
  const samsaraTop = dims.samsaraZone.top + Math.floor((dims.samsaraZone.height - (samsaraMeta.height ?? 0)) / 2);

  const companyResized = await sharp(companyLogo)
    .resize(dims.companyZone.width, dims.companyZone.height, { fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer();

  const companyMeta = await sharp(companyResized).metadata();
  const companyLeft = dims.companyZone.left + Math.floor((dims.companyZone.width - (companyMeta.width ?? 0)) / 2);
  const companyTop = dims.companyZone.top + Math.floor((dims.companyZone.height - (companyMeta.height ?? 0)) / 2);

  const composites: sharp.OverlayOptions[] = [
    { input: samsaraResized, left: samsaraLeft, top: samsaraTop },
    { input: companyResized, left: companyLeft, top: companyTop },
  ];

  if (dims.separator) {
    const sep = dims.separator;
    const sepColor = hexToRgb(sep.color);
    const separatorBuffer = await sharp({
      create: { width: 1, height: sep.height, channels: 4, background: { r: sepColor.r, g: sepColor.g, b: sepColor.b, alpha: 1 } },
    }).png().toBuffer();
    const sepTop = Math.floor((dims.canvasHeight - sep.height) / 2);
    composites.push({ input: separatorBuffer, left: sep.x, top: sepTop });
  }

  const result = await canvas.composite(composites).png().toBuffer();
  log?.('info', `Composite PNG ready (${result.length} bytes)`);
  return result;
}
