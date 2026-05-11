import { runImageSelection } from '../../pipeline/steps/image-selection';

jest.mock('@samsara-microsite/shared', () => ({
  getImageBank: jest.fn().mockResolvedValue(
    Array.from({ length: 20 }, (_, i) => ({
      contentful_id: `img-${i + 1}`,
      description: `Image ${i + 1} description`,
    }))
  ),
}));

jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    messages: {
      create: jest.fn().mockResolvedValue({ content: [{ text: '1' }] }),
    },
  })),
}));

const ctx: any = {
  job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane', pdf_path: '', logo_path: '',
  company_report: { account_name: 'Acme', industry: 'Logistics', segment: 'Enterprise' },
  generated_sections: [],
};

const noop = () => {};

it('returns section_images with arrays for each group', async () => {
  const result = await runImageSelection(ctx, noop);
  expect(result.section_images).toBeDefined();
  const images = result.section_images as any;
  expect(Array.isArray(images.features)).toBe(true);
  expect(Array.isArray(images.change_mgmt)).toBe(true);
  expect(Array.isArray(images.ops_efficiency)).toBe(true);
});

it('does not reuse the same image across slots', async () => {
  const result = await runImageSelection(ctx, noop);
  const images = result.section_images as any;
  const allIds = [...images.features, ...images.change_mgmt, ...images.ops_efficiency];
  const uniqueIds = new Set(allIds);
  expect(uniqueIds.size).toBe(allIds.length);
});
