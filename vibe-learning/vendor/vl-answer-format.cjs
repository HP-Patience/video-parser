// The browser previews these blocks; the local service saves the same format.
(() => {
  const semantic = typeof require === 'function' ? require('./vl-semantic-diagrams.cjs') : window.vlSemanticDiagrams;
  const kinds = new Set(['tree', 'web', 'flow', 'sequence', 'compare', 'cause', 'analogy', 'layers', 'instance', 'timeline', 'scale', 'steps', 'draw', 'formula']);
  const str = (v) => typeof v === 'string' && v.trim();
  function scan(text) {
    const objs = [];
    let depth = 0, start = -1, inStr = false, escaped = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inStr = false;
      } else if (ch === '"' && depth > 0) inStr = true;
      else if (ch === '{') { if (depth === 0) start = i; depth++; }
      else if (ch === '}' && depth > 0 && --depth === 0) {
        try { objs.push(JSON.parse(text.slice(start, i + 1))); } catch { /* Skip a malformed block. */ }
        start = -1;
      }
    }
    return { objs, tail: depth > 0 ? start : -1 };
  }
  function toBlocks(objs, raw) {
    const blocks = [];
    for (const o of objs) {
      if (!o || typeof o !== 'object') continue;
      if (o.t === 'text' && str(o.md)) blocks.push({ t: 'text', md: o.md });
      else if (o.t === 'view' && (kinds.has(o.kind) || o.format === 'semantic')) {
        if (o.format === 'semantic') {
          const checked = semantic?.validateView(o);
          if (checked?.valid) blocks.push(o);
          else blocks.push({ t: 'text', md: (str(o.alt) || str(o.title) || '') + '（这张图暂时无法绘制。）' });
        } else if (o.kind !== 'sequence') blocks.push(o);
      }
      else if (o.t === 'saved' && str(o.path)) blocks.push({ t: 'saved', path: o.path, note: String(o.note || '') });
    }
    if (!blocks.length && str(raw)) blocks.push({ t: 'text', md: raw.trim() });
    return blocks;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { scan, toBlocks };
  else window.vlAnswerFormat = { scan, toBlocks };
})();
