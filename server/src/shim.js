// Browsers throw when a sandboxed page touches localStorage, sessionStorage or document.cookie, and
// plenty of generated pages do (a saved theme, say). This gives them in-memory versions instead, so
// they run but forget everything on reload.
const SHIM = Buffer.from(
  `<script>(function(){function S(){var m=new Map();return new Proxy({getItem:function(k){k=String(k);return m.has(k)?m.get(k):null},` +
  `setItem:function(k,v){m.set(String(k),String(v))},removeItem:function(k){m.delete(String(k))},clear:function(){m.clear()},` +
  `key:function(i){return Array.from(m.keys())[i]||null}},{get:function(t,k){return k==="length"?m.size:k in t?t[k]:m.get(k)},` +
  `set:function(t,k,v){m.set(String(k),String(v));return true},deleteProperty:function(t,k){m.delete(k);return true},` +
  `ownKeys:function(){return Array.from(m.keys())},getOwnPropertyDescriptor:function(t,k){return m.has(k)?` +
  `{value:m.get(k),writable:true,enumerable:true,configurable:true}:undefined}})}` +
  `["localStorage","sessionStorage"].forEach(function(n){try{window[n]}catch(e){try{Object.defineProperty(window,n,{value:S(),configurable:true})}catch(e){}}});` +
  `try{document.cookie}catch(e){var c="";try{Object.defineProperty(document,"cookie",{get:function(){return c},set:function(v){c=String(v).split(";")[0]},configurable:true})}catch(e){}}` +
  `})();document.currentScript.remove()</script>`.replace(/\n/g, ''),
);

// Only what may come before a page's own markup, so "<head>" inside a script is never mistaken for the real one.
const GAP = String.raw`(?:\s|<!--[\s\S]*?-->)*`;
const PROLOGUE = new RegExp(
  String.raw`^(?:\xEF\xBB\xBF)?${GAP}(?:<!doctype[^>]*>)?(?:${GAP}<html(?:\s[^>]*)?>)?(?:${GAP}<head(?:\s[^>]*)?>)?`, 'i');

/** Puts the shim ahead of the page's own scripts without changing any other byte. */
export function injectShim(html) {
  const utf16 = (html[0] === 0xff && html[1] === 0xfe) || (html[0] === 0xfe && html[1] === 0xff);
  if (utf16) return html;
  const at = PROLOGUE.exec(html.subarray(0, 64 * 1024).toString('latin1'))[0].length;
  return Buffer.concat([html.subarray(0, at), SHIM, html.subarray(at)]);
}
