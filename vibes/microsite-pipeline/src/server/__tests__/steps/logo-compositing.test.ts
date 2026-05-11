import { runLogoCompositing } from '../../pipeline/steps/logo-compositing';

jest.mock(
  '../../../lib/assets/logo-compositor',
  () => ({
    compositeLogos: jest.fn().mockResolvedValue(Buffer.from('composited-png')),
  }),
);

jest.mock(
  '../../../lib/assets/contentful-uploader',
  () => ({
    uploadToContentful: jest.fn().mockResolvedValue('asset-123'),
  }),
);

jest.mock('fs/promises', () => ({
  readFile: jest.fn().mockResolvedValue(Buffer.from('logo-bytes')),
}));

const ctx: any = {
  job_id: 'j1',
  account_name: 'Acme Corp',
  exec_sponsor: 'Jane',
  pdf_path: '/tmp/j1/account-plan.pdf',
  logo_path: '/tmp/j1/logo.png',
};

beforeEach(() => {
  jest.clearAllMocks();
  const { uploadToContentful } = require('../../../lib/assets/contentful-uploader');
  (uploadToContentful as jest.Mock).mockResolvedValue('asset-123');
  const { compositeLogos } = require('../../../lib/assets/logo-compositor');
  (compositeLogos as jest.Mock).mockResolvedValue(Buffer.from('composited-png'));
});

const noop = () => {};

it('reads logo from file path and returns logo_asset_id', async () => {
  process.env.CONTENTFUL_MANAGEMENT_TOKEN = 'tok';
  process.env.CONTENTFUL_SPACE_ID = 'space-id';
  process.env.CONTENTFUL_ENVIRONMENT = 'staging';

  const result = await runLogoCompositing(ctx, noop);
  expect(result.logo_asset_id).toBe('asset-123');
});

it('formats fileName from account_name', async () => {
  const { uploadToContentful } = require('../../../lib/assets/contentful-uploader');
  uploadToContentful.mockClear();
  process.env.CONTENTFUL_MANAGEMENT_TOKEN = 'tok';
  process.env.CONTENTFUL_SPACE_ID = 'space-id';

  await runLogoCompositing(ctx, noop);
  expect(uploadToContentful).toHaveBeenCalledWith(
    expect.anything(),
    expect.stringContaining('acme-corp'),
    expect.anything(),
    expect.anything()
  );
});
