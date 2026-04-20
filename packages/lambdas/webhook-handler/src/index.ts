import { APIGatewayProxyHandler } from 'aws-lambda';
import { verifySlackSignature } from './slack-auth';
import { checkAllowlist } from './allowlist';
import { resolveSession, findActiveSession } from './session';
import { enqueueJob } from './enqueue';
import { routeInputStep, SlackEventPayload } from './input-router';
import { handleAdminCommand, SlashCommandBody } from './admin-handler';
import { uploadFileToS3 } from './s3-uploader';
import { Session, sendDM, updateSession, getSecret } from '@samsara-microsite/shared';
import { SFNClient, SendTaskSuccessCommand } from '@aws-sdk/client-sfn';

const sfn = new SFNClient({});

export const handler: APIGatewayProxyHandler = async (event) => {
  const headers = event.headers as Record<string, string | undefined>;
  const rawBody = event.body ?? '';

  try {
    await verifySlackSignature(headers, rawBody);
  } catch {
    return { statusCode: 401, body: 'Unauthorized' };
  }

  let body: Record<string, any>;
  try {
    body = JSON.parse(rawBody) as Record<string, any>;
  } catch {
    // Slack slash commands send application/x-www-form-urlencoded
    const params = new URLSearchParams(rawBody);
    body = Object.fromEntries(params.entries());
  }

  if (body.type === 'url_verification') {
    return { statusCode: 200, body: JSON.stringify({ challenge: body.challenge }) };
  }

  if (body.command === '/microsite-admin') {
    const { WebClient } = await import('@slack/web-api');
    const secrets = await getSecret('microsite/slack');
    const slackClient = new WebClient(secrets['bot_token'] as string);
    const responseText = await handleAdminCommand(
      { user_id: body.user_id as string, text: (body.text ?? '') as string, response_url: (body.response_url ?? '') as string },
      slackClient
    );
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_type: 'ephemeral', text: responseText }),
    };
  }

  const slackEvent = body.event;
  if (!slackEvent) return { statusCode: 200, body: 'OK' };

  const userId = slackEvent.user ?? slackEvent.user_id;
  const channelId = slackEvent.channel ?? slackEvent.channel_id;

  try {
    await checkAllowlist(userId);
  } catch {
    await sendDM(
      channelId,
      "Sorry, you're not authorized to use this bot. Contact the Growth team to request access."
    );
    return { statusCode: 200, body: 'OK' };
  }

  if (slackEvent.type === 'message' && slackEvent.channel_type === 'im') {
    const existingSession = await findActiveSession(userId);

    // task_token is set by SFN waitForTaskToken — resume directly without routing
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

    if (existingSession && existingSession.step !== 'pipeline_running') {
      const slackEventPayload: SlackEventPayload = {
        type: slackEvent.type,
        text: slackEvent.text,
        files: slackEvent.files,
      };

      const routeResult = await routeInputStep({ session: existingSession, event: slackEventPayload });

      if (routeResult.sessionPatch != null) {
        // Upload file to S3 before persisting session patch when file steps complete
        if (
          (existingSession.step === 'awaiting_pdf' || existingSession.step === 'awaiting_logo') &&
          slackEvent.files?.length
        ) {
          const secrets = await getSecret('microsite/slack');
          const botToken = secrets['bot_token'];
          const file = slackEvent.files[0] as { id: string; mimetype: string; url_private_download: string };
          const s3Key =
            existingSession.step === 'awaiting_pdf'
              ? `uploads/${existingSession.job_id}/account-plan.pdf`
              : `uploads/${existingSession.job_id}/logo.png`;

          await uploadFileToS3({
            slackFileUrl: file.url_private_download,
            s3Key,
            contentType: file.mimetype,
            botToken,
          });
        }

        await updateSession(userId, existingSession.job_id, routeResult.sessionPatch as Partial<Session>);
      }

      // exec_sponsor step sets resumeTaskToken when no SFN token is in session yet
      if (routeResult.resumeTaskToken && existingSession.task_token) {
        await sfn.send(new SendTaskSuccessCommand({
          taskToken: existingSession.task_token,
          output: JSON.stringify({ reply: slackEvent.text }),
        }));
        await updateSession(userId, existingSession.job_id, { task_token: undefined });
      }

      if (routeResult.triggerPipeline) {
        await enqueueJob(existingSession, 'message', slackEvent.ts);
      }

      await sendDM(channelId, routeResult.replyText);
      return { statusCode: 200, body: 'OK' };
    }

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
