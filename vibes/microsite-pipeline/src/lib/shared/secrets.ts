import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';

const client = new SecretsManagerClient({});
const cache = new Map<string, Record<string, string>>();

export async function getSecret(secretName: string): Promise<Record<string, string>> {
  if (cache.has(secretName)) return cache.get(secretName)!;
  const { SecretString } = await client.send(
    new GetSecretValueCommand({ SecretId: secretName })
  );
  if (!SecretString) throw new Error(`Secret ${secretName} has no string value`);
  const parsed = JSON.parse(SecretString) as Record<string, string>;
  cache.set(secretName, parsed);
  return parsed;
}
