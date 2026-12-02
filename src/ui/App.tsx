import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PaddingOptions } from 'maplibre-gl';
import {
  approachingBuses,
  busesInService,
  soonestPerDirection,
  upcomingArrivals,
} from '../domain/buses';
import { directionsAtStop, nextDirectionFilter, type DirectionFilter } from '../domain/directions';
import { haversineMeters } from '../domain/geo';
import { lisbonClock } from '../domain/lisbonTime';
import { nearestStop } from '../domain/nearestStop';
import { commuteDestination, ownerPreferredStop, ownerStops } from '../domain/ownerProfile';
import { measureShape } from '../domain/shape';
import type { LatLng, Stop } from '../domain/types';
import { Attribution } from './chrome/Attribution';
import { LocateButton } from './chrome/LocateButton';
import { SettingsButton } from './chrome/SettingsButton';
import { Wordmark } from './chrome/Wordmark';
import { useGeolocation } from './hooks/useGeolocation';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useNetwork } from './hooks/useNetwork';
import { useNow } from './hooks/useNow';
import { useSettings } from './hooks/useSettings';
import { useTimetable } from './hooks/useTimetable';
import { MapView, type MapHandle } from './map/MapView';
import { STOP_KIND_LABELS, type StopKind } from './map/markers';
import { DataErrorContent } from './sheet/DataErrorContent';
import { LocatingContent } from './sheet/LocatingContent';
import { LocationOffContent } from './sheet/LocationOffContent';
import { NearestStopContent } from './sheet/NearestStopContent';
import { Sheet } from './sheet/Sheet';
import { SettingsView } from './settings/SettingsView';

const DESKTOP_QUERY = '(min-width: 768px)';
const DESKTOP_PANEL_WIDTH = 380;
/** How long the first automatic framing waits for the timetable before framing without the bus. */
const BUS_WAIT_MS = 3000;

export function App() {
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const geo = useGeolocation();
  const { network, error: networkError, retry: retryNetwork } = useNetwork();
  const now = useNow(1000);
  const { tripsByDayType, loading: tripsLoading } = useTimetable(network, now);
  const { settings, update: updateSettings, saved: settingsSaved } = useSettings();
  // Not persisted: the app always opens on the map.
  const [settingsOpen, setSettingsOpen] = useState(false);

  const stopsById = useMemo(() => new Map(network?.stops.map((s) => [s.id, s])), [network]);
  const shapesById = useMemo(
    () => new Map(network?.shapes.map((s) => [s.id, measureShape(s)])),
    [network],
  );

  const position = geo.status === 'located' ? (geo.position ?? null) : null;
  const nearest = useMemo(
    () => (network && position ? nearestStop(network.stops, position) : null),
    [network, position],
  );

  // ---------- Owner profile ----------
  // The commute's stops while the profile is on; null turns every profile rule off. The rules also
  // need a known location, so without one the app behaves as with the profile off.
  const owner = useMemo(
    () => (settings.ownerProfile && network ? ownerStops(network.stops) : null),
    [settings.ownerProfile, network],
  );
  // Near Loja do Cidadão or Aeminium, the one with the soonest bus to Fernando Namora; otherwise
  // the nearest stop itself.
  const preferred = useMemo(
    () =>
      owner && nearest
        ? ownerPreferredStop({
            nearest: nearest.stop,
            owner,
            clock: lisbonClock(now),
            tripsByDayType,
            now,
          })
        : null,
    [owner, nearest, now, tripsByDayType],
  );
  // The stop shown when none is selected: the nearest one, unless the profile chose another.
  const defaultStop = useMemo((): {
    stop: Stop;
    distanceMeters: number;
    kind: 'nearest' | 'profile';
  } | null => {
    if (!nearest) return null;
    if (position && preferred && preferred.id !== nearest.stop.id) {
      return {
        stop: preferred,
        distanceMeters: haversineMeters(position, preferred.coords),
        kind: 'profile',
      };
    }
    return { ...nearest, kind: 'nearest' };
  }, [nearest, preferred, position]);
  const defaultStopId = defaultStop?.stop.id ?? null;

  // ---------- Selected stop ----------
  // A stop the user tapped on the map, held by id so that a network refresh cannot leave it stale.
  // Not persisted, like `sheetCollapsed`. The default stop is never shown as "selected".
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const selected: Stop | null =
    selectedStopId !== null && selectedStopId !== defaultStopId
      ? (stopsById.get(selectedStopId) ?? null)
      : null;
  // The stop that the sheet, the stop marker, the countdowns and the smart zoom all follow.
  const stop = selected ?? defaultStop?.stop ?? null;

  // Every bus in service, re-estimated on every tick of `now` without any network call. With no
  // stop shown (no location and nothing selected), the buses are shown without countdowns.
  const buses = useMemo(
    () =>
      busesInService({
        stop,
        clock: lisbonClock(now),
        tripsByDayType,
        shapesById,
        stopsById,
        now,
      }),
    [stop, now, tripsByDayType, shapesById, stopsById],
  );
  // Smart zoom frames buses on the map, so it only considers buses in service.
  const framedBuses = useMemo(() => soonestPerDirection(approachingBuses(buses)), [buses]);
  // The sheet's list: the next calls at the stop from the whole timetable, including trips that
  // have not left their first stop yet, so a bus does not appear only once its trip has started.
  const arrivals = useMemo(
    () => (stop ? upcomingArrivals({ stop, clock: lisbonClock(now), tripsByDayType, now }) : []),
    [stop, now, tripsByDayType],
  );
  // Owner profile: the end of the commute the user is heading to, and the buses at the shown stop
  // that go on to it. The sheet highlights the next of them; the map is not changed.
  const destination = useMemo(
    () => (owner && position ? commuteDestination(position, owner) : null),
    [owner, position],
  );
  const commuteArrivals = useMemo(
    () =>
      stop && destination
        ? upcomingArrivals({
            stop,
            clock: lisbonClock(now),
            tripsByDayType,
            now,
            onwardStopId: destination.id,
          })
        : [],
    [stop, destination, now, tripsByDayType],
  );

  // ---------- Direction filter (the sheet's list only; the map always shows every bus) ----------
  // Keyed on the stop's id, since `defaultStop` is a new object on every position update.
  const stopId = stop?.id ?? null;
  const directions = useMemo(
    () => (stopId ? directionsAtStop(stopId, [...tripsByDayType.values()].flat()) : []),
    [stopId, tripsByDayType],
  );
  // Tied to the stop it was chosen at, so it falls back to both directions when the stop changes.
  // Not persisted, like `sheetCollapsed`.
  const [directionChoice, setDirectionChoice] = useState<{
    stopId: string;
    filter: DirectionFilter;
  } | null>(null);
  const directionFilter: DirectionFilter =
    directions.length === 2 && directionChoice?.stopId === stopId ? directionChoice.filter : 'both';
  const cycleDirection = useCallback(() => {
    if (stopId) setDirectionChoice({ stopId, filter: nextDirectionFilter(directionFilter) });
  }, [stopId, directionFilter]);

  // ---------- Smart zoom ----------
  const mapRef = useRef<MapHandle>(null);
  const sheetRef = useRef<HTMLElement>(null);

  const fit = useCallback(() => {
    // The soonest approaching bus in each direction is framed, never every bus in service.
    const busPoints = framedBuses.map((b) => b.coords);
    let points: LatLng[];
    if (selected) {
      // The selected view leaves the user out, as if they were standing at the stop.
      points = [selected.coords, ...busPoints];
    } else if (position && defaultStop) {
      points = [position, defaultStop.stop.coords, ...busPoints];
    } else {
      return;
    }
    const padding: PaddingOptions = desktop
      ? { top: 64, right: 96, bottom: 64, left: 24 + DESKTOP_PANEL_WIDTH + 48 }
      : { top: 72, left: 40, right: 80, bottom: (sheetRef.current?.offsetHeight ?? 0) + 48 };
    mapRef.current?.fitTo(points, padding);
  }, [selected, position, defaultStop, framedBuses, desktop]);

  // Framing is requested rather than called, so that it runs in the render that already has the
  // new stop's buses.
  const [fitRequest, setFitRequest] = useState(0);
  const handledFit = useRef(0);
  useEffect(() => {
    if (fitRequest === handledFit.current) return;
    handledFit.current = fitRequest;
    fit();
  }, [fitRequest, fit]);

  const readyToFit = position !== null && nearest !== null;
  const [busWaitOver, setBusWaitOver] = useState(false);
  useEffect(() => {
    if (!readyToFit) return;
    const timer = window.setTimeout(() => setBusWaitOver(true), BUS_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [readyToFit]);

  // Frame the map once, automatically; later position updates never refit on their own. The
  // user's own framing (selecting a stop, the locate button) counts as the first one.
  const autoFitted = useRef(false);
  const noSelection = selected === null;
  useEffect(() => {
    if (autoFitted.current || !noSelection || !readyToFit || (tripsLoading && !busWaitOver)) {
      return;
    }
    autoFitted.current = true;
    fit();
  }, [noSelection, readyToFit, tripsLoading, busWaitOver, fit]);

  const requestFit = useCallback(() => {
    autoFitted.current = true;
    setFitRequest((n) => n + 1);
  }, []);

  // A tap on the map: the tapped stop's id, or null for empty map.
  const selectStop = useCallback(
    (id: string | null) => {
      if (id !== null) {
        // The default stop goes back to the default view. Any other stop is framed, again if it
        // was already selected, since the map may have been panned since. That includes the true
        // nearest stop while the owner profile shows another one.
        setSelectedStopId(id === defaultStopId ? null : id);
        requestFit();
        return;
      }
      if (selected === null) return;
      setSelectedStopId(null);
      // Without a location there is no default view, so the camera stays where it is.
      if (defaultStopId !== null) requestFit();
    },
    [defaultStopId, selected, requestFit],
  );

  const recentre = useCallback(() => {
    setSelectedStopId(null);
    requestFit();
  }, [requestFit]);

  // ---------- Sheet content ----------
  // Minimising is phone only; the desktop panel never collapses. The state is not persisted.
  const [sheetCollapsed, setSheetCollapsed] = useState(false);
  const collapsed = !desktop && sheetCollapsed;

  const stopContent = (kind: StopKind, shown: Stop, distanceMeters: number | null) =>
    network && (
      <NearestStopContent
        stop={shown}
        kind={kind}
        distanceMeters={distanceMeters}
        lineColors={network.lineColors}
        arrivals={arrivals}
        commuteArrivals={commuteArrivals}
        directions={directions}
        directionFilter={directionFilter}
        onCycleDirection={cycleDirection}
        fetchedAt={network.fetchedAt}
        now={now}
        collapsed={collapsed}
      />
    );

  let label: string;
  let busy = false;
  let content: ReactNode;
  if (network && selected) {
    label = STOP_KIND_LABELS.selected;
    content = stopContent(
      'selected',
      selected,
      position ? haversineMeters(position, selected.coords) : null,
    );
  } else if (geo.status === 'locating') {
    label = 'Finding your location';
    busy = true;
    content = <LocatingContent collapsed={collapsed} />;
  } else if (geo.status === 'unavailable') {
    label = 'Location unavailable';
    content = <LocationOffContent onRetry={geo.retry} collapsed={collapsed} />;
  } else if (!network && networkError) {
    label = 'Stops unavailable';
    content = <DataErrorContent onRetry={retryNetwork} collapsed={collapsed} />;
  } else if (!network || !defaultStop) {
    label = 'Finding your nearest stop';
    busy = true;
    content = <LocatingContent title="Finding your nearest stop…" collapsed={collapsed} />;
  } else {
    label = STOP_KIND_LABELS[defaultStop.kind];
    content = stopContent(defaultStop.kind, defaultStop.stop, defaultStop.distanceMeters);
  }

  const locate = (
    <LocateButton
      status={geo.status}
      onRecentre={recentre}
      onRetry={geo.retry}
      className={desktop ? 'desktop-locate' : ''}
    />
  );

  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const settingsButton = <SettingsButton onOpen={openSettings} />;

  return (
    <div className="app" data-layout={desktop ? 'desktop' : 'phone'}>
      <MapView
        ref={mapRef}
        network={network}
        user={position}
        stop={stop}
        stopKind={selected ? 'selected' : (defaultStop?.kind ?? 'nearest')}
        buses={buses}
        stopName={stop?.name ?? null}
        lineColors={network?.lineColors ?? {}}
        onSelectStop={selectStop}
      />
      {desktop ? (
        <>
          <Sheet ref={sheetRef} variant="panel" label={label} busy={busy} action={settingsButton}>
            {content}
          </Sheet>
          {locate}
          <Attribution className="desktop-attribution" />
        </>
      ) : (
        <>
          <Wordmark />
          {settingsButton}
          <div className="bottom-stack">
            <div className="controls-row">
              <Attribution />
              {locate}
            </div>
            <Sheet
              ref={sheetRef}
              variant="phone"
              label={label}
              busy={busy}
              collapsed={collapsed}
              onCollapsedChange={setSheetCollapsed}
            >
              {content}
            </Sheet>
          </div>
        </>
      )}
      <SettingsView
        open={settingsOpen}
        onClose={closeSettings}
        settings={settings}
        onChange={updateSettings}
        saved={settingsSaved}
      />
    </div>
  );
}
