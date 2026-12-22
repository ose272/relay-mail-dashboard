import bundle from "./queue.txt";
const original = "/approved-ui/assets/index-qDJKWfLU.js";
const versioned = "/approved-ui/assets/index-qDJKWfLU-queue-ada3678f.js";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.hostname !== "sendar.com.de" || !["GET", "HEAD"].includes(request.method)) {
      return fetch(request);
    }
    if (url.pathname === "/app/sending" && request.method === "GET") {
      const upstream = await fetch(request);
      if (upstream.status !== 200 || !upstream.headers.get("Content-Type")?.includes("text/html")) {
        return upstream;
      }
      const page = new HTMLRewriter().on('script[src="' + original + '"]', {
        element(tag) { tag.setAttribute("src", versioned); },
      }).transform(upstream);
      page.headers.delete("ETag");
      page.headers.delete("Last-Modified");
      page.headers.set("Cache-Control", "private, no-store");
      return page;
    }
    if (url.pathname !== original && url.pathname !== versioned) return fetch(request);
    return new Response(request.method === "HEAD" ? null : bundle, {
      headers: {
        "Content-Type": "application/javascript",
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": url.pathname === versioned ? "public, max-age=86400, immutable" : "no-store",
      },
    });
  },
};
