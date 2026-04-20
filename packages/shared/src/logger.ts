export interface LoggerContext {
  job_id: string;
  slack_user_id: string;
  phase: string;
}

export interface Logger {
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

export function createLogger(ctx: LoggerContext): Logger {
  const write = (level: string, message: string, data?: Record<string, unknown>) => {
    process.stdout.write(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level,
        job_id: ctx.job_id,
        slack_user_id: ctx.slack_user_id,
        phase: ctx.phase,
        message,
        ...(data ? { data } : {}),
      }) + '\n'
    );
  };

  return {
    info: (message, data) => write('info', message, data),
    warn: (message, data) => write('warn', message, data),
    error: (message, data) => write('error', message, data),
  };
}
