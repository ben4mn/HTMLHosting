// The few screens visitors can see that aren't an uploaded page.
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `
:root{color-scheme:light dark;--bg:#f6f5f2;--ink:#1b1b1a;--dim:#65635d;--line:#cfccc4;--bad:#b3261e}
@media(prefers-color-scheme:dark){:root{--bg:#161615;--ink:#f0eee9;--dim:#a19e96;--line:#45433e;--bad:#ff8a80}}
*{box-sizing:border-box}
body{margin:0;min-height:100svh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--ink);
font:16px/1.5 system-ui,-apple-system,sans-serif}
main{width:100%;max-width:360px}h1{font-size:24px;line-height:1.2;margin:0 0 8px;font-weight:650;letter-spacing:-.01em}
p{margin:0;color:var(--dim)}form{margin-top:24px;display:grid;gap:12px}label{font-weight:550}
input,button{font:inherit;width:100%;min-height:48px;border-radius:8px;padding:0 14px}
input{background:transparent;color:inherit;border:1px solid var(--line)}
button{border:0;background:var(--ink);color:var(--bg);font-weight:600;cursor:pointer}
input:focus-visible,button:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.bad{color:var(--bad)}`;

function send(res, title, body) {
  res.set({
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'self'",
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
  });
  res.type('html').send(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${escape(title)}</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`,
  );
}

export function errorPage(res, status, title, message) {
  send(res.status(status), title, `<h1>${escape(title)}</h1><p>${escape(message)}</p>`);
}

export function passwordPage(res, row, wrong) {
  send(res, 'Password needed', `<h1>Password needed</h1><p>This page is private.</p>
<form method="post" action="/${row.slug}/~unlock"><label for="p">Password</label>
<input id="p" name="password" type="password" autocomplete="off" required autofocus${wrong ? ' aria-invalid="true" aria-describedby="e"' : ''}>
${wrong ? '<p id="e" class="bad" role="alert">That password is wrong.</p>' : ''}<button>Open page</button></form>`);
}
