import { expect, test, type Page } from '@playwright/test';
import { NEAR_PORTAGEM, stubNetwork, WEEKDAY_10_44_LISBON } from './support';

/** The stops of the owner profile's commute, as in `tests/fixtures/stops.json`. */
const AT_FERNANDO_NAMORA = { latitude: 40.203989, longitude: -8.4009 };
const AT_LOJA_DO_CIDADAO = { latitude: 40.21035, longitude: -8.432479 };

const HIGHLIGHTED = /bus-list__row--highlighted/;

const settingsButton = (page: Page) => page.getByRole('button', { name: 'Settings', exact: true });
const settingsDialog = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const profileSwitch = (page: Page) =>
  settingsDialog(page).getByRole('switch', { name: 'Hugo profile' });

async function openSettings(page: Page) {
  await settingsButton(page).click();
  await expect(settingsDialog(page)).toBeVisible();
}

async function closeSettings(page: Page) {
  await settingsDialog(page).getByRole('button', { name: 'Close settings' }).click();
  await expect(settingsDialog(page)).toBeHidden();
}

/** Starts the app with the profile already switched on, as a returning owner would find it. */
async function presetProfile(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem('metro.settings', '{"ownerProfile":true}');
  });
}

test.beforeEach(async ({ page }) => {
  await stubNetwork(page);
  await page.clock.install({ time: WEEKDAY_10_44_LISBON });
});

test.describe('located near Portagem', () => {
  test.use({ geolocation: NEAR_PORTAGEM, permissions: ['geolocation'] });

  test('the Hugo profile is off by default, highlights when on and is remembered', async ({
    page,
  }) => {
    await page.goto('/');
    const sheet = page.getByRole('region', { name: 'Nearest stop' });
    const rows = sheet.getByRole('listitem');
    const highlighted = sheet.locator('.bus-list__row--highlighted');
    await expect(rows).toHaveCount(4);
    await expect(highlighted).toHaveCount(0);

    await openSettings(page);
    const dialog = settingsDialog(page);
    await expect(dialog.getByRole('heading', { level: 2, name: 'Settings' })).toBeVisible();
    await expect(dialog.getByText('// PROFILE')).toBeVisible();
    await expect(profileSwitch(page)).not.toBeChecked();
    await expect(profileSwitch(page)).toHaveAccessibleDescription(
      /commute between Fernando Namora and Portagem.*Needs your location\./,
    );
    await profileSwitch(page).check();
    await expect(profileSwitch(page)).toBeChecked();
    await expect(dialog.getByText('Remembered on this device.')).toBeVisible();
    await closeSettings(page);

    // Near Portagem the commute goes to Fernando Namora: the buses to Vale das Flores call there.
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toContainText('to Vale das Flores');
    await expect(rows.nth(0)).toHaveClass(HIGHLIGHTED);
    await expect(rows.nth(0)).toContainText('highlighted for your commute');
    await expect(rows.nth(1)).toContainText('to Coimbra B');
    await expect(rows.nth(1)).not.toHaveClass(HIGHLIGHTED);
    await expect(rows.nth(1)).not.toContainText('highlighted for your commute');
    await expect(rows.nth(2)).toContainText('to Vale das Flores');
    await expect(rows.nth(2)).toHaveClass(HIGHLIGHTED);
    await expect(rows.nth(3)).toContainText('to Coimbra B');
    await expect(rows.nth(3)).not.toHaveClass(HIGHLIGHTED);
    // The profile leaves the stop and the map alone here.
    await expect(sheet.getByText('// NEAREST STOP')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Nearest stop: Portagem' })).toBeVisible();

    await page.reload();
    await expect(rows).toHaveCount(4);
    await expect(highlighted).toHaveCount(2);
    await expect(rows.nth(0)).toHaveClass(HIGHLIGHTED);
    await expect(rows.nth(2)).toHaveClass(HIGHLIGHTED);

    await openSettings(page);
    await expect(profileSwitch(page)).toBeChecked();
    await profileSwitch(page).uncheck();
    await closeSettings(page);
    await expect(rows).toHaveCount(4);
    await expect(highlighted).toHaveCount(0);

    await page.reload();
    await expect(rows).toHaveCount(4);
    await expect(highlighted).toHaveCount(0);
  });

  test('highlighted rows keep the time columns aligned', async ({ page }) => {
    await presetProfile(page);
    await page.goto('/');
    const sheet = page.getByRole('region', { name: 'Nearest stop' });
    const rows = sheet.getByRole('listitem');
    await expect(rows).toHaveCount(4);
    await expect(sheet.locator('.bus-list__row--highlighted')).toHaveCount(2);

    const right = (box: { x: number; width: number } | null) => box!.x + box!.width;
    const plainRow = rows.nth(1);
    for (const column of ['.bus-list__arrival', '.bus-list__time']) {
      const expected = right(await plainRow.locator(column).boundingBox());
      for (const row of await rows.all()) {
        const actual = right(await row.locator(column).boundingBox());
        expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1);
      }
    }
  });

  test('the direction filter still decides which buses are listed', async ({ page }) => {
    await presetProfile(page);
    await page.goto('/');
    const sheet = page.getByRole('region', { name: 'Nearest stop' });
    const rows = sheet.getByRole('listitem');
    const highlighted = sheet.locator('.bus-list__row--highlighted');
    const button = sheet.getByRole('button', { name: /^Direction: / });
    await expect(highlighted).toHaveCount(2);

    await button.click();
    await expect(button).toHaveAccessibleName(/^Direction: To Vale das Flores/);
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toHaveClass(HIGHLIGHTED);
    await expect(rows.nth(1)).toHaveClass(HIGHLIGHTED);
    await expect(highlighted).toHaveCount(2);

    // None of the buses to Coimbra B goes on to Fernando Namora, so nothing is highlighted.
    await button.click();
    await expect(button).toHaveAccessibleName('Direction: To Coimbra B');
    await expect(rows).toHaveCount(4);
    await expect(highlighted).toHaveCount(0);
  });

  test('the settings view closes with Escape and gives the focus back', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Nearest stop' })).toBeVisible();
    await openSettings(page);
    await page.keyboard.press('Escape');
    await expect(settingsDialog(page)).toBeHidden();
    await expect(settingsButton(page)).toBeFocused();

    // It opens again, and the switch works from the keyboard.
    await settingsButton(page).press('Enter');
    await expect(settingsDialog(page)).toBeVisible();
    await profileSwitch(page).focus();
    await page.keyboard.press('Space');
    await expect(profileSwitch(page)).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(settingsDialog(page)).toBeHidden();
    await expect(
      page.getByRole('region', { name: 'Nearest stop' }).locator('.bus-list__row--highlighted'),
    ).toHaveCount(2);
  });

  test('phone: the settings view fills the screen', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'phone layout only');
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Nearest stop' })).toBeVisible();
    // The button floats at the top right, 16px from both edges.
    const viewport = page.viewportSize()!;
    const button = (await settingsButton(page).boundingBox())!;
    expect(button.width).toBe(48);
    expect(button.height).toBe(48);
    expect(button.y).toBe(16);
    expect(Math.round(button.x + button.width)).toBe(viewport.width - 16);

    await openSettings(page);
    const box = (await settingsDialog(page).boundingBox())!;
    expect(box.x).toBe(0);
    expect(box.y).toBe(0);
    expect(box.width).toBe(viewport.width);
    expect(Math.round(box.height)).toBe(viewport.height);
  });

  test('desktop: the settings view is a centred card that closes on its backdrop', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop layout only');
    await page.goto('/');
    const panel = page.getByRole('region', { name: 'Nearest stop' });
    await expect(panel).toBeVisible();
    // The button sits in the panel's header, to the right of the title.
    const button = panel.getByRole('button', { name: 'Settings', exact: true });
    const buttonBox = (await button.boundingBox())!;
    expect(buttonBox.width).toBe(36);
    expect(buttonBox.height).toBe(36);
    const title = (await panel.getByText('Metro', { exact: true }).boundingBox())!;
    expect(buttonBox.x).toBeGreaterThan(title.x + title.width);

    await openSettings(page);
    const viewport = page.viewportSize()!;
    const box = (await settingsDialog(page).boundingBox())!;
    expect(box.width).toBe(420);
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThanOrEqual(1);
    // As tall as its content, not the whole window.
    expect(box.height).toBeLessThan(viewport.height / 2);

    // A click inside the card, on its padding, keeps it open.
    await page.mouse.click(box.x + 6, box.y + 6);
    await expect(settingsDialog(page)).toBeVisible();
    // A click on the backdrop, beside the card, closes it.
    await page.mouse.click(box.x - 40, box.y + 10);
    await expect(settingsDialog(page)).toBeHidden();
    await expect(page.getByRole('region', { name: 'Nearest stop' })).toBeVisible();
  });

  test('works for the session when the setting cannot be saved', async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    });
    await page.goto('/');
    const sheet = page.getByRole('region', { name: 'Nearest stop' });
    await expect(sheet.getByRole('listitem')).toHaveCount(4);

    await openSettings(page);
    const dialog = settingsDialog(page);
    await expect(dialog.getByText('Remembered on this device.')).toBeVisible();
    await profileSwitch(page).check();
    await expect(profileSwitch(page)).toBeChecked();
    await expect(
      dialog.getByText(
        'This setting could not be saved on this device. It will reset when you close the app.',
      ),
    ).toBeVisible();
    await expect(dialog.getByText('Remembered on this device.')).toHaveCount(0);
    await closeSettings(page);
    await expect(sheet.locator('.bus-list__row--highlighted')).toHaveCount(2);

    // Nothing was stored, so the profile is off again on the next visit.
    await page.reload();
    await expect(sheet.getByRole('listitem')).toHaveCount(4);
    await expect(sheet.locator('.bus-list__row--highlighted')).toHaveCount(0);
  });

  test('opens with the defaults when the stored settings cannot be read', async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.getItem = () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      };
    });
    await page.goto('/');
    const sheet = page.getByRole('region', { name: 'Nearest stop' });
    await expect(sheet.getByRole('listitem')).toHaveCount(4);
    await expect(sheet.locator('.bus-list__row--highlighted')).toHaveCount(0);
    await openSettings(page);
    await expect(profileSwitch(page)).not.toBeChecked();
  });
});

test.describe('Hugo profile on, at Fernando Namora', () => {
  test.use({ geolocation: AT_FERNANDO_NAMORA, permissions: ['geolocation'] });

  test('highlights the next two buses towards Portagem', async ({ page }, testInfo) => {
    await presetProfile(page);
    await page.goto('/');
    const sheet = page.getByRole('region', { name: 'Nearest stop' });
    await expect(sheet.getByRole('heading', { level: 1, name: 'Fernando Namora' })).toBeVisible();
    // At 10:44: Vale das Flores 10:56, Coimbra B 10:58 and 11:12, Vale das Flores 11:13. Only the
    // buses to Coimbra B go on to Portagem.
    const rows = sheet.getByRole('listitem');
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toContainText('to Vale das Flores');
    await expect(rows.nth(0)).not.toHaveClass(HIGHLIGHTED);
    await expect(rows.nth(1)).toContainText('to Coimbra B');
    await expect(rows.nth(1).locator('.bus-list__arrival')).toHaveText('10:58');
    await expect(rows.nth(1)).toHaveClass(HIGHLIGHTED);
    await expect(rows.nth(2)).toContainText('to Coimbra B');
    await expect(rows.nth(2).locator('.bus-list__arrival')).toHaveText('11:12');
    await expect(rows.nth(2)).toHaveClass(HIGHLIGHTED);
    await expect(rows.nth(3)).toContainText('to Vale das Flores');
    await expect(rows.nth(3)).not.toHaveClass(HIGHLIGHTED);

    if (testInfo.project.name !== 'mobile') return;
    // The minimised sheet shows the soonest highlighted bus, not the soonest bus.
    await sheet.getByRole('button', { name: 'Minimise' }).click();
    await expect(sheet.getByRole('button', { name: 'Expand' })).toBeVisible();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('to Coimbra B');
    await expect(rows.locator('.bus-list__arrival')).toHaveText('10:58');
    await expect(rows).toHaveClass(HIGHLIGHTED);
  });
});

test.describe('Hugo profile on, at Loja do Cidadão', () => {
  test.use({ geolocation: AT_LOJA_DO_CIDADAO, permissions: ['geolocation'] });

  test('shows the stop with the soonest bus to Fernando Namora', async ({ page }) => {
    await presetProfile(page);
    await page.goto('/');
    // Loja do Cidadão is the nearest stop, but the next bus to Fernando Namora leaves Aeminium.
    const sheet = page.getByRole('region', { name: 'Profile stop' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('// PROFILE STOP')).toBeVisible();
    await expect(sheet.getByRole('heading', { level: 1, name: 'Aeminium' })).toBeVisible();
    await expect(sheet.getByText(/\d+ m away/)).toBeVisible();
    await expect(page.getByRole('img', { name: 'Profile stop: Aeminium' })).toBeVisible();
    await expect(page.getByRole('img', { name: /^Nearest stop: / })).toHaveCount(0);
    const rows = sheet.getByRole('listitem');
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toContainText('to Vale das Flores');
    await expect(rows.nth(0)).toHaveClass(HIGHLIGHTED);
    await expect(rows.nth(1)).not.toHaveClass(HIGHLIGHTED);
    await expect(rows.nth(2)).toHaveClass(HIGHLIGHTED);

    await openSettings(page);
    await profileSwitch(page).uncheck();
    await closeSettings(page);
    const nearest = page.getByRole('region', { name: 'Nearest stop' });
    await expect(nearest).toBeVisible();
    await expect(nearest.getByText('// NEAREST STOP')).toBeVisible();
    await expect(nearest.getByRole('heading', { level: 1, name: 'Loja do Cidadão' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Nearest stop: Loja do Cidadão' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Profile stop' })).toHaveCount(0);
    await expect(page.locator('.bus-list__row--highlighted')).toHaveCount(0);
  });
});
