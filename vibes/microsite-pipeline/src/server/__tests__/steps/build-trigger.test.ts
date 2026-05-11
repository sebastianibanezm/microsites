import { runBuildTrigger } from '../../pipeline/steps/build-trigger';

jest.mock(
  '../../../lib/build/payload-assembler',
  () => ({
    assemblePayload: jest.fn().mockReturnValue({ workflow_type: 'abm', data: {} }),
  }),
);

jest.mock(
  '../../../lib/build/build-api-client',
  () => ({
    runBuildWithPolling: jest.fn().mockResolvedValue({ staging_url: 'https://staging.samsara.com/acme' }),
  }),
);

const ctx: any = {
  job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane', pdf_path: '', logo_path: '',
  generated_sections: [], section_images: {}, logo_asset_id: 'l-1',
  hero_image_contentful_id: 'h-1', exec_quote: { text: 'Q', contentful_id: 'eq-1' },
  customer_quote_contentful_id: 'cq-1', case_studies: [], company_report: {},
};

const noop = () => {};

it('assembles payload and returns staging_url', async () => {
  process.env.SAMSARA_BUILD_API_TOKEN = 'tok';
  const result = await runBuildTrigger(ctx, noop);
  expect(result.staging_url).toBe('https://staging.samsara.com/acme');
});

it('passes all ctx fields to assemblePayload', async () => {
  const { assemblePayload } = require('../../../lib/build/payload-assembler');
  await runBuildTrigger(ctx, noop);
  expect(assemblePayload).toHaveBeenCalledWith(
    expect.objectContaining({
      account_name: 'Acme',
      generated_sections: expect.any(Array),
    })
  );
});
