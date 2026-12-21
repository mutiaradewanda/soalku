const gatewayPath = "/api/soalku-gateway";
const pathParameter = "__soalku_api_path";

function errorResponse(status, code, message) {
  return Response.json({ code, message }, {
    status, headers: { "Cache-Control": "no-store" },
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

    const headers = new Headers();
    for (const name of ["accept", "authorization", "content-type", "idempotency-key"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    try {
      const upstream = await fetch(backend, {
        method: request.method,
        headers,
        body: request.body ? await request.arrayBuffer() : undefined,
        redirect: "manual",
        signal: AbortSignal.timeout(15000),
      });
      if (upstream.status >= 300 && upstream.status < 400) {
        return errorResponse(502, "INVALID_BACKEND_RESPONSE", "Pengalihan dari backend SoalKu tidak didukung.");
      }
      const responseHeaders = new Headers({ "Cache-Control": "no-store" });
      for (const name of ["content-type", "content-disposition", "retry-after", "www-authenticate"]) {
        const value = upstream.headers.get(name);
        if (value) responseHeaders.set(name, value);
      }
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    } catch (error) {
      const status = error?.name === "TimeoutError" ? 504 : 502;
      return errorResponse(status, "BACKEND_UNAVAILABLE", "Server SoalKu belum dapat dihubungi. Coba lagi nanti.");
    }
  },
};
