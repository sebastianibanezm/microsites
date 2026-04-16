import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import Anthropic from '@anthropic-ai/sdk';

jest.mock('@anthropic-ai/sdk');
jest.mock('@samsara-microsite/shared', () => ({
  getSession: jest.fn(),
  updateSession: jest.fn(),
  sendProgressUpdate: jest.fn(),
  getImageBank: jest.fn(),
  getSecret: jest.fn(),
}));

const ddbMock = mockClient(DynamoDBClient);
const mockCreate = jest.fn();

import {
  getSession,
  updateSession,
  sendProgressUpdate,
  getImageBank,
  getSecret,
} from '@samsara-microsite/shared';
import { ImageBankRecord, SectionImages } from '@samsara-microsite/shared';
import { selectImages } from '../src/image-selector';

(Anthropic as unknown as jest.Mock).mockImplementation(() => ({
  messages: { create: mockCreate },
}));

const makeImage = (id: string): ImageBankRecord => ({
  airtable_record_id: `rec-${id}`,
  name: `Image ${id}`,
  description: `Desc ${id}`,
  in_depth_description: `Detail ${id}`,
  contentful_id: `cid-${id}`,
});

const makeClaudeResponse = (contentful_id: string) => ({
  content: [{ type: 'text', text: JSON.stringify({ contentful_id }) }],
});

const baseEvent = {
  job_id: 'job-123',
  slack_user_id: 'U123',
  slack_channel_id: 'C123',
};

const baseSession = {
  pk: 'USER#U123',
  sk: 'SESSION#job-123',
  job_id: 'job-123',
  status: 'running' as const,
  step: 'image_selection',
  slack_user_id: 'U123',
  slack_channel_id: 'C123',
  ttl: 9999999999,
};

beforeEach(() => {
  ddbMock.reset();
  mockCreate.mockReset();
  jest.clearAllMocks();

  (getSecret as jest.Mock).mockResolvedValue({ api_key: 'test-key' });
  (updateSession as jest.Mock).mockResolvedValue(undefined);
  (sendProgressUpdate as jest.Mock).mockResolvedValue(undefined);
  (getSession as jest.Mock).mockResolvedValue(baseSession);
});

describe('selectImages', () => {
  test('Test 1: 12 images selected with no duplicates', async () => {
    const images = Array.from({ length: 15 }, (_, i) => makeImage(String(i + 1)));
    (getImageBank as jest.Mock).mockResolvedValue(images);
    ddbMock.on(UpdateItemCommand).resolves({});

    // Mock Claude to return a different image for each of 12 slots
    for (let i = 0; i < 12; i++) {
      mockCreate.mockResolvedValueOnce(makeClaudeResponse(`cid-${i + 1}`));
    }

    const result = await selectImages(baseEvent);
    const { section_images } = result;

    expect(section_images.features).toHaveLength(4);
    expect(section_images.change_mgmt).toHaveLength(4);
    expect(section_images.ops_efficiency).toHaveLength(4);

    const all12 = [
      ...section_images.features,
      ...section_images.change_mgmt,
      ...section_images.ops_efficiency,
    ];
    expect(new Set(all12).size).toBe(12);

    expect(updateSession).toHaveBeenCalledWith(
      'U123',
      'job-123',
      expect.objectContaining({ section_images: expect.any(Object) })
    );
    expect(sendProgressUpdate).toHaveBeenCalledWith('C123', '✅', '12 images selected (no duplicates)');
  });

  test('Test 2: atomic DynamoDB usage_count incremented 12 times', async () => {
    const images = Array.from({ length: 15 }, (_, i) => makeImage(String(i + 1)));
    (getImageBank as jest.Mock).mockResolvedValue(images);
    ddbMock.on(UpdateItemCommand).resolves({});

    for (let i = 0; i < 12; i++) {
      mockCreate.mockResolvedValueOnce(makeClaudeResponse(`cid-${i + 1}`));
    }

    await selectImages(baseEvent);

    const calls = ddbMock.commandCalls(UpdateItemCommand);
    expect(calls).toHaveLength(12);

    for (const call of calls) {
      expect(call.args[0].input.Key).toEqual({
        pk: { S: expect.stringContaining('IMAGE#') },
      });
    }
  });

  test('Test 3: image bank exhausted mid-selection (only 11 images)', async () => {
    const images = Array.from({ length: 11 }, (_, i) => makeImage(String(i + 1)));
    (getImageBank as jest.Mock).mockResolvedValue(images);
    ddbMock.on(UpdateItemCommand).resolves({});

    // Claude always returns cid-1; after 11 unique selections exclusionSet fills up,
    // it resets and cid-1 is available again for the 12th slot
    mockCreate.mockResolvedValue(makeClaudeResponse('cid-1'));

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await selectImages(baseEvent);

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Image bank exhausted')
    );
    expect(updateSession).toHaveBeenCalled();

    warnSpy.mockRestore();
  });

  test('Test 4: Claude returns unknown contentful_id, falls back to first candidate', async () => {
    const images = Array.from({ length: 15 }, (_, i) => makeImage(String(i + 1)));
    (getImageBank as jest.Mock).mockResolvedValue(images);
    ddbMock.on(UpdateItemCommand).resolves({});

    // First call returns unknown id, remaining 11 return valid ids
    mockCreate.mockResolvedValueOnce(makeClaudeResponse('unknown-id'));
    for (let i = 1; i < 12; i++) {
      mockCreate.mockResolvedValueOnce(makeClaudeResponse(`cid-${i + 1}`));
    }

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const result = await selectImages(baseEvent);

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('unknown contentful_id')
    );

    const all12 = [
      ...result.section_images.features,
      ...result.section_images.change_mgmt,
      ...result.section_images.ops_efficiency,
    ];
    expect(all12).toHaveLength(12);

    warnSpy.mockRestore();
  });
});
