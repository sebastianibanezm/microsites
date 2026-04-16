import nock from 'nock';
import { selectCaseStudies } from '../src/case-study-selector';
import { CaseStudy, Session } from '@samsara-microsite/shared';

jest.mock('@samsara-microsite/shared', () => ({
  getSession: jest.fn(),
  updateSession: jest.fn(),
  sendProgressUpdate: jest.fn(),
  getCaseStudies: jest.fn(),
  getSecret: jest.fn(),
}));

jest.mock('@anthropic-ai/sdk');

import {
  getSession,
  updateSession,
  sendProgressUpdate,
  getCaseStudies,
  getSecret,
} from '@samsara-microsite/shared';
import Anthropic from '@anthropic-ai/sdk';

const mockGetSession = getSession as jest.MockedFunction<typeof getSession>;
const mockUpdateSession = updateSession as jest.MockedFunction<typeof updateSession>;
const mockSendProgressUpdate = sendProgressUpdate as jest.MockedFunction<typeof sendProgressUpdate>;
const mockGetCaseStudies = getCaseStudies as jest.MockedFunction<typeof getCaseStudies>;
const mockGetSecret = getSecret as jest.MockedFunction<typeof getSecret>;
const MockAnthropicConstructor = Anthropic as unknown as jest.Mock;

const SAMSARAGPT_BASE = 'https://samsaragpt.example.com';

const makeCS = (id: string, company: string, valid = true): CaseStudy => ({
  airtable_record_id: id,
  company,
  metric_title: 'Uptime',
  metric_value: '99%',
  url: `https://example.com/${id}`,
  contentful_id_image: valid ? `img-${id}` : '',
  contentful_id_logo: valid ? `logo-${id}` : '',
  contentful_id_logo_hover: valid ? `hover-${id}` : '',
});

const baseEvent = {
  job_id: 'job-1',
  slack_user_id: 'U123',
  slack_channel_id: 'C456',
};

const baseSession: Session = {
  pk: 'USER#U123',
  sk: 'SESSION#job-1',
  job_id: 'job-1',
  slack_user_id: 'U123',
  slack_channel_id: 'C456',
  status: 'running' as Session['status'],
  step: 'asset-resolution',
  ttl: 9999999999,
  company_report: {
    account_name: 'Acme Logistics',
    industry: 'Logistics',
    segment: 'Enterprise',
    region: 'North America',
    country: 'US',
    language: 'en-US',
    company_summary: 'A logistics company',
    key_initiatives: [],
    samsara_relevance: 'Fleet management',
    account_team: [],
    exec_sponsor: null,
    samsaragpt_available: true,
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  nock.cleanAll();
  mockUpdateSession.mockResolvedValue(undefined);
  mockSendProgressUpdate.mockResolvedValue(undefined);
  mockGetSession.mockResolvedValue(baseSession);
  mockGetSecret.mockImplementation(async (name: string): Promise<Record<string, string>> => {
    if (name === 'microsite/samsaragpt') return { api_key: 'test-key', base_url: SAMSARAGPT_BASE };
    if (name === 'microsite/anthropic') return { api_key: 'test-anthropic-key' };
    return {};
  });
});

afterAll(() => {
  nock.restore();
});

describe('selectCaseStudies', () => {
  test('Test 1: SamsaraGPT returns 3 valid matches', async () => {
    const caseStudies: CaseStudy[] = [
      makeCS('r1', 'Navistar'),
      makeCS('r2', 'Schneider'),
      makeCS('r3', 'Werner'),
      makeCS('r4', 'BadRecord', false),
    ];
    mockGetCaseStudies.mockResolvedValue(caseStudies);

    const mockCreate = jest.fn();
    MockAnthropicConstructor.mockImplementation(() => ({ messages: { create: mockCreate } }));

    nock(SAMSARAGPT_BASE)
      .post('/api/samsaragpt/query')
      .reply(200, { response: 'Navistar, Schneider and Werner are great case studies for logistics' });

    const result = await selectCaseStudies(baseEvent);

    expect(result.case_studies).toHaveLength(3);
    expect(mockUpdateSession).toHaveBeenCalledWith(
      baseEvent.slack_user_id,
      baseEvent.job_id,
      expect.objectContaining({
        case_studies: expect.arrayContaining([expect.objectContaining({ company: 'Navistar' })]),
      })
    );
    expect(mockSendProgressUpdate).toHaveBeenCalledWith(
      baseEvent.slack_channel_id,
      '✅',
      '3 case studies selected'
    );
  });

  test('Test 2: SamsaraGPT returns 2 matches, Claude fills 3rd', async () => {
    const caseStudies: CaseStudy[] = [
      makeCS('r1', 'Navistar'),
      makeCS('r2', 'Schneider'),
      makeCS('r3', 'Werner'),
      makeCS('r4', 'J.B. Hunt'),
    ];
    mockGetCaseStudies.mockResolvedValue(caseStudies);

    nock(SAMSARAGPT_BASE)
      .post('/api/samsaragpt/query')
      .reply(200, { response: 'Navistar and Schneider are excellent choices for this account' });

    const mockCreate = jest.fn().mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify({ selected_indices: [1] }) }],
    });
    MockAnthropicConstructor.mockImplementation(() => ({ messages: { create: mockCreate } }));

    const result = await selectCaseStudies(baseEvent);

    expect(result.case_studies).toHaveLength(3);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    const [, , fields] = (mockUpdateSession as jest.Mock).mock.calls[0] as [
      string,
      string,
      { case_studies: CaseStudy[] }
    ];
    expect(fields.case_studies).toHaveLength(3);
  });

  test('Test 3: SamsaraGPT unavailable, Claude ranks all', async () => {
    const caseStudies: CaseStudy[] = [
      makeCS('r1', 'Navistar'),
      makeCS('r2', 'Schneider'),
      makeCS('r3', 'Werner'),
    ];
    mockGetCaseStudies.mockResolvedValue(caseStudies);

    nock(SAMSARAGPT_BASE)
      .post('/api/samsaragpt/query')
      .replyWithError('Network error');

    const mockCreate = jest.fn().mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify({ selected_indices: [1, 2, 3] }) }],
    });
    MockAnthropicConstructor.mockImplementation(() => ({ messages: { create: mockCreate } }));

    const result = await selectCaseStudies(baseEvent);

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(result.case_studies).toHaveLength(3);
    const [, , fields] = (mockUpdateSession as jest.Mock).mock.calls[0] as [
      string,
      string,
      { case_studies: CaseStudy[] }
    ];
    expect(fields.case_studies).toHaveLength(3);
  });

  test('Test 4: fewer than 3 valid case studies throws', async () => {
    const caseStudies: CaseStudy[] = [
      makeCS('r1', 'Navistar'),
      makeCS('r2', 'Schneider'),
      makeCS('r3', 'BadRecord', false),
    ];
    mockGetCaseStudies.mockResolvedValue(caseStudies);

    await expect(selectCaseStudies(baseEvent)).rejects.toThrow('Not enough valid case studies');
  });
});
