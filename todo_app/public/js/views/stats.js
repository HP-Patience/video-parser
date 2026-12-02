// 统计页：任务结果、专注时长与分布趋势
import { S } from '../store.js';
import { icon } from '../icons.js';
import { esc, startOfDay, endOfDay, addDays, addMonths, dayKey } from '../util.js';

let period = 7;

function periodLabel(days) {
  return days === 7 ? '最近 7 天' : days === 30 ? '最近 30 天' : '全部时间';
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function taskOutcomeTime(task) {
  return task.abandoned ? task.abandonedTime || task.modifiedTime : task.completedTime || task.modifiedTime;
}

function collectStats(activePeriod) {
  const now = new Date();
  const todayStart = startOfDay(now).getTime();
  const currentEnd = endOfDay(now).getTime();
  const start = activePeriod === 'all'
    ? null
    : startOfDay(addDays(now, -(Number(activePeriod) - 1))).getTime();
  const inPeriod = (value) => value != null && (start == null || (value >= start && value <= currentEnd));
  const tasks = S.state.tasks.filter((task) => !task.deleted && !task.parentId && String(task.title || '').trim());
  const active = tasks.filter((task) => task.status !== 2);
  const completed = tasks.filter((task) => task.status === 2 && !task.abandoned && inPeriod(taskOutcomeTime(task)));
  const abandoned = tasks.filter((task) => task.status === 2 && task.abandoned && inPeriod(taskOutcomeTime(task)));
  const overdue = active.filter((task) => task.dueDate && task.dueDate < todayStart);
  const focus = (S.state.pomodoros || []).filter(
    (record) => (record.type === 'focus' || !record.type) && inPeriod(record.startTime)
  );
  const focusMinutes = focus.reduce((sum, record) => sum + (Number(record.duration) || 0), 0);
  const decisions = completed.length + abandoned.length;
  const completionRate = decisions ? Math.round((completed.length / decisions) * 100) : 0;

  const projectRows = S.projects(false)
    .map((project) => ({
      id: project.id,
      name: String(project.name || '').replace(/^\p{Extended_Pictographic}[\uFE0F]?\s*/u, ''),
      color: project.color || '#4772FA',
      count: active.filter((task) => task.projectId === project.id).length
    }))
    .filter((row) => row.count)
    .sort((a, b) => b.count - a.count);

  return {
    tasks,
    active,
    completed,
    abandoned,
    overdue,
    focus,
    focusMinutes,
    completionRate,
    projectRows,
    start,
    end: currentEnd
  };
}

function dailyTrend(stats, activePeriod) {
  const today = startOfDay();
  if (activePeriod === 'all') {
    const first = new Date(today.getFullYear(), today.getMonth() - 11, 1);
    return Array.from({ length: 12 }, (_, index) => {
      const date = addMonths(first, index);
      const key = monthKey(date);
      const count = stats.completed.filter(
        (task) => monthKey(new Date(taskOutcomeTime(task))) === key
      ).length;
      return { key, label: `${date.getMonth() + 1}月`, title: `${date.getFullYear()}年${date.getMonth() + 1}月`, count };
    });
  }

  const days = Number(activePeriod);
  return Array.from({ length: days }, (_, index) => {
    const date = addDays(today, -(days - 1 - index));
    const key = dayKey(date);
    const count = stats.completed.filter(
        (task) => dayKey(new Date(taskOutcomeTime(task))) === key
    ).length;
    return {
      key,
      label: days > 14 && index % 5 !== 0 && index !== days - 1 ? '' : `${date.getMonth() + 1}/${date.getDate()}`,
      title: `${date.getMonth() + 1}月${date.getDate()}日`,
      count
    };
  });
}

function deltaText(value, suffix = '') {
  return value ? `${value}${suffix}` : `0${suffix}`;
}

export function renderStats(container, ctx) {
  const stats = collectStats(period);
  const trend = dailyTrend(stats, period);
  const maxTrend = Math.max(1, ...trend.map((item) => item.count));
  const projectMax = Math.max(1, ...stats.projectRows.map((row) => row.count));
  const statusTotal = stats.active.length + stats.completed.length + stats.abandoned.length;
  const activePct = statusTotal ? (stats.active.length / statusTotal) * 100 : 0;
  const completedPct = statusTotal ? activePct + (stats.completed.length / statusTotal) * 100 : 0;
  const bestDay = trend.slice().sort((a, b) => b.count - a.count)[0];
  const busiestProject = stats.projectRows[0];
  const currentLabel = periodLabel(period);

  container.innerHTML = `<div class="stats-page">
    <div class="stats-head">
      <div>
        <div class="stats-eyebrow">${icon('chart', 15)}任务回顾</div>
        <h2>${currentLabel}</h2>
        <p>完成、放弃和专注都按任务结果统计。</p>
      </div>
      <div class="stats-periods" role="tablist" aria-label="统计周期">
        ${[7, 30, 'all'].map((value) => `<button data-period="${value}" class="${String(period) === String(value) ? 'on' : ''}">${value === 'all' ? '全部' : value + ' 天'}</button>`).join('')}
      </div>
    </div>

    <div class="stats-kpis">
      <div class="stats-kpi">
        <span class="k">完成任务</span>
        <strong class="v">${stats.completed.length}</strong>
        <span class="d">${stats.abandoned.length ? `另有 ${stats.abandoned.length} 项放弃` : '没有放弃的任务'}</span>
      </div>
      <div class="stats-kpi">
        <span class="k">完成率</span>
        <strong class="v">${stats.completionRate}<small>%</small></strong>
        <span class="d">按完成与放弃的任务计算</span>
      </div>
      <div class="stats-kpi">
        <span class="k">专注时长</span>
        <strong class="v">${stats.focusMinutes}<small> 分钟</small></strong>
        <span class="d">${stats.focus.length} 次专注记录</span>
      </div>
      <div class="stats-kpi ${stats.overdue.length ? 'warn' : ''}">
        <span class="k">当前逾期</span>
        <strong class="v">${stats.overdue.length}</strong>
        <span class="d">${stats.active.length} 项待办正在推进</span>
      </div>
    </div>

    <section class="stats-section">
      <div class="stats-section-head">
        <div>
          <h3>完成趋势</h3>
          <p>${period === 'all' ? '近 12 个月每月完成量' : '每天完成的任务数量'}</p>
        </div>
        <span class="stats-summary">${stats.completed.length} 项完成</span>
      </div>
      <div class="stats-trend ${period === 30 ? 'dense' : ''}" style="--trend-cols:${trend.length}">
        ${trend.map((item) => {
          const height = item.count ? Math.max(8, Math.round((item.count / maxTrend) * 100)) : 0;
          return `<div class="stats-trend-day${item.count ? '' : ' zero'}" title="${esc(item.title)}：完成 ${item.count} 项">
            <div class="stats-trend-value">${item.count || ''}</div>
            <div class="stats-trend-track"><i style="height:${height}%"></i></div>
            <span>${esc(item.label)}</span>
          </div>`;
        }).join('')}
      </div>
    </section>

    <div class="stats-split">
      <section class="stats-section">
        <div class="stats-section-head">
          <div>
            <h3>任务状态</h3>
            <p>当前待办与本周期结果</p>
          </div>
        </div>
        <div class="stats-status">
          <div class="stats-donut" style="background:conic-gradient(var(--accent) 0 ${activePct}%, #2fbf71 ${activePct}% ${completedPct}%, var(--p1) ${completedPct}% 100%)">
            <span><b>${statusTotal}</b><small>总计</small></span>
          </div>
          <div class="stats-legend">
            <div><i class="active"></i><span>待办</span><b>${stats.active.length}</b></div>
            <div><i class="done"></i><span>完成</span><b>${stats.completed.length}</b></div>
            <div><i class="abandoned"></i><span>放弃</span><b>${stats.abandoned.length}</b></div>
          </div>
        </div>
      </section>

      <section class="stats-section">
        <div class="stats-section-head">
          <div>
            <h3>清单分布</h3>
            <p>当前待办任务所在清单</p>
          </div>
        </div>
        <div class="stats-projects">
          ${stats.projectRows.length
            ? stats.projectRows.map((row) => `<button class="stats-project" data-project="${esc(row.id)}" title="查看 ${esc(row.name)}">
                <i style="background:${row.color}"></i>
                <span>${esc(row.name)}</span>
                <em><b style="width:${Math.round((row.count / projectMax) * 100)}%;background:${row.color}"></b></em>
                <strong>${row.count}</strong>
              </button>`).join('')
            : `<div class="stats-empty">暂无待办清单数据</div>`}
        </div>
      </section>
    </div>

    <section class="stats-section stats-insight-section">
      <div class="stats-section-head">
        <div>
          <h3>观察</h3>
          <p>根据当前数据自动生成</p>
        </div>
      </div>
      <div class="stats-insights">
        <div><span>${icon('fire', 16)}</span><p>${bestDay && bestDay.count ? `${bestDay.title}完成最多，共 ${bestDay.count} 项。` : '这个周期还没有完成记录。'}</p></div>
        <div><span>${icon('folder', 16)}</span><p>${busiestProject ? `${busiestProject.name} 当前待办最多，共 ${busiestProject.count} 项。` : '当前没有待办任务。'}</p></div>
        <div><span>${icon('target', 16)}</span><p>${stats.overdue.length ? `有 ${stats.overdue.length} 项任务已经逾期，建议先处理。` : '没有逾期任务，节奏正常。'}</p></div>
        <div><span>${icon('timer', 16)}</span><p>${stats.focusMinutes ? `本周期累计专注 ${deltaText(stats.focusMinutes, ' 分钟')}。` : '本周期还没有专注记录。'}</p></div>
      </div>
    </section>
  </div>`;

  container.querySelectorAll('[data-period]').forEach((button) => {
    button.addEventListener('click', () => {
      const raw = button.dataset.period;
      period = raw === 'all' ? 'all' : Number(raw);
      renderStats(container, ctx);
    });
  });
  container.querySelectorAll('[data-project]').forEach((button) => {
    button.addEventListener('click', () => {
      ctx.setView({ type: 'project', id: button.dataset.project });
    });
  });
}
