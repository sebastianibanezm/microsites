import * as fs from 'fs';
import * as path from 'path';
import { compositeLogos } from '../src/logo-compositor';

const PLACEHOLDER_DIMS = {
  canvasWidth: 1200, canvasHeight: 400,
  samsaraZone: { left: 40, top: 80, width: 480, height: 240 },
  separator: { x: 600, height: 320, color: '#E0E0E0' },
  companyZone: { left: 680, top: 80, width: 480, height: 240 },
  background: '#FFFFFF',
};

describe('compositeLogos', () => {
  const samsaraSvgPath = path.join(__dirname, '../../../../../../assets/samsara-wordmark.svg');
  const fixtureDir = path.join(__dirname, 'fixtures');
  const fixtureLogoPath = path.join(fixtureDir, 'test-logo.png');

  beforeAll(async () => {
    // Create fixture PNG using Sharp
    const sharp = require('sharp');
    if (!fs.existsSync(fixtureDir)) fs.mkdirSync(fixtureDir, { recursive: true });
    await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } }).png().toFile(fixtureLogoPath);
  });

  it('returns a PNG buffer', async () => {
    const samsaraSvg = fs.readFileSync(samsaraSvgPath);
    const companyLogo = fs.readFileSync(fixtureLogoPath);
    const result = await compositeLogos(samsaraSvg, companyLogo, PLACEHOLDER_DIMS);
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
    await expect(compositeLogos(Buffer.alloc(0), companyLogo, PLACEHOLDER_DIMS)).rejects.toThrow('samsaraSvg buffer is empty');
  });

  it('throws if company logo buffer is empty', async () => {
    const samsaraSvg = fs.readFileSync(samsaraSvgPath);
    await expect(compositeLogos(samsaraSvg, Buffer.alloc(0), PLACEHOLDER_DIMS)).rejects.toThrow('companyLogo buffer is empty');
  });
});
