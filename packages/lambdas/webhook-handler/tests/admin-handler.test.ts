import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient, PutItemCommand, DeleteItemCommand, ScanCommand } from '@aws-sdk/client-dynamodb';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { handleAdminCommand } from '../src/admin-handler';

const ddbMock = mockClient(DynamoDBClient);
const secretsMock = mockClient(SecretsManagerClient);

const mockSlackClient = {
  users: {
    info: jest.fn().mockResolvedValue({ user: { profile: { display_name: 'Test User' }, real_name: 'Test User Real' } }),
  },
} as any;

beforeEach(() => {
  ddbMock.reset();
  secretsMock.reset();
  secretsMock.on(GetSecretValueCommand).resolves({ SecretString: JSON.stringify(['UADMIN123']) });
  process.env.ALLOWLIST_TABLE_NAME = 'microsite-allowlist';
});

describe('handleAdminCommand', () => {
  it('adds a user to the allowlist', async () => {
    ddbMock.on(PutItemCommand).resolves({});
    const result = await handleAdminCommand(
      { user_id: 'UADMIN123', text: 'add <@UNEWUSER>', response_url: '' },
      mockSlackClient
    );
    expect(result).toContain('<@UNEWUSER>');
    expect(result).toContain('added');
    const calls = ddbMock.commandCalls(PutItemCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0].input.Item?.sk?.S).toBe('USER#UNEWUSER');
  });

  it('removes a user from the allowlist', async () => {
    ddbMock.on(DeleteItemCommand).resolves({});
    const result = await handleAdminCommand(
      { user_id: 'UADMIN123', text: 'remove <@UOLDUSER>', response_url: '' },
      mockSlackClient
    );
    expect(result).toContain('<@UOLDUSER>');
    expect(result).toContain('removed');
    const deleteCalls = ddbMock.commandCalls(DeleteItemCommand);
    expect(deleteCalls).toHaveLength(1);
    expect(deleteCalls[0].args[0].input.Key?.sk?.S).toBe('USER#UOLDUSER');
  });

  it('lists users with display names', async () => {
    ddbMock.on(ScanCommand).resolves({
      Items: [{ pk: { S: 'ALLOWLIST#users' }, sk: { S: 'USER#UABC' }, slack_user_id: { S: 'UABC' } }],
    });
    const result = await handleAdminCommand(
      { user_id: 'UADMIN123', text: 'list', response_url: '' },
      mockSlackClient
    );
    expect(result).toContain('<@UABC>');
    expect(result).toContain('Test User');
  });

  it('returns empty list message when no users', async () => {
    ddbMock.on(ScanCommand).resolves({ Items: [] });
    const result = await handleAdminCommand(
      { user_id: 'UADMIN123', text: 'list', response_url: '' },
      mockSlackClient
    );
    expect(result).toContain('No users');
  });

  it('rejects non-admin users', async () => {
    const result = await handleAdminCommand(
      { user_id: 'UNOTADMIN', text: 'list', response_url: '' },
      mockSlackClient
    );
    expect(result).toContain('not authorized');
  });

  it('returns usage for unknown subcommand', async () => {
    const result = await handleAdminCommand(
      { user_id: 'UADMIN123', text: 'foobar', response_url: '' },
      mockSlackClient
    );
    expect(result).toContain('/microsite-admin add');
  });

  it('returns error for malformed mention in add', async () => {
    const result = await handleAdminCommand(
      { user_id: 'UADMIN123', text: 'add notauser', response_url: '' },
      mockSlackClient
    );
    expect(result).toContain('Usage');
  });
});
