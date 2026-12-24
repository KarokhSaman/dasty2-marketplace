import { createFileRoute } from '@tanstack/react-router'
import { deleteCookie, getCookie } from '@tanstack/react-start/server'
import { fetchMutation } from 'convex/nextjs'
import { api } from '@/convex/_generated/api'
import { convexServerOptions } from '@/lib/convex'
import { secureCookieOptions } from '@/lib/security'
import { SESSION_COOKIE } from '@/lib/session'

export const Route = createFileRoute('/api/auth/logout')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // End the login itself, so a copy of the token stops working too. If
        // that fails, this device is still signed out.
        const jwt = getCookie(SESSION_COOKIE)
        if (jwt) {
          try {
            await fetchMutation(api.sessions.end, {}, convexServerOptions(jwt))
          } catch (err) {
            console.warn('Could not end the session on the server', err)
          }
        }
        deleteCookie(SESSION_COOKIE, secureCookieOptions(request))
        return Response.json({ ok: true })
      },
    },
  },
})
