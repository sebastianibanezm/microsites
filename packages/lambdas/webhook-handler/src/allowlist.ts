import { getFromAllowlist } from '@samsara-microsite/shared';

export async function checkAllowlist(userId: string): Promise<void> {
  const allowed = await getFromAllowlist(userId);
  if (!allowed) {
    throw new Error(`User ${userId} is not on the allowlist`);
  }
}
