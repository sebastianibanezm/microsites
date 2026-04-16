import { getSession, updateSession, sendProgressUpdate, getHeroImage } from '@samsara-microsite/shared';
import { selectHeroImage } from '../src/hero-selector';

jest.mock('@samsara-microsite/shared', () => ({
  getSession: jest.fn(),
  updateSession: jest.fn(),
  sendProgressUpdate: jest.fn(),
  getHeroImage: jest.fn(),
}));

const mockGetSession = getSession as jest.MockedFunction<typeof getSession>;
const mockUpdateSession = updateSession as jest.MockedFunction<typeof updateSession>;
const mockSendProgressUpdate = sendProgressUpdate as jest.MockedFunction<typeof sendProgressUpdate>;
const mockGetHeroImage = getHeroImage as jest.MockedFunction<typeof getHeroImage>;

const baseEvent = {
  job_id: 'job-1',
  slack_user_id: 'U123',
  slack_channel_id: 'C456',
};

beforeEach(() => {
  jest.resetAllMocks();
  mockUpdateSession.mockResolvedValue(undefined);
  mockSendProgressUpdate.mockResolvedValue(undefined);
});

test('exact match found', async () => {
  mockGetSession.mockResolvedValue({
    company_report: { industry: 'Transportation & Logistics', language: 'en-US' },
  } as any);
  mockGetHeroImage.mockResolvedValue({
    industry: 'Transportation & Logistics',
    language: 'en-US',
    contentful_id: 'ct123',
  });

  const result = await selectHeroImage(baseEvent as any);

  expect(result).toEqual({ contentful_id: 'ct123' });
  expect(mockUpdateSession).toHaveBeenCalledWith('U123', 'job-1', {
    hero_image_contentful_id: 'ct123',
  });
  expect(mockSendProgressUpdate).toHaveBeenCalledWith(
    'C456',
    '✅',
    'Hero image selected (Transportation & Logistics)',
  );
});

test('no exact match, language fallback to en-US', async () => {
  mockGetSession.mockResolvedValue({
    company_report: { industry: 'Logistics', language: 'es-MX' },
  } as any);
  mockGetHeroImage
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ contentful_id: 'ct456', industry: 'Logistics', language: 'en-US' });

  const result = await selectHeroImage(baseEvent as any);

  expect(result).toEqual({ contentful_id: 'ct456' });
  expect(mockUpdateSession).toHaveBeenCalledWith('U123', 'job-1', {
    hero_image_contentful_id: 'ct456',
  });
});

test('no match even with fallback', async () => {
  mockGetSession.mockResolvedValue({
    company_report: { industry: 'Unknown', language: 'es-MX' },
  } as any);
  mockGetHeroImage.mockResolvedValue(null);

  await expect(selectHeroImage(baseEvent as any)).rejects.toThrow(
    'No hero image found for industry',
  );
});
