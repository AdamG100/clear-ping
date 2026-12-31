import { NextResponse, type NextRequest } from 'next/server'
import { decide, FACTOR_SETUP_PAGE, hostAllowed, identify, nameRefused, routeKind, securityPolicy } from '@/lib/security/access'
import { corsHeaders, corsOrigin, corsPath } from '@/lib/security/cors'
import { devUserEnabled } from '@/lib/security/dev-user'
import { HSTS, pageSecurityPolicy } from '@/lib/security/headers'
import { isHttps } from '@/lib/security/http'
import { databaseOpening, upgradeProgress } from '@/lib/db/upgrade-progress'

/**
 * The one place every page and API request passes through first, and so the
 * one place sign-in is enforced: a route added later is covered without
 * anyone remembering to. See src/lib/security/access.ts for the rules.
 *
 * With sign-in switched off, which is the default, this lets everything
 * through and only turns away a key that is wrong or that may only read.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl

  // The health check is asked by the container itself, at 127.0.0.1.
  if (pathname !== '/api/health') {
    const forwarded = request.headers.get('x-forwarded-host')?.split(',')[0].trim() || null
    if (!hostAllowed(request.headers.get('host')) || (forwarded && !hostAllowed(forwarded))) {
      return NextResponse.json({ error: 'This address is not one ClearPing was set up to answer to (CLEARPING_ALLOWED_HOSTS)' }, { status: 421 })
    }
  }

  // While the database is opened (and after an upgrade, brought up to date)
  // nothing can be answered: who is signed in is in it too. A page is shown
  // what is happening instead, and anything else told to try again shortly.
  if ((databaseOpening() || upgradeProgress().phase === 'failed') && !UPGRADE_PATHS.has(pathname)) {
    if (routeKind(pathname) === 'page' && request.method === 'GET') {
      const page = new URL('/upgrading', request.url)
      if (pathname !== '/') page.searchParams.set('next', pathname + search)
      return NextResponse.redirect(page, 307)
    }
    return NextResponse.json(
      { error: 'ClearPing is opening its database. Try again in a moment.', upgrading: true },
      { status: 503, headers: { 'Retry-After': '5' } }
    )
  }

  // Only now: whether sign-in is on is in the database.
  if (pathname !== '/api/health' && !databaseOpening() && upgradeProgress().phase !== 'failed') {
    const host = request.headers.get('host')
    const forwarded = request.headers.get('x-forwarded-host')?.split(',')[0].trim() || null
    const names = [...new Set([host, forwarded])].filter((name): name is string => !!name)
    if (await nameRefused(names)) {
      noteRefusedName(names.join(', '))
      return NextResponse.json(
        {
          error:
            'While sign-in is off, ClearPing only answers at this name if it is listed. Add it to CLEARPING_ALLOWED_HOSTS where ClearPing runs, or open ClearPing by its IP address and turn sign-in on.',
        },
        { status: 421 }
      )
    }
  }

  const open = routeKind(pathname) === 'open'
  const origin = request.headers.get('origin')
  const wantsCors = !!origin && corsPath(pathname)

  // Open paths need no identity, only to not be a way in for another site.
  const policy = open && !wantsCors ? { loginRequired: false, changesNeedSignIn: false, corsOrigins: [] } : await securityPolicy()

  // A page of a website an admin listed (Settings → Access). Its preflight is
  // answered before anything is checked, since a browser sends none of its
  // credentials with one.
  const cors = wantsCors ? corsOrigin(origin, request.headers.get('host'), policy.corsOrigins) : null
  if (cors && request.method === 'OPTIONS') {
    return new NextResponse(null, {
      status: 204,
      headers: corsHeaders(cors, { privateNetwork: request.headers.get('access-control-request-private-network') === 'true' }),
    })
  }

  // Such a page is nobody until it sends a key: never the visitor's session.
  const identity = open ? { actor: null, invalidKey: false } : await identify(request, undefined, !cors)

  // Under `next dev`, a page is always opened signed in (see dev-user.ts).
  if (devUserEnabled() && routeKind(pathname) === 'page' && request.method === 'GET' && !identity.actor) {
    const signIn = new URL('/api/auth/dev-user', request.url)
    signIn.searchParams.set('next', pathname + search)
    return NextResponse.redirect(signIn)
  }

  const decision = decide({
    pathname,
    method: request.method,
    policy,
    identity,
    origin,
    host: request.headers.get('host'),
    fetchSite: request.headers.get('sec-fetch-site'),
    trustedOrigin: cors !== null,
  })

  if (decision.allow) {
    const api = pathname === '/api' || pathname.startsWith('/api/')
    const response = cors ? withoutCookie(request) : api ? NextResponse.next() : pageResponse(request)
    if (isHttps(request)) response.headers.set('Strict-Transport-Security', HSTS)
    if (cors) for (const [name, value] of Object.entries(corsHeaders(cors))) response.headers.set(name, value)
    return response
  }
  if ('setup' in decision) {
    const setup = new URL(FACTOR_SETUP_PAGE, request.url)
    if (pathname !== '/') setup.searchParams.set('next', pathname + search)
    return NextResponse.redirect(setup)
  }
  if ('signIn' in decision) {
    const login = new URL('/login', request.url)
    if (pathname !== '/') login.searchParams.set('next', pathname + search)
    return NextResponse.redirect(login)
  }
  return NextResponse.json(
    { error: decision.message },
    {
      status: decision.status,
      // A listed page is shown why, too, rather than a bare network error.
      headers: { ...(decision.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}), ...(cors ? corsHeaders(cors) : {}) },
    }
  )
}

/**
 * A listed website's request, let through without the visitor's cookies. The
 * routes ask again who is signed in, and must not find the session that was
 * left out of account here.
 */
function withoutCookie(request: NextRequest): NextResponse {
  const headers = new Headers(request.headers)
  headers.delete('cookie')
  return NextResponse.next({ request: { headers } })
}

/**
 * A page, let through with a Content-Security-Policy of its own. Next.js reads
 * the nonce from the request's copy and puts it on the scripts it writes, and
 * the root layout reads it from `x-nonce` for its own (see security/headers.ts).
 */
function pageResponse(request: NextRequest): NextResponse {
  const nonce = btoa(crypto.randomUUID())
  const policy = pageSecurityPolicy(nonce, process.env.NODE_ENV === 'development')
  const headers = new Headers(request.headers)
  headers.set('x-nonce', nonce)
  headers.set('Content-Security-Policy', policy)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', policy)
  return response
}

/** Names refused so far, so each is said once in the log, however often it is asked for. */
const refusedNames = new Set<string>()

function noteRefusedName(names: string): void {
  if (refusedNames.has(names) || refusedNames.size >= 20) return
  refusedNames.add(names)
  console.warn(`[Access] Refused a request addressed to ${names}: sign-in is off and CLEARPING_ALLOWED_HOSTS does not list it. If that is this ClearPing's address, add it there.`)
}

/** What is answered while the database is opened: the page that says so, what it reads, and the health check. */
const UPGRADE_PATHS = new Set(['/upgrading', '/api/upgrade', '/api/upgrade/retry', '/api/health'])

export const config = {
  // Everything but the files a signed-out browser still needs: the scripts and
  // styles the sign-in page is built from, the icons and manifest that make it
  // installable, and the service worker with the page it shows offline.
  matcher: [
    '/((?!_next/static|favicon\\.ico|icons/|manifest\\.webmanifest|sw\\.js|offline\\.html|robots\\.txt).*)',
  ],
}
