import { guides } from "./guides.mjs";

const origin = "https://sendar.com.de";
const brand = "/approved-assets/assets/uploaded-sendar-mark-BiT6CeLF.png";
const description = "Practical Sendar guides for managing Gmail contacts, resuming manual scouting and measuring where messages arrive.";
const published = "2026-12-22";
const styles = `
*{box-sizing:border-box}
body{margin:0;background:#fff;color:#18233c;font:18px/1.68 system-ui,sans-serif}
header,footer,main{max-width:800px;margin:auto;padding:0 24px}
nav,footer,.logo,.meta,.stats{display:flex;align-items:center;justify-content:space-between;gap:12px}
nav,footer{padding-block:22px;border-bottom:1px solid #dae2ef;font-size:16px}
.logo{font-weight:700;font-size:24px;letter-spacing:-1px;color:inherit}
nav a,footer a,.entry{text-decoration:none}
a{color:#1237e8;text-underline-offset:4px}a:hover{text-decoration:underline}a:focus-visible{outline:3px solid #1237e8;outline-offset:4px}
main{margin:clamp(32px,6vw,78px) auto}
h1,h2{letter-spacing:-.04em;line-height:1.15;text-wrap:balance}
h1{font-size:clamp(32px,5vw,50px);margin:14px 0 22px}
h2{font-size:clamp(24px,3vw,30px);margin:42px 0 12px}
p{margin:12px 0 20px}
.intro{font-size:clamp(19px,2vw,22px);line-height:1.5;color:#40516c}
small,figcaption{font-size:14px;color:#1237e8;font-weight:650}
.meta,.source,footer{font-size:15px;color:#52627a}
.meta{padding:10px 0 24px;border-bottom:1px solid #dae2ef}
.entry{display:block;padding:25px 0;border-top:1px solid #dae2ef;color:inherit}
.entry h2{margin:8px 0}.entry p{margin:0;color:#40516c}
.entry:hover{text-decoration:none}.entry:hover h2{color:#1237e8}
li{margin-bottom:12px}ol,ul{padding-left:24px}
figure{margin:28px 0;background:#f1f5ff;border-radius:18px;padding:clamp(14px,3vw,26px)}
figure p{font-size:16px;margin-bottom:0}
.stats{margin-top:16px;gap:4px}.stats span{font-size:13px;flex:1}.stats b{display:block;font-size:26px;font-variant-numeric:tabular-nums}
.bar{background:linear-gradient(to right,#1237e8 70%,#b95514 70% 90%,#77859b 90%);height:12px;border-radius:8px;margin-top:18px}
table{border-collapse:collapse;font-size:clamp(13px,2vw,16px);width:100%;text-align:left;margin-top:12px;overflow-wrap:anywhere;table-layout:fixed}
td,th{padding:9px 5px;border-top:1px solid #cdd8ed}th:first-child{width:40%}
code{overflow-wrap:anywhere;font-size:.9em;background:#edf1f8}
footer{border-top:1px solid #dae2ef;flex-wrap:wrap}
@media(prefers-color-scheme:dark){body{background:#101625;color:#f0f5ff}a,small,figcaption,.entry:hover h2{color:#9ebaff}.intro,.entry p,.meta,.source,footer{color:#bfcee6}figure,code{background:#1b2842}nav,footer,.entry,td,th,.meta{border-color:#344765}}
`;

export function render(guide) {
  const path = guide ? "/guides/" + guide.slug : "/guides";
  const title = guide?.title ?? "Sendar email guides";
  const summary = guide?.summary ?? description;
  const publisher = { "@type": "Organization", name: "Sendar", url: origin + "/" };
  const schema = {
    "@context": "https://schema.org",
    "@type": guide ? "Article" : "CollectionPage",
    name: title, url: origin + path, description: summary, publisher,
    ...(guide && { headline: title, datePublished: published, author: publisher, mainEntityOfPage: origin + path }),
  };
  const more = guides.filter(item => item !== guide).map(item => `
    <a class="entry" href="/guides/${item.slug}">
      <small>${item.topic}</small><h2>${item.title}</h2><p>${item.summary}</p>
    </a>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}${guide ? " | Sendar" : ""}</title>
<meta name="description" content="${summary}">
<link rel="canonical" href="${origin + path}"><link rel="icon" href="${brand}">
<meta property="og:type" content="${guide ? "article" : "website"}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${summary}">
<meta property="og:url" content="${origin + path}">
<script type="application/ld+json">${JSON.stringify(schema)}</script><style>${styles}</style></head>
<body><header><nav><a class="logo" href="/"><img src="${brand}" width="36" height="36" alt="">Sendar</a>
<a href="${guide ? "/guides" : "/"}">${guide ? "All guides" : "Home"}</a></nav></header>
<main>${guide ? "<article><small>" + guide.topic + "</small>" : ""}
<h1>${title}</h1><p class="intro">${summary}</p>
${guide ? `<div class="meta">By Sendar <time datetime="${published}">December 22, 2026</time></div>
${guide.body}</article><h2>More guides</h2>` : ""}
${more}</main><footer><a href="/">Sendar</a><a href="/guides">Email guides</a></footer></body></html>`;
}
