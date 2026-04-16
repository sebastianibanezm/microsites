import { APIGatewayProxyHandler } from 'aws-lambda';
import { verifySlackSignature } from './slack-auth';
import { checkAllowlist } from './allowlist';
import { resolveSession, findActiveSession } from './session';
import { enqueueJob } from './enqueue';
import { sendDM, updateSession } from '@samsara-microsite/shared';
import { SFNClient, SendTaskSuccessCommand } from '@aws-sdk/client-sfn';

const sfn = new SFNClient({});

export const handler: APIGatewayProxyHandler = async (event) => {
  const headers = event.headers as Record<string, string | undefined>;
  const rawBody = event.body ?? '';

  // 1. Signature verification
  try {
    await verifySlackSignature(headers, rawBody);
  } catch {
    return { statusCode: 401, body: 'Unauthorized' };
  }

  let body: Record<string, any>;
  try {
    body = JSON.parse(rawBody) as Record<string, any>;
  } catch {
    return { statusCode: 400, body: 'Bad Request' };
  }

  // 2. URL verification challenge (Slack sends this during app setup)
  if (body.type === 'url_verification') {
    return { statusCode: 200, body: JSON.stringify({ challenge: body.challenge }) };
  }

  const slackEvent = body.event;
  if (!slackEvent) return { statusCode: 200, body: 'OK' };

  const userId = slackEvent.user ?? slackEvent.user_id;
  const channelId = slackEvent.channel ?? slackEvent.channel_id;

  // 3. Allowlist check — respond 200 to Slack (so it doesn't retry) but DM the user
  try {
    await checkAllowlist(userId);
  } catch {
    await sendDM(
      channelId,
      "Sorry, you're not authorized to use this bot. Contact the Growth team to request access."
    );
    return { statusCode: 200, body: 'OK' };
  }

  // 4. Route by event type
  if (slackEvent.type === 'message' && slackEvent.channel_type === 'im') {
    const existingSession = await findActiveSession(userId);

    // 4a. Mid-pipeline reply (human-in-the-loop resume)
    if (
      existingSession &&
      existingSession.step?.startsWith('awaiting_') &&
      existingSession.sfn_execution_arn &&
      existingSession.task_token
    ) {
      await sfn.send(new SendTaskSuccessCommand({
        taskToken: existingSession.task_token,
        output: JSON.stringify({ reply: slackEvent.text }),
      }));
      // Clear task_token after use
      await updateSession(userId, existingSession.job_id, { task_token: undefined });
      return { statusCode: 200, body: 'OK' };
    }

    // 4b. New request
    const session = await resolveSession(userId, channelId);
    await enqueueJob(session, 'message', slackEvent.ts);
    await sendDM(channelId, 'Ready to build your microsite. What\'s the account name?');
  }

  if (slackEvent.type === 'file_shared') {
    const session = await findActiveSession(userId);
    if (session) {
      await updateSession(userId, session.job_id, {
        [`file_${slackEvent.file_id}`]: slackEvent.file_id,
      } as any);
    }
  }

  return { statusCode: 200, body: 'OK' };
};
