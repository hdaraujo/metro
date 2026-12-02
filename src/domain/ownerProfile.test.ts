import { describe, expect, it } from 'vitest';
import stopsJson from '../../tests/fixtures/stops.json';
import tripsJson from '../../tests/fixtures/trips-DU.sample.json';
import { parseStops, parseTrips, stopIdsByName } from '../sources/metrobusTimetable';
import { upcomingArrivals } from './buses';
import { lisbonClock } from './lisbonTime';
import {
  commuteDestination,
  highlightedTripIds,
  HIGHLIGHT_COUNT,
  OWNER_COMMUTE,
  ownerPreferredStop,
  ownerStops,
  rowsWithHighlights,
} from './ownerProfile';
import type { DayType, Stop, Trip } from './types';

const stops = parseStops(stopsJson);
const weekdayTrips = parseTrips(tripsJson, stopIdsByName(stops), 'DU');
const tripsByDayType = new Map<DayType, Trip[]>([['DU', weekdayTrips]]);
const stopNamed = (name: string) => stops.find((s) => s.name === name)!;
const owner = ownerStops(stops)!;

// Wednesday 23 September 2026, 10:44 in Lisbon (UTC+1).
const WEEKDAY_MORNING = new Date('2026-09-23T09:44:00Z');
const MORNING_SECONDS = 10 * 3600 + 44 * 60;

describe('ownerStops', () => {
  it('finds the commute stops by their ids', () => {
    expect(owner).not.toBeNull();
    expect(owner.fernandoNamora).toBe(stopNamed('Fernando Namora'));
    expect(owner.portagem).toBe(stopNamed('Portagem'));
    expect(owner.alternatives).toEqual([stopNamed('Loja do Cidadão'), stopNamed('Aeminium')]);
  });

  it('is null when any of the four stops is missing', () => {
    for (const id of [...OWNER_COMMUTE.ends, ...OWNER_COMMUTE.alternatives]) {
      expect(ownerStops(stops.filter((s) => s.id !== id))).toBeNull();
    }
    expect(ownerStops([])).toBeNull();
  });

  it('still finds a stop the source has renamed', () => {
    // The source renamed "Loja do Cidadão" after the fixtures were recorded, keeping its id.
    const renamed = stops.map((s) =>
      s.name === 'Loja do Cidadão' ? { ...s, name: 'Loja de Cidadão' } : s,
    );
    expect(ownerStops(renamed)?.alternatives.map((s) => s.name)).toEqual([
      'Loja de Cidadão',
      'Aeminium',
    ]);
  });
});

describe('commuteDestination', () => {
  it('is Portagem at Fernando Namora', () => {
    expect(commuteDestination(stopNamed('Fernando Namora').coords, owner)).toBe(owner.portagem);
  });

  it('is Fernando Namora at Portagem and at the stops beside it', () => {
    for (const name of ['Portagem', 'Aeminium', 'Loja do Cidadão']) {
      expect(commuteDestination(stopNamed(name).coords, owner)).toBe(owner.fernandoNamora);
    }
  });

  it('applies anywhere, with no radius', () => {
    // Coimbra B is 2 km beyond Portagem; Vale das Flores is beyond Fernando Namora.
    expect(commuteDestination(stopNamed('Coimbra B').coords, owner)).toBe(owner.fernandoNamora);
    expect(commuteDestination(stopNamed('Vale das Flores').coords, owner)).toBe(owner.portagem);
  });

  it('is Fernando Namora when both ends are equally far', () => {
    const same: Stop = { ...owner.portagem, coords: owner.fernandoNamora.coords };
    expect(commuteDestination({ lat: 40.2, lng: -8.42 }, { ...owner, portagem: same })).toBe(
      owner.fernandoNamora,
    );
  });
});

describe('ownerPreferredStop', () => {
  const loja = stopNamed('Loja do Cidadão');
  const aeminium = stopNamed('Aeminium');

  const preferredAt = (nearest: Stop, trips: Trip[] = weekdayTrips, now = WEEKDAY_MORNING) =>
    ownerPreferredStop({
      nearest,
      owner,
      clock: lisbonClock(now),
      tripsByDayType: new Map<DayType, Trip[]>([['DU', trips]]),
      now,
    });

  /** A trip calling at `first` in `minutes` minutes, then at each of `then` a minute apart. */
  const trip = (id: string, first: Stop, minutes: number, ...then: Stop[]): Trip => ({
    id,
    line: 'U1',
    direction: 'outbound',
    dayType: 'DU',
    destination: then[then.length - 1]?.name ?? first.name,
    stopTimes: [first, ...then].map((stop, i) => ({
      stopId: stop.id,
      seconds: MORNING_SECONDS + (minutes + i) * 60,
    })),
  });

  it('keeps the nearest stop when it is not one of the alternatives', () => {
    for (const name of ['Portagem', 'Fernando Namora', 'Coimbra B']) {
      expect(preferredAt(stopNamed(name))).toBe(stopNamed(name));
    }
  });

  it('prefers Aeminium over the nearer Loja do Cidadão at 10:44', () => {
    const toFernandoNamora = (stop: Stop) =>
      upcomingArrivals({
        stop,
        clock: lisbonClock(WEEKDAY_MORNING),
        tripsByDayType,
        now: WEEKDAY_MORNING,
        onwardStopId: owner.fernandoNamora.id,
      });
    // The sample has no trip through Loja do Cidadão; the U1 leaves Aeminium at 10:45:47.
    expect(toFernandoNamora(loja)).toEqual([]);
    expect(toFernandoNamora(aeminium)[0]).toMatchObject({
      tripId: 'u1-DU-0-852',
      arrivalAtStopSeconds: 60 + 47,
    });
    expect(preferredAt(loja)).toBe(aeminium);
    expect(preferredAt(aeminium)).toBe(aeminium);
  });

  it('prefers the other alternative when its bus to Fernando Namora is sooner', () => {
    const trips = [
      trip('via-loja', loja, 4, owner.portagem, owner.fernandoNamora),
      trip('via-aeminium', aeminium, 9, owner.portagem, owner.fernandoNamora),
    ];
    expect(preferredAt(aeminium, trips)).toBe(loja);
    expect(preferredAt(loja, trips)).toBe(loja);
  });

  it('keeps the nearest stop on a tie', () => {
    const trips = [
      trip('via-loja', loja, 6, owner.portagem, owner.fernandoNamora),
      trip('via-aeminium', aeminium, 6, owner.portagem, owner.fernandoNamora),
    ];
    expect(preferredAt(loja, trips)).toBe(loja);
    expect(preferredAt(aeminium, trips)).toBe(aeminium);
  });

  it('keeps the nearest stop when neither has a bus to Fernando Namora', () => {
    expect(preferredAt(loja, [])).toBe(loja);
    expect(preferredAt(aeminium, [])).toBe(aeminium);
    // Buses that call at the stops but do not go on to Fernando Namora do not count.
    const elsewhere = [
      trip('loja-to-coimbra-b', loja, 2, stopNamed('Coimbra B')),
      trip('from-fernando-namora', owner.fernandoNamora, 1, owner.portagem, loja, aeminium),
    ];
    expect(preferredAt(aeminium, elsewhere)).toBe(aeminium);
    expect(preferredAt(loja, elsewhere)).toBe(loja);
  });

  it('ignores a sooner bus at the other stop that does not go on to Fernando Namora', () => {
    const trips = [
      trip('loja-to-coimbra-b', loja, 1, stopNamed('Coimbra B')),
      trip('via-aeminium', aeminium, 8, owner.portagem, owner.fernandoNamora),
    ];
    expect(preferredAt(aeminium, trips)).toBe(aeminium);
    expect(preferredAt(loja, trips)).toBe(aeminium);
  });
});

describe('highlightedTripIds', () => {
  const list = (...ids: string[]) => ids.map((tripId) => ({ tripId }));

  it(`highlights the first ${HIGHLIGHT_COUNT} arrivals that are commute arrivals`, () => {
    const arrivals = list('a', 'b', 'c', 'd', 'e');
    expect([...highlightedTripIds(arrivals, list('b', 'd', 'e'))]).toEqual(['b', 'd']);
    expect([...highlightedTripIds(arrivals, list('a', 'b', 'c', 'd', 'e'))]).toEqual(['a', 'b']);
  });

  it('only highlights arrivals of the given list', () => {
    // 'b' is filtered out of the sheet's list (the direction filter), so it is not highlighted.
    expect([...highlightedTripIds(list('a', 'c', 'd'), list('b', 'd'))]).toEqual(['d']);
    expect(highlightedTripIds(list('a', 'c'), list('b', 'd')).size).toBe(0);
  });

  it('highlights what there is when fewer than two match, and nothing when none does', () => {
    expect([...highlightedTripIds(list('a', 'b', 'c'), list('c'))]).toEqual(['c']);
    expect(highlightedTripIds(list('a', 'b', 'c'), []).size).toBe(0);
    expect(highlightedTripIds([], list('a')).size).toBe(0);
  });

  it('takes another count', () => {
    const arrivals = list('a', 'b', 'c', 'd');
    expect([...highlightedTripIds(arrivals, arrivals, 3)]).toEqual(['a', 'b', 'c']);
    expect(highlightedTripIds(arrivals, arrivals, 0).size).toBe(0);
  });

  it('highlights the next two buses towards Fernando Namora at Portagem', () => {
    const input = {
      stop: owner.portagem,
      clock: lisbonClock(WEEKDAY_MORNING),
      tripsByDayType,
      now: WEEKDAY_MORNING,
    };
    const arrivals = upcomingArrivals(input);
    const commute = upcomingArrivals({ ...input, onwardStopId: owner.fernandoNamora.id });
    expect([...highlightedTripIds(arrivals, commute)]).toEqual(['u1-DU-0-852', 'u1-DU-0-585']);
  });
});

describe('rowsWithHighlights', () => {
  const list = (...ids: string[]) => ids.map((tripId) => ({ tripId }));
  const ids = (rows: { tripId: string }[]) => rows.map((row) => row.tripId);
  const arrivals = list('a', 'b', 'c', 'd', 'e', 'f', 'g');

  it('is the first rows when nothing is highlighted', () => {
    expect(rowsWithHighlights(arrivals, new Set(), 4)).toEqual(arrivals.slice(0, 4));
    expect(rowsWithHighlights(list('a', 'b'), new Set(), 4)).toEqual(list('a', 'b'));
    expect(rowsWithHighlights([], new Set(), 4)).toEqual([]);
  });

  it('is the first rows when the highlighted ones are already among them', () => {
    expect(ids(rowsWithHighlights(arrivals, new Set(['a', 'c']), 4))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('lets a highlighted sixth arrival displace the fourth', () => {
    expect(ids(rowsWithHighlights(arrivals, new Set(['b', 'f']), 4))).toEqual(['a', 'b', 'c', 'f']);
  });

  it('keeps both highlighted arrivals, soonest first, with the soonest others', () => {
    expect(ids(rowsWithHighlights(arrivals, new Set(['e', 'g']), 4))).toEqual(['a', 'b', 'e', 'g']);
  });

  it('ignores highlighted trips that are not in the list', () => {
    expect(ids(rowsWithHighlights(arrivals, new Set(['x', 'f']), 4))).toEqual(['a', 'b', 'c', 'f']);
  });

  it('returns the same objects, in their original order', () => {
    const rows = rowsWithHighlights(arrivals, new Set(['f']), 4);
    expect(rows).toEqual([arrivals[0], arrivals[1], arrivals[2], arrivals[5]]);
    for (const row of rows) expect(arrivals).toContain(row);
  });
});
