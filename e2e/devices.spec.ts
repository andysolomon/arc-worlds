import { expect, test, type Page } from '@playwright/test'

/** Phones and tablets, as the browser leaves them once its own bars are drawn. */
const screens = {
  'small phone': [375, 553],
  'small phone on its side': [667, 320],
  phone: [402, 650],
  'phone on its side': [750, 310],
  tablet: [834, 1087],
  'tablet on its side': [1210, 727],
} as const

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function land(page: Page) {
  await button(page, 'Land').click()
  await expect(page.locator('canvas')).toHaveAttribute('data-ground', /./, { timeout: 30_000 })
}

test.describe('touch screens', () => {
  test.use({ hasTouch: true, isMobile: true })
  for (const [name, [width, height]] of Object.entries(screens)) {
    test(`every landing control is on screen and reachable: ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      await button(page, 'Visit world').click()
      await land(page)
      const controls = [
        ...['Turn left', 'Look up', 'Look down', 'Turn right', 'Morning', 'Noon', 'Sunset', 'Night', 'Fly up ↑', 'Reset view']
          .map((label) => button(page, label)),
        page.getByLabel('Local time', { exact: true }),
      ]
      for (const control of controls) {
        await expect(control).toBeInViewport({ ratio: 1 })
        // A trial tap fails if anything else is in front of it.
        await control.tap({ trial: true })
      }
      const overflow = await page.evaluate(() => {
        const panel = document.querySelector('.landing')!
        const root = document.documentElement
        return [root.scrollWidth - innerWidth, root.scrollHeight - innerHeight, panel.scrollWidth - panel.clientWidth]
      })
      for (const spill of overflow) expect(spill).toBeLessThanOrEqual(0)
    })
  }

  // Dragging the globe turns it, so if it filled the screen nothing below it could be reached.
  test('a phone on its side keeps what there is to press beside the globe', async ({ page }) => {
    await page.setViewportSize({ width: 750, height: 310 })
    await page.goto('/')
    await expect(button(page, 'Visit world')).toBeInViewport({ ratio: 1 })
    await button(page, 'Visit world').click()
    for (const name of ['Land', 'Time', 'Orbit']) await expect(button(page, name)).toBeInViewport({ ratio: 1 })
    await button(page, 'Sculpt').click()
    await expect(page.getByLabel('World name')).toBeInViewport({ ratio: 1 })
    await page.getByRole('tab', { name: 'Systems' }).click()
    await expect(page.getByPlaceholder('Name, star, or description')).toBeInViewport({ ratio: 1 })
  })
})

test('a flick glides to rest, and then nothing is drawn', async ({ page }) => {
  test.slow() // a landscape takes a runner without a GPU over a second a frame
  // Count draws at the source: the published frame count only moves every tenth frame.
  await page.addInitScript(() => {
    const counter = window as unknown as { draws: number }
    counter.draws = 0
    const draw = WebGL2RenderingContext.prototype.drawElements
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      counter.draws++
      return draw.apply(this, args)
    }
  })
  const draws = () => page.evaluate(() => (window as unknown as { draws: number }).draws)
  const atRest = () =>
    expect
      .poll(async () => {
        const before = await draws()
        await page.waitForTimeout(1200)
        return (await draws()) - before
      }, { timeout: 60_000 })
      .toBe(0)
  await page.goto('/')
  await button(page, 'Visit world').click()
  await land(page)
  await atRest()
  const before = await draws()
  await page.mouse.move(700, 300)
  await page.mouse.down()
  await page.mouse.move(400, 300, { steps: 3 })
  await page.mouse.up()
  expect(await draws()).toBeGreaterThan(before)
  await atRest()
})

test('the surface is drawn again after the browser takes the graphics away', async ({ page }) => {
  const canvas = page.locator('canvas')
  const colours = () =>
    page.locator('.view').screenshot().then((png) => png.length)
  await page.goto('/')
  await button(page, 'Visit world').click()
  await land(page)
  await page.waitForTimeout(1200)
  const drawn = await colours()
  await canvas.evaluate((node: HTMLCanvasElement) => {
    const lose = node.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    ;(window as unknown as { back: () => void }).back = () => lose.restoreContext()
    lose.loseContext()
  })
  await page.waitForTimeout(400)
  expect(await colours()).toBeLessThan(drawn / 2)
  await page.evaluate(() => (window as unknown as { back: () => void }).back())
  // A picture of a landscape is many times the size of a picture of nothing.
  await expect.poll(colours, { timeout: 20_000 }).toBeGreaterThan(drawn * 0.8)
})
