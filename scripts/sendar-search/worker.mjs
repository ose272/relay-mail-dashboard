import { guides } from "./guides.mjs";
import { render } from "./render.mjs";

const origin = "https://sendar.com.de";
const pages = new Map([
  ["/guides", ["text/html", render()]],
  ...guides.map(guide => ["/guides/" + guide.slug, ["text/html", render(guide)]]),
]);
const documents = new Map([
  ...pages,
  ["/robots.txt", ["text/plain", `User-agent: *
Allow: /
Disallow: /api/
Disallow: /app/
Disallow: /m/
Disallow: /admin/
Sitemap: ${origin}/sitemap.xml
`]],
  ["/sitemap.xml", ["application/xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${origin}/</loc></url>
${Array.from(pages.keys(), path => "  <url><loc>" + origin + path + "</loc></url>").join("\n")}
</urlset>
`]],
]);

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.origin === origin && url.pathname.endsWith("/") && pages.has(url.pathname.slice(0, -1))) {
      return Response.redirect(origin + url.pathname.slice(0, -1), 301);
    }
    const document = documents.get(url.pathname);
    if (url.origin !== origin || !document || !["GET", "HEAD"].includes(request.method)) {
      return fetch(request);
    }
    const [type, body] = document;
    return new Response(request.method === "HEAD" ? null : body, {
      headers: {
        "Content-Type": type + "; charset=utf-8",
        "Cache-Control": "public, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      },
    });
  },
};
