import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

/**
 * Lambda A: Webhook Handler stub
 * Phase 1: returns 200 immediately.
 * Phase 2 will add: Slack signing secret validation, allowlist check, SQS enqueue.
 */
export const handler = async (
  _event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> => {
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ok: true }),
  };
};
