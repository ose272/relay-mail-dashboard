const origin = "https://sendar.com.de";
const documents = new Map([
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
</urlset>
`]],
]);

export default {
  async fetch(request) {
    const url = new URL(request.url);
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
      },
    });
  },
};
