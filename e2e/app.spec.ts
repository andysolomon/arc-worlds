import { expect, test, type Page } from '@playwright/test'

/**
 * True once the renderer has actually put geometry on the GPU.
 *
 * The canvas cannot simply be read back: WebGL discards its drawing buffer
 * after compositing, so drawImage() of a live WebGL canvas returns blank. The
 * engine therefore publishes frame and triangle counts onto the canvas
 * dataset, which is a truthful signal rather than a proxy for one.
 */
async function hasDrawnGeometry(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const cv = document.querySelector('canvas')
    if (!cv) return false
    const frames = Number(cv.dataset.frames ?? 0)
    const tris = Number(cv.dataset.triangles ?? 0)
    return frames > 10 && tris > 100
  })
}

/**
 * Wait for geometry to reach the GPU, rather than for a length of time.
 *
 * Every one of these used to be a fixed sleep long enough for a cold machine,
 * which made the suite both slow and — under parallel contention, where a
 * worker can lose more than its budget — flaky. Polling the signal the engine
 * already publishes is faster when the machine is quick and patient when it
 * is not.
 */
async function awaitGeometry(page: Page): Promise<void> {
  await expect.poll(() => hasDrawnGeometry(page), { timeout: 30_000 }).toBe(true)
}

/** Open one tool inside the consolidated Worlds workspace. */
async function openWorldTool(page: Page, tool: 'Build' | 'Analyze' | 'Browse'): Promise<void> {
  await page.getByRole('tab', { name: 'Worlds' }).click()
  await page.getByRole('button', { name: tool, exact: true }).click()
}

/**
 * Open the Systems tab on one of its two panels.
 *
 * The pill itself now takes the viewport to the system, so Systems arrives on
 * the orbit view and the body list is one segment further in. Both clicks are
 * idempotent, so asking for the panel a test needs is always safe.
 */
async function openSystems(
  page: Page,
  panel: 'Body list' | 'Orbit view' = 'Body list',
): Promise<void> {
  await page.getByRole('tab', { name: 'Systems' }).click()
  await page.getByRole('button', { name: panel }).click()
}

/**
 * Viewer preferences live in the settings modal, reachable from any tab.
 *
 * They used to sit partway down the Systems panel, which is why so many of
 * these tests opened Systems just to reach a switch that has nothing to do
 * with any system.
 */
async function withSettings(page: Page, act: () => Promise<void>): Promise<void> {
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await act()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toHaveCount(0)
}

/** Flip one display switch and come back out of the modal. */
async function toggleDisplay(page: Page, name: string): Promise<void> {
  await withSettings(page, async () => {
    await page.getByRole('button', { name, exact: true }).click()
  })
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(String(e)))
  // Surface unexpected errors on failure without asserting on every test.
  ;(page as unknown as { __errors: string[] }).__errors = errors
})

test('renders a planet on first load', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Peachmoss' })).toBeVisible()
  await expect(page.locator('canvas')).toBeVisible()
  await awaitGeometry(page)
})

test('Worlds is the single workspace for building, analysis, and saved worlds', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('tab')).toHaveCount(2)
  await expect(page.getByRole('tab', { name: 'Worlds' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'Systems' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Sculpt' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Scan' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Build', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Analyze', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Browse', exact: true })).toBeVisible()
})

test('the Worlds builder exposes fine terrain, layer, and bump controls', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Terrain detail', { exact: true })).toBeVisible()
  await expect(page.getByText('Layers', { exact: true })).toBeVisible()
  await expect(page.getByText('Bump Mapping', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Amplitude')).toBeVisible()
  await expect(page.getByLabel('Octaves')).toBeVisible()
  await expect(page.getByLabel('Transition point')).toHaveCount(4)
  await expect(page.getByLabel('Red')).toHaveCount(5)

  await page.getByRole('button', { name: 'Ridged', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Ridged', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Bump strength').fill('1')
  await expect(page.getByLabel('Bump strength')).toHaveValue('1')
})

test('layer edits invalidate the visible surface artifact', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Terrain detail', { exact: true })).toBeVisible()
  await expect.poll(() => page.locator('canvas').getAttribute('data-surface-artifact'), { timeout: 30_000 }).not.toBeNull()

  const before = await page.locator('canvas').getAttribute('data-surface-artifact')
  await page.getByLabel('Red').first().fill('1')
  await expect.poll(
    () => page.locator('canvas').getAttribute('data-surface-artifact'),
    { timeout: 30_000 },
  ).not.toBe(before)
})

test('pause lets the renderer go idle', async ({ page }) => {
  await page.goto('/')
  // The setup wants 10 rendered frames before pausing. Under full-suite
  // contention a cold renderer once managed only 9 inside the default 5 s,
  // so the poll gets room to spare — the assertion under test is below.
  await expect.poll(() =>
    page.evaluate(() => Number(document.querySelector('canvas')?.dataset.frames ?? 0)),
  { timeout: 20_000 }).toBeGreaterThan(10)

  await page.getByRole('button', { name: 'Pause' }).click()
  await page.waitForTimeout(500)
  const settled = await page.evaluate(() =>
    Number(document.querySelector('canvas')?.dataset.frames ?? 0),
  )
  await page.waitForTimeout(700)
  const after = await page.evaluate(() =>
    Number(document.querySelector('canvas')?.dataset.frames ?? 0),
  )
  expect(after).toBe(settled)
})

test('building a world updates its identity', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ember' }).click()
  await expect(page.getByText(/ember world/)).toBeVisible()

  await page.getByLabel('World name').fill('Cinder')
  await expect(page.getByRole('heading', { name: 'Cinder' })).toBeVisible()
})

test('a Little Worlds original is read-only until it is cloned into Worlds', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'Duplicate & edit' }).click()
  await page.getByRole('button', { name: 'Body list' }).click()
  await page.getByRole('button', { name: /^Earth/ }).click()

  await expect(page.getByRole('tab', { name: 'Worlds' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Earth is a Little Worlds original.')).toBeVisible()
  await expect(page.getByLabel('World name')).toBeDisabled()
  await expect(page.getByLabel('Seed', { exact: true })).toBeDisabled()

  const canonicalSeed = await page.getByLabel('Seed', { exact: true }).inputValue()
  await page.getByRole('button', { name: 'Clone Earth to build' }).click()
  await expect(page.getByRole('heading', { name: 'Earth Clone' })).toBeVisible()
  await expect(page.getByLabel('World name')).toBeEnabled()
  await expect(page.getByLabel('Seed', { exact: true })).toBeEnabled()
  await expect(page.getByLabel('Seed', { exact: true })).not.toHaveValue(canonicalSeed)
  await expect(page.getByText('Earth is a Little Worlds original.')).toHaveCount(0)
})

test('the sidebar runs the whole height of the window', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Surprise me' })).toHaveCount(0)
  await expect(page.locator('.panel')).toHaveCSS('margin-top', '0px')

  // The header is inside the stage, beside the panel rather than above it, so
  // the panel starts at the top of the window and ends at the bottom of it.
  const box = await page.locator('.panel').boundingBox()
  const viewport = page.viewportSize()
  expect(box).not.toBeNull()
  expect(box!.y).toBe(0)
  expect(Math.round(box!.height)).toBe(viewport!.height)
})

test('each tab pill is the way home to its own workspace', async ({ page }) => {
  await page.goto('/')
  // The Worlds pill does what a "‹ Worlds home" link inside the panel used to.
  await expect(page.getByRole('button', { name: 'Worlds home' })).toHaveCount(0)

  // Systems takes the viewport to the system, not just the panel to its
  // controls: arriving on the body list would leave a single world on screen.
  await page.getByRole('tab', { name: 'Systems' }).click()
  await expect(page.getByRole('button', { name: 'Orbit view' })).toHaveAttribute(
    'aria-pressed', 'true',
  )
  await expect(page.getByRole('heading', { name: 'The Solar System' })).toBeVisible()
  await awaitGeometry(page)

  // And Worlds brings back one world and the collection that holds it.
  await page.getByRole('tab', { name: 'Worlds' }).click()
  await expect(page.getByRole('button', { name: 'Browse', exact: true })).toHaveAttribute(
    'aria-pressed', 'true',
  )
  await expect(page.getByRole('heading', { name: 'Peachmoss' })).toBeVisible()
})

/**
 * Worlds home is the whole collection, not just the private shelf.
 *
 * Before this, the measured planets, the moons, the reconstructions, the
 * exoplanets and the homages were reachable only by touring the Systems tab
 * one system at a time — and a gallery that failed to load hid the lot behind
 * an error. Every category is asserted by name so a world quietly dropping out
 * of one shows up here rather than in a screenshot months later.
 */
test('Worlds home lists every world in the app, by category', async ({ page }) => {
  // The catalog ships with the app, so it must stand up without the gallery.
  await page.route('**/api/worlds*', (r) => r.abort())
  await page.goto('/')
  await openWorldTool(page, 'Browse')

  for (const category of [
    'The Solar System', 'Moons', 'Ancient worlds', 'Observed exoplanets',
    'Imagined worlds', 'From fiction', 'Start a new world',
  ]) {
    await expect(page.getByRole('button', { name: category, exact: true })).toBeVisible()
  }

  // One world from each family, including the three that had no way in at all.
  for (const world of [
    'Earth', 'Europa', 'Archean Earth', 'TRAPPIST-1 e', 'Cinderpip', 'Erid', 'Pandora',
  ]) {
    await expect(page.getByRole('button', { name: `Open ${world}` })).toBeVisible()
  }

  // The search is the way through four dozen cards, and it reads the subtitle
  // and the system as well as the name.
  await page.getByLabel('Search worlds').fill('titan')
  await expect(page.getByRole('button', { name: 'Open Titan' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Earth' })).toHaveCount(0)

  await page.getByLabel('Search worlds').fill('')
  await page.getByRole('button', { name: 'From fiction', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Open Erid' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Earth' })).toHaveCount(0)
})

/**
 * Opening from the catalog has to land where visiting from a system lands:
 * same world, same lock. A reference world you could overwrite from one door
 * and not the other would be a bug in whichever door was wrong.
 */
test('opening a catalog world lands in the builder with the right lock', async ({ page }) => {
  await page.goto('/')
  await openWorldTool(page, 'Browse')

  await page.getByRole('button', { name: 'Open Europa' }).click()
  await expect(page.getByRole('heading', { name: 'Europa' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Build', exact: true })).toHaveAttribute(
    'aria-pressed', 'true',
  )
  await expect(page.getByText('Europa is a Little Worlds original.')).toBeVisible()
  await expect(page.getByLabel('World name')).toBeDisabled()
  await awaitGeometry(page)

  // An invented world is nobody's reference, so it opens ready to edit.
  await openWorldTool(page, 'Browse')
  await page.getByRole('button', { name: 'Open Cinderpip' }).click()
  await expect(page.getByLabel('World name')).toBeEnabled()
  await expect(page.getByText('is a Little Worlds original.')).toHaveCount(0)

  // A world type is not a world yet: starting one rolls a fresh seed.
  await openWorldTool(page, 'Browse')
  await page.getByRole('button', { name: 'Start Frost' }).click()
  await expect(page.getByLabel('World name')).toHaveValue('New Frost')
  await expect(page.getByLabel('World name')).toBeEnabled()
})

/**
 * A moon is the one world Worlds home could not make.
 *
 * Every other card either opens a world or starts one, but a satellite has to
 * orbit a planet — so before this the only way to get one was the ☾ button on
 * the Systems tab, which rolls a random world and leaves it there. The maker
 * under Moons asks the one extra question a moon needs and then ends where
 * starting any other new world ends: in the builder, editable.
 */
test('Worlds home makes a moon, in orbit and in the builder', async ({ page }) => {
  await page.route('**/api/worlds*', (r) => r.abort())
  await page.goto('/')
  await openWorldTool(page, 'Browse')
  await page.getByRole('button', { name: 'Moons', exact: true }).click()

  // The Solar System is read-only, so the maker says what adding to it means
  // rather than silently editing a reference.
  await expect(page.getByText('the moon lands in an editable copy of it')).toBeVisible()

  await page.getByLabel('Planet the new moon orbits').selectOption('Jupiter')
  await page.getByLabel('Kind of moon to make').selectOption('ice')
  await page.getByRole('button', { name: 'Make a moon orbiting Jupiter' }).click()

  // It lands in the builder as a world of your own, not as a reference.
  await expect(page.getByRole('button', { name: 'Build', exact: true })).toHaveAttribute(
    'aria-pressed', 'true',
  )
  const nameField = page.getByLabel('World name')
  await expect(nameField).toBeEnabled()
  const moon = await nameField.inputValue()
  expect(moon.length).toBeGreaterThan(0)
  await awaitGeometry(page)

  // And it is a moon rather than a tenth planet: the system now holds it, in
  // orbit around the planet that was asked for.
  await openSystems(page)
  await expect(page.getByLabel(`What ${moon} orbits`)).toHaveValue('Jupiter')
  // Jupiter kept the three it already had, so this is a fourth satellite
  // rather than one of them renamed.
  for (const kept of ['Io', 'Europa', 'Ganymede']) {
    await expect(page.getByLabel(`What ${kept} orbits`)).toHaveValue('Jupiter')
  }
})

test('settings are reachable from either tab and remembered', async ({ page }) => {
  await page.goto('/')
  // Not in the Systems panel any more — they belong to the browser, and the
  // Worlds tab is where the app opens.
  await expect(page.getByRole('button', { name: 'Orbit paths' })).toHaveCount(0)

  await withSettings(page, async () => {
    await expect(page.getByRole('button', { name: 'Orbit paths' })).toBeVisible()
    await expect(page.getByLabel('Exposure')).toBeVisible()
  })
  await expect(page.getByRole('button', { name: 'Orbit paths' })).toHaveCount(0)

  // Escape is a dialog's other Done.
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toHaveCount(0)

  await openSystems(page, 'Orbit view')
  await toggleDisplay(page, 'Labels')
  await withSettings(page, async () => {
    await expect(page.getByRole('button', { name: 'Labels' })).toHaveAttribute(
      'aria-pressed', 'true',
    )
  })
})

test('the spectrometer reports a real planet with its measured profile', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: /Saturn/ }).click()
  await expect(page.getByRole('heading', { name: 'Saturn' })).toBeVisible()

  await openWorldTool(page, 'Analyze')
  await page.getByRole('button', { name: /Run spectrometer on Saturn/ }).click()

  // The sweep animation is deliberately ~2.1s before the reading lands.
  await expect(page.getByText('no surface')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Hydrogen', { exact: false }).first()).toBeVisible()

  await page.getByRole('button', { name: 'Light' }).click()
  await expect(page.locator('.spectrum')).toBeVisible()
})

test('the orbit view renders the solar system', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'Orbit view' }).click()
  await expect(page.getByRole('heading', { name: 'The Solar System' })).toBeVisible()
  await awaitGeometry(page)

  await page.getByRole('button', { name: 'To scale' }).click()
  await awaitGeometry(page)
})

test('every planet texture loads', async ({ page }) => {
  const failed: string[] = []
  page.on('response', (r) => {
    if (r.url().includes('/images2k/') && r.status() >= 400) failed.push(r.url())
  })

  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'Orbit view' }).click()
  // Poll until every map has been requested rather than guessing how long
  // eight fetches take on a loaded machine.
  const mapsRequested = () =>
    page.evaluate(() =>
      performance.getEntriesByType('resource').filter((r) => r.name.includes('/images2k/')).length,
    )
  await expect.poll(mapsRequested, { timeout: 30_000 }).toBeGreaterThanOrEqual(8)

  const loaded = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((r) => r.name.includes('/images2k/'))
      .map((r) => r.name.split('/').pop()),
  )

  expect(failed).toEqual([])
  // All eight planet maps are requested by the orbit view.
  for (const f of ['mercury.jpg', 'venus.jpg', 'earth.jpg', 'mars.jpg', 'jupiter.jpg', 'saturn.jpg', 'uranus.jpg', 'neptune.jpg']) {
    expect(loaded).toContain(f)
  }
})

test('a system built from your own worlds renders in orbit', async ({ page }) => {
  // Three sculpt round trips make this the longest test in the suite; under
  // 6-worker contention it finishes within a second of the default cap.
  test.slow()
  const workerUrls: string[] = []
  page.on('worker', (worker) => workerUrls.push(worker.url()))
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'New, empty' }).click()

  // Nothing orbits it yet, so there is nothing to save.
  await expect(page.getByRole('button', { name: /Save & share/ })).toBeDisabled()

  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: /^\+ Add/ }).click()
    await page.getByRole('tab', { name: 'Worlds' }).click()
    await page.getByRole('button', { name: 'Build', exact: true }).click()
    await page.getByRole('button', { name: 'Random seed' }).click()
    await openSystems(page)
  }

  await expect(page.getByLabel('Name of world 3')).toBeVisible()
  await expect(page.getByRole('button', { name: /Save & share/ })).toBeEnabled()

  await page.getByRole('button', { name: 'Orbit view' }).click()
  await awaitGeometry(page)
  expect(workerUrls.some((url) => /bake\.worker-.*\.js$/.test(url))).toBe(true)

  // Each world orbits further out than the last, so a year gets longer too.
  await page.getByRole('button', { name: 'Body list' }).click()
  const cards = page
    .locator('.card', { has: page.locator('.go', { hasText: 'Visit' }) })
    .locator('.sub')
  const au = await cards.evaluateAll((els) =>
    els.map((e) => Number(/([\d.]+) AU/.exec(e.textContent ?? '')?.[1] ?? NaN)),
  )
  expect(au.length).toBeGreaterThanOrEqual(3)
  for (let i = 1; i < au.length; i++) expect(au[i]).toBeGreaterThan(au[i - 1])
})

test('a system can be filled without ever leaving the Systems tab', async ({ page }) => {
  test.slow() // same pressure as its neighbour: ~27 s under 6-worker contention
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'New, empty' }).click()
  await expect(page.getByRole('button', { name: /Save & share/ })).toBeDisabled()

  // One click per world, and not one trip through the sculptor.
  for (const type of ['Meadow', 'Frost', 'Storm giant']) {
    await page.getByRole('button', { name: type, exact: true }).click()
  }
  await page.getByTitle('Roll a new world of any type into orbit').click()

  await expect(page.getByLabel('Name of world 4')).toBeVisible()
  await expect(page.getByRole('button', { name: /Save & share/ })).toBeEnabled()

  // A duplicate joins the same line of worlds, on its own orbit further out.
  // Rolled names sometimes already carry a regnal suffix, and the line
  // continues from there — a copy of Wimpond III is Wimpond IV — so the
  // expectation follows the family rather than hardcoding "II".
  const first = await page.getByLabel('Name of world 1').inputValue()
  const base = first.replace(/ (?:II|III|IV)$/, '')
  await page.locator('.scan-card').first().getByRole('button', { name: /^Duplicate/ }).click()
  await expect(page.getByLabel('Name of world 5')).toHaveValue(
    new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (?:II|III|IV|V)$`),
  )

  await page.getByRole('button', { name: 'Orbit view' }).click()
  await awaitGeometry(page)
})

test('adding a world never edits a read-only system in place', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)

  // The Solar System offers no way to add to it at all …
  await expect(page.getByRole('button', { name: 'Meadow', exact: true })).toHaveCount(0)

  // … and duplicating it is what makes those controls appear.
  await page.getByRole('button', { name: 'Duplicate & edit' }).click()
  await expect(page.getByText(/The Solar System \(copy\)/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Meadow', exact: true }).click()
  await expect(page.getByLabel('Name of world 10')).toBeVisible()

  // The original is still there, still measured, still nine bodies.
  await page.getByRole('button', { name: 'Open The Solar System', exact: true }).click()
  // Choosing a system now opens the orbit view; its provenance and body list
  // both live one click away.
  await page.getByRole('button', { name: 'Body list' }).click()
  await expect(page.locator('.note').filter({ hasText: /every number measured/ })).toBeVisible()
  // Nine planets, plus the seven moons that are worlds in their own right.
  await expect(page.getByRole('button', { name: /Visit/ })).toHaveCount(16)
})

test('moving Earth to the sixth-planet orbit freezes its water and biosphere', async ({ page }) => {
  test.slow() // system edit, a fresh v2 terrain artifact, and the scan sweep
  await page.goto('/')
  await openSystems(page)
  await expect(page.getByRole('button', { name: /^Earth/ })).toContainText(/surface water/)

  await page.getByRole('button', { name: 'Duplicate & edit' }).click()
  const earthEditor = page.locator('.scan-card').filter({
    has: page.getByLabel('Name of world 3'),
  })
  await expect(earthEditor.getByLabel('Name of world 3')).toHaveValue('Earth')
  await expect(earthEditor.getByText(/Green band: modeled liquid-water zone/)).toBeVisible()
  await expect(earthEditor.getByLabel('Distance')).toHaveAttribute('style', /linear-gradient/)

  // The logarithmic distance slider's 0.69 position is 5.33 AU, effectively
  // Jupiter's 5.20 AU sixth-planet orbit for this first-order climate model.
  await earthEditor.getByLabel('Distance').fill('0.69')
  await expect(earthEditor).toContainText('globally frozen')
  await expect(earthEditor).toContainText(/outside/i)

  await page.getByRole('button', { name: 'Body list' }).click()
  await page.getByRole('button', { name: /^Earth/ }).click()
  await expect(page.getByRole('heading', { name: 'Earth' })).toBeVisible()
  await awaitGeometry(page)

  await openWorldTool(page, 'Analyze')
  await page.getByRole('button', { name: /Run spectrometer on Earth/ }).click()
  await expect(page.getByText(/globally frozen/)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Surface & water' }).click()
  await expect(page.getByText(/Water — frozen, everywhere/)).toBeVisible()
  await expect(page.getByText('No biosignature', { exact: true })).toBeVisible()
})

test('an imagined system is never presented as a measured one', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)

  await expect(page.locator('.note').filter({ hasText: /every number measured/ })).toBeVisible()

  await page.getByRole('button', { name: 'Andromeda' }).click()
  // Choosing a system now opens the orbit view; its provenance is stated on
  // the body list, which is a click away.
  await page.getByRole('button', { name: 'Body list' }).click()
  await expect(page.locator('.note').filter({ hasText: /not a measured system/ })).toBeVisible()
  await page.getByRole('button', { name: 'Orbit view' }).click()
  await awaitGeometry(page)
})

test('the Systems tab shows every system in categories, and filters them', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)

  // Every system at once, sorted into what it is. The flat row of chips this
  // replaced said nothing about which of these were measured and which were
  // invented, and left the systems saved in this browser at the far bottom.
  await expect(page.getByText('Categories \u00b7 9 of 9 systems')).toBeVisible()
  await expect(page.getByRole('button', { name: 'The Solar System \u2014 open now' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Open / })).toHaveCount(8)

  // One category at a time.
  await page.getByRole('button', { name: 'Observed exoplanets', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Open / })).toHaveCount(4)
  await expect(page.getByRole('button', { name: 'The Solar System \u2014 open now' })).toHaveCount(0)

  await page.getByRole('button', { name: 'All', exact: true }).click()
  await page.getByLabel('Search systems').fill('trappist')
  await expect(page.getByText('Categories \u00b7 1 of 9 systems')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open TRAPPIST-1' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Andromeda' })).toHaveCount(0)

  // The star at the centre is searchable too: Halcyon is Andromeda's, and is
  // named nowhere in the system's own name.
  await page.getByLabel('Search systems').fill('halcyon')
  await expect(page.getByRole('button', { name: 'Open Andromeda' })).toBeVisible()

  await page.getByLabel('Search systems').fill('nothing by this name')
  await expect(page.getByText(/No system here matches/)).toBeVisible()
})

test('a heavier star is drawn as a bigger one', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'New, empty' }).click()

  // Picking a star is really picking a mass, so the swatches cannot all match.
  const widths = await page.locator('.chip', { hasText: /dwarf|star/ }).evaluateAll((els) =>
    els.map((e) => e.querySelector('.dot')!.getBoundingClientRect().width),
  )
  expect(widths.length).toBe(6)
  for (let i = 1; i < widths.length; i++) expect(widths[i]).toBeGreaterThan(widths[i - 1])

  // And the renderer agrees with the swatch rather than drawing one fixed sun.
  await page.getByRole('button', { name: 'Orbit view' }).click()
  const sunScale = () =>
    page.evaluate(() => Number(document.querySelector('canvas')!.dataset.sunScale ?? 0))
  const sunFor = async (kind: string) => {
    // Not the first change: choosing a star re-times every orbit, which blanks
    // the size mode, which resizes the star a second time. Waiting for the
    // published radius to settle takes both steps into account.
    const before = await sunScale()
    await page.getByRole('button', { name: kind, exact: true }).click()
    return settledValue(sunScale, { accept: (v) => v > 0 && v !== before })
  }
  const dwarf = await sunFor('red dwarf')
  const blue = await sunFor('blue-white star')
  expect(dwarf).toBeGreaterThan(0)
  expect(blue).toBeGreaterThan(dwarf * 1.5)

  // Each star kind recompiles nothing, but it does drive fresh values through
  // the star shader; a broken one shows up here rather than as a black sun.
  const errors = (page as unknown as { __errors: string[] }).__errors
  expect(errors.filter((e) => /shader|glsl|webgl|program/i.test(e))).toEqual([])
})

test('the gallery degrades gracefully when the API is unavailable', async ({ page }) => {
  await page.route('**/api/worlds*', (r) => r.abort())
  await page.goto('/')
  await openWorldTool(page, 'Browse')
  // It must say something useful rather than hanging on a spinner.
  await expect(page.getByText(/Could not reach the gallery|Nothing saved yet/)).toBeVisible({
    timeout: 10_000,
  })
})

/**
 * The gallery is scoped server-side by this header, so if the browser ever stops
 * sending one — or two browsers send the same one — every visitor is back to
 * sharing a single gallery. This asserts the client half of that; the server
 * filters on the same key.
 */
test('each browser asks for its own gallery', async ({ browser }) => {
  async function keyFor() {
    const context = await browser.newContext()
    const page = await context.newPage()

    let key: string | null = null
    await page.route('**/api/worlds*', async (route) => {
      key ??= route.request().headers()['x-owner-key'] ?? null
      await route.fulfill({ status: 200, json: { worlds: [] } })
    })

    await page.goto('/')
    await openWorldTool(page, 'Browse')
    await expect(page.getByText(/Nothing saved yet/)).toBeVisible({ timeout: 10_000 })

    await context.close()
    return key
  }

  const [first, second] = [await keyFor(), await keyFor()]

  expect(first).toMatch(/^[A-Za-z0-9_-]{16,64}$/)
  expect(second).toMatch(/^[A-Za-z0-9_-]{16,64}$/)
  expect(first).not.toBe(second)
})

/** The engine publishes draw counts on the canvas; orbit paths render as lines. */
function datum(page: Page, key: 'lines' | 'triangles' | 'points'): Promise<number> {
  return page.evaluate((k) => Number(document.querySelector('canvas')?.dataset[k] ?? -1), key)
}

/**
 * Sweep the pointer across the canvas until it crosses a planet, or give up.
 * Planet positions depend on when the orbits were frozen, so this searches
 * rather than aiming — the ecliptic band covers the middle of the view. The
 * coarse pass misses every disc perhaps once in a dozen runs, so a staggered
 * finer pass covers the gaps between its sample points before giving up.
 */
async function sweepForHover(page: Page): Promise<number> {
  const box = (await page.locator('canvas').boundingBox())!
  const passes: Array<{ y0: number; dy: number; x0: number; dx: number }> = [
    { y0: 0.3, dy: 0.08, x0: 0.08, dx: 0.06 },
    { y0: 0.26, dy: 0.04, x0: 0.05, dx: 0.03 },
  ]
  for (const s of passes) {
    for (let ty = s.y0; ty <= 0.74; ty += s.dy) {
      for (let tx = s.x0; tx <= 0.95; tx += s.dx) {
        await page.mouse.move(box.x + box.width * tx, box.y + box.height * ty)
        await page.waitForTimeout(25)
        const n = await datum(page, 'lines')
        if (n > 0) return n
      }
    }
  }
  return 0
}

test('hidden orbit paths come back one at a time on hover', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'Orbit view' }).click()
  await expect.poll(() => datum(page, 'lines')).toBeGreaterThan(0)

  await toggleDisplay(page, 'Orbit paths')
  await expect.poll(() => datum(page, 'lines')).toBe(0)

  // Freeze the planets, then find one with the pointer; only its own path
  // fades back in while every other one stays hidden.
  await page.getByRole('button', { name: 'Pause' }).click()
  expect(await sweepForHover(page)).toBeGreaterThan(0)
})

/**
 * The freshly opened orbit view keeps adding geometry for a moment — baked
 * maps land, late meshes appear — and how long that takes depends on machine
 * load. Wait for the triangle count to hold still rather than trusting a
 * fixed sleep, or a busy CI runner captures a stale baseline.
 */
/**
 * Read a published value once it has stopped moving.
 *
 * Polling for the first change is not enough for anything the engine reaches
 * in more than one step: clicking a star kind, for instance, republishes the
 * star's drawn radius when the orbits re-time and again when the size mode is
 * reapplied, so the first change is an intermediate value. Waiting for three
 * equal samples takes whatever the machine needs and no longer.
 */
async function settledValue(
  read: () => Promise<number>,
  { accept = (v: number) => v > 0, step = 300, timeout = 25_000 } = {},
): Promise<number> {
  let last = Number.NaN
  let streak = 0
  await expect
    .poll(async () => {
      const now = await read()
      streak = accept(now) && now === last ? streak + 1 : 0
      last = now
      return streak
    }, { intervals: Array(Math.ceil(timeout / step)).fill(step) as number[], timeout })
    .toBeGreaterThanOrEqual(2)
  return last
}

function settledTriangles(page: Page): Promise<number> {
  return settledValue(() => datum(page, 'triangles'), { step: 700 })
}

test('labels are opt-in and add geometry only while they are on', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'Orbit view' }).click()
  const before = await settledTriangles(page)

  // Labels draw as sprites, so the triangle count is a truthful signal.
  await toggleDisplay(page, 'Labels')
  await expect.poll(() => datum(page, 'triangles')).toBeGreaterThan(before)

  await toggleDisplay(page, 'Labels')
  await expect.poll(() => datum(page, 'triangles')).toBe(before)
})

test('turning moons off skips their geometry and their paths', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: /Saturn/ }).click()
  await expect(page.getByRole('heading', { name: 'Saturn' })).toBeVisible()
  const withMoons = await settledTriangles(page)
  expect(withMoons).toBeGreaterThan(0)
  // Six moons, six coloured paths.
  expect(await datum(page, 'lines')).toBeGreaterThan(0)

  await openSystems(page)
  await toggleDisplay(page, 'Moons')
  await expect.poll(() => datum(page, 'triangles')).toBeLessThan(withMoons)
  await expect.poll(() => datum(page, 'lines')).toBe(0)
})

test('Pluto is there, odd orbit and all, and scans as itself', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)

  // Far and slow: the body list states the measured distance and period.
  await expect(page.getByText('39.5 AU · 248 year orbit')).toBeVisible()

  await page.getByRole('button', { name: /Pluto/ }).click()
  await expect(page.getByRole('heading', { name: 'Pluto' })).toBeVisible()

  // No photographic map exists for it, so the procedural renderer carries it —
  // and its measured identity survives that, all the way into the spectrometer.
  await openWorldTool(page, 'Analyze')
  await page.getByRole('button', { name: /Run spectrometer on Pluto/ }).click()
  await expect(page.getByText('Thin nitrogen, seasonally alive')).toBeVisible({ timeout: 15_000 })

  // The heart lives in the surface reading, and the panel opens on Atmosphere.
  await page.getByRole('button', { name: 'Surface & water' }).click()
  await expect(page.getByText('Sputnik Planitia', { exact: false }).first()).toBeVisible()
})

test('the Worlds tab aims Add at any saved system, and warns before a duplicate', async ({ page }) => {
  // Fixtures via route interception, so the flow is deterministic and needs
  // no database: one saved world, and one saved system already holding it.
  const params = {
    seed: 12321, preset: 'temperate', mountains: 0.5, water: 0.55, roughness: 0.5,
    clouds: 0.5, glow: 0.5, ice: 0.25, lightAz: 0.107, lightEl: 0.639, spinDir: 1,
    spinSpeed: 0.5, rings: false, ringN: 2, ringInner: 0.24, ringTilt: 0.5,
    ringWidth: 0.5, ringGap: 0.35, ringOpacity: 0.7, ringColor: null, moons: 0,
    atmoColor: null, texture: null, cloudTexture: null,
  }
  const world = {
    slug: 'wtest', name: 'Testball', params, dot: '#7fae62',
    sub: 'meadow world · seed 12321', createdAt: '2026-07-28T00:00:00Z',
  }
  const fixture = {
    slug: 'stest', name: 'Fixture System', dot: '#ffb478', sub: '1 world',
    createdAt: '2026-07-28T00:00:00Z',
    def: {
      id: 'fixture', name: 'Fixture System', sub: 'a system of your own', origin: 'custom',
      star: { name: 'Halcyon', color: 0xffb478, mass: 1 },
      bodies: [{
        name: 'Testball', a: 1, period: 1, e: 0, inc: 0, node: 0, peri: 0,
        radius: 1, tilt: 0, flattening: 0.003, day: 24, params, texture: null, ring: null,
      }],
    },
  }
  await page.route('**/api/worlds*', (r) => r.fulfill({ json: { worlds: [world] } }))
  await page.route('**/api/systems*', (r) => r.fulfill({ json: { systems: [fixture] } }))

  await page.goto('/')
  await openWorldTool(page, 'Browse')

  // The default destination is whatever the Systems tab is showing — the
  // read-only Solar System, so Add promises an editable copy and delivers one.
  await expect(page.getByText(/read-only, so you will get an editable copy/)).toBeVisible()
  const addToCurrent = page.getByRole('button', { name: 'Add Testball to The Solar System' })
  await addToCurrent.click()
  await expect(addToCurrent).toHaveText('Added')
  await openSystems(page)
  await expect(page.getByText(/The Solar System \(copy\)/).first()).toBeVisible()

  // Aim at the saved system instead. Testball already orbits there, so Add
  // warns; Cancel stands down.
  await openWorldTool(page, 'Browse')
  await page.getByLabel('System to add worlds to').selectOption('stest')
  await page.getByRole('button', { name: 'Add Testball to Fixture System' }).click()
  await expect(page.getByText(/already orbiting in Fixture System/)).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText(/already orbiting/)).toHaveCount(0)

  // Asked again and confirmed, the duplicate goes through — allowed, not silent.
  await page.getByRole('button', { name: 'Add Testball to Fixture System' }).click()
  await page.getByRole('button', { name: 'Add anyway' }).click()
  await openSystems(page)
  await expect(page.getByRole('button', { name: 'Fixture System — open now' }))
    .toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('button', { name: /Visit/ })).toHaveCount(2)
})

test('TRAPPIST-1 wears measured orbits on imagined worlds', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'TRAPPIST-1' }).click()
  // Choosing a system now opens the orbit view; the body list is a click away.
  await page.getByRole('button', { name: 'Body list' }).click()

  // The honest split is stated up front, and all seven planets are here.
  await expect(page.getByText(/nobody has seen these surfaces/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Visit/ })).toHaveCount(7)
  // TRAPPIST-1 b's 1.5-day year is quoted, not rounded into fiction.
  await expect(page.getByText('1.5 day year', { exact: false })).toBeVisible()

  await page.getByRole('button', { name: 'Orbit view' }).click()
  await awaitGeometry(page)

  await page.getByRole('button', { name: 'Body list' }).click()
  await page.getByRole('button', { name: /TRAPPIST-1 e/ }).click()
  await expect(page.getByRole('heading', { name: 'TRAPPIST-1 e' })).toBeVisible()
})

test('an ancient world loads whole and scans as a reconstruction', async ({ page }) => {
  await page.goto('/')
  // Ancient worlds live in the Worlds list, alongside every other world.
  await openWorldTool(page, 'Browse')
  await page.getByRole('button', { name: 'Open Archean Earth' }).click()
  await expect(page.getByRole('heading', { name: 'Archean Earth' })).toBeVisible()
  await expect(page.getByText(/archean world/)).toBeVisible()

  // The reconstruction says it is one, in its first breath.
  await openWorldTool(page, 'Analyze')
  await page.getByRole('button', { name: /Run spectrometer on Archean Earth/ }).click()
  await expect(page.getByText('Reconstructed: anoxic, and orange')).toBeVisible({ timeout: 15_000 })

  // The biosignature verdict renders in the surface section, not the default.
  await page.getByRole('button', { name: 'Surface & water' }).click()
  await expect(page.getByText('Alive, but not advertising')).toBeVisible()
})

test('Pandora orbits Polyphemus, and is still a whole world', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'Alpha Centauri A' }).click()
  // Choosing a system now opens the orbit view; the body list is a click away.
  await page.getByRole('button', { name: 'Body list' }).click()
  await expect(page.locator('.note').filter({ hasText: /Pandora and the giant it orbits/ }))
    .toBeVisible()
  await expect(page.getByRole('button', { name: /Visit/ })).toHaveCount(2)

  // It orbits its planet rather than the star, and the orbit view draws it
  // there — a satellite that is nonetheless visitable and scannable.
  await page.getByRole('button', { name: 'Orbit view' }).click()
  await awaitGeometry(page)

  await page.getByRole('button', { name: 'Body list' }).click()
  await page.getByRole('button', { name: /Pandora/ }).click()
  await expect(page.getByRole('heading', { name: 'Pandora' })).toBeVisible()

  await openWorldTool(page, 'Analyze')
  await page.getByRole('button', { name: /Run spectrometer on Pandora/ }).click()
  await expect(page.getByText('Fiction: rich air, wrong for us')).toBeVisible({ timeout: 15_000 })

  await page.getByRole('button', { name: 'Surface & water' }).click()
  await expect(page.getByText('Strong — and networked')).toBeVisible()
})

test('satellites keep moving in orbit view and in the Worlds parent view', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'Alpha Centauri A' }).click()
  await page.getByRole('button', { name: 'Orbit view' }).click()
  await awaitGeometry(page)

  const orbitPosition = () => page.evaluate(() => document.querySelector('canvas')?.dataset.satelliteOrbit ?? '')
  await expect.poll(orbitPosition).not.toBe('')
  const firstOrbitPosition = await orbitPosition()
  await page.waitForTimeout(450)
  expect(await orbitPosition()).not.toBe(firstOrbitPosition)

  await page.getByRole('button', { name: 'Body list' }).click()
  await page.getByRole('button', { name: /Polyphemus/ }).click()
  await expect(page.getByRole('heading', { name: 'Polyphemus' })).toBeVisible()
  await awaitGeometry(page)

  const moonPosition = () => page.evaluate(() => document.querySelector('canvas')?.dataset.moonOrbit ?? '')
  await expect.poll(moonPosition).not.toBe('')
  const firstMoonPosition = await moonPosition()
  await page.waitForTimeout(450)
  expect(await moonPosition()).not.toBe(firstMoonPosition)

  await page.getByRole('tab', { name: 'Worlds' }).click()
  await expect(page.getByRole('button', { name: 'Browse', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('the moons toggle drops every satellite from the orbit view', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'Orbit view' }).click()
  const withMoons = await settledTriangles(page)

  // Moons off is the performance lever, and satellites are moons: they are
  // not built at all, so the geometry actually leaves the scene.
  await toggleDisplay(page, 'Moons')
  await expect.poll(() => datum(page, 'triangles')).toBeLessThan(withMoons)

  await toggleDisplay(page, 'Moons')
  await expect.poll(() => datum(page, 'triangles')).toBe(withMoons)
})

test('single worlds always use the detailed presentation with no tier control', async ({ page }) => {
  await page.goto('/')
  const detailed = await settledTriangles(page)
  expect(detailed).toBeGreaterThan(20_000)
  await expect(page.getByText('Rendering', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^(Auto|Flat|Detailed)$/ })).toHaveCount(0)
})

test('a gas giant keeps its specialized animated atmosphere without a tier choice', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Amber giant' }).click()
  expect(await settledTriangles(page)).toBeGreaterThan(10_000)
  await expect(page.getByRole('button', { name: /^(Auto|Flat|Detailed)$/ })).toHaveCount(0)
})

test('the universe is yours to tune, and the sky survives a reload', async ({ page }) => {
  await page.goto('/')
  // The classic sky is exactly half the pool — the default draws the same
  // 1400 stars the app has always drawn.
  await expect.poll(() => datum(page, 'points')).toBe(1400)

  // Reached from the Worlds tab, where the app opens: these belong to the
  // browser, not to a system, so the modal is available without leaving.
  await withSettings(page, async () => {
    await page.getByLabel('Star density').focus()
    await page.keyboard.press('End')
    await expect.poll(() => datum(page, 'points')).toBe(2800)

    // The nebula is CSS behind the transparent canvas — free to the GPU.
    await page.getByRole('button', { name: 'Violet' }).click()
    await expect(page.locator('[data-nebula="on"]')).toBeVisible()
  })

  // A viewer preference, so it persists per browser.
  await page.reload()
  await expect.poll(() => datum(page, 'points')).toBe(2800)
  await expect(page.locator('[data-nebula="on"]')).toBeVisible()
})

test('a moon is a world you can visit and scan', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: /Jupiter/ }).click()
  await expect(page.getByRole('heading', { name: 'Jupiter' })).toBeVisible()

  // The Galilean moons orbit Jupiter on the canvas and are clickable there,
  // but they are also offered as buttons — a few pixels of moving sprite is
  // no way to be the only way in.
  await page.getByRole('button', { name: 'Europa', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Europa' })).toBeVisible()

  // It arrives as a world in its own right, scanning from measured prose
  // rather than from the sliders.
  await openWorldTool(page, 'Analyze')
  await page.getByRole('button', { name: /Run spectrometer on Europa/ }).click()
  await expect(page.getByText('Thin oxygen, made by radiation')).toBeVisible({ timeout: 15_000 })

  // The ocean is the headline, and it lives in the surface section.
  await page.getByRole('button', { name: 'Surface & water' }).click()
  await expect(page.getByText('a global ocean, under the ice')).toBeVisible()

  // The measured moon stays immutable. Its clone is a new icy world that can
  // be reseeded and no longer receives Europa's canonical reading.
  await openWorldTool(page, 'Build')
  await page.getByRole('button', { name: 'Clone Europa to build' }).click()
  await page.getByLabel('Seed', { exact: true }).fill('12345')
  await openWorldTool(page, 'Analyze')
  await page.getByRole('button', { name: /Run spectrometer on Europa/ }).click()
  await expect(page.getByText('Thin oxygen, made by radiation')).toHaveCount(0, { timeout: 15_000 })
})

test('you can give a world of your own a moon', async ({ page }) => {
  test.slow() // a sculpt round trip plus an orbit render
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'New, empty' }).click()
  await page.getByRole('button', { name: 'Amber giant', exact: true }).click()

  // The giant is the only world here, so it is the only thing a moon could
  // orbit — and the button says so.
  const giant = page.getByLabel('Name of world 1')
  const name = await giant.inputValue()
  await page.getByRole('button', { name: `Add a moon to ${name}` }).click()

  // The moon arrives as a second world, orbiting the first rather than the
  // star, with its distance quoted in the planet's own radii.
  await expect(page.getByLabel('Name of world 2')).toBeVisible()
  const moon = page.getByLabel('Name of world 2')
  const moonName = await moon.inputValue()
  await expect(page.getByLabel(`What ${moonName} orbits`)).toHaveValue(name)
  await expect(page.getByText(/radii/).first()).toBeVisible()

  // A planet carrying a moon cannot itself become one.
  await expect(page.getByLabel(`What ${name} orbits`)).toBeDisabled()

  // It draws where it belongs, and hands the moon back to the star cleanly.
  await page.getByRole('button', { name: 'Orbit view' }).click()
  await awaitGeometry(page)

  await page.getByRole('button', { name: 'Body list' }).click()
  await page.getByLabel(`What ${moonName} orbits`).selectOption('')
  await expect(page.getByLabel(`What ${name} orbits`)).toBeEnabled()
  await expect(page.getByText(/radii/)).toHaveCount(0)
})

test('display choices survive a reload', async ({ page }) => {
  await page.goto('/')
  await toggleDisplay(page, 'Orbit paths')
  await withSettings(page, async () => {
    await expect(page.getByRole('button', { name: 'Orbit paths' })).toHaveAttribute(
      'aria-pressed', 'false',
    )
  })

  await page.reload()
  await withSettings(page, async () => {
    await expect(page.getByRole('button', { name: 'Orbit paths' })).toHaveAttribute(
      'aria-pressed', 'false',
    )
  })

  // The renderer honours the remembered choice, not just the chip.
  await openSystems(page, 'Orbit view')
  await awaitGeometry(page)
  expect(await datum(page, 'lines')).toBe(0)
})

test('the offer to join a system is one the button keeps', async ({ page }) => {
  await page.goto('/')
  // A freshly sculpted world belongs to nothing, so back has nowhere to go —
  // and offers a destination instead of a return.
  const back = page.locator('.btn-back')
  await expect(back).toHaveText('‹ Add to The Solar System')

  await back.click()
  // Read-only systems are never edited in place, so the world lands in a copy
  // — and the view that opens is the one it has just joined.
  await expect(page.getByRole('heading', { name: 'The Solar System (copy)' })).toBeVisible()
  await awaitGeometry(page)

  await page.getByRole('button', { name: 'Body list' }).click()
  await expect(page.locator('input[value="Peachmoss"]')).toBeVisible()
  // Having joined, it has somewhere to go back to, so the offer is withdrawn.
  await expect(back).toHaveText('‹ The Solar System (copy)')
})

test('the planet in a moon\u2019s sky is a place you can travel to', async ({ page }) => {
  test.slow() // the planet has to come round before it can be clicked
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: /Saturn/ }).click()
  await page.getByRole('button', { name: 'Titan', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Titan' })).toBeVisible()
  await awaitGeometry(page)

  const box = (await page.locator('canvas').boundingBox())!
  // Saturn wheels around Titan as the moon turns — one face always inward —
  // so for part of every turn it is off the side of the view entirely. Wind
  // time forward until it is somewhere clickable, then stop the clock so it
  // is still there when the click lands. Where it is drawn is published for
  // the same reason the frame counts are: the canvas cannot be read back.
  const drawnAt = async () => {
    const at = await page.evaluate(() => document.querySelector('canvas')?.dataset.parent)
    return at ? (at.split(',').map(Number) as [number, number]) : null
  }
  const clickable = (at: [number, number] | null) =>
    !!at && at[0] > 80 && at[0] < box.width - 80 && at[1] > 80 && at[1] < box.height - 80

  await page.getByRole('button', { name: '20×' }).click()
  await expect.poll(async () => clickable(await drawnAt()), { timeout: 60_000 }).toBe(true)
  await page.getByRole('button', { name: 'Pause' }).click()

  const at = await drawnAt()
  // Stopped means stopped: whatever was in reach a moment ago still is.
  expect(clickable(at)).toBe(true)
  await page.mouse.click(box.x + at![0], box.y + at![1])
  await expect(page.getByRole('heading', { name: 'Saturn' })).toBeVisible()
})

test('holding on hover stops the clock, and only while asked', async ({ page }) => {
  await page.goto('/')
  await awaitGeometry(page)
  const box = (await page.locator('canvas').boundingBox())!
  const onTheWorld = () => page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const offIt = () => page.mouse.move(box.x + 8, box.y + 8)
  const frames = () =>
    page.evaluate(() => Number(document.querySelector('canvas')?.dataset.frames ?? 0))

  /**
   * Wait for the clock to prove it is running.
   *
   * The counter is published every tenth frame, so a fixed 900 ms window at the
   * 30 fps passive cadence holds only two or three ticks of it — and on a busy
   * machine, sometimes none. That made this test fail for reasons that had
   * nothing to do with hovering. Polling asserts the same thing without a
   * stopwatch: sooner or later, a running clock advances.
   */
  const expectRunning = async () => {
    const from = await frames()
    await expect.poll(frames, { timeout: 15_000 }).toBeGreaterThan(from)
  }

  // Off by default: resting on the world changes nothing.
  await onTheWorld()
  await expectRunning()

  await page.getByRole('button', { name: 'Hold on hover' }).click()
  // Leave and return, so the engine sees the pointer arrive with the option on.
  await offIt()
  await page.waitForTimeout(300)
  await onTheWorld()
  // Held is the assertion that has to stay on a stopwatch: proving something
  // never happens means watching for a while and seeing it not happen.
  await page.waitForTimeout(900)
  const held = await frames()
  await page.waitForTimeout(1500)
  expect(await frames()).toBe(held)

  // The sky is not a body: moving off the world starts it again.
  await offIt()
  await expectRunning()
})

test('the Moon stands in front of the sun, and the Earth wears the shadow', async ({ page }) => {
  test.slow() // eclipses arrive in seasons, and a season has to come round
  await page.goto('/')
  await openSystems(page)
  await page.getByRole('button', { name: 'Body list' }).click()
  await page.getByRole('button', { name: /^Earth/ }).click()
  await expect(page.getByRole('heading', { name: 'Earth' })).toBeVisible()
  await awaitGeometry(page)

  // A shadow is geometry, not decoration — and the drawing buffer is gone by
  // the time a test could look at it, so the engine publishes how many times a
  // moon has stood between the sun and the world. Wound forward, the Moon's
  // orbit precesses into line with the sunlight and the shadows start falling.
  const eclipses = () =>
    page.evaluate(() => Number(document.querySelector('canvas')?.dataset.eclipses ?? 0))
  await page.getByRole('button', { name: '20×' }).click()
  await expect.poll(eclipses, { timeout: 90_000 }).toBeGreaterThan(0)

  // And it is the Moon casting it. With no moon there is nothing in the sky to
  // cast one, so the count stops where it stood.
  await openSystems(page)
  await toggleDisplay(page, 'Moons')
  const stopped = await eclipses()
  await page.waitForTimeout(3000)
  expect(await eclipses()).toBe(stopped)
})

test('a world’s own sky, at the size the sun really looks from it', async ({ page }) => {
  await page.goto('/')
  await openSystems(page)
  await toggleDisplay(page, 'Sky')
  await page.getByRole('button', { name: 'Body list' }).click()

  // The angle is the claim. The Sun is half a degree across from Earth and a
  // hundredth of one from Pluto, and no count of triangles reaching the GPU
  // can tell you whether that came out right — so the engine publishes it,
  // for the same reason it publishes everything else here.
  const sunAcross = async () => {
    const raw = await page.evaluate(() => document.querySelector('canvas')?.dataset.sky ?? '')
    return Number(raw.split('|')[1] ?? 0)
  }
  // The published angle survives the walk back out to the system, so a reading
  // taken too early is the last planet's. Wait for it to become this one's.
  let previous = 0
  const visit = async (name: string) => {
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click()
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await awaitGeometry(page)
    await expect
      .poll(async () => (await sunAcross()) !== previous && (await sunAcross()) > 0, {
        timeout: 20_000,
      })
      .toBe(true)
    const deg = await sunAcross()
    previous = deg
    // Read before leaving: back out to the system and the sky is not drawn at
    // all, so the signal is gone with it.
    const bodies = await page.evaluate(
      () => Number((document.querySelector('canvas')?.dataset.sky ?? '').split('|')[0]),
    )
    await page.getByRole('button', { name: '‹ The Solar System' }).click()
    await openSystems(page)
    await page.getByRole('button', { name: 'Body list' }).click()
    return { deg, bodies }
  }

  // Mercury's sun swings between 1.14° and 1.73° across its own eccentric
  // orbit; Earth's holds near half a degree; Pluto's is a spark.
  expect((await visit('Mercury')).deg).toBeGreaterThan(1.1)
  const earth = await visit('Earth')
  expect(earth.deg).toBeCloseTo(0.53, 1)
  expect((await visit('Pluto')).deg).toBeLessThan(0.02)

  // And what is up there: the star, plus every planet but the one underfoot.
  expect(earth.bodies).toBe(9)
})

test('a sculpted world is nowhere in particular, and has no sky to draw', async ({ page }) => {
  // The option only means something for a world with a place. Peachmoss was
  // made in the sculptor and is not in orbit around anything.
  await page.goto('/')
  await openSystems(page)
  await toggleDisplay(page, 'Sky')
  await awaitGeometry(page)
  await page.waitForTimeout(1200)
  expect(await page.evaluate(() => document.querySelector('canvas')?.dataset.sky)).toBeUndefined()
})
