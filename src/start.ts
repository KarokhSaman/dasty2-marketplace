import { createStart, createCsrfMiddleware } from '@tanstack/react-start'

// Requests that change something must come from our own pages. Otherwise another
// site could sign a visitor out, or in to an account of its choice.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) =>
    ctx.handlerType === 'serverFn' || !['GET', 'HEAD'].includes(ctx.request.method),
})

export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware],
}))
