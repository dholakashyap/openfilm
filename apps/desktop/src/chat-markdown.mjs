// @ts-check
import { Marked } from 'marked';

/** A file above this is shown as written: formatting one would hold the app's main process up. */
export const MAX_MARKDOWN = 2 * 1024 * 1024;

const escape = (/** @type {string} */ text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** Where a link in the file may lead: a web page, a mail, a place in the page. A path is the project's, and the preview
 * shows one file. @param {string} href */
const reachable = (href) => /^(?:https?:\/\/|mailto:|#)/i.test(href) && !/[\x00-\x20\x7f]/.test(href);

/* HTML in the file is text here, so nothing in it becomes an element, an attribute or a script. */
const markdown = new Marked({ gfm: true }).use({
  renderer: {
    html: ({ text }) => escape(text),
    link({ href, tokens }) {
      const words = this.parser.parseInline(tokens);
      return reachable(href) ? `<a href="${escape(href)}" rel="noreferrer">${words}</a>` : words;
    },
    /* the page loads no picture: its words, which lead to it when it is on the web */
    image({ href, text }) {
      const words = `[${escape(text || href)}]`;
      return reachable(href) ? `<a href="${escape(href)}" rel="noreferrer">${words}</a>` : words;
    },
  },
});

/** A Markdown file as a page without scripts or pictures, with a link to the file as written (`/raw`).
 * @param {string} text @param {string} name @param {{ source: string, language: string }} words */
export function markdownPage(text, name, { source, language }) {
  /* a file's settings (front matter) would read as a line and a heading */
  const settings = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  const body = `${settings ? `<pre><code>${escape(settings[1] ?? '')}</code></pre>` : ''}${markdown.parse(text.slice(settings?.[0].length ?? 0), { async: false })}`;
  return `<!doctype html><html lang="${escape(language)}"><meta charset="utf-8"><title>${escape(name)}</title>
<style>
:root{color-scheme:light dark}
body{font:15px/1.6 system-ui;margin:0 auto;max-width:800px;padding:24px 32px 64px;overflow-wrap:anywhere}
nav{text-align:end;font-size:13px}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.6em 0 .6em}h1{font-size:1.8em}h2{font-size:1.4em}h3{font-size:1.15em}h4,h5,h6{font-size:1em}
pre,code{font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;background:color-mix(in srgb,currentColor 8%,transparent);border-radius:4px}
code{padding:.1em .3em}pre{padding:12px 16px;overflow:auto;overflow-wrap:normal}pre code{padding:0;background:none}
blockquote{margin-inline:0;padding-inline-start:16px;border-inline-start:3px solid color-mix(in srgb,currentColor 25%,transparent);opacity:.8}
table{border-collapse:collapse;display:block;overflow:auto}th,td{border:1px solid color-mix(in srgb,currentColor 25%,transparent);padding:6px 12px}
hr{border:0;border-top:1px solid color-mix(in srgb,currentColor 25%,transparent)}
li:has(>input),li:has(>p>input){list-style:none}li input{margin-inline:-1.4em .4em}
</style>
<nav><a href="/raw">${escape(source)}</a></nav>
<main>
${body}</main></html>`;
}
