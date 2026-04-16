import type { Session } from '@samsara-microsite/shared';

export type SlackEventPayload = {
  type: string;
  text?: string;
  files?: Array<{
    id: string;
    mimetype: string;
    url_private_download: string;
  }>;
};

export type SessionPatch = Partial<{
  [K in keyof Session]: Session[K] | null;
}>;

export type InputRouterResult = {
  sessionPatch: SessionPatch | null;
  replyText: string;
  triggerPipeline?: boolean;
  resumeTaskToken?: boolean;
};

export async function routeInputStep(params: {
  session: Session;
  event: SlackEventPayload;
}): Promise<InputRouterResult> {
  const { session, event } = params;
  const jobId = session.job_id;

  switch (session.step) {
    case 'awaiting_account_name': {
      const name = (event.text ?? '').trim();
      if (!name) {
        return { sessionPatch: null, replyText: 'Please provide an account name to get started.' };
      }
      if (name.length > 200) {
        return { sessionPatch: null, replyText: 'Account name is too long. Please keep it under 200 characters.' };
      }
      return {
        sessionPatch: { account_name: name, step: 'awaiting_pdf' },
        replyText: 'Got it! Now please upload the Account Plan PDF for this account.',
      };
    }

    case 'awaiting_pdf': {
      const files = event.files ?? [];
      if (files.length === 0) {
        return { sessionPatch: null, replyText: 'Please upload a PDF file to continue.' };
      }
      const file = files[0];
      if (file.mimetype !== 'application/pdf') {
        return { sessionPatch: null, replyText: 'A PDF file is required. Please upload a PDF document.' };
      }
      return {
        sessionPatch: { step: 'awaiting_logo', s3_pdf_key: `uploads/${jobId}/account-plan.pdf` },
        replyText: "Thanks! Now please upload the company logo as a PNG image.",
      };
    }

    case 'awaiting_logo': {
      const files = event.files ?? [];
      if (files.length === 0) {
        return { sessionPatch: null, replyText: 'Please upload a PNG logo file to continue.' };
      }
      const file = files[0];
      if (file.mimetype !== 'image/png') {
        return { sessionPatch: null, replyText: 'A PNG file is required. Please upload a PNG image.' };
      }
      return {
        sessionPatch: { step: 'awaiting_notes', s3_logo_key: `uploads/${jobId}/logo.png` },
        replyText: 'Great! Any special notes or focus areas for this microsite? Type "skip" to continue without notes.',
      };
    }

    case 'awaiting_notes': {
      const text = (event.text ?? '').trim();
      const notes = text.toLowerCase() === 'skip' ? null : text;
      return {
        sessionPatch: { notes, step: 'pipeline_running' },
        replyText: 'Building your microsite now! You will be notified when it is ready.',
        triggerPipeline: true,
      };
    }

    case 'awaiting_exec_sponsor': {
      const name = (event.text ?? '').trim();
      if (!name) {
        return {
          sessionPatch: null,
          replyText: "Please provide the executive sponsor's name.",
        };
      }
      return {
        sessionPatch: { exec_sponsor_name: name },
        replyText: `Got it — using ${name} as the executive sponsor.`,
        resumeTaskToken: true,
      };
    }

    default:
      return {
        sessionPatch: null,
        replyText: "I'm still working on your microsite. I'll let you know when it's ready!",
      };
  }
}
