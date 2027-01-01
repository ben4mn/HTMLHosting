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

/** Puts the shim ahead of the page's own scripts without changing any other byte. */
export function injectShim(html) {
  const start = html.subarray(0, 64 * 1024).toString('latin1');
  const match = /<head(?:\s[^>]*)?>/i.exec(start) || /<html(?:\s[^>]*)?>/i.exec(start) || /<!doctype[^>]*>/i.exec(start);
  const at = match ? match.index + match[0].length : 0;
  return Buffer.concat([html.subarray(0, at), SHIM, html.subarray(at)]);
}
