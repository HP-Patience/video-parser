'use strict';
/**
 * 演示数据：开发阶段用，让界面一打开就有任务、习惯、番茄、RPG 进度可看。
 *
 * 设计约束：
 *  - 日期全部相对「今天」生成，所以隔多久打开都不会显示成一堆过期任务。
 *  - 纯函数：只依赖传入的 now，不碰文件系统，方便测试和复用。
 *  - 真实用户数据写入 data/store.json 后，本模块就不再参与（见 store.readStore）。
 */
const rpg = require('./rpg.cjs');

const uid = (p) => p + Math.random().toString(36).slice(2, 9);

function buildDemoState(now = new Date()) {
  const day = (offset, h, m) => {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    if (h == null) d.setHours(0, 0, 0, 0);
    else d.setHours(h, m || 0, 0, 0);
    return d.getTime();
  };

  const projects = [
    { id: 'inbox', name: '收集箱', color: '', isInbox: true, viewMode: 'list', sortOrder: 0, closed: false },
    { id: 'p_work', name: '💼 工作', color: '#4772FA', sortOrder: 1000, closed: false },
    { id: 'p_life', name: '🏡 个人', color: '#2FBF71', sortOrder: 2000, closed: false },
    { id: 'p_study', name: '📖 学习', color: '#9B6BF2', sortOrder: 3000, closed: false },
    { id: 'p_shop', name: '📦 购物', color: '#FF8A3D', sortOrder: 4000, closed: false },
    { id: 'p_welcome', name: '👋 欢迎', color: '#00B8D9', sortOrder: 5000, closed: false }
  ];

  let order = 0;
  const tasks = [];
  const add = (o) => {
    order += 1000;
    tasks.push(
      Object.assign(
        {
          id: uid('t'),
          projectId: 'inbox',
          parentId: null,
          title: '',
          content: '',
          priority: 0,
          status: 0,
          allDay: true,
          startDate: null,
          dueDate: null,
          repeat: null,
          reminders: [],
          tags: [],
          sortOrder: order,
          createdTime: now.getTime() - 86400000 * 3,
          modifiedTime: now.getTime() - 3600000,
          completedTime: null,
          deleted: false,
          pinnedTime: null
        },
        o
      )
    );
    return tasks[tasks.length - 1];
  };

  // 今天
  add({ title: '整理本周项目进度并同步给团队', projectId: 'p_work', dueDate: day(0, 10, 0), allDay: false, priority: 3, tags: ['会议', '重要'], content: '## 同步要点\n\n- 三个迭代的完成情况\n- 风险项：**支付回调** 联调延期\n- 下周排期' });
  add({ title: '回复客户关于报价的邮件', projectId: 'p_work', dueDate: day(0, 14, 30), allDay: false, priority: 2, tags: ['重要'] });
  const t3 = add({ title: '写产品需求文档 V2', projectId: 'p_work', dueDate: day(0, 0, 0), priority: 2, tags: ['复盘'] });
  add({ title: '晨跑 3 公里', projectId: 'p_life', dueDate: day(0, 7, 0), allDay: false, priority: 1 });
  add({ title: '买牛奶和鸡蛋', projectId: 'p_shop', dueDate: day(0, 19, 0), allDay: false });
  add({ title: '阅读《深度工作》第 3 章', projectId: 'p_study', dueDate: day(0, 21, 0), allDay: false, priority: 1, tags: ['阅读'] });
  // 逾期
  add({ title: '提交上季度报销单', projectId: 'p_work', dueDate: day(-2, 0, 0), priority: 3, tags: ['重要'] });
  add({ title: '预约牙医', projectId: 'p_life', dueDate: day(-1, 0, 0), priority: 2 });
  // 明天 / 后天 / 本周
  add({ title: '周会：评审设计稿', projectId: 'p_work', dueDate: day(1, 9, 30), allDay: false, priority: 3, tags: ['会议'] });
  add({ title: '给妈妈打电话', projectId: 'p_life', dueDate: day(1, 20, 0), allDay: false, priority: 2 });
  add({ title: '整理书架', projectId: 'p_life', dueDate: day(2, 0, 0), priority: 1 });
  add({ title: '完成英语听力练习', projectId: 'p_study', dueDate: day(3, 8, 0), allDay: false, repeat: { freq: 'DAILY', interval: 1 } });
  add({ title: '每周复盘与计划', projectId: 'p_work', dueDate: day(5, 18, 0), allDay: false, priority: 2, repeat: { freq: 'WEEKLY', interval: 1, byDay: [5] }, tags: ['复盘'] });
  // 无日期
  add({ title: '研究一下新的字体排版方案', projectId: 'p_study' });
  add({ title: '整理灵感：个人网站改版', projectId: 'p_life' });
  add({ title: '想学的三首吉他曲', projectId: 'p_life' });
  add({ title: '看看新的显示器', projectId: 'p_shop' });
  // 已完成
  add({ title: '站会同步进展', projectId: 'p_work', dueDate: day(0, 9, 0), allDay: false, status: 2, completedTime: day(0, 9, 20) });
  add({ title: '喝够 8 杯水', projectId: 'p_life', dueDate: day(0, 0, 0), status: 2, completedTime: day(0, 17, 0) });
  add({ title: '修复登录页样式错位', projectId: 'p_work', dueDate: day(-1, 0, 0), status: 2, completedTime: day(-1, 16, 30) });

  // 子任务
  const subs = ['梳理背景与目标', '竞品功能对比', '输出原型草图', '与设计对齐'];
  subs.forEach((s, i) =>
    add({ title: s, projectId: 'p_work', parentId: t3.id, status: i < 2 ? 2 : 0, completedTime: i < 2 ? now.getTime() - 7200000 : null })
  );

  // 欢迎清单
  add({
    projectId: 'p_welcome',
    title: '✅ 点击圆圈完成任务，点击标题查看详情',
    content: '任务支持：日期时间、优先级、标签、子任务、Markdown 备注、重复规则与提醒。'
  });
  add({
    projectId: 'p_welcome',
    title: '⌨️ 底部输入框可直接写「明天下午3点 开会 #工作 !!」',
    content: '自然语言会被自动解析成日期、时间和标签，按 Enter 保存，Ctrl+Enter 保存并打开详情。'
  });
  add({ projectId: 'p_welcome', title: '📋 试试左侧的日历、四象限、番茄专注和习惯打卡', content: '四种视图都支持拖拽：日历里拖动任务改期，四象限里拖动换优先级，看板里拖动换分组。' });
  add({ projectId: 'p_welcome', title: '🎨 右下角可切换深浅色主题', content: '设置里可以调整强调色、番茄时长，并导出 / 导入完整数据备份。' });

  const tags = [
    { id: 'g1', name: '重要', color: '#D93939' },
    { id: 'g2', name: '会议', color: '#4772FA' },
    { id: 'g3', name: '复盘', color: '#9B6BF2' },
    { id: 'g4', name: '阅读', color: '#2FBF71' }
  ];

  const habits = [
    { id: 'h1', name: '早起 7:00', icon: '☀️', color: '#F5A623', goal: 1, step: 1, unit: '次', repeatDays: [0, 1, 2, 3, 4, 5, 6], records: {}, createdTime: now.getTime() - 86400000 * 20, archived: false, sortOrder: 0 },
    { id: 'h2', name: '阅读 30 分钟', icon: '📖', color: '#2FBF71', goal: 1, step: 1, unit: '次', repeatDays: [0, 1, 2, 3, 4, 5, 6], records: {}, createdTime: now.getTime() - 86400000 * 20, archived: false, sortOrder: 1000 },
    { id: 'h3', name: '运动', icon: '🏃', color: '#4772FA', goal: 1, step: 1, unit: '次', repeatDays: [1, 3, 5], records: {}, createdTime: now.getTime() - 86400000 * 20, archived: false, sortOrder: 2000 },
    { id: 'h4', name: '喝 8 杯水', icon: '💧', color: '#00B8D9', goal: 8, step: 1, unit: '杯', repeatDays: [0, 1, 2, 3, 4, 5, 6], records: {}, createdTime: now.getTime() - 86400000 * 20, archived: false, sortOrder: 3000 }
  ];
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  for (let i = 0; i < 12; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    if (i % 4 !== 3) habits[0].records[key(d)] = 1;
    if (i % 3 !== 2) habits[1].records[key(d)] = 1;
    if (i % 2 === 0) habits[2].records[key(d)] = 1;
    habits[3].records[key(d)] = 8;
  }

  const pomodoros = [];
  for (let i = 0; i < 3; i++) {
    pomodoros.push({
      id: uid('pm'),
      startTime: day(0, 9 + i * 2, 10),
      duration: 25,
      type: 'focus',
      taskId: tasks[0].id,
      projectId: 'p_work',
      completed: true
    });
  }
  for (let d = 1; d < 7; d++) {
    const n = [2, 4, 3, 5, 1, 3][d - 1];
    for (let i = 0; i < n; i++) pomodoros.push({ id: uid('pm'), startTime: day(-d, 10 + i, 0), duration: 25, type: 'focus', taskId: null, projectId: 'p_work', completed: true });
  }

  const countdowns = [
    { id: 'cd1', name: '周末', date: day(5, 0, 0), color: '#4772FA' },
    { id: 'cd2', name: '春节', date: new Date(2027, 1, 6).getTime(), color: '#FF8A3D' },
    { id: 'cd3', name: '项目上线', date: day(21, 0, 0), color: '#2FBF71' }
  ];

  /* RPG 进度：让角色页、Boss、宠物一打开就有东西可看，而不是全是 0 */
  const player = rpg.defaultPlayer();
  player.level = 6;
  player.xp = 40;
  player.gold = 320;
  player.maxHp = rpg.BASE_HP + (player.level - 1) * rpg.RULES.levelUp.hpGain;
  player.hp = player.maxHp;
  player.equipment = {
    weapon: 'weapon_warrior_1',
    armor: 'armor_warrior_2',
    head: 'head_warrior_1',
    shield: null,
    back: null,
    body: null,
    headAccessory: null,
    eyewear: null
  };
  player.owned = ['weapon_warrior_0', 'armor_warrior_1', 'weapon_warrior_1', 'armor_warrior_2', 'head_warrior_1'];
  player.pets = ['Alligator-Base', 'Wolf-Base', 'Fox-Base'];
  player.mounts = ['Alligator-Base'];
  player.currentPet = 'Wolf-Base';
  player.currentMount = 'Alligator-Base';
  player.counters = { tasks: 12, habits: 26, pomodoros: 21, faints: 0, battle: 9 };
  player.bossCleared = ['slime'];
  player.bossHp = { troll: 90 };
  player.lastDailyCheck = key(now);
  player.createdTime = now.getTime() - 86400000 * 20;

  return {
    schema: 1,
    rev: 1,
    updatedAt: now.getTime(),
    settings: {
      theme: 'light',
      accent: '#4772FA',
      sidebarWidth: 245,
      showCompleted: true,
      weekStart: 1,
      userName: '我',
      sortMode: 'smart',
      hideEmptyLists: false,
      viewModes: {},
      pomo: { focus: 25, short: 5, long: 15, longEvery: 4, dailyGoal: 4, autoStart: false, sound: true },
      sound: { taskDone: true },
      shortcuts: { addTask: 'Alt+Shift+A', palette: 'Ctrl+K', today: 'T', search: 'Ctrl+F' }
    },
    projects,
    tasks,
    tags,
    habits,
    pomodoros,
    countdowns,
    player,
    achievements: {},
    events: [
      { t: day(0, 9, 20), type: 'task', xp: 20, gold: 5, hp: 0, note: '站会同步进展' },
      { t: day(0, 9, 50), type: 'pomodoro', xp: 3, gold: 2, hp: 0, note: '25 分钟' },
      { t: day(0, 11, 5), type: 'task', xp: 12, gold: 3, hp: 0, note: '回复客户关于报价的邮件' },
      { t: day(-1, 16, 30), type: 'task', xp: 18, gold: 4, hp: 0, note: '修复登录页样式错位' }
    ],
    filters: [{ id: 'f1', name: '高优先级未安排', rule: { priorities: [3, 2], tags: [], range: 'nodate', keyword: '' } }]
  };
}

module.exports = { buildDemoState };
