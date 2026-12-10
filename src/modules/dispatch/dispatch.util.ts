export interface Candidate {
  userId: string;
  /** Distance to the customer in km; null when either side has no map location. */
  distanceKm: number | null;
  ratingAverage: number;
}

export interface Wave {
  /** Index into the ring list that produced this wave. */
  ring: number;
  radiusKm: number;
  picks: Candidate[];
}

/**
 * Expanding-ring selection (the "nearest first, then widen" idea used by ride apps).
 *
 * Starting at `fromRing`, finds the first ring (radius) that contains at least one
 * candidate not yet offered, and returns the nearest `waveSize` of them.
 * The last radius should be `Infinity`: it also catches experts without coordinates,
 * who are therefore always tried last. Returns null when nobody is left.
 */
export function nextWave(
  candidates: Candidate[],
  radiiKm: number[],
  waveSize: number,
  fromRing = 0,
): Wave | null {
  const byDistance = [...candidates].sort(
    (a, b) =>
      (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || b.ratingAverage - a.ratingAverage,
  );
  for (let ring = fromRing; ring < radiiKm.length; ring++) {
    const radius = radiiKm[ring];
    const inRing = byDistance.filter((c) => (c.distanceKm ?? Infinity) <= radius);
    if (inRing.length > 0) {
      return { ring, radiusKm: radius, picks: inRing.slice(0, waveSize) };
    }
  }
  return null;
}
