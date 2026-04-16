const mockPostMessage = jest.fn().mockResolvedValue({ ok: true });

let sendDM: typeof import('../slack-client').sendDM;
let sendProgressUpdate: typeof import('../slack-client').sendProgressUpdate;

beforeEach(() => {
  jest.resetModules();
  mockPostMessage.mockClear();

  jest.mock('@slack/web-api', () => {
    const { WebClient } = jest.requireActual('@slack/web-api');
    const MockWebClient = jest.fn().mockImplementation(() => ({
      chat: { postMessage: mockPostMessage },
    }));
    return { ...jest.requireActual('@slack/web-api'), WebClient: MockWebClient };
  });

  jest.mock('../secrets', () => ({
    getSecret: jest.fn().mockResolvedValue({ bot_token: 'test-token' }),
  }));

  const slackClient = require('../slack-client');
  sendDM = slackClient.sendDM;
  sendProgressUpdate = slackClient.sendProgressUpdate;
});

describe('sendDM', () => {
  it('calls chat.postMessage with correct args', async () => {
    await sendDM('C123', 'hello');
    expect(mockPostMessage).toHaveBeenCalledWith({ channel: 'C123', text: 'hello' });
  });
});

describe('sendProgressUpdate', () => {
  it('formats message correctly', async () => {
    await sendProgressUpdate('C123', '🚀', 'Building...');
    expect(mockPostMessage).toHaveBeenCalledWith({ channel: 'C123', text: '🚀 Building...' });
  });
});
