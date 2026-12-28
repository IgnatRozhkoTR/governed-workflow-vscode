import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { Marked, type TokenizerAndRendererExtension } from 'marked';

export const MERMAID_SLOT_CLASS = 'gw-mermaid-slot';
// DOMPurify drops attribute values containing "-->" (SAFE_FOR_XML), which every flowchart edge has, so the source travels URI-encoded.
const MERMAID_ENCODED_ATTRIBUTE = 'data-mermaid-encoded';
export const TABLE_SCROLL_CLASS = 'gw-table-scroll';

const LANGUAGES = { bash, css, diff, go, java, javascript, json, kotlin, markdown, python, shell, sql, typescript, xml, yaml };
const SPAN_TAG_PATTERN = /<span[^>]*>|<\/span>/g;
const SPAN_CLOSE = '</span>';
const LONE_SURROGATE_PATTERN = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const REPLACEMENT_CHARACTER = '\uFFFD';

Object.entries(LANGUAGES).forEach(([name, language]) => hljs.registerLanguage(name, language));

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

// A lone "~" must stay literal so GFM never turns "~5 min ... ~10 min" into a single-tilde strikethrough (as on the web).
const literalTilde: TokenizerAndRendererExtension = {
  name: 'literalTilde',
  level: 'inline',
  start: (src) => {
    const index = src.indexOf('~');
    return index < 0 ? undefined : index;
  },
  tokenizer: (src) => (src.startsWith('~') && !src.startsWith('~~') ? { type: 'literalTilde', raw: '~', text: '~' } : undefined),
  renderer: () => '~',
};

function renderTable(header: string, body: string): string {
  return `<div class="${TABLE_SCROLL_CLASS}"><table><thead>${header}</thead>${body === '' ? '' : `<tbody>${body}</tbody>`}</table></div>`;
}

function createMarked(isMermaidEnabled: boolean): Marked {
  const instance = new Marked({ gfm: true, breaks: false });
  instance.use({
    extensions: [literalTilde],
    renderer: {
      code: (code: string, language: string | undefined) => renderCodeBlock(code, language, isMermaidEnabled),
      table: renderTable,
    },
  });
  return instance;
}

const markedWithMermaid = createMarked(true);
const markedPlain = createMarked(false);

function renderCodeBlock(code: string, language: string | undefined, isMermaidEnabled: boolean): string {
  const name = (language ?? '').trim().split(/\s+/)[0] ?? '';
  if (isMermaidEnabled && name === 'mermaid') {
    return `<div class="${MERMAID_SLOT_CLASS}" ${MERMAID_ENCODED_ATTRIBUTE}="${encodeMermaidSource(code)}"></div>`;
  }
  return `<pre class="gw-code"><code class="hljs">${highlightCode(code, name)}</code></pre>`;
}

// encodeURIComponent throws on lone surrogates, which would abort rendering of the whole markdown document.
function encodeMermaidSource(code: string): string {
  return encodeURIComponent(code.replace(LONE_SURROGATE_PATTERN, REPLACEMENT_CHARACTER));
}

export class MermaidSourceError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'MermaidSourceError';
  }
}

export function readMermaidSource(slot: Element): string {
  try {
    return decodeURIComponent(slot.getAttribute(MERMAID_ENCODED_ATTRIBUTE) ?? '');
  } catch (error) {
    throw new MermaidSourceError(error);
  }
}

export function renderMarkdown(source: string, isMermaidEnabled = true): string {
  const html = (isMermaidEnabled ? markedWithMermaid : markedPlain).parse(source, { async: false }) as string;
  return sanitizeHtml(html);
}

// Ticket text comes from outside: single newlines are breaks, raw HTML stays text, and only web and mail links survive.
const markedUntrusted = new Marked({ gfm: true, breaks: true });
markedUntrusted.use({
  extensions: [literalTilde],
  renderer: {
    html: (html: string) => escapeHtml(html),
    code: (code: string, language: string | undefined) => renderCodeBlock(code, language, false),
    table: renderTable,
  },
});

const SAFE_LINK_PATTERN = /^(?:https?:\/\/|mailto:)/i;
const WEB_URL_PATTERN = /^https?:\/\//i;

export function renderUntrustedMarkdown(source: string): string {
  // Template content is inert; a live element would request remote images before they are replaced.
  const template = document.createElement('template');
  template.innerHTML = sanitizeHtml(markedUntrusted.parse(source, { async: false }) as string);
  template.content.querySelectorAll('img').forEach(replaceImage);
  template.content.querySelectorAll('a').forEach(unwrapUnsafeLink);
  return template.innerHTML;
}

// The panel CSP blocks remote images, so a web image becomes a link to it instead of a broken picture.
function replaceImage(image: Element): void {
  const source = image.getAttribute('src') ?? '';
  const label = image.getAttribute('alt') || source;
  if (!WEB_URL_PATTERN.test(source) || image.closest('a') !== null) {
    image.replaceWith(label);
    return;
  }
  const link = document.createElement('a');
  link.setAttribute('href', source);
  link.setAttribute('rel', 'noopener noreferrer');
  link.textContent = label;
  image.replaceWith(link);
}

function unwrapUnsafeLink(link: Element): void {
  if (!SAFE_LINK_PATTERN.test(link.getAttribute('href') ?? '')) {
    link.replaceWith(...Array.from(link.childNodes));
  }
}

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'script', 'iframe'], FORBID_ATTR: ['style'] });
}

export function highlightCode(code: string, language?: string): string {
  if (language !== undefined && language !== '' && hljs.getLanguage(language) !== undefined) {
    return hljs.highlight(code, { language, ignoreIllegals: true }).value;
  }
  return escapeHtml(code);
}

export function guessLanguage(path: string): string | undefined {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  return hljs.getLanguage(extension) === undefined ? undefined : extension;
}

// hljs spans can cross line breaks; reopen them on every line so each line is valid HTML on its own.
export function splitHighlightedLines(html: string): string[] {
  const openTags: string[] = [];
  return html.split('\n').map((line) => {
    const prefix = openTags.join('');
    for (const tag of line.match(SPAN_TAG_PATTERN) ?? []) {
      if (tag === SPAN_CLOSE) {
        openTags.pop();
      } else {
        openTags.push(tag);
      }
    }
    return `${prefix}${line}${SPAN_CLOSE.repeat(openTags.length)}`;
  });
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
