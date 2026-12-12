export interface PhaseDiagnostic { phase: string; elapsedMs: number; reason: string }
export interface RunReport { code: number | null; elapsedMs: number; reason: string; lastPhase: string; bytes: number; events: PhaseDiagnostic[]; firstDiagnosticMs?: number | null; hostEvents?: Array<{ phase: string; elapsedMs: number }> }
export function parseDiagnostic(line: string): PhaseDiagnostic | null;
export function summarizeRun(events: PhaseDiagnostic[], options: { code: number | null; elapsedMs: number; refused?: string; bytes: number }): RunReport;
export function diagnosticEnvironment(source?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export function executable(): string;
export function helperSource(): string;
export function runDiagnostic(target: object, options?: { signal?: AbortSignal; source?: string; onPhase?: (phase: string) => void }): Promise<{ report: RunReport; output: string }>;
