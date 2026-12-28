const gatewayPath = "/api/soalku-gateway";
const pathParameter = "__soalku_api_path";

function errorResponse(status, code, message, retryAfter = null) {
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (retryAfter) headers["Retry-After"] = retryAfter;
  return Response.json({ code, message }, {
    status, headers,
  });
}

function backendUrl(frontend) {
  const configured = process.env.VITE_API_BASE_URL?.trim();
  if (!configured) return null;
  try {
    const backend = new URL(configured);
    const frontendHosts = [frontend.hostname, "soalku26.vercel.app",
      process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL];
    if (backend.protocol !== "https:" || backend.username || backend.password ||
        backend.search || backend.hash || frontendHosts.includes(backend.hostname)) return null;
    return backend;
  } catch {
    return null;
  }
}

export default {
  async fetch(request) {
    const frontend = new URL(request.url);
    const backend = backendUrl(frontend);
    if (!backend) {
      return errorResponse(503, "API_NOT_CONFIGURED", "Layanan akun dan CBT belum terhubung ke server SoalKu.");
    }

    // The runtime may expose either the original pathname or the rewrite destination.
    const apiPath = frontend.pathname === gatewayPath
      ? frontend.searchParams.get(pathParameter)
      : frontend.pathname.startsWith("/api/") ? frontend.pathname.slice(5) : null;
    if (!apiPath) return errorResponse(404, "API_ROUTE_NOT_FOUND", "Rute API tidak ditemukan.");

    const apiRoot = backend.pathname.replace(/\/+$/, "") + "/api/";
    backend.pathname = apiRoot + apiPath;
    if (!backend.pathname.startsWith(apiRoot)) {
      return errorResponse(400, "INVALID_API_PATH", "Rute API tidak valid.");
    }
    frontend.searchParams.delete(pathParameter);
    backend.search = frontend.search;

    // Cookies are only needed by the session endpoints, never forwarded with ordinary API calls.
    const cookieRoute = request.method === "POST" && ["auth/login", "auth/refresh", "auth/logout"].includes(apiPath);
    if (cookieRoute) {
      const origin = request.headers.get("origin");
      if ((origin && origin !== frontend.origin) || request.headers.get("sec-fetch-site") === "cross-site") {
        return errorResponse(403, "FORBIDDEN", "Permintaan sesi lintas origin tidak diizinkan.");
      }
    }

    const headers = new Headers();
    for (const name of ["accept", "authorization", "content-type", "idempotency-key"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (cookieRoute) {
      const cookies = (request.headers.get("cookie") ?? "").split(";").map(value => value.trim());
      const refresh = cookies.filter(value => value.startsWith("soalku_refresh="));
      if (refresh.length === 1) headers.set("cookie", refresh[0]);
      const requestedWith = request.headers.get("x-requested-with");
      if (requestedWith) headers.set("x-requested-with", requestedWith);
      const sid = request.headers.get("x-soalku-session");
      if (sid) headers.set("x-soalku-session",sid);
    }
    try {
      const upstream = await fetch(backend, {
        method: request.method,
        headers,
        body: request.body ? await request.arrayBuffer() : undefined,
        redirect: "manual",
        signal: AbortSignal.timeout(55000),
      });
      if (upstream.status >= 300 && upstream.status < 400) {
        return errorResponse(502, "INVALID_BACKEND_RESPONSE", "Pengalihan dari backend SoalKu tidak didukung.");
      }
      // The API returns JSON or binary files, never HTML. A sleeping upstream
      // may return a branded loading page (even with HTTP 200). Treat it as
      // unavailable, not as an authenticated response or same-origin document.
      const mediaType = (upstream.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (mediaType === "text/html" || mediaType === "application/xhtml+xml") {
        void upstream.body?.cancel().catch(() => {});
        const status = upstream.status >= 500 ? upstream.status : 502;
        return errorResponse(status, "BACKEND_UNAVAILABLE", "Server SoalKu belum siap atau tidak dapat dihubungi. Coba lagi nanti.", upstream.headers.get("retry-after"));
      }
      const responseHeaders = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      for (const name of ["content-type", "content-disposition", "retry-after", "www-authenticate"]) {
        const value = upstream.headers.get(name);
        if (value) responseHeaders.set(name, value);
      }
      if (cookieRoute) {
        const cookies = upstream.headers.getSetCookie?.() ?? [upstream.headers.get("set-cookie")].filter(Boolean);
        for (const cookie of cookies) {
          if (cookie.startsWith("soalku_refresh=") && /;\s*HttpOnly(?:;|$)/i.test(cookie) && /;\s*Secure(?:;|$)/i.test(cookie) && /;\s*SameSite=Strict(?:;|$)/i.test(cookie) && /;\s*Path=\/api\/auth(?:;|$)/i.test(cookie) && !/;\s*Domain=/i.test(cookie)) {
            responseHeaders.append("set-cookie", cookie);
          }
        }
      }
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    } catch (error) {
      const status = error?.name === "TimeoutError" ? 504 : 502;
      return errorResponse(status, "BACKEND_UNAVAILABLE", "Server SoalKu belum dapat dihubungi. Coba lagi nanti.");
    }
  },
};
