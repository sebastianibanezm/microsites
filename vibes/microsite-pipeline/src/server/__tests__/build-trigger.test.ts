import { runBuildTrigger } from '../pipeline/steps/build-trigger';
import type { JobContext } from '../pipeline/runner';

jest.mock('../../lib/build/payload-assembler', () => ({
  assemblePayload: jest.fn().mockReturnValue({ data: [] }),
}));
jest.mock('../../lib/build/build-api-client', () => ({
  runBuildWithPolling: jest.fn().mockResolvedValue({ staging_url: 'https://staging.example.com' }),
}));

const BASE_CTX: JobContext = {
  job_id: 'j1',
  account_name: 'Acme',
  exec_sponsor: 'Jane',
  pdf_path: '/tmp/j1/account-plan.pdf',
  logo_path: '/tmp/j1/logo.png',
  cta_text: 'Get a Demo',
  cta_url: 'https://www.samsara.com/demo',
};

beforeEach(() => jest.clearAllMocks());

const noop = () => {};

it('passes cta_text and cta_url to assemblePayload in sessionLike', async () => {
  const { assemblePayload } = require('../../lib/build/payload-assembler');
  await runBuildTrigger(BASE_CTX, noop);
  expect(assemblePayload).toHaveBeenCalledWith(
    expect.objectContaining({ cta_text: 'Get a Demo', cta_url: 'https://www.samsara.com/demo' })
  );
});
