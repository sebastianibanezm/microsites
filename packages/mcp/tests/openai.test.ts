const mockCreate = jest.fn();
const mockRetrieve = jest.fn();
const mockList = jest.fn();
const mockRunsCreate = jest.fn();
const mockRunsRetrieve = jest.fn();
const mockMessagesCreate = jest.fn();
const mockMessagesList = jest.fn();

class MockOpenAI {
  constructor(options: any) {}

  get beta() {
    return {
      threads: {
        create: mockCreate,
        runs: {
          create: mockRunsCreate,
          retrieve: mockRunsRetrieve,
        },
        messages: {
          create: mockMessagesCreate,
          list: mockMessagesList,
        },
      },
      assistants: {
        list: mockList,
      },
    };
  }
}

jest.mock('openai', () => {
  return {
    __esModule: true,
    default: MockOpenAI,
  };
});

import { createThread, addMessage, createRun, pollRun, getLatestAssistantMessage, listAllAssistants } from '../src/openai';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('createThread', () => {
  it('returns thread id', async () => {
    mockCreate.mockResolvedValue({ id: 'thread_abc' });
    const id = await createThread('sk-test');
    expect(id).toBe('thread_abc');
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});

describe('addMessage', () => {
  it('calls messages.create with correct args', async () => {
    mockMessagesCreate.mockResolvedValue({});
    await addMessage('sk-test', 'thread_abc', 'Hello');
    expect(mockMessagesCreate).toHaveBeenCalledWith('thread_abc', {
      role: 'user',
      content: 'Hello',
    });
  });
});

describe('createRun', () => {
  it('returns run id', async () => {
    mockRunsCreate.mockResolvedValue({ id: 'run_xyz' });
    const id = await createRun('sk-test', 'thread_abc', 'asst_123');
    expect(id).toBe('run_xyz');
    expect(mockRunsCreate).toHaveBeenCalledWith('thread_abc', { assistant_id: 'asst_123' });
  });
});

describe('pollRun', () => {
  it('returns completed status after polling', async () => {
    mockRunsRetrieve
      .mockResolvedValueOnce({ status: 'in_progress' })
      .mockResolvedValueOnce({ status: 'completed' });

    const status = await pollRun('sk-test', 'thread_abc', 'run_xyz', { intervalMs: 0, timeoutMs: 5000 });
    expect(status).toBe('completed');
    expect(mockRunsRetrieve).toHaveBeenCalledTimes(2);
  });

  it('returns failed status immediately', async () => {
    mockRunsRetrieve.mockResolvedValue({ status: 'failed' });
    const status = await pollRun('sk-test', 'thread_abc', 'run_xyz', { intervalMs: 0, timeoutMs: 5000 });
    expect(status).toBe('failed');
  });

  it('throws on timeout', async () => {
    mockRunsRetrieve.mockResolvedValue({ status: 'in_progress' });
    await expect(
      pollRun('sk-test', 'thread_abc', 'run_xyz', { intervalMs: 0, timeoutMs: 10 })
    ).rejects.toThrow('timed out');
  });
});

describe('getLatestAssistantMessage', () => {
  it('returns text from first assistant message', async () => {
    mockMessagesList.mockResolvedValue({
      data: [
        {
          role: 'assistant',
          content: [{ type: 'text', text: { value: 'Hello there!' } }],
        },
      ],
    });
    const text = await getLatestAssistantMessage('sk-test', 'thread_abc');
    expect(text).toBe('Hello there!');
  });

  it('throws if no assistant message found', async () => {
    mockMessagesList.mockResolvedValue({ data: [] });
    await expect(getLatestAssistantMessage('sk-test', 'thread_abc')).rejects.toThrow('No assistant message');
  });

  it('throws if assistant message has no text content', async () => {
    mockMessagesList.mockResolvedValue({
      data: [
        {
          role: 'assistant',
          content: [{ type: 'image_file', image_file: { file_id: 'file_123' } }],
        },
      ],
    });
    await expect(getLatestAssistantMessage('sk-test', 'thread_abc')).rejects.toThrow('No text content');
  });
});

describe('listAllAssistants', () => {
  it('paginates and returns named assistants sorted by name', async () => {
    mockList
      .mockResolvedValueOnce({
        data: [
          { id: 'asst_1', name: 'Zebra', model: 'gpt-4o' },
          { id: 'asst_2', name: '', model: 'gpt-4o' },
        ],
        has_more: true,
        last_id: 'asst_2',
      })
      .mockResolvedValueOnce({
        data: [{ id: 'asst_3', name: 'Apple', model: 'gpt-4o' }],
        has_more: false,
        last_id: 'asst_3',
      });

    const result = await listAllAssistants('sk-test');
    expect(result).toEqual([
      { id: 'asst_3', name: 'Apple', model: 'gpt-4o' },
      { id: 'asst_1', name: 'Zebra', model: 'gpt-4o' },
    ]);
  });
});
