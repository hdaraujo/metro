/** What every end-to-end spec shares: the recorded fixtures, the stubbed network and the clock. */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

export const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

export const FIXTURES: Record<string, string> = {
  'stops.json': fixture('stops.json'),
  'route-shapes.json': fixture('route-shapes.json'),
  // Every day type gets the weekday sample; the clock below is a weekday anyway.
  trips: fixture('trips-DU.sample.json'),
};

const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** Portagem stop, Coimbra. */
export const NEAR_PORTAGEM = { latitude: 40.2075, longitude: -8.4307 };
/**
 * Wednesday 23 September 2026, 10:44 in Lisbon. Three buses are running: U1 u1-DU-0-852 to Vale
 * das Flores reaches Portagem at 10:47:04, U1 u1-DU-1-823 to Coimbra B at 10:53:18, and S2
 * s2-DU-0-701 to Serpins passed it at 10:25:35. The sheet also lists the U1 trips that have not
 * left their terminus yet, so its 4 rows alternate: Vale das Flores (10:47:04), Coimbra B
 * (10:53:18), Vale das Flores (u1-DU-0-585, 11:04:04), Coimbra B (u1-DU-1-539, 11:08:18).
 */
export const WEEKDAY_10_44_LISBON = new Date('2026-09-23T09:44:00Z');

/** Serves the timetable from the fixtures and every map tile as a transparent pixel. */
export async function stubNetwork(page: Page) {
  await page.route('https://planearviagem.metromondego.pt/data/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    const body = file.startsWith('trips-') ? FIXTURES.trips : FIXTURES[file];
    if (body === undefined) return route.fulfill({ status: 404 });
    return route.fulfill({ status: 200, contentType: 'application/json', body });
  });
  await page.route('https://tile.openstreetmap.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TRANSPARENT_PNG }),
  );
}
