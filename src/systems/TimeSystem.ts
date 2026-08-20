/** In-game time: one full day/night cycle lasts DAY_LENGTH_SECONDS of real time at 1x speed. */
export const DAY_LENGTH_SECONDS = 600; // 10 real minutes = 1 in-game day

export interface TimeState {
  /** Total elapsed simulated seconds. */
  elapsed: number;
  /** 0..1 fraction through the current day, 0 = midnight, 0.5 = noon. */
  dayFraction: number;
  /** 0..1 brightness, 0 at night, 1 at solar noon. */
  sunIntensity: number;
  dayNumber: number;
  speed: number;
  paused: boolean;
}

export function createTimeState(): TimeState {
  return {
    elapsed: DAY_LENGTH_SECONDS * 0.3, // start mid-morning
    dayFraction: 0.3,
    sunIntensity: 0,
    dayNumber: 1,
    speed: 1,
    paused: false,
  };
}

export function advanceTime(time: TimeState, realDt: number): number {
  if (time.paused) return 0;
  const dt = realDt * time.speed;
  time.elapsed += dt;
  time.dayNumber = Math.floor(time.elapsed / DAY_LENGTH_SECONDS) + 1;
  time.dayFraction = (time.elapsed % DAY_LENGTH_SECONDS) / DAY_LENGTH_SECONDS;
  // Sun above horizon roughly from 0.2 to 0.8 of the day, peaking at 0.5 (noon).
  const angle = (time.dayFraction - 0.5) * Math.PI * 2;
  time.sunIntensity = Math.max(0, Math.cos(angle) * 1.6 - 0.6);
  return dt;
}

export function formatClock(time: TimeState): string {
  const totalMinutes = time.dayFraction * 24 * 60;
  const h = Math.floor(totalMinutes / 60);
  const m = Math.floor(totalMinutes % 60);
  return `Day ${time.dayNumber}  ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
