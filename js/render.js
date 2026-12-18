// Markdown con [[wikilink]], ![[incorporamenti]] e #tag, sanificato.
import { marked, DOMPurify } from '../vendor/libs.js';
import { findByTitle, linkTarget } from './store.js';

marked.setOptions({ gfm: true, breaks: true });

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function transform(md) {
  // non toccare i blocchi di codice
  const chunks = md.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
  return chunks.map((c, i) => {
    if (i % 2 === 1) return c;
    c = c.replace(/(!?)\[\[([^\]\n]+?)\]\]/g, (m, bang, inner) => {
      const target = linkTarget(inner);
      const label = inner.includes('|') ? inner.split('|').slice(1).join('|') : target;
      const it = findByTitle(target);
      if (bang && it && it.type === 'photo') {
        return `<a class="embed" href="#/i/${it.id}"><img data-thumb="${esc(it.thumbKey || it.blobKey)}" alt="${esc(it.title)}"></a>`;
      }
      if (bang && it) return `<a class="embed-note" href="#/i/${it.id}">${esc(it.title)}</a>`;
      if (it) return `<a class="wl" href="#/i/${it.id}">${esc(label)}</a>`;
      return `<a class="wl missing" href="#/crea/${encodeURIComponent(target)}">${esc(label)}</a>`;
    });
    c = c.replace(/(^|[\s(])#([\p{L}\p{N}_\-/]*\p{L}[\p{L}\p{N}_\-/]*)/gu,
      (m, pre, tag) => `${pre}<a class="tag" href="#/tag/${encodeURIComponent(tag.toLowerCase())}">#${esc(tag)}</a>`);
    return c;
  }).join('');
}

export function renderMarkdown(md) {
  const html = marked.parse(transform(md || ''));
  return DOMPurify.sanitize(html, { ADD_ATTR: ['data-thumb', 'target'], ALLOW_DATA_ATTR: true });
}

// Testo semplice per le anteprime.
export function plain(md, n = 180) {
  return (md || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[\[[^\]]*\]\]/g, ' ')
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*[-*]\s+\[( |x)\]\s*/gim, m => (/x/i.test(m) ? '☑ ' : '☐ '))
    .replace(/[#>*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);
}
