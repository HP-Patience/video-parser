// 滴答助手：本地任务查询、总结与快速创建
import { S } from '../store.js';
import { icon } from '../icons.js';
import { esc, startOfDay, endOfDay, addDays, isSameDay, fmtDue } from '../util.js';
import { parseQuickAdd, describeParse } from '../nlp.js';

const QUICK_PROMPTS = ['今天怎么安排', '本周总结', '找出逾期任务', '下一步做什么'];
let messages = [];

function cleanProjectName(name) {
  return String(name || '').replace(/^\p{Extended_Pictographic}[\uFE0F]?\s*/u, '').trim();
}

function activeTasksByPriority() {
  return S.rootTasks().slice().sort((a, b) => {
    const aDue = a.dueDate == null ? Number.MAX_SAFE_INTEGER : a.dueDate;
    const bDue = b.dueDate == null ? Number.MAX_SAFE_INTEGER : b.dueDate;
    return (b.priority || 0) - (a.priority || 0) || aDue - bDue || (a.sortOrder || 0) - (b.sortOrder || 0);
  });
}

function taskPreview(task) {
  return {
    id: task.id,
    title: task.title,
    priority: task.priority || 0,
    dueText: task.dueDate ? fmtDue(task.dueDate, task.allDay) : '未安排',
    project: cleanProjectName((S.project(task.projectId) || {}).name || '收集箱')
  };
}

function message(role, text, extra = {}) {
  return { role, text, items: extra.items || [], actions: extra.actions || [] };
}

function initialMessage() {
  return message(
    'assistant',
    '需要我帮你梳理今天、查逾期，还是直接添加任务？',
    { actions: [{ label: '查看今天', act: 'view-today', icon: 'today' }, { label: '打开统计', act: 'view-stats', icon: 'chart' }] }
  );
}

function ensureMessages() {
  if (!messages.length) messages.push(initialMessage());
}

function summarizeToday() {
  const tasks = S.todayTasks();
  const todayStart = startOfDay().getTime();
  const todayEnd = endOfDay().getTime();
  const overdue = tasks.filter((task) => task.dueDate && task.dueDate < todayStart);
  const today = tasks.filter((task) => task.dueDate >= todayStart && task.dueDate <= todayEnd);
  const completedToday = S.state.tasks.filter(
    (task) => !task.deleted && !task.abandoned && task.status === 2 && isSameDay(task.completedTime, new Date())
  );
  const items = [...overdue, ...today]
    .sort((a, b) => (b.priority || 0) - (a.priority || 0) || (a.dueDate || 0) - (b.dueDate || 0))
    .slice(0, 6)
    .map(taskPreview);
  const text = overdue.length
    ? `今天有 ${today.length} 项安排，另有 ${overdue.length} 项逾期，建议先处理逾期任务。`
    : today.length
      ? `今天还有 ${today.length} 项安排，已经完成 ${completedToday.length} 项。`
      : `今天没有剩余安排，已经完成 ${completedToday.length} 项。`;
  return message('assistant', text, {
    items,
    actions: [
      { label: '查看今天', act: 'view-today', icon: 'today' },
      { label: '打开统计', act: 'view-stats', icon: 'chart' }
    ]
  });
}

function summarizeWeek() {
  const now = new Date();
  const start = addDays(startOfDay(now), -((now.getDay() + 6) % 7)).getTime();
  const end = endOfDay(addDays(new Date(start), 6)).getTime();
  const completed = S.state.tasks.filter(
    (task) => !task.deleted && !task.abandoned && task.status === 2 && task.completedTime >= start && task.completedTime <= end
  );
  const abandoned = S.state.tasks.filter(
    (task) => !task.deleted && task.abandoned && (task.abandonedTime || task.modifiedTime) >= start && (task.abandonedTime || task.modifiedTime) <= end
  );
  const focusMinutes = (S.state.pomodoros || [])
    .filter((record) => record.startTime >= start && record.startTime <= end)
    .reduce((sum, record) => sum + (Number(record.duration) || 0), 0);
  const overdue = S.rootTasks().filter((task) => task.dueDate && task.dueDate < startOfDay().getTime());
  return message(
    'assistant',
    `本周完成 ${completed.length} 项，放弃 ${abandoned.length} 项，专注 ${focusMinutes} 分钟。当前还有 ${overdue.length} 项逾期。`,
    {
      actions: [
        { label: '打开统计', act: 'view-stats', icon: 'chart' },
        { label: '处理逾期', act: 'ask-overdue', icon: 'target' }
      ]
    }
  );
}

function findOverdue() {
  const overdue = S.rootTasks()
    .filter((task) => task.dueDate && task.dueDate < startOfDay().getTime())
    .sort((a, b) => (b.priority || 0) - (a.priority || 0) || a.dueDate - b.dueDate);
  return message(
    'assistant',
    overdue.length ? `找到 ${overdue.length} 项逾期任务，按四象限和日期列出：` : '没有逾期任务，当前节奏很好。',
    {
      items: overdue.slice(0, 8).map(taskPreview),
      actions: overdue.length ? [{ label: '查看今天', act: 'view-today', icon: 'today' }] : []
    }
  );
}

function recommendFocus() {
  const tasks = activeTasksByPriority().slice(0, 4);
  return message(
    'assistant',
    tasks.length ? '可以优先推进这些任务，四象限和日期已经排好：' : '当前没有待办任务，可以安排新的目标。',
    {
      items: tasks.map(taskPreview),
      actions: tasks.length ? [{ label: `开始专注：${tasks[0].title}`, act: 'focus', taskId: tasks[0].id, icon: 'timer' }] : []
    }
  );
}

function searchTasks(query) {
  const keyword = query.replace(/^(搜索|查找|找一下|找|有没有)\s*/i, '').trim().toLowerCase();
  if (!keyword) return message('assistant', '告诉我要找的任务关键词，例如“搜索 周报”。');
  const found = S.state.tasks
    .filter((task) => !task.deleted && !task.parentId && String(task.title || '').trim())
    .filter((task) => `${task.title} ${task.content || ''} ${(task.tags || []).join(' ')}`.toLowerCase().includes(keyword))
    .sort((a, b) => (b.modifiedTime || 0) - (a.modifiedTime || 0));
  return message(
    'assistant',
    found.length ? `找到 ${found.length} 项与“${keyword}”相关的任务：` : `没有找到与“${keyword}”相关的任务。你可以说“新增 ${keyword}”来创建。`,
    { items: found.slice(0, 8).map(taskPreview) }
  );
}

function createTask(raw) {
  const payload = raw.replace(/^(新增|添加|创建|记一下|帮我记)\s*/i, '').trim();
  if (!payload) return { response: message('assistant', '把任务内容写在命令后面即可，例如“新增 明天下午3点 交报告 #工作 !!”。') };
  const parsed = parseQuickAdd(payload);
  let projectId = S.inboxId();
  if (parsed.projectName) {
    let project = S.projects().find((item) => cleanProjectName(item.name) === parsed.projectName);
    if (!project) project = S.addProject(parsed.projectName, '#4772FA');
    projectId = project.id;
  }
  for (const tag of parsed.tags) S.addTag(tag);
  const task = S.addTask({
    title: parsed.title || payload,
    projectId,
    dueDate: parsed.dueDate,
    allDay: parsed.allDay,
    priority: parsed.priority,
    tags: parsed.tags,
    repeat: parsed.repeat
  });
  const bits = describeParse(parsed).map((item) => item.text);
  return {
    changed: true,
    response: message(
      'assistant',
      `已添加到${cleanProjectName((S.project(task.projectId) || {}).name || '收集箱')}${bits.length ? `：${bits.join(' · ')}` : '。'}`,
      { items: [taskPreview(task)] }
    )
  };
}

function respond(input) {
  const text = input.trim();
  const lower = text.toLowerCase();
  if (/^(新增|添加|创建|记一下|帮我记)(?:\s+|$)/i.test(text)) return createTask(text);
  if (lower.includes('逾期') || lower.includes('过期') || lower.includes('延期')) {
    return { response: findOverdue() };
  }
  if (lower.includes('专注') || lower.includes('番茄') || lower.includes('先做') || lower.includes('下一步')) {
    return { response: recommendFocus() };
  }
  if (lower.includes('本周') || lower.includes('一周') || lower.includes('周总结')) {
    return { response: summarizeWeek() };
  }
  if (lower.includes('今天') || lower.includes('今日') || lower.includes('安排')) {
    return { response: summarizeToday() };
  }
  if (/^(搜索|查找|找一下|找|有没有)/i.test(text)) {
    return { response: searchTasks(text) };
  }
  if (lower.includes('统计') || lower.includes('完成率') || lower.includes('数据')) {
    const stats = summarizeWeek();
    stats.text += ' 打开统计页可以查看完整趋势和清单分布。';
    return { response: stats };
  }
  return { response: searchTasks(`搜索 ${text}`) };
}

function taskItemsHtml(item) {
  return `<button class="assistant-task" data-task-id="${esc(item.id)}">
    <span class="assistant-task-dot p${item.priority || 0}"></span>
    <span class="assistant-task-main"><b>${esc(item.title)}</b><small>${esc(item.project)} · ${esc(item.dueText)}</small></span>
    ${icon('chevronRight', 14)}
  </button>`;
}

function actionButtonsHtml(actions) {
  if (!actions.length) return '';
  return `<div class="assistant-actions">${actions.map((action) => `<button data-assistant-act="${esc(action.act)}"${action.taskId ? ` data-task-id="${esc(action.taskId)}"` : ''}>${icon(action.icon || 'sparkle', 14)}${esc(action.label)}</button>`).join('')}</div>`;
}

function renderMessages() {
  return messages.map((item) => `<div class="assistant-message ${item.role}">
    ${item.role === 'assistant' ? `<span class="assistant-avatar">${icon('sparkle', 17)}</span>` : ''}
    <div class="assistant-bubble">
      <p>${esc(item.text)}</p>
      ${item.items.length ? `<div class="assistant-task-list">${item.items.map(taskItemsHtml).join('')}</div>` : ''}
      ${actionButtonsHtml(item.actions)}
    </div>
  </div>`).join('');
}

function contextData() {
  const active = activeTasksByPriority();
  const today = S.todayTasks();
  const overdue = active.filter((task) => task.dueDate && task.dueDate < startOfDay().getTime());
  const completedToday = S.state.tasks.filter(
    (task) => !task.deleted && !task.abandoned && task.status === 2 && isSameDay(task.completedTime, new Date())
  );
  const focusToday = (S.state.pomodoros || []).filter(
    (record) => isSameDay(record.startTime, new Date())
  ).reduce((sum, record) => sum + (Number(record.duration) || 0), 0);
  return { active, today, overdue, completedToday, focusToday };
}

export function renderAssistant(container, ctx) {
  ensureMessages();
  const data = contextData();

  container.innerHTML = `<div class="assistant-page">
    <section class="assistant-chat">
      <header class="assistant-head">
        <div class="assistant-title">
          <span>${icon('sparkle', 22)}</span>
          <div><h2>滴答助手</h2><p>本地整理 · 数据不离开此设备</p></div>
        </div>
        <button class="assistant-clear" data-clear title="清空对话">${icon('refresh', 16)}</button>
      </header>
      <div class="assistant-thread" data-thread>${renderMessages()}</div>
      <div class="assistant-quick">${QUICK_PROMPTS.map((prompt) => `<button data-prompt="${esc(prompt)}">${esc(prompt)}</button>`).join('')}</div>
      <form class="assistant-composer" data-form>
        <textarea rows="1" data-input placeholder="问任务、查逾期，或输入“新增 …”"></textarea>
        <button type="submit" title="发送">${icon('arrowUp', 18)}</button>
      </form>
    </section>

    <aside class="assistant-side">
      <section class="assistant-side-section">
        <div class="assistant-side-title"><span>今天</span><button data-assistant-act="view-today">${icon('chevronRight', 14)}</button></div>
        <div class="assistant-stats">
          <div><b>${data.today.length}</b><span>待办</span></div>
          <div><b>${data.completedToday.length}</b><span>完成</span></div>
          <div class="${data.overdue.length ? 'warn' : ''}"><b>${data.overdue.length}</b><span>逾期</span></div>
          <div><b>${data.focusToday}</b><span>分钟</span></div>
        </div>
      </section>
      <section class="assistant-side-section">
        <div class="assistant-side-title"><span>建议推进</span><button data-assistant-act="focus">${icon('timer', 14)}</button></div>
        <div class="assistant-next">
          ${data.active.length
            ? data.active.slice(0, 4).map((task) => `<button data-task-id="${esc(task.id)}">
                <span class="assistant-task-dot p${task.priority || 0}"></span>
                <span><b>${esc(task.title)}</b><small>${task.dueDate ? esc(fmtDue(task.dueDate, task.allDay)) : '未安排'}</small></span>
              </button>`).join('')
            : `<div class="assistant-side-empty">没有待办任务</div>`}
        </div>
      </section>
      <section class="assistant-side-section assistant-side-note">
        <p>支持自然语言创建任务，例如：</p>
        <code>新增 明天下午3点 交报告 #工作 !!</code>
      </section>
    </aside>
  </div>`;

  const thread = container.querySelector('[data-thread]');
  const input = container.querySelector('[data-input]');
  const form = container.querySelector('[data-form]');

  const send = (value) => {
    const text = String(value || '').trim();
    if (!text) return;
    messages.push(message('user', text));
    const result = respond(text);
    messages.push(result.response);
    if (result.changed) {
      ctx.refreshAll();
      return;
    }
    renderAssistant(container, ctx);
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    send(input.value);
  });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(120, input.scrollHeight)}px`;
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send(input.value);
    }
  });
  container.querySelectorAll('[data-prompt]').forEach((button) => {
    button.addEventListener('click', () => send(button.dataset.prompt));
  });
  container.querySelector('[data-clear]').addEventListener('click', () => {
    messages = [];
    ensureMessages();
    renderAssistant(container, ctx);
  });
  container.querySelectorAll('[data-task-id]').forEach((button) => {
    button.addEventListener('click', () => ctx.openTask(button.dataset.taskId));
  });
  container.querySelectorAll('[data-assistant-act]').forEach((button) => {
    button.addEventListener('click', () => {
      const act = button.dataset.assistantAct;
      if (act === 'view-today') ctx.setView({ type: 'smart', id: 'today' });
      if (act === 'view-stats') ctx.setView({ type: 'smart', id: 'stats' });
      if (act === 'ask-overdue') send('找出逾期任务');
      if (act === 'focus') {
        const task = activeTasksByPriority()[0];
        if (task) ctx.startFocus(task.id, 25);
      }
    });
  });
  requestAnimationFrame(() => {
    thread.scrollTop = thread.scrollHeight;
    input.focus();
  });
}
