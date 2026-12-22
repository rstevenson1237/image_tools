/** Types of build.mjs, for the tests. */
export const RELEASE: string;
export const BUDGET: number;
export function bundle(out?: string, version?: string): Promise<{ file: string; bytes: number }>;
