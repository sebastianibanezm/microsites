import Anthropic from '@anthropic-ai/sdk';
jest.mock('@anthropic-ai/sdk');
const mockCreate = jest.fn();
(Anthropic as unknown as jest.Mock).mockImplementation(() => ({ messages: { create: mockCreate } }));

jest.mock('@samsara-microsite/shared', () => ({
  getSecret: jest.fn().mockResolvedValue({ api_key: 'test-key' }),
}));
import { getSecret } from '@samsara-microsite/shared';
import { formatAsJson } from '../src/json-formatter';

beforeEach(() => {
  jest.clearAllMocks();
  (getSecret as jest.Mock).mockResolvedValue({ api_key: 'test-key' });
});

describe('formatAsJson', () => {
  it('returns parsed JSON object', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: '{"Hero_Tagline":"test"}' }],
    });
    const result = await formatAsJson({
      freeCopy: 'copy',
      jsonSchema: '{"Hero_Tagline":""}',
      sectionName: 'Hero',
    });
    expect(typeof result).toBe('object');
    expect(result).toEqual({ Hero_Tagline: 'test' });
  });

  it('retries on first parse failure and succeeds', async () => {
    mockCreate
      .mockResolvedValueOnce({ content: [{ type: 'text', text: 'invalid {' }] })
      .mockResolvedValueOnce({ content: [{ type: 'text', text: '{"Hero_Tagline":"test"}' }] });

    const result = await formatAsJson({
      freeCopy: 'copy',
      jsonSchema: '{"Hero_Tagline":""}',
      sectionName: 'Hero',
    });

    expect(mockCreate).toHaveBeenCalledTimes(2);
    const secondCallPrompt = mockCreate.mock.calls[1][0].messages[0].content as string;
    expect(secondCallPrompt).toContain('JSON.parse failed');
    expect(result).toEqual({ Hero_Tagline: 'test' });
  });

  it('throws after second consecutive parse failure', async () => {
    mockCreate.mockResolvedValue({ content: [{ type: 'text', text: 'still invalid {' }] });

    await expect(
      formatAsJson({ freeCopy: 'copy', jsonSchema: '{}', sectionName: 'Hero' })
    ).rejects.toThrow('Failed to format section JSON after retry');
  });

  it('strips markdown code fences from response', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: '```json\n{"Hero_Tagline":"test"}\n```' }],
    });
    const result = await formatAsJson({
      freeCopy: 'copy',
      jsonSchema: '{}',
      sectionName: 'Hero',
    });
    expect(result).toEqual({ Hero_Tagline: 'test' });
  });

  it('passes the json_schema in the prompt', async () => {
    mockCreate.mockResolvedValue({ content: [{ type: 'text', text: '{}' }] });
    const schema = '{"My_Unique_Field_Marker":""}';
    await formatAsJson({ freeCopy: 'copy', jsonSchema: schema, sectionName: 'Hero' });
    const prompt = mockCreate.mock.calls[0][0].messages[0].content as string;
    expect(prompt).toContain('My_Unique_Field_Marker');
  });
});
