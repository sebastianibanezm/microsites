import { DynamoDBClient, PutItemCommand, DeleteItemCommand, ScanCommand } from '@aws-sdk/client-dynamodb';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { WebClient } from '@slack/web-api';

export interface SlashCommandBody {
  user_id: string;
  text: string;
  response_url: string;
}

const dynamo = new DynamoDBClient({});
const secretsManager = new SecretsManagerClient({});
const ALLOWLIST_TABLE = process.env.ALLOWLIST_TABLE_NAME ?? 'microsite-allowlist';
const ADMIN_USERS_SECRET = 'microsite/admin-users';

async function getAdminUsers(): Promise<string[]> {
  const result = await secretsManager.send(new GetSecretValueCommand({ SecretId: ADMIN_USERS_SECRET }));
  return JSON.parse(result.SecretString ?? '[]') as string[];
}

function parseUserMention(text: string): string | null {
  const match = text.match(/<@(U[A-Z0-9]+)(?:\|[^>]*)?>/);
  if (match) return match[1];
  const bare = text.trim().match(/^(U[A-Z0-9]+)$/);
  return bare ? bare[1] : null;
}

export async function handleAdminCommand(body: SlashCommandBody, slackClient: WebClient): Promise<string> {
  const adminUsers = await getAdminUsers();
  if (!adminUsers.includes(body.user_id)) {
    return 'You are not authorized to use /microsite-admin. Contact the Growth team.';
  }

  const [subcommand, ...args] = (body.text ?? '').trim().split(/\s+/);

  switch (subcommand) {
    case 'add': {
      const targetUserId = parseUserMention(args.join(' '));
      if (!targetUserId) return 'Usage: `/microsite-admin add @username`';
      await dynamo.send(new PutItemCommand({
        TableName: ALLOWLIST_TABLE,
        Item: {
          pk: { S: 'ALLOWLIST#users' },
          sk: { S: `USER#${targetUserId}` },
          slack_user_id: { S: targetUserId },
          added_by: { S: body.user_id },
          added_at: { S: new Date().toISOString() },
        },
      }));
      return `<@${targetUserId}> has been added to the microsite bot allowlist.`;
    }

    case 'remove': {
      const targetUserId = parseUserMention(args.join(' '));
      if (!targetUserId) return 'Usage: `/microsite-admin remove @username`';
      await dynamo.send(new DeleteItemCommand({
        TableName: ALLOWLIST_TABLE,
        Key: { pk: { S: 'ALLOWLIST#users' }, sk: { S: `USER#${targetUserId}` } },
      }));
      return `<@${targetUserId}> has been removed from the microsite bot allowlist.`;
    }

    case 'list': {
      const result = await dynamo.send(new ScanCommand({
        TableName: ALLOWLIST_TABLE,
        FilterExpression: 'pk = :pk',
        ExpressionAttributeValues: { ':pk': { S: 'ALLOWLIST#users' } },
      }));

      if (!result.Items || result.Items.length === 0) return 'No users are currently on the allowlist.';

      const lines: string[] = ['*Current allowlist:*'];
      for (const item of result.Items) {
        const userId = item.slack_user_id?.S ?? 'unknown';
        try {
          const userInfo = await slackClient.users.info({ user: userId });
          const displayName = userInfo.user?.profile?.display_name ?? userInfo.user?.real_name ?? userId;
          lines.push(`• <@${userId}> (${displayName})`);
        } catch {
          lines.push(`• <@${userId}>`);
        }
      }
      return lines.join('\n');
    }

    default:
      return [
        '*Microsite Admin Commands:*',
        '`/microsite-admin add @user` — add a user to the allowlist',
        '`/microsite-admin remove @user` — remove a user from the allowlist',
        '`/microsite-admin list` — list all allowed users',
      ].join('\n');
  }
}
