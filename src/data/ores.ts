export interface OreDef {
  id: string;
  label: string;
  /** Mass fraction of each element symbol, sums to ~1.0. */
  composition: Record<string, number>;
}

export const ORES: Record<string, OreDef> = {
  Hematite: { id: 'Hematite', label: 'Hematite', composition: { Fe: 0.7, O: 0.3 } },
  Bauxite: { id: 'Bauxite', label: 'Bauxite', composition: { Al: 0.52, Ga: 0.0001, O: 0.4799 } },
  Chalcopyrite: { id: 'Chalcopyrite', label: 'Chalcopyrite', composition: { Cu: 0.34, Fe: 0.3, S: 0.35 } },
  'Silica Sand': { id: 'Silica Sand', label: 'Silica Sand', composition: { Si: 0.47, O: 0.53 } },
  Limestone: { id: 'Limestone', label: 'Limestone', composition: { Ca: 0.4, C: 0.12, O: 0.48 } },
  Uraninite: { id: 'Uraninite', label: 'Uraninite', composition: { U: 0.88, Pb: 0.1 } },
};

/** The dominant (highest-fraction) element in an ore's composition. */
export function primaryElement(oreId: string): string {
  const ore = ORES[oreId];
  let best = '';
  let bestFrac = -1;
  for (const [el, frac] of Object.entries(ore.composition)) {
    if (frac > bestFrac) {
      best = el;
      bestFrac = frac;
    }
  }
  return best;
}
