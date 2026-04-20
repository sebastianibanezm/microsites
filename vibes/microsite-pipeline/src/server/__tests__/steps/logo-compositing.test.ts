import { runLogoCompositing } from '../../pipeline/steps/logo-compositing';

// Real module paths resolved relative to the step file, not this test file.
// We mock by the path Jest resolves when the step file does `import(...)`.
const COMPOSITOR_PATH =
  '../../../../../packages/lambdas/pipeline/asset-resolution/logo-compositing/src/logo-compositor';
const UPLOADER_PATH =
  '../../../../../packages/lambdas/pipeline/asset-resolution/logo-compositing/src/contentful-uploader';

jest.mock(
  '../../../../../packages/lambdas/pipeline/asset-resolution/logo-compositing/src/logo-compositor',
  () => ({
    compositeLogos: jest.fn().mockResolvedValue(Buffer.from('composited-png')),
  }),
  { virtual: true },
);

jest.mock(
  '../../../../../packages/lambdas/pipeline/asset-resolution/logo-compositing/src/contentful-uploader',
  () => ({
    uploadToContentful: jest.fn().mockResolvedValue('asset-123'),
  }),
  { virtual: true },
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
  // Reset the mock to return 'asset-123' each test
  const { uploadToContentful } = require(UPLOADER_PATH);
  (uploadToContentful as jest.Mock).mockResolvedValue('asset-123');
  const { compositeLogos } = require(COMPOSITOR_PATH);
  (compositeLogos as jest.Mock).mockResolvedValue(Buffer.from('composited-png'));
});

it('reads logo from file path and returns logo_asset_id', async () => {
  process.env.CONTENTFUL_MANAGEMENT_TOKEN = 'tok';
  process.env.CONTENTFUL_SPACE_ID = 'space-id';
  process.env.CONTENTFUL_ENVIRONMENT = 'staging';

  const result = await runLogoCompositing(ctx);
  expect(result.logo_asset_id).toBe('asset-123');
});

it('formats fileName from account_name', async () => {
  const { uploadToContentful } = require(UPLOADER_PATH);
  uploadToContentful.mockClear();
  const ctx: any = {
    job_id: 'j1', account_name: 'Acme Corp', exec_sponsor: 'Jane',
    pdf_path: '/tmp/j1/account-plan.pdf', logo_path: '/tmp/j1/logo.png',
  };
  process.env.CONTENTFUL_MANAGEMENT_TOKEN = 'tok';
  process.env.CONTENTFUL_SPACE_ID = 'space-id';

  await runLogoCompositing(ctx);
  expect(uploadToContentful).toHaveBeenCalledWith(
    expect.anything(),
    expect.stringContaining('acme-corp'),
    expect.anything()
  );
});
