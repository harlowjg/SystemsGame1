export type PortKind = 'power' | 'resource' | 'data';
export type PortDir = 'in' | 'out';

export interface PortDef {
  id: string;
  kind: PortKind;
  dir: PortDir;
  label: string;
  /** Fixed resource type this port accepts/produces, e.g. an element symbol or ore name. Omitted = accepts anything of its kind. */
  resourceType?: string;
}

export interface Vec2 {
  x: number;
  y: number;
}
