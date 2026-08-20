import { Graph, type SerializedGraph } from './core/Graph';
import type { TimeState } from './systems/TimeSystem';

const STORAGE_KEY = 'systemsgame.save.v1';

interface SaveFile {
  version: 1;
  graph: SerializedGraph;
  time: Pick<TimeState, 'elapsed' | 'dayNumber'>;
}

export function saveToStorage(graph: Graph, time: TimeState) {
  const file: SaveFile = {
    version: 1,
    graph: graph.serialize(),
    time: { elapsed: time.elapsed, dayNumber: time.dayNumber },
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(file));
}

export function loadFromStorage(): { graph: Graph; elapsed: number } | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const file = JSON.parse(raw) as SaveFile;
    const graph = Graph.deserialize(file.graph);
    return { graph, elapsed: file.time?.elapsed ?? 0 };
  } catch (err) {
    console.error('Failed to load save', err);
    return null;
  }
}

export function clearStorage() {
  localStorage.removeItem(STORAGE_KEY);
}

export function hasSave(): boolean {
  return localStorage.getItem(STORAGE_KEY) !== null;
}
