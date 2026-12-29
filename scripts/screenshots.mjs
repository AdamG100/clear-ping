#!/usr/bin/env node
/**
 * Retake the screenshots the guides show, from made-up demo data.
 *
 *   npm run build            once, and again after the dashboard changes
 *   npm run screenshots      every picture, into docs/screenshots/
 *   npm run screenshots -- overview phone     only those
 *   npm run screenshots -- --url http://localhost:3008    against a dashboard already running on the demo database
 *
 * It makes the demo database (scripts/demo-data/), starts the production build
 * on port 3008 with the scheduler off, so nothing probes the made-up hosts,
 * signs in as the demo admin in Chrome, takes each picture, and stops the
 * dashboard again. Chrome is found where it is usually installed, or at
 * CHROME_PATH. The pictures are the dark theme at 1440 by 1000 and a device
 * scale of 1.25 (the phone is 390 wide), as JPEG.
 */

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'docs', 'screenshots')
const demo = path.join(root, 'data', 'screenshots', 'demo')
const PORT = 3008
const PASSWORD = 'demo-password-2026'
const QUALITY = 80
const DESKTOP = { width: 1440, height: 1000 }
const PHONE = { width: 390, height: 844 }

const args = process.argv.slice(2)
const urlAt = args.indexOf('--url')
const given = urlAt >= 0 ? args[urlAt + 1] : null
const wanted = args.filter((arg, at) => !arg.startsWith('--') && (urlAt < 0 || at !== urlAt + 1))

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ]
  const found = candidates.find(candidate => candidate && fs.existsSync(candidate))
  if (!found) throw new Error('Chrome was not found: set CHROME_PATH to it')
  return found
}

/** A made-up day: the same zone for the dashboard and the browser, so a time on a chart is the time in the picture. */
const TIME_ZONE = 'Europe/London'

function makeDatabase() {
  const made = spawnSync(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'scripts/demo-data/build.ts', demo], { cwd: root, stdio: 'inherit' })
  if (made.status !== 0) throw new Error('The demo database could not be made')
}

async function startDashboard() {
  if (!fs.existsSync(path.join(root, '.next', 'BUILD_ID'))) throw new Error('There is no production build: run `npm run build` first')
  const server = spawn(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT)], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      ...process.env,
      CLEARPING_BUILTIN_POSTGRES: 'true',
      CLEARPING_DB_PATH: path.join(demo, 'clearping.db'),
      CLEARPING_EXTERNAL_PROBER: '1',
      CLEARPING_UPDATE_CHECK: 'off',
      CLEARPING_VERSION: '1.2.3',
      TZ: TIME_ZONE,
    },
  })
  server.stdout.resume()
  const base = `http://localhost:${PORT}`
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if ((await fetch(`${base}/login`)).ok) return { server, base }
    } catch {
      // Not up yet.
    }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  server.kill()
  throw new Error('The dashboard did not start')
}

function stop(server) {
  if (!server) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' })
  else server.kill()
}

async function signIn(page, base) {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD)
  await page.getByRole('button', { name: /sign in|continue/i }).first().click()
  await page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout: 20_000 })
}

/** Out of the way of any hover, with nothing focused, and still. */
async function settle(page, ms = 2500) {
  await page.mouse.move(1430, 990)
  await page.evaluate(() => document.activeElement?.blur?.())
  await page.waitForTimeout(ms)
}

const open = (url, ready) => async (page, base) => {
  await page.goto(`${base}${url}`)
  if (ready) await page.getByText(ready, { exact: false }).first().waitFor({ timeout: 20_000 })
}

/** A monitor's page, opened from the Monitors page as anyone would. */
const monitor = name => async (page, base) => {
  await page.goto(`${base}/monitors`)
  await page.getByPlaceholder('Search monitors').fill(name)
  await page.getByText(name, { exact: true }).first().click()
  await page.getByRole('heading', { name, exact: true }).first().waitFor({ timeout: 20_000 })
}

const range = label => async page => {
  await page.getByRole('button', { name: label, exact: true }).first().click()
  await page.waitForTimeout(1500)
}

/** One probe's full readings, for a monitor that opens on Compare. */
const probe = name => async page => {
  await page.getByRole('group', { name: 'Measured from' }).getByRole('button', { name, exact: true }).click()
  await page.waitForTimeout(1500)
}

/** Scrolled so a heading is at the top of what is shown. */
const scrolledTo = text => async page => {
  await page.getByText(text, { exact: true }).first().evaluate(element => element.scrollIntoView({ block: 'start' }))
}

const then = (...steps) => async (page, base) => {
  for (const step of steps) await step(page, base)
}

/** Every picture: its file name, and how to get the page to look as it should. */
const SHOTS = {
  overview: { go: open('/', 'Last 24 hours') },
  monitors: { go: open('/monitors', 'Search monitors') },
  'add-target': { go: open('/monitors/new', 'What do you want to monitor?') },
  target: { go: then(monitor('Web server'), probe('Local probe'), range('24h')) },
  spikes: { go: then(monitor('Web server'), probe('Local probe'), range('24h'), scrolledTo('Response time & failed requests')) },
  'group-comparison': {
    go: then(monitor('Router'), async page => { await page.getByText('Network', { exact: true }).first().click() }, range('24h')),
  },
  'game-server': { go: then(monitor('CS2 server'), range('24h')) },
  'cron-job': { go: then(monitor('Nightly backup'), range('7d')) },
  alerts: { go: open('/alerts', 'Anything down') },
  'alert-editor': {
    go: then(open('/alerts', 'Anything down'), async (page, base) => {
      // Opened by its own address: Edit is in each row's menu.
      const id = await page.evaluate(async () => {
        const answer = await (await fetch('/api/alerts')).json()
        return (Array.isArray(answer) ? answer : answer.alerts).find(alert => alert.name === 'Anything down').id
      })
      await page.goto(`${base}/alerts/${id}/edit`)
      await page.getByRole('button', { name: /^(Save|Save changes|Create alert)$/ }).first().waitFor({ timeout: 20_000 }).catch(() => {})
      await page.waitForTimeout(1500)
    }),
  },
  share: {
    go: then(open('/monitors', 'Search monitors'), async page => {
      await page.getByRole('button', { name: 'Share or import' }).click()
      await page.getByRole('dialog').waitFor({ timeout: 20_000 })
    }),
  },
  access: { go: open('/settings', 'Access') },
  accounts: { go: open('/settings/accounts', 'alex') },
  privacy: { go: open('/settings/privacy', 'Privacy') },
  'probe-agents': { go: then(open('/settings/probes', 'All probe agents'), scrolledTo('All probe agents')) },
  maintenance: { go: open('/settings/maintenance', 'Maintenance') },
  assistant: { go: open('/settings/assistant', 'assistant') },
  'quick-switcher': {
    // The places opened last are what it offers before anything is typed.
    go: then(open('/monitors', 'Search monitors'), open('/alerts', 'Anything down'), open('/settings/probes', 'All probe agents'), open('/', 'Last 24 hours'), async page => {
      await page.keyboard.press('Control+k')
      await page.getByRole('dialog').waitFor({ timeout: 20_000 })
    }),
  },
  phone: { go: open('/', 'Last 24 hours'), phone: true },
}

async function main() {
  const names = wanted.length > 0 ? wanted : Object.keys(SHOTS)
  for (const name of names) if (!SHOTS[name]) throw new Error(`No picture is called ${name}. They are: ${Object.keys(SHOTS).join(', ')}`)

  let server = null
  let base = given
  if (!base) {
    makeDatabase()
    ;({ server, base } = await startDashboard())
  }
  const browser = await chromium.launch({ executablePath: chromePath() })
  try {
    fs.mkdirSync(outDir, { recursive: true })
    for (const phone of [false, true]) {
      const these = names.filter(name => Boolean(SHOTS[name].phone) === phone)
      if (these.length === 0) continue
      const context = await browser.newContext({
        viewport: phone ? PHONE : DESKTOP,
        deviceScaleFactor: 1.25,
        colorScheme: 'dark',
        timezoneId: TIME_ZONE,
        locale: 'en-GB',
        isMobile: phone,
        hasTouch: phone,
      })
      const page = await context.newPage()
      await signIn(page, base)
      for (const name of these) {
        await SHOTS[name].go(page, base)
        await settle(page)
        await page.screenshot({ path: path.join(outDir, `${name}.jpg`), type: 'jpeg', quality: QUALITY })
        console.log(`  ${name}.jpg`)
      }
      await context.close()
    }
  } finally {
    await browser.close()
    stop(server)
  }
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
