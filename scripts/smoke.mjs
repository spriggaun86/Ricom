// Post-deploy smoke test: node scripts/smoke.mjs https://your-site.example
// Exits non-zero (and prints why) if the deployed site is unhealthy. Needs Node 18+.
const base = (process.argv[2] || process.env.SITE_URL || '').replace(/\/+$/, '')
if (!/^https:\/\/[^\s/]+/.test(base)) {
  console.error('Usage: node scripts/smoke.mjs https://your-site.example (or set SITE_URL)')
  process.exit(2)
}

const failures = []
const check = (ok, message) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${message}`); if (!ok) failures.push(message) }
const get = (url) => fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'ricom-smoke/1' } })

try {
  const home = await get(base + '/')
  const html = await home.text()
  check(home.status === 200, `GET / returns 200 (got ${home.status})`)
  check((home.headers.get('content-type') || '').includes('text/html'), 'GET / is served as text/html')
  check(/<title>[^<]*Ricom/i.test(html), 'page title mentions Ricom')
  check(html.includes('id="root"'), 'app mount point is present')

  const csp = home.headers.get('content-security-policy') || ''
  check(csp.includes("default-src 'self'") && csp.includes("frame-ancestors 'none'"), 'Content-Security-Policy header is set')
  check(csp.includes('wss://api.derivws.com') && csp.includes('.supabase.co'), 'CSP allows Deriv and Supabase connections')
  check((home.headers.get('x-content-type-options') || '').toLowerCase() === 'nosniff', 'X-Content-Type-Options: nosniff')
  check((home.headers.get('x-frame-options') || '').toUpperCase() === 'DENY', 'X-Frame-Options: DENY')
  check(Boolean(home.headers.get('strict-transport-security')), 'Strict-Transport-Security is set')

  const script = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/)?.[1]
  check(Boolean(script), 'HTML references the built JavaScript bundle')
  if (script) {
    const js = await get(new URL(script, base + '/').toString())
    check(js.status === 200, `JavaScript bundle loads (${script}, status ${js.status})`)
    check(/javascript/.test(js.headers.get('content-type') || ''), 'bundle has a JavaScript content type')
  }
} catch (error) {
  check(false, `request failed: ${error instanceof Error ? error.message : String(error)}`)
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed for ${base}`)
  process.exit(1)
}
console.log(`\nAll checks passed for ${base}`)
