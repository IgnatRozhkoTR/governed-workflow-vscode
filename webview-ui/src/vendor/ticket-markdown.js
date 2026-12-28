// ═══════════════════════════════════════════════
//  TICKET → MARKDOWN
// ═══════════════════════════════════════════════
// Self-contained: needs only the standard DOMParser, never the page or panel globals, so other
// clients can reuse it. The Markdown it returns contains no raw HTML: tags are translated to
// Markdown or shown as literal text. Links written in Markdown still need the renderer's sanitiser.
var TicketMarkdown = (function() {
  'use strict';

  var SHORT_VALUE_MAX = 120;
  var ITEM_LINE_MAX = 160;
  var MAX_HEADING_LEVEL = 6;
  var MAX_XML_DEPTH = 200;
  var EMPTY_VALUE = '—';
  var HARD_BREAK = '  \n';
  var STASH_OPEN = '\uE000';
  var STASH_CLOSE = '\uE001';
  var NODE = { ELEMENT: 1, TEXT: 3, CDATA: 4, INSTRUCTION: 7, COMMENT: 8 };

  var BLOCK_TAGS = ['blockquote', 'center', 'details', 'div', 'dd', 'dl', 'dt', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'hr', 'li', 'ol', 'p', 'pre', 'summary', 'table', 'ul'];
  var TABLE_PART_TAGS = ['caption', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr'];
  var INLINE_TAGS = ['a', 'abbr', 'b', 'br', 'code', 'del', 'em', 'font', 'i', 'img', 'ins', 'kbd', 'mark', 's',
    'small', 'span', 'strike', 'strong', 'sub', 'sup', 'tt', 'u'];
  var HTML_TAGS = BLOCK_TAGS.concat(TABLE_PART_TAGS, INLINE_TAGS);
  // Roots that mean "Markdown or HTML", not a tracker export, unless an XML declaration says otherwise.
  var HTML_ROOTS = HTML_TAGS.concat(['body', 'button', 'embed', 'form', 'head', 'html', 'iframe', 'input', 'math',
    'object', 'script', 'style', 'svg', 'video']);
  var EMPHASIS_MARKERS = { b: '**', strong: '**', summary: '**', i: '*', em: '*', del: '~~', s: '~~', strike: '~~' };

  var HTML_TAG_SOURCE = '\\/?(?:' + HTML_TAGS.join('|') + ')(?:\\s(?:"[^"]*"|\'[^\']*\'|[^<>"\'])*)?\\/?>';
  var HTML_TAG = new RegExp('<' + HTML_TAG_SOURCE, 'i');
  var NON_HTML_LT = new RegExp('<(?!' + HTML_TAG_SOURCE + ')', 'gi');
  var HTML_DOCUMENT = new RegExp('^<(?:' + BLOCK_TAGS.join('|') + ')[\\s>][\\s\\S]*<\\/(?:' + BLOCK_TAGS.join('|') + ')>$', 'i');
  var INLINE_MARKDOWN = /`[^`]+`|\*\*[^*]+\*\*|\]\(/;
  var ENTITY_AMP = /&(?=#?\w+;)/g;
  var URL_SPLIT = /(https?:\/\/[^\s<>"'\\]+)/i;
  var LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s/;

  // ─── Text helpers ───

  function includes(list, value) { return list.indexOf(value) !== -1; }

  function children(node) { return Array.prototype.slice.call(node.childNodes); }

  function elementChildren(node) {
    return children(node).filter(function(child) { return child.nodeType === NODE.ELEMENT; });
  }

  function isText(node) { return node.nodeType === NODE.TEXT || node.nodeType === NODE.CDATA; }

  function tagOf(el) { return el.nodeName.toLowerCase(); }

  function humanise(name) {
    var words = name.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2').replace(/[_.\-]+/g, ' ').trim().split(/\s+/);
    var label = words.map(function(word) {
      return word.length > 1 && word === word.toUpperCase() ? word : word.toLowerCase();
    }).join(' ');
    return label ? label.charAt(0).toUpperCase() + label.slice(1) : name;
  }

  function escapeLiteral(text) {
    return text.split(URL_SPLIT).map(function(part, index) {
      if (index % 2) return part;
      return part.replace(/[\\`*\[\]|~]/g, '\\$&')
        .replace(/_/g, function(underscore, at) {
          return /\w/.test(part.charAt(at - 1)) && /\w/.test(part.charAt(at + 1)) ? underscore : '\\_';
        })
        .replace(ENTITY_AMP, '&amp;')
        .replace(/</g, '&lt;');
    }).join('');
  }

  function escapeLineStart(line) {
    return line.replace(/^(\s*)([#>+\-=])/, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2');
  }

  function literalInline(text) {
    return escapeLiteral(text.replace(/\s+/g, ' ').trim()) || EMPTY_VALUE;
  }

  function fence(text, language) {
    var longestRun = (text.match(/`+/g) || []).reduce(function(max, run) { return Math.max(max, run.length); }, 2);
    var marker = '`'.repeat(longestRun + 1);
    return marker + (language || '') + '\n' + text.replace(/^\n+|\s+$/g, '') + '\n' + marker;
  }

  function codeSpan(text) {
    var code = text.replace(/\s+/g, ' ').trim();
    if (!code) return '';
    var longestRun = (code.match(/`+/g) || []).reduce(function(max, run) { return Math.max(max, run.length); }, 0);
    var marker = '`'.repeat(longestRun + 1);
    var pad = longestRun ? ' ' : '';
    return marker + pad + code + pad + marker;
  }

  function wrap(marker, text) {
    var parts = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
    return parts[2] ? parts[1] + marker + parts[2] + marker + parts[3] : text;
  }

  function listItem(marker, body) {
    var indent = ' '.repeat(marker.length + 1);
    return marker + ' ' + body.split('\n').map(function(line, index) {
      return index && line ? indent + line : line;
    }).join('\n');
  }

  function joinItemBlocks(blocks) {
    return blocks.reduce(function(joined, block) {
      if (!joined) return block;
      return joined + (/^(?:-|1\.) /.test(block) ? '\n' : '\n\n') + block;
    }, '');
  }

  // Text that starts right after its opening tag has an unindented first line, so the rest decides the
  // indent, except after a list marker, where the indentation is the nesting.
  function dedent(text) {
    var lines = text.replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '').split('\n');
    var isFirstLineFlush = /^\S/.test(lines[0]);
    if (isFirstLineFlush && LIST_LINE.test(lines[0])) return lines.join('\n');
    var indents = lines.slice(isFirstLineFlush ? 1 : 0)
      .filter(function(line) { return line.trim(); })
      .map(function(line) { return /^[ \t]*/.exec(line)[0].length; });
    var indent = indents.reduce(function(min, value) { return Math.min(min, value); }, Infinity);
    if (!indent || indent === Infinity) return lines.join('\n');
    return lines.map(function(line, index) {
      return index || !isFirstLineFlush ? line.slice(indent) : line;
    }).join('\n');
  }

  // ─── Code protection ───
  // Code is set aside before tags are touched, so `<b>` in a snippet stays code.

  function createStash() {
    var entries = [];
    return {
      put: function(markdown) {
        entries.push(markdown);
        return STASH_OPEN + (entries.length - 1) + STASH_CLOSE;
      },
      restore: function restore(text) {
        return text.replace(/([ \t]*)\uE000(\d+)\uE001/g, function(token, indent, index) {
          return indent + restore(entries[Number(index)]).split('\n').join('\n' + indent);
        });
      }
    };
  }

  function stashFences(text, stash) {
    var out = [];
    var open = null;
    text.split('\n').forEach(function(line) {
      var marker = /^( *)(`{3,}|~{3,})(.*)$/.exec(line);
      if (!open) {
        if (marker && !(marker[2].charAt(0) === '`' && marker[3].indexOf('`') !== -1)) {
          open = { indent: marker[1], marker: marker[2], lines: [line.slice(marker[1].length)] };
        } else {
          out.push(line);
        }
        return;
      }
      open.lines.push(line.indexOf(open.indent) === 0 ? line.slice(open.indent.length) : line);
      var closes = marker && marker[2].charAt(0) === open.marker.charAt(0) &&
        marker[2].length >= open.marker.length && !marker[3].trim();
      if (closes) {
        out.push(open.indent + stash.put(open.lines.join('\n')));
        open = null;
      }
    });
    if (open) out.push(open.indent + stash.put(open.lines.concat(open.marker).join('\n')));
    return out.join('\n');
  }

  function stashIndentedCode(text, stash) {
    var out = [];
    var code = [];
    var isInList = false;
    var isAfterBlank = true;
    function flush() {
      if (!code.length) return;
      var trailing = [];
      while (!code[code.length - 1].trim()) trailing.push(code.pop());
      out.push(stash.put(fence(code.map(function(line) { return line.replace(/^(?: {4}|\t)/, ''); }).join('\n'))));
      out = out.concat(trailing);
      code = [];
    }
    text.split('\n').forEach(function(line) {
      var isBlank = !line.trim();
      if (code.length ? isBlank || /^(?: {4}|\t)/.test(line) : !isInList && isAfterBlank && !isBlank && /^(?: {4}|\t)/.test(line)) {
        code.push(line);
        return;
      }
      flush();
      if (LIST_LINE.test(line)) isInList = true;
      else if (/^\S/.test(line) && isAfterBlank) isInList = false;
      isAfterBlank = isBlank;
      out.push(line);
    });
    flush();
    return out.join('\n');
  }

  function stashPreBlocks(text, stash) {
    var openTag = /<pre(?:\s[^<>]*)?>/gi;
    var closeTag = /<\/pre>/gi;
    var out = '';
    var position = 0;
    var open;
    while ((open = openTag.exec(text))) {
      closeTag.lastIndex = openTag.lastIndex;
      if (!closeTag.exec(text)) break;
      out += text.slice(position, open.index) + '\n\n' +
        stash.put(fence(parseHtml(text.slice(open.index, closeTag.lastIndex)).textContent)) + '\n\n';
      position = openTag.lastIndex = closeTag.lastIndex;
    }
    return out + text.slice(position);
  }

  function stashCode(text, stash) {
    return stashIndentedCode(stashPreBlocks(stashFences(text, stash), stash), stash)
      .replace(/(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])+?(?<!`)\1(?!`)/g, stash.put);
  }

  // ─── HTML (and mixed XML content) → Markdown ───

  function parseHtml(html) {
    return new DOMParser().parseFromString('<!DOCTYPE html><body>' + html, 'text/html').body;
  }

  // sourceFormat 'markdown' keeps text as Markdown; 'html' and 'xml' text is literal and gets escaped.
  function createTreeConverter(sourceFormat) {
    var isLiteral = sourceFormat !== 'markdown';

    function textMarkdown(node) {
      if (!isLiteral) return node.nodeValue.replace(ENTITY_AMP, '&amp;').replace(/</g, '&lt;');
      var isInHtml = sourceFormat === 'html' || includes(HTML_TAGS, tagOf(node.parentNode));
      var text = isInHtml ? node.nodeValue.replace(/[ \t\r\n\f]+/g, ' ') : node.nodeValue.replace(/[ \t]*\r?\n[ \t]*/g, '\n');
      return escapeLiteral(text);
    }

    function inlineChildren(node) { return children(node).map(inline).join(''); }

    function linkMarkdown(el) {
      var label = inlineChildren(el).replace(/\s+/g, ' ').trim();
      var href = (el.getAttribute('href') || '').trim();
      if (!href) return label;
      if (!/^(?:https?:|mailto:)/i.test(href)) return label + ' (' + literalInline(href) + ')';
      return '[' + (label || literalInline(href)) + '](' + encodeUrl(href) + ')';
    }

    function imageMarkdown(el) {
      var alt = literalInline(el.getAttribute('alt') || 'image');
      var src = (el.getAttribute('src') || '').trim();
      if (/^https?:/i.test(src)) return '![' + alt + '](' + encodeUrl(src) + ')';
      return '*Image:* ' + alt + (src && !/^data:/i.test(src) ? ' (' + literalInline(src) + ')' : '');
    }

    function inline(node) {
      if (isText(node)) return textMarkdown(node);
      if (node.nodeType !== NODE.ELEMENT) return nodeNote(node);
      var tag = tagOf(node);
      if (tag === 'br') return HARD_BREAK;
      if (tag === 'a') return linkMarkdown(node);
      if (tag === 'img') return imageMarkdown(node);
      if (includes(['code', 'kbd', 'tt'], tag)) return codeSpan(node.textContent);
      if (Object.prototype.hasOwnProperty.call(EMPHASIS_MARKERS, tag)) return wrap(EMPHASIS_MARKERS[tag], inlineChildren(node));
      if (includes(INLINE_TAGS, tag)) return inlineChildren(node);
      if (includes(HTML_TAGS, tag)) return ' ' + inlineChildren(node) + ' ';
      var details = attributeSummary(node);
      return '*' + escapeLiteral(humanise(node.nodeName)) + ':* ' + inlineChildren(node) + (details ? ' (' + details + ')' : '');
    }

    function paragraph(text) {
      if (!isLiteral) return text.replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '');
      return text.trim().split('\n').map(function(line, index, lines) {
        var isHardBreak = / {2}$/.test(line) && index < lines.length - 1;
        return escapeLineStart(line.trim()) + (isHardBreak ? '  ' : '');
      }).join('\n').replace(/\n(?:[ \t]*\n)+/g, '\n\n');
    }

    function listMarkdown(el) {
      var isOrdered = tagOf(el) === 'ol';
      var items = children(el).filter(function(child) { return child.nodeType === NODE.ELEMENT || (isText(child) && child.nodeValue.trim()); });
      return items.map(function(item, index) {
        var isItem = item.nodeType === NODE.ELEMENT && tagOf(item) === 'li';
        var body = isItem ? joinItemBlocks(blocks(item)) : (elementBlock(item) || paragraph(inline(item)));
        return listItem(isOrdered ? (index + 1) + '.' : '-', body);
      }).join('\n');
    }

    function tableMarkdown(el) {
      var rows = Array.prototype.filter.call(el.getElementsByTagName('*'), function(node) {
        return tagOf(node) === 'tr' && node.closest('table') === el;
      }).map(function(row) {
        return elementChildren(row).map(function(cell) {
          return inline(cell).replace(/\s+/g, ' ').trim().replace(/\\?\|/g, '\\|');
        });
      });
      if (!rows.length) return blocks(el).join('\n\n');
      var width = rows.reduce(function(max, row) { return Math.max(max, row.length); }, 1);
      var lines = rows.map(function(row) { return '| ' + row.concat(Array(width - row.length).fill('')).join(' | ') + ' |'; });
      lines.splice(1, 0, '|' + ' --- |'.repeat(width));
      var caption = elementChildren(el).filter(function(child) { return tagOf(child) === 'caption'; }).map(inlineChildren).join(' ').trim();
      return (caption ? caption + '\n\n' : '') + lines.join('\n');
    }

    function elementBlock(node) {
      if (node.nodeType !== NODE.ELEMENT) return null;
      var tag = tagOf(node);
      if (!includes(BLOCK_TAGS, tag)) return null;
      if (/^h[1-6]$/.test(tag)) return '#'.repeat(Number(tag.charAt(1))) + ' ' + inlineChildren(node).replace(/\s+/g, ' ').trim();
      if (tag === 'hr') return '---';
      if (tag === 'pre') return fence(node.textContent);
      if (tag === 'ul' || tag === 'ol') return listMarkdown(node);
      if (tag === 'table') return tableMarkdown(node);
      if (tag === 'summary') return paragraph(inline(node));
      if (tag === 'blockquote') return blocks(node).join('\n\n').replace(/^/gm, '> ');
      return blocks(node).join('\n\n');
    }

    function blocks(parent) {
      var out = [];
      var run = '';
      function push(block) { if (block.trim()) out.push(block); }
      function flush() { push(paragraph(run)); run = ''; }
      children(parent).forEach(function(child) {
        var block = elementBlock(child);
        if (block === null) {
          run += inline(child);
        } else {
          flush();
          push(block);
        }
      });
      flush();
      return out;
    }

    return blocks;
  }

  function encodeUrl(url) {
    return url.replace(/[\s()<>\\]/g, function(char) { return '%' + char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'); });
  }

  // Markdown that may contain HTML → Markdown without raw HTML.
  function withoutHtml(text) {
    if (HTML_DOCUMENT.test(text.trim())) {
      return createTreeConverter('html')(parseHtml(text.trim().replace(NON_HTML_LT, '&lt;'))).join('\n\n');
    }
    var stash = createStash();
    var markdown = stashCode(text.replace(/[\uE000\uE001]/g, '\uFFFD'), stash)
      .replace(/<((?:https?:\/\/|mailto:)[^\s<>]+)>/gi, '$1')
      .replace(NON_HTML_LT, '&lt;');
    if (markdown.indexOf('<') !== -1) markdown = createTreeConverter('markdown')(parseHtml(markdown)).join('\n\n');
    return stash.restore(markdown);
  }

  // ─── XML tree → Markdown ───

  function attributes(el) {
    return Array.prototype.filter.call(el.attributes, function(attr) { return !/^xmlns(?::|$)/.test(attr.name); })
      .map(function(attr) { return { label: escapeLiteral(humanise(attr.name)), value: literalInline(attr.value) }; });
  }

  function attributeSummary(el) {
    return attributes(el).map(function(attr) { return attr.label + ': ' + attr.value; }).join(', ');
  }

  function labelledLine(label, value) { return '**' + label + ':** ' + value; }

  function nodeNote(node) {
    if (node.nodeType === NODE.COMMENT) return '*XML comment:* ' + literalInline(node.nodeValue);
    if (node.nodeType === NODE.INSTRUCTION) return '*XML instruction:* ' + literalInline(node.nodeName + ' ' + node.nodeValue);
    return '';
  }

  function isShortText(text) {
    var value = text.trim();
    return value.length <= SHORT_VALUE_MAX && value.indexOf('\n') === -1 && !HTML_TAG.test(value) && !INLINE_MARKDOWN.test(value);
  }

  // The one-line form of an element, or null when it needs a section of its own.
  function compactValue(el) {
    if (!children(el).every(isText) || !isShortText(el.textContent)) return null;
    var details = attributeSummary(el);
    if (details.length > SHORT_VALUE_MAX) return null;
    if (!el.textContent.trim()) return details || EMPTY_VALUE;
    return literalInline(el.textContent) + (details ? ' (' + details + ')' : '');
  }

  function isRichText(el) {
    var elements = elementChildren(el);
    if (!elements.length) return false;
    var hasOwnText = children(el).some(function(child) { return isText(child) && child.nodeValue.trim(); });
    if (hasOwnText) return true;
    var tags = elements.map(tagOf);
    return tags.every(function(tag) { return includes(HTML_TAGS, tag); }) &&
      tags.some(function(tag) { return tag === 'br' || includes(BLOCK_TAGS, tag); });
  }

  function siblingRuns(el) {
    var runs = [];
    children(el).forEach(function(child) {
      if (isText(child)) return;
      var last = runs[runs.length - 1];
      if (last && child.nodeType === NODE.ELEMENT && last[0].nodeName === child.nodeName) last.push(child);
      else runs.push([child]);
    });
    return runs;
  }

  // <labels><label/><label/></labels> or <customFields><field/><field/></customFields>: the wrapper already names its items.
  function isPluralWrapper(el, runs) {
    if (runs.length !== 1 || runs[0].length < 2) return false;
    var stem = runs[0][0].nodeName.toLowerCase().replace(/y$/, '');
    var stemAt = el.nodeName.toLowerCase().lastIndexOf(stem);
    return stem.length >= 3 && stemAt !== -1 && el.nodeName.length - stemAt - stem.length <= 3;
  }

  function heading(level, name) {
    return '#'.repeat(Math.min(level, MAX_HEADING_LEVEL)) + ' ' + escapeLiteral(humanise(name));
  }

  function joinLines(lines, isInList) {
    if (!lines.length) return [];
    var joined = lines.join(' · ');
    return [isInList && joined.length <= ITEM_LINE_MAX ? joined : lines.join(HARD_BREAK)];
  }

  function leafBlocks(el, lines, isInList) {
    var notes = children(el).filter(function(child) { return !isText(child); }).map(nodeNote);
    var text = children(el).filter(isText).map(function(child) { return child.nodeValue; }).join('');
    return joinLines(lines.concat(notes), isInList).concat(text.trim() ? withoutHtml(dedent(text)) : []);
  }

  function bulletList(values) {
    return values.map(function(value) { return listItem('-', escapeLineStart(value)); }).join('\n');
  }

  function numberedList(run, level) {
    return run.map(function(item, index) {
      return listItem((index + 1) + '.', joinItemBlocks(elementBlocks(item, level, true)) || EMPTY_VALUE);
    }).join('\n');
  }

  // One-line values come before the sections: Markdown cannot close a section, so a value placed
  // after one would read as part of it.
  function branchBlocks(el, lines, level, isInList) {
    var runs = siblingRuns(el);
    var isLabelled = attributes(el).length > 0 || !isPluralWrapper(el, runs);
    var shortLists = [];
    var sections = [];
    runs.forEach(function(run) {
      if (run[0].nodeType !== NODE.ELEMENT) {
        lines.push(nodeNote(run[0]));
        return;
      }
      var name = run[0].nodeName;
      var values = run.map(compactValue);
      var isCompact = values.every(function(value) { return value !== null; });
      if (isCompact && run.length === 1) {
        lines.push(labelledLine(escapeLiteral(humanise(name)), values[0]));
      } else if (isCompact) {
        if (isLabelled) shortLists.push('**' + escapeLiteral(humanise(name)) + ':**');
        shortLists.push(bulletList(values));
      } else {
        if (isLabelled) sections.push(heading(level, name));
        sections = sections.concat(run.length === 1 ? elementBlocks(run[0], level + 1, isInList) : numberedList(run, level + 1));
      }
    });
    return joinLines(lines, isInList).concat(shortLists, sections);
  }

  function elementBlocks(el, level, isInList) {
    var lines = attributes(el).map(function(attr) { return labelledLine(attr.label, attr.value); });
    if (isRichText(el)) return joinLines(lines, isInList).concat(createTreeConverter('xml')(el));
    if (!elementChildren(el).length) return leafBlocks(el, lines, isInList);
    return branchBlocks(el, lines, level, isInList);
  }

  function xmlDocumentMarkdown(doc) {
    return children(doc).reduce(function(out, node) {
      if (node.nodeType !== NODE.ELEMENT) return out.concat(nodeNote(node) || []);
      return out.concat(heading(1, node.nodeName), elementBlocks(node, 2, false));
    }, []).join('\n\n');
  }

  // ─── Format detection ───

  // Splits the prolog off without parsing it. A DOCTYPE with an internal subset can declare entities,
  // so such text never reaches the XML parser.
  function readProlog(text) {
    var prolog = /^(?:\s+|<\?[\s\S]*?\?>|<!--[\s\S]*?-->)*/.exec(text)[0];
    var rest = text.slice(prolog.length);
    var doctype = /^<!DOCTYPE\s+([^\s\[>]+)[^\[>]*([\[>])/i.exec(rest);
    return {
      hasDeclaration: /^<\?xml[\s?]/i.test(text),
      hasInternalSubset: !!doctype && doctype[2] === '[',
      doctypeName: doctype ? doctype[1].toLowerCase() : '',
      body: doctype ? rest.slice(doctype[0].length) : rest,
      withoutDoctype: doctype ? prolog + rest.slice(doctype[0].length) : text
    };
  }

  function isXml(prolog) {
    if (prolog.hasDeclaration) return true;
    if (prolog.doctypeName) return prolog.doctypeName !== 'html';
    var root = /^<([\p{L}_][\p{L}\p{N}_:.\-]*)(?=[\s\/>])/u.exec(prolog.body);
    if (!root || includes(HTML_ROOTS, root[1].toLowerCase())) return false;
    return prolog.body.indexOf('</' + root[1]) !== -1 || /^<[^<>]*>\s*<[\p{L}_]/u.test(prolog.body) || /^<[^<>]*\/>\s*$/.test(prolog.body);
  }

  function parseXml(text) {
    var doc;
    try {
      doc = new DOMParser().parseFromString(text, 'application/xml');
    } catch (e) {
      return null; // Some DOMParser implementations throw on malformed input instead of returning <parsererror>.
    }
    return doc.documentElement && !doc.getElementsByTagName('parsererror').length ? doc : null;
  }

  function isDeeperThan(root, limit) {
    var level = [root];
    for (var depth = 0; level.length; depth++) {
      if (depth >= limit) return true;
      level = level.reduce(function(next, el) { elementChildren(el).forEach(function(child) { next.push(child); }); return next; }, []);
    }
    return false;
  }

  function rawXml(text, notice) {
    return { format: 'xml', notice: notice, markdown: fence(text, 'xml') };
  }

  // Returns { format: 'markdown' | 'xml', notice: null | 'malformed' | 'entities' | 'too_deep', markdown }.
  // With a notice, markdown is the untouched source in one fenced code block.
  function convert(source) {
    var text = String(source || '').replace(/\r\n?/g, '\n');
    var trimmed = text.trim();
    var prolog = readProlog(trimmed);
    if (!isXml(prolog)) return { format: 'markdown', notice: null, markdown: withoutHtml(text) };
    if (prolog.hasInternalSubset) return rawXml(trimmed, 'entities');
    var doc = parseXml(prolog.withoutDoctype);
    if (!doc) return rawXml(trimmed, 'malformed');
    if (isDeeperThan(doc.documentElement, MAX_XML_DEPTH)) return rawXml(trimmed, 'too_deep');
    return { format: 'xml', notice: null, markdown: xmlDocumentMarkdown(doc) };
  }

  return { convert: convert };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = TicketMarkdown;
