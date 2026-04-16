export type RunStatus = 'completed' | 'failed' | 'cancelled' | 'expired' | 'requires_action';
export declare function createThread(apiKey: string): Promise<string>;
export declare function addMessage(apiKey: string, threadId: string, message: string): Promise<void>;
export declare function createRun(apiKey: string, threadId: string, assistantId: string): Promise<string>;
export declare function pollRun(apiKey: string, threadId: string, runId: string, opts?: {
    intervalMs: number;
    timeoutMs: number;
}): Promise<RunStatus>;
export declare function getLatestAssistantMessage(apiKey: string, threadId: string): Promise<string>;
export interface AssistantInfo {
    id: string;
    name: string;
    model: string;
}
export declare function listAllAssistants(apiKey: string): Promise<AssistantInfo[]>;
