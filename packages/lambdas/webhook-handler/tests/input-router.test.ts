import { routeInputStep } from '../src/input-router';
import { JobStatus } from '@samsara-microsite/shared';
import type { Session } from '@samsara-microsite/shared';

const baseSession: Session = {
  pk: 'USER#U123',
  sk: 'SESSION#job-1',
  job_id: 'job-1',
  status: JobStatus.Active,
  step: 'awaiting_account_name',
  slack_user_id: 'U123',
  slack_channel_id: 'D123',
  ttl: 9999999999,
};

// ─── awaiting_account_name ────────────────────────────────────────────────────

describe('awaiting_account_name', () => {
  it('stores account_name and advances step to awaiting_pdf', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_account_name' },
      event: { type: 'message', text: 'CHS Transportation' },
    });
    expect(result.sessionPatch).toMatchObject({ account_name: 'CHS Transportation', step: 'awaiting_pdf' });
    expect(result.replyText).toMatch(/upload.*Account Plan PDF/i);
  });

  it('rejects empty account name', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_account_name' },
      event: { type: 'message', text: '   ' },
    });
    expect(result.sessionPatch).toBeNull();
    expect(result.replyText).toMatch(/provide.*account name/i);
  });

  it('rejects account name exceeding 200 chars', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_account_name' },
      event: { type: 'message', text: 'A'.repeat(201) },
    });
    expect(result.sessionPatch).toBeNull();
    expect(result.replyText).toMatch(/too long/i);
  });
});

// ─── awaiting_pdf ─────────────────────────────────────────────────────────────

describe('awaiting_pdf', () => {
  it('accepts a PDF file_shared event and advances step to awaiting_logo', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_pdf' },
      event: {
        type: 'file_shared',
        files: [
          { id: 'F123', mimetype: 'application/pdf', url_private_download: 'https://files.slack.com/files/foo.pdf' },
        ],
      },
    });
    expect(result.sessionPatch).toMatchObject({
      step: 'awaiting_logo',
      s3_pdf_key: expect.stringContaining('account-plan.pdf'),
    });
    expect(result.replyText).toMatch(/upload.*company logo.*PNG/i);
  });

  it('rejects non-PDF file and asks again', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_pdf' },
      event: {
        type: 'file_shared',
        files: [
          { id: 'F456', mimetype: 'image/png', url_private_download: 'https://files.slack.com/files/logo.png' },
        ],
      },
    });
    expect(result.sessionPatch).toBeNull();
    expect(result.replyText).toMatch(/PDF.*required/i);
  });

  it('prompts user if no file attached', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_pdf' },
      event: { type: 'message', text: 'here you go' },
    });
    expect(result.sessionPatch).toBeNull();
    expect(result.replyText).toMatch(/upload.*PDF/i);
  });
});

// ─── awaiting_logo ────────────────────────────────────────────────────────────

describe('awaiting_logo', () => {
  it('accepts a PNG file_shared event and advances step to awaiting_notes', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_logo' },
      event: {
        type: 'file_shared',
        files: [
          { id: 'F789', mimetype: 'image/png', url_private_download: 'https://files.slack.com/files/logo.png' },
        ],
      },
    });
    expect(result.sessionPatch).toMatchObject({
      step: 'awaiting_notes',
      s3_logo_key: expect.stringContaining('logo.png'),
    });
    expect(result.replyText).toMatch(/special notes|focus areas/i);
  });

  it('rejects non-PNG file', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_logo' },
      event: {
        type: 'file_shared',
        files: [
          { id: 'F999', mimetype: 'image/jpeg', url_private_download: 'https://files.slack.com/files/logo.jpg' },
        ],
      },
    });
    expect(result.sessionPatch).toBeNull();
    expect(result.replyText).toMatch(/PNG.*required/i);
  });
});

// ─── awaiting_notes ───────────────────────────────────────────────────────────

describe('awaiting_notes', () => {
  it('stores notes and advances step to pipeline_running', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_notes' },
      event: { type: 'message', text: 'Focus on trailer utilization' },
    });
    expect(result.sessionPatch).toMatchObject({ notes: 'Focus on trailer utilization', step: 'pipeline_running' });
    expect(result.replyText).toMatch(/Building your microsite/i);
    expect(result.triggerPipeline).toBe(true);
  });

  it('stores null for notes when user types "skip"', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_notes' },
      event: { type: 'message', text: 'skip' },
    });
    expect(result.sessionPatch).toMatchObject({ notes: null, step: 'pipeline_running' });
    expect(result.triggerPipeline).toBe(true);
  });
});

// ─── awaiting_exec_sponsor ────────────────────────────────────────────────────

describe('awaiting_exec_sponsor', () => {
  it('returns taskToken resume signal', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_exec_sponsor' },
      event: { type: 'message', text: 'Jane Smith' },
    });
    expect(result.sessionPatch).toMatchObject({ exec_sponsor_name: 'Jane Smith' });
    expect(result.resumeTaskToken).toBe(true);
  });

  it('rejects empty exec sponsor name', async () => {
    const result = await routeInputStep({
      session: { ...baseSession, step: 'awaiting_exec_sponsor' },
      event: { type: 'message', text: '   ' },
    });
    expect(result.sessionPatch).toBeNull();
    expect(result.resumeTaskToken).toBeUndefined();
  });
});
