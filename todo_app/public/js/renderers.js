// 任务行等可复用片段
import { icon, checkIcon } from './icons.js';
import { esc, startOfDay, addDays, fmtTime, WEEK_CN } from './util.js';
import { S, repeatText } from './store.js';
import { bindTaskDrag } from './task-drag.js';
import { QUADRANTS, quadrantFor, quadrantPriority } from './quadrants.js';

export function dateLabel(task) {
  if (!task.dueDate) return null;
  const completed = task.status === 2;
  const d = new Date(task.dueDate);
  const diff = Math.round((startOfDay(d) - startOfDay()) / 86400000);
  let text;
  if (diff === 0) text = '今天';
  else if (diff === 1) text = '明天';
  else if (diff === 2) text = '后天';
  else if (diff === -1) text = '昨天';
  else if ((diff > 2 && diff < 7) || (diff < -1 && diff > -7)) text = `周${WEEK_CN[d.getDay()]} · ${d.getMonth() + 1}月${d.getDate()}日`;
  else if (d.getFullYear() === new Date().getFullYear()) text = `${d.getMonth() + 1}月${d.getDate()}日`;
  else text = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  if (!task.allDay) text += ' ' + fmtTime(d);
  let cls = 'date';
  if (!completed) {
    if (diff < 0) cls += ' overdue';
    else if (diff === 0) cls += ' today';
    else if (diff === 1) cls += ' tomorrow';
  }
  return { text, cls };
}

export function metaHtml(task, opts = {}) {
  const abandoned = task.status === 2 && task.abandoned ? `<span class="meta-chip abandoned">${icon('abandon', 13)}已放弃</span>` : '';
  const attribute = (ico, label) => `<span class="meta-chip" role="img" aria-label="${label}" title="${label}">${icon(ico, 13)}</span>`;
  const attributes = (task.pinnedTime ? attribute('star', '置顶') : '')
    + (task.repeat ? attribute('repeat', '重复') : '')
    + (task.reminders?.length ? attribute('bell', '提醒') : '')
    + (task.content?.trim() ? attribute('note', '备注') : '');
  const dl = dateLabel(task);
  const proj = opts.showList ? S.project(task.projectId) : null;
  const list = proj ? esc(String(proj.name).replace(/^\p{Extended_Pictographic}[\uFE0F]?\s*/u, '')) : '';
  const priority = quadrantPriority(task.priority);
  const flag = `<span class="prio-flag p${priority}" role="img" aria-label="${quadrantFor(priority).title}" title="${quadrantFor(priority).title}">${icon(`priority-${priority}`, 13)}</span>`;
  if (opts.aligned) {
    const date = dl ? `<span class="meta-chip ${dl.cls}"${dl.cls.endsWith(' overdue') ? ' title="已过期"' : ''}><span>${esc(dl.text)}</span></span>` : '';
    return `<span class="task-meta-date">${abandoned}${date}</span>
      <span class="meta-chip task-meta-list" title="${list}">${list}</span>
      <span class="task-meta-icons">${flag}${attributes}</span>`;
  }
  const date = dl ? `<span class="meta-chip ${dl.cls}">${esc(dl.text)}</span>` : '';
  return abandoned + date + (proj ? `<span class="meta-chip">${list}</span>` : '') + flag + attributes;
}

export function sublineHtml(task) {
  const kids = S.children(task.id);
  if (!kids.length) return '';
  const done = kids.filter((k) => k.status === 2 && !k.abandoned).length;
  const pct = Math.round((done / kids.length) * 100);
  return `<div class="task-sub"><span class="sub-count">${icon('list', 11)}<span>${done}/${kids.length}</span>
    <span class="bar"><i style="width:${pct}%"></i></span></span></div>
    <div class="task-children"><div>
      ${kids.map((kid) => `<label class="sub-item${kid.status === 2 && !kid.abandoned ? ' done' : ''}">
        <input type="checkbox" data-child-check="${esc(kid.id)}"${kid.status === 2 && !kid.abandoned ? ' checked' : ''}>
        <span class="sub-title">${esc(kid.title)}</span>
      </label>`).join('')}
    </div></div>`;
}

export function taskRowHtml(task, opts = {}) {
  const done = task.status === 2;
  const abandoned = done && task.abandoned;
  const priority = quadrantPriority(task.priority);
  const titleTag = opts.selecting || task.deleted ? 'span' : 'button';
  return `<div class="task-row${done ? ' done' : ''}${abandoned ? ' abandoned' : ''}${opts.selected ? ' selected' : ''}" data-id="${esc(task.id)}">
    ${opts.selecting ? `<input type="checkbox" class="select-check" aria-label="选择 ${esc(task.title)}">` : `<button class="check p${priority}" data-check aria-pressed="${done}" aria-label="完成 ${esc(task.title)}" ${task.deleted ? 'disabled' : ''}>${checkIcon(11)}</button>`}
    <div class="task-main">
      <div class="task-line">
        <${titleTag} class="task-title">${highlight(task.title, opts.highlight)}</${titleTag}>
        <div class="task-meta">${metaHtml(task, { ...opts, aligned: true })}</div>
        ${opts.noMore || opts.selecting ? '' : `<button class="row-more" data-more title="任务操作" aria-label="任务操作：${esc(task.title)}">${icon('more', 15)}</button>`}
      </div>
      ${sublineHtml(task)}
    </div>
  </div>`;
}

export function highlight(text, q) {
  const safe = esc(text || '');
  if (!q) return safe;
  try {
    const re = new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
    return safe.replace(re, '<span class="hl">$1</span>');
  } catch (_) {
    return safe;
  }
}

/* -------------------------- 行交互（列表通用） -------------------------- */
export function bindRows(root, ctx, opts = {}) {
  root.querySelectorAll('.task-row').forEach((row) => {
    const id = row.dataset.id;

    // 左键：在右侧面板打开详情；右键：弹出上下文菜单
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-check]')) return;
      if (e.target.closest('[data-more]')) return;
      if (e.target.closest('.task-children')) return;
      if (!S.task(id)?.deleted) ctx.openTask(id, { keyboard: e.detail === 0 });
    });

    row.querySelector('.task-children')?.addEventListener('change', (e) => {
      S.toggleTask(e.target.dataset.childCheck);
      ctx.refresh();
    });

    row.querySelector('[data-check]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const res = ctx.toggleTask(id);
      if (res && res.repeated) {
        ctx.toast('已完成，下次：' + new Date(res.next).toLocaleDateString('zh-CN'));
      }
    });

    row.querySelector('[data-more]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.taskMenu(id, row.querySelector('[data-more]'));
    });

    // 右键：选中该行并弹出上下文菜单（点空白处关闭）
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      ctx.closeTask();
      ctx.taskMenu(id, { getBoundingClientRect: () => new DOMRect(e.clientX, e.clientY, 0, 0) });
    });

  });
  if (opts.draggable !== false) bindTaskDrag(root, {
    item: '.task-row', zone: '.rows', list: rows => rows,
    commit(id, zone, source, target, after, orderedIds) {
      if (!target || !orderedIds?.length) return;
      S.settings.sortMode = 'manual';
      S.reorderList(orderedIds);
      ctx.refresh();
    }
  });
}

const FLAG_COLOR = Object.fromEntries(QUADRANTS.map((quadrant) => [quadrant.priority, quadrant.color]));

export function taskMenuItems(id, ctx) {
  const t = S.task(id);
  if (!t) return [];
  const items = [];
  const today = startOfDay();
  const mk = (n) => addDays(today, n).getTime();
  const dueDiff = t.dueDate ? Math.round((startOfDay(new Date(t.dueDate)) - today) / 86400000) : null;

  /* 日期：四个快捷图标（今天上午 / 明天 / 下周 / 打开选择器） */
  items.push({ label2: '日期' });
  items.push({
    icons: [
      { ico: 'sunOutline', title: '今天', active: dueDiff === 0, run: () => { S.updateTask(id, { dueDate: startOfDay().getTime(), allDay: true }); ctx.refresh(); } },
      { ico: 'sunRise', title: '明天上午', active: dueDiff === 1, run: () => { const d = addDays(today, 1); d.setHours(9, 0, 0, 0); S.updateTask(id, { dueDate: d.getTime(), allDay: false }); ctx.refresh(); } },
      { ico: 'calendarArrow', title: '下周', active: dueDiff === 7, run: () => { S.updateTask(id, { dueDate: mk(7), allDay: true }); ctx.refresh(); } },
      { ico: 'calendar', title: '选择日期…', active: false, run: () => ctx.pickDateFor(id) }
    ]
  });

  /* 四个旗子直接对应四象限 */
  items.push({ label2: '四象限' });
  items.push({
    icons: QUADRANTS.map((quadrant) => ({
      ico: `priority-${quadrant.priority}`,
      title: quadrant.title,
      color: FLAG_COLOR[quadrant.priority],
      bg: true,
      active: quadrantFor(t.priority).priority === quadrant.priority,
      run: () => { S.updateTask(id, { priority: quadrant.priority }); ctx.refresh(); }
    }))
  });

  items.push({ sep: true });
  items.push({ label: '添加子任务', icon: 'subtask', onClick: () => ctx.openTask(id, { focusSub: true }) });
  items.push({
    label: t.pinnedTime ? '取消置顶' : '置顶',
    icon: 'pinUp',
    onClick: () => { S.updateTask(id, { pinnedTime: t.pinnedTime ? null : Date.now() }); ctx.refresh(); }
  });
  if (t.abandoned) {
    items.push({ label: '恢复任务', icon: 'reset', onClick: () => ctx.restoreAbandoned(id) });
  } else if (t.status !== 2) {
    items.push({
      label: '放弃',
      icon: 'abandon',
      onClick: () => ctx.exitTask(id, 'blocks', () => S.abandonTask(id))
    });
  }
  items.push({ label: '移动到', icon: 'moveTo', sub: (a) => S.projects().map((p) => ({
    label: p.name, icon: 'folder', checked: p.id === t.projectId,
    onClick: () => { S.moveToProject(id, p.id); ctx.refresh(); }
  })), onClick: null });
  items.push({ label: '标签', icon: 'tag', sub: (a) => ctx.tagMenuItems(id), onClick: null });

  items.push({ sep: true });
  items.push({
    label: '开始专注',
    icon: 'focus',
    sub: () => [
      { label: '番茄计时 25 分钟', icon: 'timer', onClick: () => ctx.startFocus(id, 25) },
      { label: '番茄计时 45 分钟', icon: 'timer', onClick: () => ctx.startFocus(id, 45) },
      { label: '正计时', icon: 'play', onClick: () => ctx.startFocus(id, 0) }
    ],
    onClick: null
  });

  items.push({ sep: true });
  items.push({ label: '创建副本', icon: 'note', onClick: () => ctx.duplicateTask(id) });

  if (t.deleted) {
    items.push({ sep: true });
    items.push({ label: '恢复', icon: 'reset', onClick: () => ctx.restoreTask(id) });
    items.push({ label: '永久删除', icon: 'trash', danger: true, onClick: () => ctx.purgeTask(id) });
  } else {
    items.push({ sep: true });
    items.push({ label: '删除', icon: 'trash', danger: true, onClick: () => ctx.deleteTask(id) });
  }
  return items;
}

export function repeatLabel(t) {
  return t.repeat ? repeatText(t.repeat) : '';
}
