/** Types of build.mjs, for the tests. */
export const RELEASE: string;
export const BUDGET: { models: number; all: number };
export function bundle(out?: string, version?: string): Promise<{ all: { file: string; bytes: number }; models: { file: string; bytes: number } }>;
