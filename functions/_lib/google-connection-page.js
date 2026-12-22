const escapeHtml = value => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

// A direct entry to the existing OAuth connection flow. No client script,
// remote assets, new scopes, or changes to the application frontend are needed.
export function googleConnectionPage({authorizeUrl = null} = {}) {
  if (authorizeUrl) {
    const url = new URL(authorizeUrl);
    if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth') {
      throw new Error('Unexpected Google authorization address.');
    }
  }
  const action = authorizeUrl
    ? `<a class="button" href="${escapeHtml(authorizeUrl)}">Continue to Google</a>`
    : '<form method="post" action="/api/oauth/google/connect"><input type="hidden" name="continue" value="1"><button type="submit">Prepare Google connection</button></form>';
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect a Google mailbox · Sendar</title>
<style>body{margin:0;background:#f7f8fa;color:#17191d;font:16px/1.6 Arial,sans-serif}main{max-width:36rem;margin:8vh auto;padding:2rem}h1{font-size:1.75rem;line-height:1.2}button,.button{display:inline-block;margin:1rem 0;padding:.75rem 1.25rem;border:1px solid #70757a;border-radius:.4rem;background:#fff;color:#202124;font:600 1rem/1.5 Arial,sans-serif;text-decoration:none;cursor:pointer}button:hover,.button:hover{background:#eef2ff}a:focus-visible,button:focus-visible{outline:3px solid #1237e8;outline-offset:4px}a{color:#1739be}footer{margin-top:2rem;font-size:.875rem}nav{display:flex;gap:1rem;flex-wrap:wrap}@media(max-width:480px){main{margin:2vh auto;padding:1.5rem}}</style></head>
<body><main><h1>Connect a mailbox with Google</h1>
<p>Connect a mailbox you own or are authorized to manage using Sendar’s existing Gmail API connection.</p>
<p>Google will ask permission to read, compose, send and manage email for the account you choose. The connection uses the same Gmail permissions already requested by Sendar.</p>
<p>Connecting does not send an email. Existing messages, sender limits and campaigns are preserved.</p>
${action}
<p><a href="/sendar/#page=Accounts">Return to Sendar</a></p>
<footer><nav aria-label="Legal and support"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/sendar/delete-account">Account deletion</a><a href="/support">Support</a></nav><p>Sendar is an independent service and is not affiliated with Google.</p></footer>
</main></body></html>`, {headers:{
    'Content-Type':'text/html; charset=utf-8',
    'Cache-Control':'no-store',
    'Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff',
    'X-Frame-Options':'DENY',
    'Vary':'Cookie'
  }});
}
