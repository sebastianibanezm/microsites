import { WebClient } from '@slack/web-api';
import { getSession, updateSession } from '@samsara-microsite/shared';
import { sendDM, sendProgressUpdate } from '@samsara-microsite/shared';
import { getSecret } from '@samsara-microsite/shared';
import { AssetResolutionEvent } from '@samsara-microsite/shared';

export async function resolveTeam(event: AssetResolutionEvent & { taskToken: string }): Promise<{ status: 'resolved' | 'waiting_for_token' }> {
  const { job_id, slack_user_id, slack_channel_id, taskToken } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const report = session.company_report!;

  const { bot_token } = await getSecret('microsite/slack');
  const slackClient = new WebClient(bot_token);
  const userInfo = await slackClient.users.info({ user: slack_user_id });
  const initiatorEmail = (userInfo.user as any)?.profile?.email ?? '';

  const person1 = report.account_team.find(
    (m) => m.email.toLowerCase() === initiatorEmail.toLowerCase()
  );

  const team = [
    ...(person1 ? [{ ...person1, is_initiator: true }] : []),
    ...report.account_team.filter((m) => m.email.toLowerCase() !== initiatorEmail.toLowerCase()),
  ];

  if (report.exec_sponsor && report.account_team.length > 0) {
    await updateSession(slack_user_id, job_id, {
      team,
      exec_sponsor: report.exec_sponsor,
      step: 'asset_resolution',
    });
    await sendProgressUpdate(slack_channel_id, '✅', 'Team and exec sponsor identified');
    return { status: 'resolved' };
  }

  await updateSession(slack_user_id, job_id, {
    task_token: taskToken,
    step: 'awaiting_exec_sponsor',
    team,
  });

  const hasTeam = report.account_team.length > 0;
  const message = hasTeam
    ? "I couldn't find your exec sponsor automatically. Please reply with their full name and title (e.g. 'Jane Smith, VP of Operations')."
    : "I couldn't find your account team or exec sponsor automatically. Please reply with the exec sponsor's full name and title (e.g. 'Jane Smith, VP of Operations').";

  await sendDM(slack_channel_id, message);
  return { status: 'waiting_for_token' };
}
