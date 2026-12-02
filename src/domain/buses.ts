import { dayTypeFor } from './holidays';
import { positionAt } from './interpolation';
import { previousDate, type LisbonClock } from './lisbonTime';
import { stopDistancesForTrip, type MeasuredShape } from './shape';
import type {
  BusPosition,
  DayType,
  Direction,
  LatLng,
  LineId,
  Stop,
  StopArrival,
  StopTime,
  Trip,
} from './types';

const DAY_SECONDS = 86_400;
/** Before this Lisbon time, trips from yesterday's service day (times past 24:00) may still run. */
const PREVIOUS_SERVICE_DAY_UNTIL = 4 * 3600;
/**
 * How far ahead `upcomingArrivals` looks. Longer than any trip (about 70 minutes), so every bus in
 * service that is heading to the stop is within it; short enough that the first bus of the morning
 * is not listed hours ahead in the middle of the night.
 */
export const UPCOMING_HORIZON_SECONDS = 90 * 60;

export interface BusesInput {
  /** The selected (nearest) stop, or null when none is known yet. */
  stop: Stop | null;
  clock: LisbonClock;
  tripsByDayType: ReadonlyMap<DayType, readonly Trip[]>;
  shapesById: ReadonlyMap<string, MeasuredShape>;
  stopsById: ReadonlyMap<string, Stop>;
  now: Date;
}

/** Service days whose trips may be running at `clock`, each with the offset of `clock` into it. */
function serviceDays(clock: LisbonClock): { dayType: DayType; offset: number }[] {
  const days = [{ dayType: dayTypeFor(clock.date), offset: clock.seconds }];
  if (clock.seconds < PREVIOUS_SERVICE_DAY_UNTIL) {
    days.push({
      dayType: dayTypeFor(previousDate(clock.date)),
      offset: clock.seconds + DAY_SECONDS,
    });
  }
  return days;
}

/**
 * The trip's first call at `stopId` later than `offset`, where a rider can board it: a call at the
 * trip's first stop counts (the bus departs from there), a call at its last stop does not (the bus
 * ends its trip there).
 */
function nextBoardingCall(trip: Trip, stopId: string, offset: number): StopTime | undefined {
  const lastIndex = trip.stopTimes.length - 1;
  return trip.stopTimes.find(
    (st, i) => i < lastIndex && st.stopId === stopId && st.seconds > offset,
  );
}

const shapeKey = (line: LineId, direction: Direction) => `${line}|${direction}`;

/** Memoised per `shapesById` map, so the lookup is built once rather than on every tick. */
const shapesByLineCache = new WeakMap<
  ReadonlyMap<string, MeasuredShape>,
  Map<string, MeasuredShape>
>();

function shapesByLine(
  shapesById: ReadonlyMap<string, MeasuredShape>,
): ReadonlyMap<string, MeasuredShape> {
  let byLine = shapesByLineCache.get(shapesById);
  if (!byLine) {
    byLine = new Map();
    for (const measured of shapesById.values()) {
      const key = shapeKey(measured.shape.line, measured.shape.direction);
      if (!byLine.has(key)) byLine.set(key, measured);
    }
    shapesByLineCache.set(shapesById, byLine);
  }
  return byLine;
}

const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function compareBuses(a: BusPosition, b: BusPosition): number {
  const aWait = a.arrivalAtStopSeconds;
  const bWait = b.arrivalAtStopSeconds;
  if (aWait !== null && bWait !== null) return aWait - bWait || compareIds(a.tripId, b.tripId);
  if (aWait !== null) return -1;
  if (bWait !== null) return 1;
  return compareIds(a.line, b.line) || compareIds(a.tripId, b.tripId);
}

/**
 * Every bus in service at `now`, estimated from the timetable: each trip that has left its first
 * stop and not yet reached its last. Buses approaching `stop` come first, soonest first, each with
 * a countdown to the stop; the rest follow by line. Positions are estimates, so every result is
 * `source: 'scheduled'`. This is what the map draws; the sheet's list is `upcomingArrivals`, which
 * also has the trips that have not started yet.
 */
export function busesInService({
  stop,
  clock,
  tripsByDayType,
  shapesById,
  stopsById,
  now,
}: BusesInput): BusPosition[] {
  const shapes = shapesByLine(shapesById);
  const at = now.toISOString();
  const seen = new Set<string>();
  const buses: BusPosition[] = [];

  for (const { dayType, offset } of serviceDays(clock)) {
    for (const trip of tripsByDayType.get(dayType) ?? []) {
      if (seen.has(trip.id)) continue;
      const first = trip.stopTimes[0];
      const last = trip.stopTimes[trip.stopTimes.length - 1];
      if (!first || !last || first.seconds > offset || offset > last.seconds) continue;

      const measured = shapes.get(shapeKey(trip.line, trip.direction));
      if (!measured) continue;
      let coords: LatLng | null;
      try {
        coords = positionAt(
          trip,
          measured,
          stopDistancesForTrip(measured, trip, stopsById),
          offset,
        );
      } catch {
        // A trip that references an unknown stop is skipped; it must not blank the map.
        continue;
      }
      if (!coords) continue;

      const call = stop ? nextBoardingCall(trip, stop.id, offset) : undefined;
      seen.add(trip.id);
      buses.push({
        tripId: trip.id,
        line: trip.line,
        direction: trip.direction,
        destination: trip.destination,
        coords,
        source: 'scheduled',
        at,
        towardsStopId: call ? call.stopId : null,
        arrivalAtStopSeconds: call ? call.seconds - offset : null,
      });
    }
  }
  return buses.sort(compareBuses);
}

export interface ArrivalsInput {
  stop: Stop;
  clock: LisbonClock;
  tripsByDayType: ReadonlyMap<DayType, readonly Trip[]>;
  now: Date;
  /**
   * List only the trips that go on to this stop after calling at `stop`. Decided from each trip's
   * stop sequence, never from its direction code.
   */
  onwardStopId?: string;
}

/**
 * Whether `trip` calls at `onwardStopId` after its boarding call `call`. The onward call may be
 * the trip's last stop, since a rider can alight there.
 */
function goesOnTo(trip: Trip, call: StopTime, onwardStopId: string): boolean {
  const boardingIndex = trip.stopTimes.indexOf(call);
  return trip.stopTimes.some((st, i) => i > boardingIndex && st.stopId === onwardStopId);
}

/**
 * The next scheduled calls at `stop` within `UPCOMING_HORIZON_SECONDS`, soonest first (ties by
 * `tripId`), one per trip. Unlike `busesInService`, a trip counts whether or not it has left its
 * first stop yet, so a bus still waiting at its terminus is listed as soon as it is among the next
 * to call here, not only once it departs. A trip that ends its run at the stop is not listed. With
 * `onwardStopId`, only the trips that call at that stop afterwards are listed.
 */
export function upcomingArrivals({
  stop,
  clock,
  tripsByDayType,
  now,
  onwardStopId,
}: ArrivalsInput): StopArrival[] {
  const at = now.toISOString();
  // `clock.seconds` is whole seconds, so countdowns are measured from `now` floored to the second.
  const nowSecondMs = Math.floor(now.getTime() / 1000) * 1000;
  const seen = new Set<string>();
  const arrivals: StopArrival[] = [];

  for (const { dayType, offset } of serviceDays(clock)) {
    for (const trip of tripsByDayType.get(dayType) ?? []) {
      if (seen.has(trip.id)) continue;
      const call = nextBoardingCall(trip, stop.id, offset);
      if (!call || call.seconds - offset > UPCOMING_HORIZON_SECONDS) continue;
      if (onwardStopId !== undefined && !goesOnTo(trip, call, onwardStopId)) continue;
      seen.add(trip.id);
      const seconds = call.seconds - offset;
      arrivals.push({
        tripId: trip.id,
        line: trip.line,
        direction: trip.direction,
        destination: trip.destination,
        stopId: call.stopId,
        arrivalAtStopSeconds: seconds,
        arrivalAt: new Date(nowSecondMs + seconds * 1000).toISOString(),
        source: 'scheduled',
        at,
      });
    }
  }
  return arrivals.sort(
    (a, b) => a.arrivalAtStopSeconds - b.arrivalAtStopSeconds || compareIds(a.tripId, b.tripId),
  );
}

/** The buses with a countdown to the selected stop, in the order `busesInService` gave them. */
export function approachingBuses(buses: readonly BusPosition[]): BusPosition[] {
  return buses.filter((bus) => bus.arrivalAtStopSeconds !== null);
}

/**
 * The soonest approaching bus in each direction of travel, so that the default framing shows the
 * next bus arriving from each side of the stop. At most one bus per direction, soonest first.
 */
export function soonestPerDirection(approaching: readonly BusPosition[]): BusPosition[] {
  const seen = new Set<Direction>();
  const soonest: BusPosition[] = [];
  for (const bus of approaching) {
    if (bus.arrivalAtStopSeconds === null || seen.has(bus.direction)) continue;
    seen.add(bus.direction);
    soonest.push(bus);
  }
  return soonest;
}
