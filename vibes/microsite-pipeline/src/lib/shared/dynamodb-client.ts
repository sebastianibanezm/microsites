import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import { Session } from './types';

const raw = new DynamoDBClient({});
export const ddb = DynamoDBDocumentClient.from(raw);

export async function getSession(userId: string, jobId: string): Promise<Session | null> {
  const result = await ddb.send(
    new GetCommand({
      TableName: process.env.SESSIONS_TABLE!,
      Key: { pk: `USER#${userId}`, sk: `SESSION#${jobId}` },
    })
  );
  return (result.Item as Session) ?? null;
}

export async function getActiveSession(userId: string): Promise<Session | null> {
  const result = await ddb.send(
    new QueryCommand({
      TableName: process.env.SESSIONS_TABLE!,
      KeyConditionExpression: 'pk = :pk',
      FilterExpression: '#status = :active',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':pk': `USER#${userId}`,
        ':active': 'active',
      },
    })
  );
  const items = result.Items ?? [];
  return items.length > 0 ? (items[0] as Session) : null;
}

export async function putSession(session: Session): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: process.env.SESSIONS_TABLE!,
      Item: session,
    })
  );
}

export async function updateSession(
  userId: string,
  jobId: string,
  fields: Partial<Session>
): Promise<void> {
  const entries = Object.entries(fields).filter(([key]) => key !== 'pk' && key !== 'sk');
  if (entries.length === 0) return;

  const expressionParts: string[] = [];
  const expressionAttributeNames: Record<string, string> = {};
  const expressionAttributeValues: Record<string, unknown> = {};

  entries.forEach(([key, value], i) => {
    const nameToken = `#key${i}`;
    const valueToken = `:val${i}`;
    expressionParts.push(`${nameToken} = ${valueToken}`);
    expressionAttributeNames[nameToken] = key;
    expressionAttributeValues[valueToken] = value;
  });

  await ddb.send(
    new UpdateCommand({
      TableName: process.env.SESSIONS_TABLE!,
      Key: { pk: `USER#${userId}`, sk: `SESSION#${jobId}` },
      UpdateExpression: `SET ${expressionParts.join(', ')}`,
      ExpressionAttributeNames: expressionAttributeNames,
      ExpressionAttributeValues: expressionAttributeValues,
    })
  );
}

export async function getFromAllowlist(userId: string): Promise<boolean> {
  const result = await ddb.send(
    new GetCommand({
      TableName: process.env.ALLOWLIST_TABLE!,
      Key: { pk: 'ALLOWLIST#users', sk: `USER#${userId}` },
    })
  );
  return result.Item !== undefined;
}
