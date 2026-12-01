// 任务详情：浮层卡片
import { icon, checkIcon } from './icons.js';
import { S, repeatText } from './store.js';
import { esc, fmtDateTime, fmtFullDate, renderMarkdown, fmtTime, WEEK_CN, startOfDay } from './util.js';
import { datePicker, menu, toast, promptDialog, confirmDialog } from './ui.js';
import { dateLabel } from './renderers.js';
import { rewardForTask, taskContext } from './rpg.js';

const PRIO_LABEL = { 0: '无优先级', 1: '低优先级', 2: '中优先级', 3: '高优先级' };
const PRIO_COLOR = { 0: 'var(--text-3)', 1: 'var(--p3)', 2: 'var(--p2)', 3: 'var(--p1)' };

export function renderDetail(card, ctx) {
  const t = S.task(ctx.selectedTaskId);
  if (!t || t.deleted) {
    card.classList.add('hidden');
    card.innerHTML = '';
    return;
  }
  card.classList.remove('hidden');
  const done = t.status === 2;
  const proj = S.project(t.projectId);
  const kids = S.children(t.id);
  const emojiOf = (name) => {
    const m = String(name || '').match(/^(\p{Extended_Pictographic}[\uFE0F]?)/u);
    return m ? m[1] : '';
  };
  const nameOf = (name) => String(name || '').replace(/^\p{Extended_Pictographic}[\uFE0F]?\s*/u, '');

  card.innerHTML = `
    <div class="dc-top">
      <div class="dc-tab${t.dueDate ? ' has-date' : ''}">
        <div class="check ${done ? 'done' : ''}${t.priority ? ' p' + t.priority : ''}" data-check
          style="${done ? 'background:var(--text-3);border-color:var(--text-3);color:#fff' : ''}">${checkIcon(11)}</div>
        <span class="dc-sep"></span>
        <div class="dc-date${dateClass(t)}" data-prop="date">${icon('calendar', 15)}${esc(dateChipText(t))}</div>
      </div>
      <span class="spacer"></span>
      <button class="icon-btn" data-prop="priority" title="优先级" style="${t.priority ? `color:${PRIO_COLOR[t.priority]}` : ''}">${icon('flagSolid', 22)}</button>
      <button class="icon-btn" data-prop="reminder" title="${t.reminders && t.reminders.length ? esc(reminderText(t)) : '提醒'}" style="${t.reminders && t.reminders.length ? 'color:var(--accent)' : ''}">${icon('bell', 18)}</button>
      <button class="icon-btn" data-act="more" title="更多">${icon('more', 18)}</button>
      <button class="icon-btn dc-x" data-act="close" title="关闭">${icon('close', 17)}</button>
    </div>
    <div class="dc-body">
      <textarea class="dc-title" rows="1" placeholder="任务标题">${esc(t.title)}</textarea>

      <div class="dc-props">
        ${t.reminders && t.reminders.length ? propRow('reminder', 'bell', { text: reminderText(t) }, '提醒') : ''}
        ${t.repeat ? propRow('repeat', 'repeat', { text: repeatText(t.repeat) }, '重复') : ''}
        ${t.tags && t.tags.length ? propRow('tags', 'tag', { text: t.tags.map((g) => '#' + g).join(' ') }, '标签') : ''}
        ${
          !(t.reminders && t.reminders.length) && !t.repeat && !(t.tags && t.tags.length)
            ? `<div class="prop-row" data-act="add-prop"><span class="p-ico">${icon('plus', 15)}</span><span class="p-val muted">添加提醒、重复、标签</span></div>`
            : ''
        }
      </div>

      <div class="dc-block">
        <div class="dc-block-head">
          <span>子任务</span>
          ${kids.length ? `<span>${kids.filter((k) => k.status === 2).length}/${kids.length}</span>` : ''}
          <span class="spacer"></span>
          <button class="icon-btn" data-act="add-sub" style="width:22px;height:22px">${icon('plus', 15)}</button>
        </div>
        <div class="sub-list">
          ${kids.map((k) => `<div class="sub-item${k.status === 2 ? ' done' : ''}" data-sub="${k.id}">
              <div class="check" data-subcheck style="${k.status === 2 ? 'background:var(--text-3);border-color:var(--text-3);color:#fff' : ''}">${checkIcon(9)}</div>
              <div class="sub-title" data-subedit>${esc(k.title)}</div>
              <button class="row-more" data-subdel style="opacity:0">${icon('close', 13)}</button>
            </div>`).join('')}
          <div class="sub-add">${icon('plus', 14)}<input data-subadd placeholder="添加子任务" /></div>
        </div>
      </div>

      <div class="dc-block">
        <div class="dc-block-head">
          <span>备注</span>
          <span class="spacer"></span>
          <div class="seg" data-mdseg style="padding:2px">
            <button class="${ctx.mdPreview ? '' : 'on'}" data-md="edit" style="height:22px;padding:0 8px;font-size:12px">编辑</button>
            <button class="${ctx.mdPreview ? 'on' : ''}" data-md="preview" style="height:22px;padding:0 8px;font-size:12px">预览</button>
          </div>
        </div>
        <div data-mdbox></div>
      </div>

      <div class="dc-meta">
        ${done
          ? `<span>完成于 ${esc(fmtDateTime(t.completedTime))}</span>`
          : (() => {
            const rw = rewardForTask(t, taskContext(S.state, t));
            const bits = [`+${rw.xp} XP`, `+${rw.gold} 金币`];
            if (rw.complexity) bits.push(`难度加成 +${rw.complexity}`);
            if (rw.weight !== 1) bits.push(`清单 ${rw.weight}x`);
            return `<span class="dc-rpg">完成可得 ${bits.join(' · ')}</span>`;
          })()}
        <span>创建于 ${esc(fmtDateTime(t.createdTime))}</span>
      </div>
    </div>
    <div class="dc-foot">
      <button class="dc-list" data-prop="project">
        <span>${emojiOf(proj && proj.name) || `<span class="p-dot" style="background:${proj ? proj.color : '#4772FA'};margin:0"></span>`}</span>
        <span>${esc(proj ? nameOf(proj.name) : '收集箱')}</span>
      </button>
      <span class="spacer"></span>
      <button class="icon-btn dc-font" data-act="font" title="字号">A</button>
      <button class="icon-btn" data-act="comment" title="评论">${icon('comment', 17)}</button>
      <button class="icon-btn" data-act="more" title="更多">${icon('more', 17)}</button>
    </div>`;

  /* 标题 */
  const ta = card.querySelector('.dc-title');
  const autosize = (el) => { el.style.height = 'auto'; el.style.height = Math.max(25, el.scrollHeight) + 'px'; };
  autosize(ta);
  ta.addEventListener('input', () => {
    autosize(ta);
    const v = ta.value;
    const patch = { title: v };
    if (v.trim()) patch.draft = false;
    S.updateTask(t.id, patch, { reason: 'quiet' });
    ctx.refreshList();
  });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ta.blur(); } });

  /* 完成 */
  card.querySelector('[data-check]').addEventListener('click', () => {
    const res = ctx.toggleTask(t.id);
    if (res && res.repeated) toast('已完成，下次：' + fmtFullDate(res.next));
  });

  /* 属性 */
  card.querySelectorAll('[data-prop]').forEach((row) => {
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      const p = row.dataset.prop;
      if (p === 'date') openDatePicker(row, t, ctx);
      if (p === 'priority') openPriority(row, t, ctx);
      if (p === 'reminder') openReminder(row, t, ctx);
      if (p === 'repeat') openRepeat(row, t, ctx);
      if (p === 'tags') openTags(row, t, ctx);
      if (p === 'project') openProject(row, t, ctx);
    });
  });

  card.querySelector('[data-act="add-prop"]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    menu(e.currentTarget, [
      { label: '设置提醒', icon: 'bell', onClick: () => openReminder(e.currentTarget, t, ctx) },
      { label: '设置重复', icon: 'repeat', onClick: () => openRepeat(e.currentTarget, t, ctx) },
      { label: '添加标签', icon: 'tag', onClick: () => openTags(e.currentTarget, t, ctx) }
    ]);
  });

  /* 子任务 */
  card.querySelectorAll('[data-sub]').forEach((row) => {
    const kid = S.task(row.dataset.sub);
    if (!kid) return;
    row.querySelector('[data-subcheck]').addEventListener('click', (e) => {
      e.stopPropagation();
      S.toggleTask(kid.id);
      ctx.refreshAll();
    });
    const label = row.querySelector('[data-subedit]');
    label.addEventListener('click', () => {
      const input = document.createElement('input');
      input.value = kid.title;
      label.replaceWith(input);
      input.focus();
      input.select();
      const commit = () => {
        const v = input.value.trim();
        if (v) S.updateTask(kid.id, { title: v });
        else S.removeTask(kid.id);
        ctx.refreshAll();
      };
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') input.blur();
        if (e.key === 'Escape') ctx.refreshAll();
      });
    });
    const del = row.querySelector('[data-subdel]');
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      S.removeTask(kid.id);
      ctx.refreshAll();
    });
    row.addEventListener('mouseenter', () => (del.style.opacity = '1'));
    row.addEventListener('mouseleave', () => (del.style.opacity = '0'));
  });

  const subAdd = card.querySelector('[data-subadd]');
  subAdd.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const v = subAdd.value.trim();
    if (!v) return;
    S.addTask({ title: v, parentId: t.id, projectId: t.projectId });
    subAdd.value = '';
    ctx.refreshAll();
    setTimeout(() => card.querySelector('[data-subadd]')?.focus(), 30);
  });
  card.querySelector('[data-act="add-sub"]').onclick = () => card.querySelector('[data-subadd]')?.focus();

  /* 备注 */
  renderNotes(card, t, ctx);

  /* 底部 */
  card.querySelector('[data-act="font"]').onclick = (e) =>
    menu(e.currentTarget, [
      { label: '小号字', checked: S.settings.detailFont === 's', onClick: () => { S.settings.detailFont = 's'; S.touch(); applyFont(); } },
      { label: '默认', checked: !S.settings.detailFont || S.settings.detailFont === 'm', onClick: () => { S.settings.detailFont = 'm'; S.touch(); applyFont(); } },
      { label: '大号字', checked: S.settings.detailFont === 'l', onClick: () => { S.settings.detailFont = 'l'; S.touch(); applyFont(); } }
    ], { align: 'right' });
  card.querySelector('[data-act="comment"]').onclick = () => toast('本地版没有评论功能');
  const applyFont = () => {
    card.dataset.font = S.settings.detailFont || 'm';
  };
  applyFont();
  card.querySelectorAll('[data-act="more"]').forEach((button) => {
    button.onclick = (e) => detailMoreMenu(e.currentTarget, t, ctx);
  });
  card.querySelector('[data-act="close"]').onclick = () => ctx.closeTask();
}

/* 详情底部「…」的完整菜单（对齐原版） */
function detailMoreMenu(anchor, t, ctx) {
  const items = [
    { label: '添加子任务', icon: 'list', onClick: () => cardFocusSub(ctx) },
    { label: t.pinnedTime ? '取消置顶' : '置顶', icon: 'arrowUp', onClick: () => { S.updateTask(t.id, { pinnedTime: t.pinnedTime ? null : Date.now() }); ctx.refreshAll(); } },
    { label: '放弃', icon: 'close', onClick: () => ctx.exitTask(t.id, 'blocks', () => S.removeTask(t.id), true) },
    { label: '标签', icon: 'tag', sub: true, onClick: (a) => openTags(a, t, ctx) },
    { label: '上传附件', icon: 'folder', onClick: () => toast('本地版不支持附件') },
    { label: '开始专注', icon: 'timer', sub: true, onClick: () => { S.settings.pomodoroTaskId = t.id; ctx.setView({ type: 'smart', id: 'pomodoro' }); } },
    { sep: true },
    { label: '任务动态', icon: 'refresh', onClick: () => toast('本地版暂不记录操作历史') },
    { label: '保存为模板', icon: 'note', onClick: () => { S.settings.templates = S.settings.templates || []; S.settings.templates.push({ title: t.title, content: t.content, priority: t.priority }); S.touch(); toast('已保存为模板'); } },
    { label: '创建副本', icon: 'plus', onClick: () => ctx.duplicateTask(t.id) },
    { label: '复制链接', icon: 'external', onClick: () => { navigator.clipboard?.writeText(`dida://task/${t.id}`); toast('已复制任务链接'); } },
    { label: '打开便签', icon: 'layout', onClick: () => toast('本地版没有桌面便签') },
    { label: '转换为笔记', icon: 'note', onClick: () => toast('本地版不支持笔记类型') },
    { sep: true },
    { label: '导出', icon: 'download', onClick: () => exportTask(t) },
    { label: '打印', icon: 'printer', onClick: () => window.print() },
    { sep: true },
    { label: '删除', icon: 'trash', danger: true, onClick: async () => {
      if (await confirmDialog({ title: '删除任务', message: `确定删除「${t.title}」？可以在垃圾桶中找回。`, okText: '删除', danger: true })) {
        ctx.deleteTask(t.id);
      }
    } }
  ];
  menu(anchor, items, { align: 'right', width: 176 });
}

function exportTask(t) {
  const lines = [`# ${t.title}`, ''];
  if (t.dueDate) lines.push(`- 日期：${fmtDateTime(t.dueDate)}`);
  if (t.priority) lines.push(`- 优先级：${['', '低', '中', '高'][t.priority]}`);
  if (t.tags && t.tags.length) lines.push(`- 标签：${t.tags.map((x) => '#' + x).join(' ')}`);
  lines.push('', t.content || '');
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${t.title.replace(/[/\\?%*:|"<>]/g, '-')}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('已导出 Markdown');
}

function cardFocusSub(ctx) {
  const el = document.querySelector('.dc-body [data-subadd]');
  if (el) el.focus();
}

function dateClass(t) {
  if (!t.dueDate) return '';
  const d = new Date(t.dueDate);
  const diff = Math.round((startOfDay(d) - startOfDay()) / 86400000);
  if (diff < 0) return ' overdue';
  if (diff === 0) return ' today';
  return '';
}

function dateChipText(t) {
  if (!t.dueDate) return '日期与提醒';
  const d = new Date(t.dueDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today) / 86400000);
  const rel = diff === 0 ? '今天' : diff === 1 ? '明天' : diff === -1 ? '昨天' : `周${'日一二三四五六'[d.getDay()]}`;
  const time = t.allDay ? '全天' : `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${d.getMonth() + 1}月${d.getDate()}日, ${rel}, ${time}`;
}

function propRow(key, ico, value, placeholder) {
  return `<div class="prop-row" data-prop="${key}">
    <span class="p-ico">${icon(ico, 16)}</span>
    <span class="p-val ${value ? '' : 'muted'}" ${value && value.color ? `style="color:${value.color}"` : ''}>${value ? esc(value.text) : esc(placeholder)}</span>
  </div>`;
}

function reminderText(t) {
  const at = t.reminders[0].at;
  if (!t.dueDate) return fmtDateTime(at);
  const diff = Math.round((t.dueDate - at) / 60000);
  if (diff === 0) return '准时提醒';
  if (diff < 0) return fmtDateTime(at);
  if (diff < 60) return `提前 ${diff} 分钟`;
  if (diff < 1440) return `提前 ${Math.round(diff / 60)} 小时`;
  return `提前 ${Math.round(diff / 1440)} 天`;
}

function renderNotes(card, t, ctx) {
  const box = card.querySelector('[data-mdbox]');
  const seg = card.querySelector('[data-mdseg]');
  const preview = ctx.mdPreview && !!(t.content || '').trim();

  const paint = () => {
    if (preview) {
      box.innerHTML = `<div class="md-view selectable">${renderMarkdown(t.content)}</div>`;
      box.querySelector('.md-view').addEventListener('click', () => {
        ctx.mdPreview = false;
        renderNotes(card, t, ctx);
        card.querySelector('.md-editor')?.focus();
      });
    } else {
      box.innerHTML = `<textarea class="md-editor" placeholder="支持 Markdown，写点细节…">${esc(t.content || '')}</textarea>`;
      const ta = box.querySelector('.md-editor');
      ta.addEventListener('input', () => S.updateTask(t.id, { content: ta.value }, { reason: 'quiet' }));
    }
    seg.querySelectorAll('[data-md]').forEach((b) => {
      b.classList.toggle('on', (b.dataset.md === 'preview') === preview);
      b.onclick = () => {
        ctx.mdPreview = b.dataset.md === 'preview';
        renderNotes(card, t, ctx);
      };
    });
  };
  paint();
}

/* ------------------------------ 弹出层 ------------------------------ */
function openDatePicker(anchor, t, ctx) {
  datePicker(anchor, {
    value: t.dueDate,
    allDay: t.allDay,
    onPick: (ts, allDay) => {
      const patch = { dueDate: ts, allDay };
      if (!ts) patch.reminders = [];
      S.updateTask(t.id, patch);
      ctx.refreshAll();
    }
  });
}

function openPriority(anchor, t, ctx) {
  menu(anchor, [
    { label: '高优先级', icon: 'flag', checked: t.priority === 3, onClick: () => { S.updateTask(t.id, { priority: 3 }); ctx.refreshAll(); } },
    { label: '中优先级', icon: 'flag', checked: t.priority === 2, onClick: () => { S.updateTask(t.id, { priority: 2 }); ctx.refreshAll(); } },
    { label: '低优先级', icon: 'flag', checked: t.priority === 1, onClick: () => { S.updateTask(t.id, { priority: 1 }); ctx.refreshAll(); } },
    { label: '无优先级', icon: 'minus', checked: t.priority === 0, onClick: () => { S.updateTask(t.id, { priority: 0 }); ctx.refreshAll(); } }
  ]);
}

function openReminder(anchor, t, ctx) {
  const opts = [
    { label: '准时', min: 0 },
    { label: '提前 5 分钟', min: 5 },
    { label: '提前 30 分钟', min: 30 },
    { label: '提前 1 小时', min: 60 },
    { label: '提前 1 天', min: 1440 }
  ];
  const items = [];
  if (t.dueDate) {
    for (const o of opts) {
      items.push({
        label: o.label, icon: 'bell',
        onClick: () => {
          S.updateTask(t.id, { reminders: [{ id: 'r' + Date.now(), at: t.dueDate - o.min * 60000 }] });
          ctx.refreshAll();
          toast('已设置提醒');
        }
      });
    }
  } else {
    items.push({ label: '1 小时后提醒', icon: 'bell', onClick: () => {
      S.updateTask(t.id, { reminders: [{ id: 'r' + Date.now(), at: Date.now() + 3600000 }] });
      ctx.refreshAll();
      toast('已设置 1 小时后提醒');
    } });
    items.push({ label2: '设置任务日期后可按提前量提醒' });
  }
  items.push({ label: '自定义时间…', icon: 'clock', onClick: () => openReminderCustom(anchor, t, ctx) });
  if (t.reminders && t.reminders.length)
    items.push({ label: '移除提醒', icon: 'close', danger: true, onClick: () => { S.updateTask(t.id, { reminders: [] }); ctx.refreshAll(); } });
  menu(anchor, items);
}

function openReminderCustom(anchor, t, ctx) {
  const el = anchor && anchor.isConnected ? anchor : document.querySelector('.dc-top') || document.body;
  const cur = t.reminders && t.reminders[0] ? t.reminders[0].at : Date.now() + 3600000;
  datePicker(el, {
    value: cur,
    allDay: false,
    onPick: (ts) => {
      if (!ts) return;
      S.updateTask(t.id, { reminders: [{ id: 'r' + Date.now(), at: ts }] });
      ctx.refreshAll();
      toast('已设置提醒');
    }
  });
}

function openRepeat(anchor, t, ctx) {
  const set = (rule) => { S.updateTask(t.id, { repeat: rule }); ctx.refreshAll(); };
  menu(anchor, [
    { label: '不重复', icon: 'minus', checked: !t.repeat, onClick: () => set(null) },
    { label: '每天', icon: 'repeat', checked: t.repeat && t.repeat.freq === 'DAILY', onClick: () => set({ freq: 'DAILY', interval: 1 }) },
    { label: '每个工作日', icon: 'repeat', checked: t.repeat && t.repeat.freq === 'WEEKDAY', onClick: () => set({ freq: 'WEEKDAY' }) },
    { label: '每周', icon: 'repeat', checked: t.repeat && t.repeat.freq === 'WEEKLY' && !(t.repeat.byDay || []).length,
      onClick: () => set({ freq: 'WEEKLY', interval: 1, byDay: [new Date(t.dueDate || Date.now()).getDay()] }) },
    { label: '每月', icon: 'repeat', checked: t.repeat && t.repeat.freq === 'MONTHLY', onClick: () => set({ freq: 'MONTHLY', interval: 1 }) },
    { label: '每年', icon: 'repeat', checked: t.repeat && t.repeat.freq === 'YEARLY', onClick: () => set({ freq: 'YEARLY', interval: 1 }) },
    { sep: true },
    { label: '自定义（每周多天）…', icon: 'settings', onClick: () => customRepeat(t, ctx) }
  ]);
}

function customRepeat(t, ctx) {
  const cur = (t.repeat && t.repeat.byDay) || [];
  const box = document.createElement('div');
  box.className = 'menu';
  box.style.cssText = 'padding:10px;width:250px';
  box.innerHTML = `<div class="menu-label">每周重复的日期</div>
    <div style="display:flex;gap:4px;padding:4px 6px 10px">
      ${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button class="btn" data-d="${d}" style="width:30px;height:30px;padding:0;justify-content:center;${cur.includes(d) ? 'background:var(--accent);color:#fff' : ''}">${WEEK_CN[d]}</button>`).join('')}
    </div>
    <button class="btn primary" data-ok style="width:100%;justify-content:center">保存</button>`;
  document.body.appendChild(box);
  const sel = new Set(cur);
  box.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
    const d = +b.dataset.d;
    if (sel.has(d)) sel.delete(d); else sel.add(d);
    b.style.background = sel.has(d) ? 'var(--accent)' : '';
    b.style.color = sel.has(d) ? '#fff' : '';
  }));
  box.querySelector('[data-ok]').onclick = () => {
    const days = Array.from(sel);
    S.updateTask(t.id, { repeat: days.length ? { freq: 'WEEKLY', interval: 1, byDay: days } : null });
    box.remove();
    ctx.refreshAll();
  };
  const r = (document.activeElement || document.body).getBoundingClientRect();
  box.style.left = Math.min(window.innerWidth - 270, Math.max(12, r.left)) + 'px';
  box.style.top = Math.min(window.innerHeight - 200, r.bottom + 4) + 'px';
}

function openTags(anchor, t, ctx) {
  const all = S.tagNames();
  const box = menu(anchor, []);
  const render = (q = '') => {
    const list = all.filter((n) => n.toLowerCase().includes(q.toLowerCase()));
    box.innerHTML = `<div class="menu-search"><input placeholder="搜索或新建标签" /></div>`;
    for (const n of list) {
      const row = document.createElement('div');
      row.className = 'menu-item';
      row.innerHTML = `${icon((t.tags || []).includes(n) ? 'check' : 'tag', 16)}<span>#${esc(n)}</span>`;
      row.onclick = () => {
        const tags = new Set(t.tags || []);
        if (tags.has(n)) tags.delete(n); else tags.add(n);
        S.updateTask(t.id, { tags: Array.from(tags) });
        ctx.refreshAll();
      };
      box.appendChild(row);
    }
    if (q && !list.includes(q)) {
      const row = document.createElement('div');
      row.className = 'menu-item';
      row.innerHTML = `${icon('plus', 16)}<span>新建标签「${esc(q)}」</span>`;
      row.onclick = () => {
        S.addTag(q);
        const tags = new Set(t.tags || []);
        tags.add(q);
        S.updateTask(t.id, { tags: Array.from(tags) });
        ctx.refreshAll();
      };
      box.appendChild(row);
    }
    const input = box.querySelector('input');
    input.value = q;
    input.oninput = () => render(input.value.trim());
    setTimeout(() => input.focus(), 0);
  };
  render('');
}

function openProject(anchor, t, ctx) {
  const items = S.projects().map((p) => ({
    label: p.name, icon: 'folder', checked: p.id === t.projectId,
    onClick: () => { S.moveToProject(t.id, p.id); ctx.refreshAll(); }
  }));
  items.push({ sep: true });
  items.push({ label: '新建清单…', icon: 'plus', onClick: async () => {
    const name = await promptDialog({ title: '新建清单', placeholder: '清单名称' });
    if (!name) return;
    const p = S.addProject(name, '#4772FA');
    S.moveToProject(t.id, p.id);
    ctx.refreshAll();
  } });
  menu(anchor, items);
}
