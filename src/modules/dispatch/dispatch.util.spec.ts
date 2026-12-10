import { Candidate, nextWave } from './dispatch.util';

const c = (userId: string, distanceKm: number | null, ratingAverage = 4): Candidate => ({
  userId,
  distanceKm,
  ratingAverage,
});
const RINGS = [3, 6, 12, Infinity];

describe('nextWave', () => {
  it('offers the nearest experts first', () => {
    const wave = nextWave([c('far', 10), c('near', 1), c('mid', 2.5)], RINGS, 2);
    expect(wave?.ring).toBe(0);
    expect(wave?.picks.map((p) => p.userId)).toEqual(['near', 'mid']);
  });

  it('widens to the next ring when the inner one is empty', () => {
    const wave = nextWave([c('a', 5), c('b', 11)], RINGS, 5);
    expect(wave?.ring).toBe(1); // nobody within 3 km, so the 6 km ring
    expect(wave?.picks.map((p) => p.userId)).toEqual(['a']); // 'b' (11 km) waits for a wider ring
  });

  it('continues outward after the inner experts were already offered', () => {
    // 'near' was offered and removed from the candidate list by the caller.
    const wave = nextWave([c('mid', 5), c('far', 11)], RINGS, 1, 0);
    expect(wave?.picks.map((p) => p.userId)).toEqual(['mid']);
  });

  it('never goes back to a ring below fromRing', () => {
    const wave = nextWave([c('near', 1), c('far', 20)], RINGS, 1, 2);
    expect(wave?.ring).toBe(2); // starts at ring 2 (12 km); 'near' fits inside it
    expect(wave?.picks[0].userId).toBe('near');
  });

  it('puts experts without coordinates last, in the final ring', () => {
    const wave = nextWave([c('unknown', null), c('far', 50)], RINGS, 5);
    expect(wave?.radiusKm).toBe(Infinity);
    expect(wave?.picks.map((p) => p.userId)).toEqual(['far', 'unknown']);
  });

  it('breaks distance ties by rating', () => {
    const wave = nextWave([c('low', 2, 3.1), c('high', 2, 4.9)], RINGS, 1);
    expect(wave?.picks[0].userId).toBe('high');
  });

  it('returns null when nobody is left', () => {
    expect(nextWave([], RINGS, 3)).toBeNull();
  });
});
