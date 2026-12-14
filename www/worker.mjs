export default {
  async fetch(request, env) {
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
    if (upstream.pathname !== "/api" && !upstream.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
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
