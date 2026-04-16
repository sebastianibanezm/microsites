export declare const DEFAULT_STATE_FILE: string;
type State = Record<string, string>;
export declare function readState(filePath?: string): State;
export declare function writeState(filePath: string | undefined, state: State): void;
export declare function getThread(filePath: string | undefined, assistantId: string): string | undefined;
export declare function setThread(filePath: string | undefined, assistantId: string, threadId: string | undefined): void;
export {};
