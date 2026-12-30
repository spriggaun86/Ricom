// Browser check (run after `npm run build`): serves dist/ with the /* headers from public/_headers,
// loads it in headless Chromium (desktop + mobile) and reports CSP violations / console errors.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const dist = path.resolve('dist')
const headerBlock = fs.readFileSync('public/_headers', 'utf8').split(/\n(?=\/)/).find(b => b.startsWith('/*\n')) || ''
const headers = {}
for (const line of headerBlock.split('\n').slice(1)) {
  const m = line.match(/^\s+([A-Za-z-]+):\s*(.+)$/)
  if (m) headers[m[1]] = m[2].trim()
}
// upgrade-insecure-requests would rewrite http://127.0.0.1 subresources; it is a no-op on https production.
headers['Content-Security-Policy'] = headers['Content-Security-Policy'].replace(/;\s*upgrade-insecure-requests/, '')
delete headers['Strict-Transport-Security']

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain' }
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let file = path.join(dist, p)
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  res.writeHead(200, { ...headers, 'Content-Type': types[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const out = []
const log = (s) => { out.push(s); console.log(s) }
let failed = false
const fail = (s) => { failed = true; log('FAIL ' + s) }

const browser = await chromium.launch()
for (const [name, opts] of [['desktop', { viewport: { width: 1366, height: 800 } }], ['mobile', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
  const ctx = await browser.newContext(opts)
  const page = await ctx.newPage()
  const problems = []
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(`console.${m.type()}: ${m.text().slice(0, 300)}`) })
  page.on('pageerror', e => problems.push(`pageerror: ${String(e).slice(0, 300)}`))
  page.on('requestfailed', r => problems.push(`requestfailed: ${r.url().slice(0, 120)} ${r.failure()?.errorText}`))
  await page.addInitScript(() => {
    window.__csp = []
    document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} blocked ${e.blockedURI}`))
  })
  await page.goto(origin + '/', { waitUntil: 'load' })
  await page.waitForTimeout(6000)
  const info = await page.evaluate(() => ({
    title: document.title,
    rootChildren: document.getElementById('root')?.children.length ?? -1,
    text: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 220),
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    csp: window.__csp,
    buttons: [...document.querySelectorAll('button')].slice(0, 12).map(b => (b.getAttribute('aria-label') || b.title || b.textContent || '').trim().slice(0, 25)),
  }))
  log(`[${name}] title="${info.title}" rootChildren=${info.rootChildren} horizontalOverflow=${info.overflowX}px`)
  log(`[${name}] text: ${info.text}`)
  log(`[${name}] buttons: ${info.buttons.join(' | ')}`)
  log(`[${name}] CSP violations: ${info.csp.length ? info.csp.join('; ') : 'none'}`)
  log(`[${name}] console/network problems: ${problems.length ? problems.join(' || ') : 'none'}`)
  if (info.rootChildren < 1) fail(`${name}: app did not render`)
  if (info.csp.length) fail(`${name}: CSP violations`)
  if (info.overflowX > 1) fail(`${name}: horizontal overflow ${info.overflowX}px`)

  // Visit every nav tab
  for (const tab of ['Overview', 'Strategy builder', 'Simulation lab', 'Paper trading', 'Trade history', 'Plans & billing', 'Settings']) {
    if (name === 'mobile') await page.locator('.mobile-menu').click().catch(() => {})
    const nav = page.locator('.sidebar button', { hasText: tab }).first()
    if (!(await nav.count())) { fail(`${name}: nav tab "${tab}" missing`); continue }
    await nav.click({ timeout: 5000 }).catch(e => fail(`${name}: cannot click tab ${tab}: ${String(e).slice(0, 80)}`))
    await page.waitForTimeout(1200)
    const t = await page.evaluate(() => ({ ox: document.documentElement.scrollWidth - document.documentElement.clientWidth, len: (document.querySelector('main')?.innerText || document.body.innerText).length, csp: window.__csp.length }))
    log(`[${name}] tab ${tab}: overflowX=${t.ox}px textLen=${t.len} csp=${t.csp}`)
    if (t.ox > 1) fail(`${name}: tab ${tab} overflows horizontally by ${t.ox}px`)
    if (t.len < 50) fail(`${name}: tab ${tab} looks empty`)
  }
  log(`[${name}] problems after tab tour: ${problems.length ? problems.join(' || ') : 'none'}`)
  if (problems.length) fail(`${name}: console/network problems during tab tour`)
  if (name === 'mobile') await page.locator('.mobile-menu').click().catch(() => {})
  // Sign-in dialog
  const trigger = page.locator('button[title="Sign in"], button:has-text("Sign in")').first()
  if (await trigger.count()) {
    await trigger.click({ timeout: 5000 }).catch(e => log(`[${name}] sign-in click failed: ${String(e).slice(0, 120)}`))
    const dlg = page.locator('[role="dialog"]')
    const shown = await dlg.first().isVisible().catch(() => false)
    log(`[${name}] sign-in dialog visible: ${shown}`)
    if (!shown) fail(`${name}: sign-in dialog did not open`)
    else {
      const focusInside = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))
      log(`[${name}] focus inside dialog: ${focusInside}`)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
      const closed = !(await dlg.first().isVisible().catch(() => false))
      log(`[${name}] Escape closes dialog: ${closed}`)
      if (!closed) fail(`${name}: Escape does not close the dialog`)
    }
  } else { fail(`${name}: no sign-in control found`) }
  const csp2 = await page.evaluate(() => window.__csp)
  if (csp2.length) fail(`${name}: CSP violations after interaction: ${csp2.join('; ')}`)
  await ctx.close()
}
await browser.close()
server.close()
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY || '/dev/null', '```\n' + out.join('\n') + '\n```\n')
// One annotation carries the whole report so it is readable from the checks API (GitHub caps annotations at 10 per step).
const body = [...out, `RESULT ${failed ? 'FAILED' : 'PASSED'}`].join('\n').replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A')
console.log(`::notice title=browser-check::${body}`)
process.exit(failed ? 1 : 0)
