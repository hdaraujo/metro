/**
 * The built-in owner profile ("Hugo profile"): fixed rules for one commute, between Fernando
 * Namora and Portagem. It only chooses what to show from the same timetable facts; nothing here
 * runs unless the profile is switched on in the settings.
 */
import { upcomingArrivals } from './buses';
import { haversineMeters } from './geo';
import type { LisbonClock } from './lisbonTime';
import type { DayType, LatLng, Stop, Trip } from './types';

/**
 * The commute's stops, matched by the source's stop id, never by name: the source renames stops
 * ("Loja do Cidadão" became "Loja de Cidadão") and keeps their ids.
 */
export const OWNER_COMMUTE = {
  /** The two ends of the commute: Fernando Namora and Portagem. */
  ends: ['240', '233'],
  /**
   * Loja de Cidadão and Aeminium: two stops about 100 m apart, either of which may have the next
   * bus to Fernando Namora.
   */
  alternatives: ['232', '269'],
} as const;

/** How many buses towards the commute destination the sheet highlights. */
export const HIGHLIGHT_COUNT = 2;

export interface OwnerStops {
  fernandoNamora: Stop;
  portagem: Stop;
  alternatives: Stop[];
}

/** The commute's stops in `stops`; null when any of them is missing, so the profile does nothing. */
export function ownerStops(stops: readonly Stop[]): OwnerStops | null {
  const withId = (id: string) => stops.find((stop) => stop.id === id);
  const [fernandoNamora, portagem] = OWNER_COMMUTE.ends.map(withId);
  const alternatives = OWNER_COMMUTE.alternatives.map(withId).filter((stop) => stop !== undefined);
  if (!fernandoNamora || !portagem) return null;
  if (alternatives.length !== OWNER_COMMUTE.alternatives.length) return null;
  return { fernandoNamora, portagem, alternatives };
}

/**
 * The end of the commute the user is heading to: the far one. Strictly closer to Fernando Namora
 * means Portagem; anywhere else means Fernando Namora. Straight-line distance, with no radius.
 */
export function commuteDestination(position: LatLng, owner: OwnerStops): Stop {
  const toFernandoNamora = haversineMeters(position, owner.fernandoNamora.coords);
  const toPortagem = haversineMeters(position, owner.portagem.coords);
  return toFernandoNamora < toPortagem ? owner.portagem : owner.fernandoNamora;
}

export interface PreferredStopInput {
  /** The stop nearest to the user. */
  nearest: Stop;
  owner: OwnerStops;
  clock: LisbonClock;
  tripsByDayType: ReadonlyMap<DayType, readonly Trip[]>;
  now: Date;
}

/**
 * The stop the profile shows by default. It is the nearest stop, unless that is one of the
 * alternatives and another alternative has a strictly sooner bus that goes on to Fernando Namora
 * (or the nearest has none). A tie, or no such bus at any of them, keeps the nearest stop.
 */
export function ownerPreferredStop({
  nearest,
  owner,
  clock,
  tripsByDayType,
  now,
}: PreferredStopInput): Stop {
  if (!owner.alternatives.some((stop) => stop.id === nearest.id)) return nearest;
  const soonestSeconds = (stop: Stop): number | null =>
    upcomingArrivals({
      stop,
      clock,
      tripsByDayType,
      now,
      onwardStopId: owner.fernandoNamora.id,
    })[0]?.arrivalAtStopSeconds ?? null;

  let preferred = nearest;
  let preferredSeconds = soonestSeconds(nearest);
  for (const stop of owner.alternatives) {
    if (stop.id === nearest.id) continue;
    const seconds = soonestSeconds(stop);
    if (seconds !== null && (preferredSeconds === null || seconds < preferredSeconds)) {
      preferred = stop;
      preferredSeconds = seconds;
    }
  }
  return preferred;
}

/**
 * The trips to highlight: the first `count` of `arrivals` that are also in `commuteArrivals` (the
 * arrivals at the same stop that go on to the commute destination). `arrivals` is the list as the
 * sheet shows it, so a direction filter is respected. Fewer than `count` matches gives fewer.
 */
export function highlightedTripIds(
  arrivals: readonly { tripId: string }[],
  commuteArrivals: readonly { tripId: string }[],
  count: number = HIGHLIGHT_COUNT,
): Set<string> {
  const commute = new Set(commuteArrivals.map((arrival) => arrival.tripId));
  const highlighted = new Set<string>();
  for (const arrival of arrivals) {
    if (highlighted.size >= count) break;
    if (commute.has(arrival.tripId)) highlighted.add(arrival.tripId);
  }
  return highlighted;
}

/**
 * At most `maxRows` of `arrivals`, in their original order, with every highlighted arrival among
 * them: the highlighted ones displace the latest of the others. With nothing highlighted this is
 * `arrivals.slice(0, maxRows)`.
 */
export function rowsWithHighlights<T extends { tripId: string }>(
  arrivals: readonly T[],
  highlighted: ReadonlySet<string>,
  maxRows: number,
): T[] {
  const highlightedRows = arrivals.filter((arrival) => highlighted.has(arrival.tripId)).length;
  let othersLeft = Math.max(0, maxRows - highlightedRows);
  return arrivals.filter((arrival) => {
    if (highlighted.has(arrival.tripId)) return true;
    if (othersLeft === 0) return false;
    othersLeft -= 1;
    return true;
  });
}
