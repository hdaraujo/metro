import { describe, expect, it } from 'vitest';
import stopsJson from '../../tests/fixtures/stops.json';
import shapesJson from '../../tests/fixtures/route-shapes.json';
import tripsJson from '../../tests/fixtures/trips-DU.sample.json';
import { parseShapes, parseStops, parseTrips, stopIdsByName } from '../sources/metrobusTimetable';
import {
  approachingBuses,
  busesInService,
  soonestPerDirection,
  UPCOMING_HORIZON_SECONDS,
  upcomingArrivals,
} from './buses';
import { haversineMeters } from './geo';
import { lisbonClock } from './lisbonTime';
import { measureShape } from './shape';
import type { BusPosition, DayType, Direction, Stop, Trip } from './types';

const stops = parseStops(stopsJson);
const stopsById = new Map<string, Stop>(stops.map((s) => [s.id, s]));
const shapesById = new Map(parseShapes(shapesJson).map((s) => [s.id, measureShape(s)]));
const weekdayTrips = parseTrips(tripsJson, stopIdsByName(stops), 'DU');
const tripsByDayType = new Map<DayType, Trip[]>([['DU', weekdayTrips]]);
const stopNamed = (name: string) => stops.find((s) => s.name === name)!;

function busesAt(stopName: string | null, iso: string, trips = tripsByDayType) {
  const now = new Date(iso);
  return busesInService({
    stop: stopName === null ? null : stopNamed(stopName),
    clock: lisbonClock(now),
    tripsByDayType: trips,
    shapesById,
    stopsById,
    now,
  });
}

/** The approaching bus that reaches the stop soonest, as the sheet and smart zoom use it. */
const soonestAt = (stopName: string, iso: string, trips = tripsByDayType) =>
  approachingBuses(busesAt(stopName, iso, trips))[0] ?? null;

describe('busesInService', () => {
  // Wednesday 23 September 2026, 10:44 in Lisbon (UTC+1).
  const weekdayMorning = '2026-09-23T09:44:00Z';

  it('returns every running bus, approaching ones first and soonest first', () => {
    const portagem = stopNamed('Portagem').id;
    const buses = busesAt('Portagem', weekdayMorning);
    expect(
      buses.map(({ tripId, line, destination, towardsStopId, arrivalAtStopSeconds }) => ({
        tripId,
        line,
        destination,
        towardsStopId,
        arrivalAtStopSeconds,
      })),
    ).toEqual([
      // Portagem at 10:47:04.
      {
        tripId: 'u1-DU-0-852',
        line: 'U1',
        destination: 'Vale das Flores',
        towardsStopId: portagem,
        arrivalAtStopSeconds: 3 * 60 + 4,
      },
      // Portagem at 10:53:18.
      {
        tripId: 'u1-DU-1-823',
        line: 'U1',
        destination: 'Coimbra B',
        towardsStopId: portagem,
        arrivalAtStopSeconds: 9 * 60 + 18,
      },
      // Called at Portagem at 10:25:35, so it is in service but not approaching.
      {
        tripId: 's2-DU-0-701',
        line: 'S2',
        destination: 'Serpins',
        towardsStopId: null,
        arrivalAtStopSeconds: null,
      },
    ]);
    expect(approachingBuses(buses).map((b) => b.tripId)).toEqual(['u1-DU-0-852', 'u1-DU-1-823']);
  });

  it('returns every running bus without countdowns when no stop is known', () => {
    const buses = busesAt(null, weekdayMorning);
    expect(buses.map((b) => b.tripId).sort()).toEqual([
      's2-DU-0-701',
      'u1-DU-0-852',
      'u1-DU-1-823',
    ]);
    for (const bus of buses) {
      expect(bus.towardsStopId).toBeNull();
      expect(bus.arrivalAtStopSeconds).toBeNull();
    }
    expect(approachingBuses(buses)).toEqual([]);
  });

  it('labels every bus as scheduled, at `now`, with its destination', () => {
    for (const bus of busesAt('Portagem', weekdayMorning)) {
      expect(bus.source).toBe('scheduled');
      expect(bus.at).toBe('2026-09-23T09:44:00.000Z');
      expect(bus.destination).not.toBe('');
    }
  });

  it('picks the approaching trip that reaches the stop soonest', () => {
    expect(soonestAt('Portagem', weekdayMorning)).toMatchObject({
      tripId: 'u1-DU-0-852',
      line: 'U1',
      direction: 'outbound',
      arrivalAtStopSeconds: 3 * 60 + 4,
    });
  });

  it('places the bus on the route between its previous and next stops', () => {
    const bus = soonestAt('Portagem', weekdayMorning)!;
    const trip = weekdayTrips.find((t) => t.id === bus.tripId)!;
    const startCoords = stopsById.get(trip.stopTimes[0]!.stopId)!.coords;
    const portagem = stopNamed('Portagem').coords;
    const legLength = haversineMeters(startCoords, portagem);
    expect(haversineMeters(bus.coords, portagem)).toBeLessThan(legLength);
    expect(haversineMeters(bus.coords, startCoords)).toBeGreaterThan(0);
  });

  it('gives no countdown to trips that have already passed the stop', () => {
    const s2 = busesAt('Portagem', weekdayMorning).find((b) => b.tripId === 's2-DU-0-701');
    expect(s2?.arrivalAtStopSeconds).toBeNull();
    // Just after 10:47:04 the first U1 has passed; the second one is next.
    const later = busesAt('Portagem', '2026-09-23T09:47:10Z');
    expect(approachingBuses(later)[0]?.tripId).toBe('u1-DU-1-823');
    expect(later.find((b) => b.tripId === 'u1-DU-0-852')?.arrivalAtStopSeconds).toBeNull();
  });

  it('excludes trips that have not started yet', () => {
    // Both U1 trips leave their terminus at 10:41.
    const ids = busesAt('Portagem', '2026-09-23T09:40:30Z').map((b) => b.tripId);
    expect(ids).not.toContain('u1-DU-0-852');
    expect(ids).not.toContain('u1-DU-1-823');
  });

  it('gives no countdown to a bus that ends its trip at the stop', () => {
    // u1-DU-1-823 is running to Coimbra B, its last stop, at 10:44.
    const bus = busesAt('Coimbra B', weekdayMorning).find((b) => b.tripId === 'u1-DU-1-823');
    expect(bus).toBeDefined();
    expect(bus?.towardsStopId).toBeNull();
    expect(bus?.arrivalAtStopSeconds).toBeNull();
  });

  it("uses yesterday's timetable with times past 24:00 after midnight", () => {
    // Thursday 24 September 2026, 00:30 in Lisbon: s1-DU-0-726 from Wednesday is still running
    // and reaches Lousã - Estação at 25:21:42.
    const bus = soonestAt('Lousã - Estação', '2026-09-23T23:30:00Z');
    expect(bus?.tripId).toBe('s1-DU-0-726');
    expect(bus?.arrivalAtStopSeconds).toBe(25 * 3600 + 21 * 60 + 42 - (24 * 3600 + 30 * 60));
  });

  it("ignores yesterday's timetable from 04:00", () => {
    const late: Trip = {
      id: 'late',
      line: 'U1',
      direction: 'outbound',
      dayType: 'DU',
      destination: 'Vale das Flores',
      stopTimes: [
        { stopId: stopNamed('Coimbra B').id, seconds: 27 * 3600 },
        { stopId: stopNamed('Portagem').id, seconds: 29 * 3600 },
        { stopId: stopNamed('Parque').id, seconds: 29 * 3600 + 120 },
      ],
    };
    const trips = new Map<DayType, Trip[]>([['DU', [late]]]);
    // Thursday 04:30 Lisbon = 28:30 on Wednesday's service day, but yesterday is no longer checked.
    expect(busesAt('Portagem', '2026-09-24T03:30:00Z', trips)).toEqual([]);
    // At 03:30 (27:30 on Wednesday's service day) it is found.
    expect(soonestAt('Portagem', '2026-09-24T02:30:00Z', trips)?.tripId).toBe('late');
  });

  it('returns no buses when none is running', () => {
    // 04:30 on a weekday: the first trip in the sample leaves at 04:42.
    expect(busesAt('Portagem', '2026-09-23T03:30:00Z')).toEqual([]);
    // A Saturday, with no Saturday trips loaded.
    expect(busesAt('Portagem', '2026-09-26T09:44:00Z')).toEqual([]);
    // Coimbra B is the U1 terminus: at 10:44 every trip under way has already left it.
    expect(soonestAt('Coimbra B', weekdayMorning)?.tripId).not.toBe('u1-DU-0-852');
  });

  it('skips trips with an unknown shape or stop without throwing', () => {
    const running = weekdayTrips.find((t) => t.id === 'u1-DU-0-852')!;
    const noShape: Trip = { ...running, id: 'no-shape', line: 'X9' };
    const unknownStop: Trip = {
      ...running,
      id: 'unknown-stop',
      stopTimes: [{ stopId: 'nowhere', seconds: 0 }, ...running.stopTimes],
    };
    const trips = new Map<DayType, Trip[]>([['DU', [noShape, unknownStop, running]]]);
    expect(busesAt('Portagem', weekdayMorning, trips).map((b) => b.tripId)).toEqual([
      'u1-DU-0-852',
    ]);
  });
});

describe('upcomingArrivals', () => {
  const arrivalsAt = (stopName: string, iso: string, trips = tripsByDayType) => {
    const now = new Date(iso);
    return upcomingArrivals({
      stop: stopNamed(stopName),
      clock: lisbonClock(now),
      tripsByDayType: trips,
      now,
    });
  };
  const summary = (list: ReturnType<typeof arrivalsAt>) =>
    list.map(({ tripId, arrivalAtStopSeconds }) => ({ tripId, arrivalAtStopSeconds }));

  it('lists trips that have not left their first stop yet, soonest first', () => {
    // 10:40:30: both U1 trips leave their terminus at 10:41, so neither is on the map yet, but
    // they are still the next two buses to reach Portagem.
    const iso = '2026-09-23T09:40:30Z';
    expect(approachingBuses(busesAt('Portagem', iso))).toEqual([]);
    expect(summary(arrivalsAt('Portagem', iso).slice(0, 3))).toEqual([
      { tripId: 'u1-DU-0-852', arrivalAtStopSeconds: 6 * 60 + 34 }, // 10:47:04
      { tripId: 'u1-DU-1-823', arrivalAtStopSeconds: 12 * 60 + 48 }, // 10:53:18
      { tripId: 'u1-DU-0-585', arrivalAtStopSeconds: 23 * 60 + 34 }, // 11:04:04
    ]);
    const [first, second] = arrivalsAt('Portagem', iso);
    expect(first?.arrivalAt).toBe('2026-09-23T09:47:04.000Z'); // 10:47:04 in Lisbon
    expect(second?.arrivalAt).toBe('2026-09-23T09:53:18.000Z'); // 10:53:18 in Lisbon
  });

  it('gives the arrival instant to the second, whatever the milliseconds of `now`', () => {
    const [first] = arrivalsAt('Portagem', '2026-09-23T09:40:30.900Z');
    expect(first?.tripId).toBe('u1-DU-0-852');
    expect(first?.arrivalAt).toBe('2026-09-23T09:47:04.000Z');
  });

  it('puts every arrival instant at `now` (to the second) plus its countdown', () => {
    const iso = '2026-09-23T09:44:00.250Z';
    const nowSecondMs = Math.floor(Date.parse(iso) / 1000) * 1000;
    const arrivals = arrivalsAt('Portagem', iso);
    expect(arrivals.length).toBeGreaterThan(0);
    for (const a of arrivals) {
      expect(Date.parse(a.arrivalAt)).toBe(nowSecondMs + a.arrivalAtStopSeconds * 1000);
    }
  });

  it('does not change which buses come first when an earlier bus departs', () => {
    // A bus is listed from well before its trip starts, so the list at 10:40:30 is the list at
    // 10:44 with the countdowns 210 s longer: no bus appears ahead of those already listed.
    const before = summary(arrivalsAt('Portagem', '2026-09-23T09:40:30Z'));
    const after = summary(arrivalsAt('Portagem', '2026-09-23T09:44:00Z'));
    const shared = after.filter((a) => before.some((b) => b.tripId === a.tripId));
    expect(shared.map((a) => a.tripId)).toEqual(
      before.slice(0, shared.length).map((b) => b.tripId),
    );
    for (const a of shared) {
      const b = before.find((x) => x.tripId === a.tripId)!;
      expect(b.arrivalAtStopSeconds - a.arrivalAtStopSeconds).toBe(210);
    }
  });

  it('lists buses departing from a terminus, not buses ending their trip there', () => {
    const arrivals = arrivalsAt('Coimbra B', '2026-09-23T09:44:00Z');
    // u1-DU-1-823 is running to Coimbra B, where it ends; u1-DU-0-585 leaves from there at 10:58.
    expect(arrivals.map((a) => a.tripId)).not.toContain('u1-DU-1-823');
    expect(summary(arrivals)[0]).toEqual({ tripId: 'u1-DU-0-585', arrivalAtStopSeconds: 14 * 60 });
    expect(arrivals.every((a) => a.destination !== 'Coimbra B')).toBe(true);
  });

  it(`looks ${UPCOMING_HORIZON_SECONDS / 60} minutes ahead`, () => {
    const arrivals = arrivalsAt('Portagem', '2026-09-23T09:44:00Z');
    expect(arrivals.length).toBeGreaterThan(0);
    for (const a of arrivals) expect(a.arrivalAtStopSeconds).toBeLessThanOrEqual(90 * 60);
    // 03:00 in Lisbon: the first bus of the day is more than 90 minutes away. By 03:30 it is not.
    expect(arrivalsAt('Portagem', '2026-09-23T02:00:00Z')).toEqual([]);
    expect(arrivalsAt('Portagem', '2026-09-23T02:30:00Z')[0]?.tripId).toBe('u1-DU-1-978');
  });

  it('labels every arrival as scheduled, at `now`, with the stop and destination', () => {
    const portagem = stopNamed('Portagem').id;
    for (const a of arrivalsAt('Portagem', '2026-09-23T09:44:00Z')) {
      expect(a.source).toBe('scheduled');
      expect(a.at).toBe('2026-09-23T09:44:00.000Z');
      expect(a.stopId).toBe(portagem);
      expect(a.arrivalAtStopSeconds).toBeGreaterThanOrEqual(1);
      expect(a.destination).not.toBe('');
    }
  });

  it("uses yesterday's timetable with times past 24:00 after midnight", () => {
    const arrivals = arrivalsAt('Lousã - Estação', '2026-09-23T23:30:00Z');
    expect(summary(arrivals)).toEqual([
      { tripId: 's1-DU-0-726', arrivalAtStopSeconds: 51 * 60 + 42 }, // 25:21:42
    ]);
    // 25:21:42 on the 23rd's timetable is 01:21:42 on the 24th in Lisbon, 00:21:42 UTC.
    expect(arrivals[0]?.arrivalAt).toBe('2026-09-24T00:21:42.000Z');
  });

  describe('with `onwardStopId`', () => {
    // Wednesday 23 September 2026, 10:44 in Lisbon (UTC+1).
    const weekdayMorning = '2026-09-23T09:44:00Z';
    const onwardAt = (stopName: string, onwardName: string, iso = weekdayMorning) => {
      const now = new Date(iso);
      return upcomingArrivals({
        stop: stopNamed(stopName),
        clock: lisbonClock(now),
        tripsByDayType,
        now,
        onwardStopId: stopNamed(onwardName).id,
      });
    };

    it('lists only the trips that go on to the stop: Portagem to Fernando Namora', () => {
      const onward = onwardAt('Portagem', 'Fernando Namora');
      expect(onward.slice(0, 3).map((a) => a.tripId)).toEqual([
        'u1-DU-0-852',
        'u1-DU-0-585',
        'u1-DU-0-967',
      ]);
      expect(onward[0]?.arrivalAtStopSeconds).toBe(3 * 60 + 4); // 10:47:04
      // The buses to Coimbra B call at Portagem too, but they have already left Fernando Namora.
      expect(onward.map((a) => a.tripId)).not.toContain('u1-DU-1-823');
      expect(onward.every((a) => a.destination !== 'Coimbra B')).toBe(true);
    });

    it('lists only the trips that go on to the stop: Fernando Namora to Portagem', () => {
      const onward = onwardAt('Fernando Namora', 'Portagem');
      expect(onward.slice(0, 2).map((a) => a.tripId)).toEqual(['u1-DU-1-539', 'u1-DU-1-541']);
      expect(onward.every((a) => a.destination === 'Coimbra B')).toBe(true);
    });

    it('keeps the order and the fields of the unfiltered list', () => {
      const all = arrivalsAt('Portagem', weekdayMorning);
      const onward = onwardAt('Portagem', 'Fernando Namora');
      expect(onward.length).toBeGreaterThan(0);
      expect(onward.length).toBeLessThan(all.length);
      const ids = new Set(onward.map((a) => a.tripId));
      expect(onward).toEqual(all.filter((a) => ids.has(a.tripId)));
    });

    it('lists nothing when the onward stop is the stop itself', () => {
      expect(onwardAt('Portagem', 'Portagem')).toEqual([]);
    });

    it("counts an onward call at the trip's last stop", () => {
      // u1-DU-1-823 ends its trip at Coimbra B: a rider boarding at Portagem can alight there.
      expect(onwardAt('Portagem', 'Coimbra B').map((a) => a.tripId)).toContain('u1-DU-1-823');
    });

    it('decides from the stop sequence, not from the direction code', () => {
      const flipped = new Map<DayType, Trip[]>([
        [
          'DU',
          weekdayTrips.map((trip) => ({
            ...trip,
            direction: trip.direction === 'outbound' ? 'inbound' : 'outbound',
          })),
        ],
      ]);
      const now = new Date(weekdayMorning);
      const onward = upcomingArrivals({
        stop: stopNamed('Portagem'),
        clock: lisbonClock(now),
        tripsByDayType: flipped,
        now,
        onwardStopId: stopNamed('Fernando Namora').id,
      });
      expect(onward.map((a) => a.tripId)).toEqual(
        onwardAt('Portagem', 'Fernando Namora').map((a) => a.tripId),
      );
    });

    it('behaves exactly as before when the option is omitted', () => {
      const now = new Date(weekdayMorning);
      const input = { stop: stopNamed('Portagem'), clock: lisbonClock(now), tripsByDayType, now };
      expect(upcomingArrivals({ ...input, onwardStopId: undefined })).toEqual(
        upcomingArrivals(input),
      );
      expect(summary(upcomingArrivals(input).slice(0, 2))).toEqual([
        { tripId: 'u1-DU-0-852', arrivalAtStopSeconds: 3 * 60 + 4 },
        { tripId: 'u1-DU-1-823', arrivalAtStopSeconds: 9 * 60 + 18 },
      ]);
    });
  });
});

describe('soonestPerDirection', () => {
  const bus = (
    tripId: string,
    direction: Direction,
    arrivalAtStopSeconds: number | null,
  ): BusPosition => ({
    tripId,
    line: 'U1',
    direction,
    destination: direction === 'outbound' ? 'Vale das Flores' : 'Coimbra B',
    coords: stopNamed('Portagem').coords,
    source: 'scheduled',
    at: '2026-09-23T09:44:00.000Z',
    towardsStopId: arrivalAtStopSeconds === null ? null : stopNamed('Portagem').id,
    arrivalAtStopSeconds,
  });

  it('returns nothing when no bus is approaching', () => {
    expect(soonestPerDirection([])).toEqual([]);
  });

  it('keeps the soonest bus in each direction, soonest first', () => {
    const out120 = bus('out-120', 'outbound', 120);
    const in200 = bus('in-200', 'inbound', 200);
    const out300 = bus('out-300', 'outbound', 300);
    expect(soonestPerDirection([out120, in200, out300])).toEqual([out120, in200]);
  });

  it('returns just the soonest bus when only one direction is approaching', () => {
    const in90 = bus('in-90', 'inbound', 90);
    expect(soonestPerDirection([in90, bus('in-400', 'inbound', 400)])).toEqual([in90]);
  });

  it('ignores a bus with no countdown to the stop', () => {
    const in200 = bus('in-200', 'inbound', 200);
    expect(soonestPerDirection([bus('out-none', 'outbound', null), in200])).toEqual([in200]);
  });

  it('frames both U1 buses approaching Portagem at 10:44', () => {
    const approaching = approachingBuses(busesAt('Portagem', '2026-09-23T09:44:00Z'));
    expect(soonestPerDirection(approaching).map((b) => b.tripId)).toEqual([
      'u1-DU-0-852',
      'u1-DU-1-823',
    ]);
  });
});
