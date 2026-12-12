export interface ChainSource { id: number; type: number }
export interface ChainResult { socket: ChainSource; tcpEvents: Array<{ name: string; time: string; phase: number }>; paths: Array<Array<{ source: ChainSource; events: string[]; times: string[] }>> }
export function destinationChains(log: { constants: { logEventTypes: Record<string, number>; [key: string]: unknown }; events: unknown[] }, port: number): ChainResult[];
