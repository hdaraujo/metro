import { formatCountdown, spokenCountdown } from '../../domain/countdown';
import { formatLisbonHM } from '../../domain/lisbonTime';
import { rowsWithHighlights } from '../../domain/ownerProfile';
import type { LineId, StopArrival } from '../../domain/types';
import { DirectionButton } from './DirectionButton';
import { LineChip } from './LineChip';
import { ScheduledBadge } from './ScheduledBadge';

/** At most this many rows, so the sheet stays compact and leaves the map in view. */
const MAX_ROWS = 4;

/** Shown instead of the list when the direction filter leaves no bus. */
export const NO_BUSES_IN_DIRECTION = 'No buses in this direction right now.';

interface BusRowProps {
  bus: StopArrival;
  color: string;
  /** Show the Scheduled badge in the row, for when no header badge covers it. */
  badge?: boolean;
  /** One of the owner profile's next buses towards the commute destination. */
  highlighted?: boolean;
}

/** One approaching bus: its line, destination, arrival time and countdown. */
export function BusRow({ bus, color, badge, highlighted }: BusRowProps) {
  const seconds = bus.arrivalAtStopSeconds;
  const arrival = formatLisbonHM(new Date(bus.arrivalAt));
  return (
    <li className={`bus-list__row${highlighted ? ' bus-list__row--highlighted' : ''}`}>
      <LineChip line={bus.line} color={color} />
      <span className="bus-list__destination">to {bus.destination}</span>
      {badge && <ScheduledBadge />}
      <span className="bus-list__arrival" aria-hidden="true">
        {arrival}
      </span>
      <span className="bus-list__time" aria-hidden="true">
        {formatCountdown(seconds)}
      </span>
      <span className="visually-hidden">
        {highlighted && 'highlighted for your commute, '}
        arrives at {arrival}, {spokenCountdown(seconds)} away
      </span>
    </li>
  );
}

interface ApproachingBusesProps {
  /** The buses heading to the stop in the chosen direction, soonest first. */
  buses: readonly StopArrival[];
  colorOf: (line: LineId) => string;
  /** Trips the owner profile highlights; they are always among the rows. Empty when it is off. */
  highlighted: ReadonlySet<string>;
  /** The direction filter's button, shown when the stop is served in both directions. */
  direction?: { label: string; onCycle: () => void };
}

/** The buses heading to the nearest stop, each with a countdown, all under one Scheduled badge. */
export function ApproachingBuses({
  buses,
  colorOf,
  highlighted,
  direction,
}: ApproachingBusesProps) {
  const shown = rowsWithHighlights(buses, highlighted, MAX_ROWS);
  return (
    <section className="approaching" aria-labelledby="approaching-title">
      <div className="approaching__header">
        <h2 id="approaching-title" className="approaching__title">
          Heading to this stop
        </h2>
        <ScheduledBadge />
      </div>
      {direction && <DirectionButton label={direction.label} onCycle={direction.onCycle} />}
      {shown.length > 0 ? (
        <>
          {/* Off: the countdowns tick every second and must not flood the sheet's live region. */}
          <ul className="bus-list" aria-live="off">
            {shown.map((bus) => (
              <BusRow
                key={bus.tripId}
                bus={bus}
                color={colorOf(bus.line)}
                highlighted={highlighted.has(bus.tripId)}
              />
            ))}
          </ul>
        </>
      ) : (
        <p className="approaching__empty">{NO_BUSES_IN_DIRECTION}</p>
      )}
    </section>
  );
}
