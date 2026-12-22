import { handleApi, json } from './website/demo-api.js'

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url)
    // /api/ is the public reference. Bare /api is a legacy API endpoint.
    if (pathname === '/api') return json({ error: 'Choose an /api/* endpoint' }, 404)
    if (pathname.startsWith('/api/') && pathname !== '/api/' && pathname !== '/api/index.html') {
      return handleApi(request, env)
    }
    return env.ASSETS.fetch(request)
  }
}
