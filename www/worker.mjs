async function checkEntrances(request, env, context) {
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } })
  const cache = globalThis.caches?.default
  const key = new Request(new URL('/_status', request.url))
  const hit = await cache?.match(key)
  if (hit) return hit
  const entries = await Promise.all(['www', 'request', 'vue', 'react'].map(async name => {
    try {
      const probe = new Request('https://' + name + '.npora.live/', {
        method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(5000)
      })
      const result = name === 'www' ? await env.ASSETS.fetch(probe) : await fetch(probe)
      return [name, result.status]
    } catch {
      return [name, null]
    }
  }))
  const response = Response.json({ time: Date.now(), services: Object.fromEntries(entries) }, {
    headers: { 'Cache-Control': 'public, max-age=60', 'X-Robots-Tag': 'noindex' }
  })
  if (cache && context) context.waitUntil(cache.put(key, response.clone()))
  return response
}

export default {
  async fetch(request, env, context) {
    const upstream = new URL(request.url);
    const legacy = upstream.hostname === "admin.npora.live";
    const guide = /^\/(database|api-guide)(?:\/index\.html|\.html|\/)?$/.exec(upstream.pathname);
    const target = new URL(upstream);
    if (legacy || upstream.hostname === "npora.live") {
      target.host = legacy && !guide ? "vue.npora.live" : "www.npora.live";
      target.port = "";
    }
    if (target.hostname === "www.npora.live" || legacy) {
      target.protocol = "https:";
      if (guide) target.pathname = "/" + guide[1] + "/";
      if (target.pathname === "/index.html") target.pathname = "/";
      if (target.href !== upstream.href) {
        return Response.redirect(target.href, ["GET", "HEAD"].includes(request.method) ? 301 : 308);
      }
    }
    if (upstream.pathname === '/_status') return checkEntrances(request, env, context)
    if (upstream.pathname !== "/api" && !upstream.pathname.startsWith("/api/")) {
      const asset = await env.ASSETS.fetch(request);
      // Only promote the asset service's same-site directory redirect.
      if (asset.status === 307 && ["GET", "HEAD"].includes(request.method) &&
          /^\/[a-z0-9-]+$/.test(upstream.pathname)) {
        const location = asset.headers.get("location");
        if (location === upstream.pathname + "/" || location === upstream.pathname + "/" + upstream.search) {
          upstream.pathname += "/";
          return Response.redirect(upstream.href, 308);
        }
      }
      return asset;
    }

    upstream.protocol = "https:";
    upstream.host = "request.npora.live";
    upstream.port = "";

    try {
      return await fetch(new Request(upstream, request), { redirect: "manual" });
    } catch {
      return Response.json(
        { error: "Request demo API is temporarily unavailable." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
  },
};
