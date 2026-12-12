export function assessA2(evidence: unknown): 'stable' | 'not-stable';
export function diagnosticMatches(params: { uri: string; version?: number; diagnostics: Array<{ code?: number }> }, uri: string, version: number, changed: boolean): boolean;
