import { createFileRoute } from '@tanstack/react-router'
import { fetchAction } from 'convex/nextjs'
import { ConvexError } from 'convex/values'
import { api } from '@/convex/_generated/api'
import { convexServerOptions } from '@/lib/convex'

type Body = {
  methodName?: string
  phoneNumber?: string
  language?: string
}

const METHODS = new Set(['whatsapp-otp', 'telegram-otp', 'sms-otp'])
const LANGS = new Set(['en', 'ar', 'ckb'])

// The visitor's network address, for the limits on login codes. On Cloudflare
// the canonical source is CF-Connecting-IP; fall back to X-Forwarded-For (local).
// One IPv6 connection owns a whole /64 block, so only that half counts.
function visitorAddress(request: Request): string {
  const ip = clientIp(request)
  if (!ip.includes(':')) return ip
  const [head, tail] = ip.toLowerCase().split('::')
  const parts = head ? head.split(':') : []
  if (tail !== undefined) {
    const end = tail ? tail.split(':') : []
    while (parts.length + end.length < 8) parts.push('0')
    parts.push(...end)
  }
  return parts.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, '')).join(':')
}

function clientIp(request: Request): string {
  const cf = request.headers.get('cf-connecting-ip')
  if (cf) return cf.split(',')[0].trim()
  const xff = request.headers.get('x-forwarded-for')
  if (xff) return xff.split(',')[0].trim()
  return '0.0.0.0'
}

export const Route = createFileRoute('/api/auth/send-otp')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: Body
        try {
          body = (await request.json()) as Body
        } catch {
          return Response.json({ error: 'bad_request' }, { status: 400 })
        }

        const methodName = body.methodName ?? ''
        const phoneNumber = (body.phoneNumber ?? '').trim()
        const language = LANGS.has(body.language ?? '') ? body.language : 'en'

        if (!METHODS.has(methodName) || !phoneNumber) {
          return Response.json({ error: 'bad_request' }, { status: 400 })
        }

        try {
          const res = await fetchAction(
            api.authActions.sendOtp,
            {
              methodName: methodName as 'whatsapp-otp' | 'telegram-otp' | 'sms-otp',
              phoneNumber,
              language: language as 'en' | 'ar' | 'ckb',
              clientIpv4: visitorAddress(request),
              gateSecret: process.env.OTP_GATE_SECRET,
            },
            convexServerOptions(),
          )
          return Response.json({
            verificationKey: res.verificationKey,
            methodName: res.methodName,
          })
        } catch (err) {
          // Too many codes for this number: tell the page how long to wait.
          if (err instanceof ConvexError && (err.data as { code?: string })?.code === 'OTP_LIMIT') {
            const { retryAfterMs } = err.data as { retryAfterMs: number }
            return Response.json({ errorCode: 'OTP_LIMIT', retryAfterMs }, { status: 429 })
          }
          // SMS/Telegram asked for a number with no account: sign up needs WhatsApp.
          if (err instanceof ConvexError && (err.data as { code?: string })?.code === 'NEEDS_WHATSAPP') {
            return Response.json({ errorCode: 'NEEDS_WHATSAPP' }, { status: 403 })
          }
          if (err instanceof ConvexError && (err.data as { code?: string })?.code === 'BAD_PHONE') {
            return Response.json({ errorCode: 'BAD_PHONE' }, { status: 400 })
          }
          console.error('Sending the login code failed', err)
          return Response.json(
            { error: 'send_failed' },
            { status: 502 },
          )
        }
      },
    },
  },
})
