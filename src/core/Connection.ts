import type { PortKind } from './types';

export interface Connection {
  id: string;
  fromNode: string;
  fromPort: string;
  toNode: string;
  toPort: string;
  kind: PortKind;
}

let nextConnId = 1;
export function createConnection(fromNode: string, fromPort: string, toNode: string, toPort: string, kind: PortKind): Connection {
  return { id: `c${nextConnId++}`, fromNode, fromPort, toNode, toPort, kind };
}

export function resetConnIdCounter(startAt: number) {
  nextConnId = startAt;
}
