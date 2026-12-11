import { expect, it } from "vitest";
import { destinationChains } from "./netlog-destination-chain.mjs";
const constants = { logEventTypes: { TCP_CONNECT: 1, CONNECT_JOB_SET_SOCKET: 2, SOCKET_POOL_BOUND_TO_CONNECT_JOB: 3, HTTP_STREAM_JOB_BOUND_TO_REQUEST: 4, URL_REQUEST_START_JOB: 5 }, logSourceType: { SOCKET: 1, CONNECT_JOB: 2, HTTP_STREAM_JOB: 3, URL_REQUEST: 4 } };
const source = (id: number, type: number) => ({ id, type });
const events = [
  { type: 1, source: source(1, 1), time: "1", params: { address_list: ["127.0.0.1:7777"] } },
  { type: 2, source: source(2, 2), time: "2", params: { source_dependency: source(1, 1) } },
  { type: 3, source: source(3, 3), time: "3", params: { source_dependency: source(2, 2) } },
  { type: 4, source: source(3, 3), time: "4", params: { source_dependency: source(4, 4) } },
  { type: 5, source: source(4, 4), time: "5", params: { url: "http://localhost:7777/" } },
  { type: 1, source: source(9, 1), time: "1", params: { address_list: ["127.0.0.1:8888"] } },
];
it("follows the selected socket through its connect job and request without counting another destination", () => {
  const rows = destinationChains({ constants, events }, 7777);
  expect(rows).toHaveLength(1); expect(rows[0]!.socket).toEqual(source(1, 1));
  expect(rows[0]!.paths.some((path: Array<{ source: { id: number } }>) => path.map(row => row.source.id).join() === "1,2,3,4")).toBe(true);
  expect(JSON.stringify(rows)).not.toContain('"id":9');
});
it("keeps unattributed destination sockets visible rather than inferring a request from aggregates", () => {
  const rows = destinationChains({ constants, events: [events[0], events[5]] }, 7777);
  expect(rows).toHaveLength(1); expect(rows[0]!.paths).toEqual([]);
});
it("does not mix identical source IDs of different types or a port prefix", () => {
  expect(destinationChains({ constants, events }, 777)).toEqual([]);
  const isolated = { ...events[1]!, params: { source_dependency: source(1, 4) } };
  expect(destinationChains({ constants, events: [events[0], isolated, ...events.slice(2)] }, 7777)[0]!.paths).toEqual([]);
});
