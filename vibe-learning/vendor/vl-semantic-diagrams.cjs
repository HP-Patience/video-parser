// 浏览器和首页缩略图使用同一份布局代码，坐标不写回学习记录。
(() => {
  const layout = typeof module !== 'undefined' && module.exports ? require('./dagre.min.cjs') : window.dagre;
  const mermaidKinds = new Set(['er', 'class', 'state']);
  const kinds = new Set(['flow', 'sequence', 'tree', 'compare', ...mermaidKinds]);
  const classEdges = { inherits: '--|>', implements: '..|>', association: '-->', dependency: '..>', composition: '*--', aggregation: 'o--' };
  const plainLabel = s => typeof s === 'string' && !!s.trim() && /^[\p{L}\p{M}\p{N} _.,，。()（）、+\-]{1,60}$/u.test(s);
  const str = (v) => typeof v === 'string' && v.trim();
  const list = (v) => Array.isArray(v) ? v : [];
  const id = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(v) ? v : '';
  const label = (v) => str(v?.label) || str(v?.name) || '';

  function validateView(view) {
    const errors = [];
    const data = view?.data;
    if (!view || view.t !== 'view' || view.format !== 'semantic') errors.push('必须是 semantic view');
    if (!kinds.has(view?.kind)) errors.push(`不支持的语义图类型：${view?.kind || ''}`);
    if (!data || typeof data !== 'object' || Array.isArray(data)) errors.push('data 必须是对象');
    if (errors.length) return { valid: false, errors };

    const nodes = list(data.nodes);
    if (nodes.length > 32 || list(data.edges).length > 64 || list(data.rows).length > 32) return { valid: false, errors: ['图太大，请拆成几张图'] };
    const ids = new Set();
    if (view.kind !== 'compare' && !nodes.length) errors.push('nodes 不能为空');
    for (const node of nodes) {
      if (!id(node?.id)) errors.push('每个 node 都要有合法 id');
      else if (ids.has(node.id)) errors.push(`node id 重复：${node.id}`);
      else ids.add(node.id);
      if (!label(node)) errors.push(`node ${node?.id || ''} 缺少 label`);
    }
    if (mermaidKinds.has(view.kind)) {
      const edges = list(data.edges);
      if (!edges.length || edges.length > 24 || nodes.length > 16) errors.push('专业图需要 1 到 24 条关系，最多 16 个节点');
      for (const n of nodes) {
        if (!plainLabel(n?.label)) errors.push('节点名称要用简短的单行文字');
        const fields = n?.fields ?? [], members = n?.members ?? [];
        if (view.kind === 'er' && (!Array.isArray(fields) || fields.length > 12 || !fields.every(s =>
          typeof s === 'string' && s.length <= 80 && /^[A-Za-z_]\w* [\p{L}_][\p{L}\p{N}_]*(?: (?:PK|FK|UK))?$/u.test(s)))) errors.push('字段格式为类型、字段名和可选的 PK、FK 或 UK');
        if (view.kind === 'class' && (!Array.isArray(members) || members.length > 12 || !members.every(s =>
          typeof s === 'string' && s.length <= 80 && /^[+#~-]?[\p{L}_][\p{L}\p{N}_ .,()]*$/u.test(s)))) errors.push('类成员要用单行属性或方法名');
      }
      for (const e of edges) {
        if (!ids.has(e?.from) || !ids.has(e?.to)) errors.push('关系必须引用图内节点');
        if ((e?.label != null || view.kind === 'er') && !plainLabel(e?.label)) errors.push('关系名称要用简短的单行文字');
        if (view.kind === 'er' && !(typeof e?.relation === 'string' && /^(?:\|\||\|o|\}o|\}\|)(?:--|\.\.)(?:\|\||o\||o\{|\|\{)$/.test(e.relation))) errors.push('ER 关系的两端要标数量');
        if (view.kind === 'class' && !(typeof e?.relation === 'string' && Object.hasOwn(classEdges,e.relation))) errors.push('无法识别的类关系');
      }
    } else if (view.kind === 'flow' || view.kind === 'sequence') {
      const edges = list(data.edges);
      if (!edges.length) errors.push('edges 不能为空');
      for (const edge of edges) {
        if (!ids.has(edge?.from) || !ids.has(edge?.to)) errors.push(`edge 引用了不存在的节点：${edge?.from || ''} → ${edge?.to || ''}`);
        if (!str(edge?.label)) errors.push('每个 edge 都要有 label');
      }
    }
    if (view.kind === 'tree' && !errors.length) {
      const roots = nodes.filter((node) => node.parent == null || node.parent === '');
      if (roots.length !== 1) errors.push('tree 必须恰好有一个根节点');
      for (const node of nodes) if (node.parent != null && node.parent !== '' && !ids.has(node.parent)) errors.push(`tree 节点的 parent 不存在：${node.parent}`);
      for (const node of nodes) {
        const seen = new Set([node.id]);
        for (let parent = node.parent; parent; parent = nodes.find((item) => item.id === parent)?.parent) {
          if (seen.has(parent)) { errors.push(`tree 存在循环引用：${node.id}`); break; }
          seen.add(parent);
        }
      }
    }
    if (view.kind === 'compare') {
      const items = list(data.items);
      const rows = list(data.rows);
      if (items.length < 2 || items.length > 4) errors.push('compare 的 items 必须有 2 到 4 项');
      if (!items.every((item) => str(label(item)))) errors.push('compare 的每一项都要有 label');
      if (!rows.length) errors.push('compare 的 rows 不能为空');
      for (const row of rows) if (!str(row?.aspect) || !Array.isArray(row.values) || row.values.length !== items.length) errors.push(`compare 行「${row?.aspect || ''}」的 values 数量不正确`);
    }
    if (list(data.steps).length > 16) errors.push('steps 不能超过 16 步');
    return { valid: errors.length === 0, errors };
  }

  function treeFromNodes(nodes) {
    const byId = new Map(nodes.map((node) => [node.id, { id: node.id, name: label(node), note: str(node.explain) ? node.explain.trim() : '', children: [] }]));
    let root;
    for (const node of nodes) {
      const current = byId.get(node.id);
      if (node.parent) byId.get(node.parent)?.children.push(current);
      else root = current;
    }
    return root;
  }

  function normalizeView(view) {
    const result = { ...view };
    const data = view.data || {};
    if (view.kind === 'flow' || view.kind === 'sequence') {
      result.kind = 'flow';
      result.semanticKind = view.kind;
      result.actors = list(data.nodes).map((node) => ({ id: node.id, name: label(node), note: str(node.explain) ? node.explain.trim() : '' }));
      result.steps = list(data.edges).map((edge) => ({ from: edge.from, to: edge.to, title: edge.label, body: edge.explain || '' }));
    } else if (view.kind === 'tree') {
      result.root = treeFromNodes(list(data.nodes));
    } else if (view.kind === 'compare') {
      result.items = list(data.items).map((item) => ({ name: label(item), note: item.explain || '' }));
      result.rows = list(data.rows).map((row) => ({ aspect: row.aspect, values: row.values }));
      result.bottom = data.conclusion || data.bottom || '';
    }
    return result;
  }

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (ctx) ctx.font = '14px "Microsoft YaHei", sans-serif';
  // Node 生成首页缩略图时没有浏览器字体，按全角字保守估算。
  const measure = s => ctx ? ctx.measureText(s).width : Array.from(s).length * 15;
  function wrap(value, limit) {
    const result = [];
    for (const paragraph of String(value ?? '').split(/\r?\n/)) {
      let line = '';
      for (const char of paragraph) {
        if (line && measure(line + char) > limit) { result.push(line); line = ''; }
        line += char;
      }
      result.push(line);
    }
    return result;
  }
  const text = (lines, x, y, cls = '') => lines.map((s,i) => !s ? '' :
    `<text x="${x}" y="${y + (i - (lines.length - 1) / 2) * 21 + 5}" text-anchor="middle" class="${cls}">${esc(s)}</text>`).join('');
  const marker = '<defs><marker id="semantic-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--accent,#346ac5)"/></marker></defs>';
  const arrow = d => `<path d="${d}" fill="none" stroke="var(--accent,#346ac5)" stroke-width="1.6" marker-end="url(#semantic-arrow)"/>`;
  function nodeSize(n, maxWidth) {
    const title = wrap(label(n), maxWidth - 24);
    const note = str(n.explain) ? wrap(n.explain, maxWidth - 24) : [];
    const width = Math.max(80, Math.ceil(Math.max(...title.concat(note).map(measure))) + 24);
    return { title, note, width, height: (title.length + note.length) * 21 + 22 };
  }
  function box({x,y,width,height,title,note}) {
    return `<g class="semantic-node"><rect x="${x-width/2}" y="${y-height/2}" width="${width}" height="${height}" rx="8" fill="var(--accent-soft,#edf4ff)" stroke="var(--accent,#346ac5)"/>` +
      text(title,x,y-note.length*10.5) + text(note,x,y+title.length*10.5,'semantic-note') + '</g>';
  }

  function graph(view, width, horizontal) {
    const {nodes,edges} = view.data;
    const tree = view.kind === 'tree';
    const g = new layout.graphlib.Graph({multigraph:true}).setGraph({
      rankdir:horizontal?'LR':'TB', marginx:10, marginy:14, nodesep:18, ranksep:36, edgesep:22,
    });
    const nodeWidth = tree ? Math.min(230, (width-38)/2) : Math.min(196, width-24);
    for (const n of nodes) g.setNode('v'+n.id,nodeSize(n,nodeWidth));
    if (tree) {
      for (const n of nodes) if (n.parent) g.setEdge('v'+n.parent,'v'+n.id,{});
    } else edges.forEach((e,i) => {
      const lines = wrap(e.label, Math.min(170,width/2-32));
      g.setEdge('v'+e.from,'v'+e.to, {lines, width: Math.ceil(Math.max(...lines.map(measure))) + 8,
        height:lines.length*21, labelpos:horizontal?'l':'r', labeloffset:8}, String(i));
    });
    layout.layout(g);
    const bounds = g.graph();
    if (horizontal && bounds.width > width) return graph(view,width,false);
    let body = marker;
    for (const id of g.edges()) {
      const e = g.edge(id);
      body += arrow('M'+e.points.map(p=>`${p.x},${p.y}`).join('L'));
      if (e.lines) body += text(e.lines,e.x,e.y,'semantic-edge-label');
    }
    for (const id of g.nodes()) body += box(g.node(id));
    return {width:bounds.width,height:bounds.height,body};
  }

  // 同一对参与者可多次往返。每条消息独占一行，顺序以输入为准。
  function sequence({nodes,edges}, available) {
    const width = Math.max(nodes.length*108, Math.min(available, nodes.length*225));
    const lane = width/nodes.length;
    const actors = nodes.map((n,i) => ({...nodeSize(n,lane-16),x:lane*(i+.5)}));
    const top = Math.max(...actors.map(a=>a.height))+12;
    let y = top+12, messages = '';
    for (const e of edges) {
      const x1 = actors[nodes.findIndex(n=>n.id===e.from)].x;
      const x2 = actors[nodes.findIndex(n=>n.id===e.to)].x;
      const lines = wrap(e.label, Math.max(lane-12,Math.abs(x1-x2)-12));
      const mid = (x1+x2)/2;
      const labelWidth = Math.max(...lines.map(measure)) + 8;
      messages += `<rect x="${mid-labelWidth/2}" y="${y}" width="${labelWidth}" height="${lines.length*21}" fill="var(--sheet,white)"/>`;
      messages += text(lines,mid,y+lines.length*10.5,'semantic-edge-label');
      y += lines.length*21+7;
      messages += arrow(`M${x1} ${y}`+(x1===x2?'h32v14h-32':`H${x2}`));
      y += x1===x2 ? 36 : 22;
    }
    const body = marker + actors.map(a=>box({...a,y:top-a.height/2})+
      `<path d="M${a.x} ${top}V${y}" stroke="var(--ink-3,#8897ac)" stroke-dasharray="4 4"/>`).join('') + messages;
    return {width,height:y+6,body};
  }

  function compare(data, available) {
    const width = Math.max(available, (data.items.length+1)*74);
    const cell = (width-4)/(data.items.length+1);
    const rows = [['',...data.items.map(label)],...data.rows.map(r=>[r.aspect,...r.values])];
    let body = '', y = 2;
    rows.forEach((row,i)=>{
      const cells = row.map(value=>wrap(value,cell-16));
      const height = Math.max(...cells.map(lines=>lines.length))*21+18;
      cells.forEach((lines,j)=>{
        const x = 2+j*cell;
        const color = i===0?'var(--accent-soft,#edf4ff)':j===0?'var(--paper,#f3f5f8)':'var(--sheet,white)';
        body += `<g class="semantic-node"><rect x="${x}" y="${y}" width="${cell}" height="${height}" fill="${color}" stroke="var(--rule,#ccd4dd)"/>`+text(lines,x+cell/2,y+height/2)+'</g>';
      });
      y += height;
    });
    const conclusion = data.conclusion || data.bottom;
    if (conclusion) {
      const lines = wrap(conclusion,width-24);
      body += text(lines,width/2,y+12+lines.length*10.5);
      y += lines.length*21+24;
    }
    return {width,height:y+2,body};
  }

  // 只从受限的教学数据拼语句。节点用内部编号，不把输入当 Mermaid 指令。
  function mermaidSource(view) {
    if (!mermaidKinds.has(view?.kind) || !validateView(view).valid) return '';
    const {kind, data: {nodes, edges}} = view;
    const lines = [{er:'erDiagram', class:'classDiagram', state:'stateDiagram-v2'}[kind]];
    const ids = new Map(nodes.map((node,i) => [node.id, 'V'+i]));
    for (const node of nodes) {
      const key = ids.get(node.id);
      const name = `${key}["${node.label}"]`;
      if (kind === 'state') lines.push(`state "${node.label}" as ${key}`);
      if (kind === 'class') {
        lines.push(`class ${name}`);
        for (const member of node.members ?? []) lines.push(`${key} : ${member}`);
      }
      if (kind === 'er') {
        if (node.fields?.length) lines.push(`${name} {`, ...node.fields, '}');
        else lines.push(name);
      }
    }
    for (const e of edges) {
      const arrow = kind === 'er' ? e.relation : kind === 'class' ? classEdges[e.relation] : '-->';
      const suffix = kind === 'er' ? ` : "${e.label}"` : e.label ? ` : ${e.label}` : '';
      lines.push(`${ids.get(e.from)} ${arrow} ${ids.get(e.to)}${suffix}`);
    }
    return lines.join('\n');
  }

  const scriptUrl = typeof document !== 'undefined' && document.currentScript?.src;
  let loading, engine;
  function prepareMermaid() {
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('mermaid.min.js', scriptUrl).href;
      script.onload = () => resolve(window.mermaid);
      script.onerror = () => reject(new Error('Mermaid 未加载'));
      document.head.append(script);
    }).then(async m => {
      m.initialize({startOnLoad:false, securityLevel:'strict', htmlLabels:false, theme:'base',
        state:{nodeSpacing:16},
        themeVariables:{fontSize:'14px',fontFamily:'Microsoft YaHei, sans-serif'}});
      // 先加载解析器，之后同步画图，让标记和备注定位时能读到图里的文字。
      await Promise.all(['erDiagram\nA ||--o{ B : owns', 'classDiagram\nA --> B', 'stateDiagram-v2\nA --> B'].map(s => m.prepare(s)));
      engine = m;
    }).catch(error => { loading = null; throw error; });
    return loading;
  }

  // 将 Mermaid 13 的图内颜色映射到学习页变量，导出时也能复用原有的颜色替换。
  function professionalSvg(view) {
    const source = mermaidSource(view);
    if (!source || !engine) return '';
    const {svg} = engine.renderSync(source);
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    if (root.localName !== 'svg') return '';
    root.removeAttribute('style');
    root.setAttribute('font-family', 'Microsoft YaHei, sans-serif');
    root.setAttribute('font-size', '14');
    const colors = {
      mb:'var(--accent-soft,#edf4ff)', sbg:'var(--accent-soft,#edf4ff)',
      nb:'var(--accent,#346ac5)', l:'var(--accent,#346ac5)', trc:'var(--accent,#346ac5)', ah:'var(--accent,#346ac5)',
      ro:'var(--sheet,white)', re:'var(--paper,#f3f5f8)', emf:'var(--sheet,white)',
      eel:'var(--sheet,white)', ceb:'var(--sheet,white)', seb:'var(--sheet,white)', sw:'1.5',
    };
    for (const el of root.querySelectorAll('*')) {
      el.removeAttribute('filter');
      for (const attr of ['fill','stroke','stroke-width']) {
        const token = /^var\(--_(\w+)\)$/.exec(el.getAttribute(attr) || '');
        if (token) el.setAttribute(attr, colors[token[1]] || 'var(--ink,#20242b)');
      }
    }
    return new XMLSerializer().serializeToString(root);
  }

  function renderSvg(view, available = 600) {
    if (mermaidKinds.has(view?.kind)) return professionalSvg(view);
    if (!validateView(view).valid) return '';
    const width = Math.max(200,Math.min(720,Math.floor(available)));
    const drawing = view.kind==='sequence' ? sequence(view.data,width) : view.kind==='compare' ? compare(view.data,width) : graph(view,width,view.kind==='flow');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(drawing.width)} ${Math.ceil(drawing.height)}" font-family="Microsoft YaHei,sans-serif" font-size="14" fill="var(--ink,#20242b)" role="img" aria-label="${esc(view.alt || view.title || view.kind)}">${drawing.body}</svg>`;
  }

  const api = { kinds, mermaidKinds, mermaidSource, prepareMermaid, validateView, normalizeView, renderSvg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.vlSemanticDiagrams = api;
})();
