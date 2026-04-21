import { runBuildTrigger } from '../pipeline/steps/build-trigger';
import type { JobContext } from '../pipeline/runner';

const mockAssemblePayload = jest.fn().mockReturnValue({ data: [] });
const mockRunBuildWithPolling = jest.fn().mockResolvedValue({ staging_url: 'https://staging.example.com' });

// jest.mock paths must match the resolved absolute path since the modules exist on disk
jest.mock(
  '../../../../../packages/lambdas/pipeline/build-trigger/src/payload-assembler',
  () => ({ assemblePayload: mockAssemblePayload })
);
jest.mock(
  '../../../../../packages/lambdas/pipeline/build-trigger/src/build-api-client',
  () => ({ runBuildWithPolling: mockRunBuildWithPolling })
);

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

it('passes cta_text and cta_url to assemblePayload in sessionLike', async () => {
  await runBuildTrigger(BASE_CTX);
  expect(mockAssemblePayload).toHaveBeenCalledWith(
    expect.objectContaining({ cta_text: 'Get a Demo', cta_url: 'https://www.samsara.com/demo' })
  );
});
