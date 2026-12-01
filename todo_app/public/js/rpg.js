// RPG 前端镜像：给出即时反馈所需的数值与头像合成
// 权威规则在 lib/rpg.cjs（服务端/CLI 用），这里的 RULES 与等级曲线必须与之保持一致。
// 前端只做「乐观更新」：点完成立刻涨经验、飘字，服务端保存时会用同一套规则再算一遍。

export const MAX_LEVEL = 99;
export const BASE_HP = 50;

export const RULES = {
  task: {
    xp: 6,
    xpPerPriority: 4,
    gold: 2,
    goldPerPriority: 1,
    subtaskXp: 2,
    subtaskCap: 6,
    noteSteps: [{ len: 40, xp: 1 }, { len: 160, xp: 1 }, { len: 400, xp: 1 }],
    timedXp: 1,
    repeatXp: 1,
    weightMin: 0.5,
    weightMax: 3
  },
  habit: { xp: 5, gold: 1 },
  pomodoro: { xp: 3, gold: 2 },
  daily: { hpPerTask: 3, hpCap: 15 },
  faint: { goldKeep: 0.5, levelLoss: 1 },
  // 升级的实打实收益：生命上限增加（与 lib/rpg.cjs 保持一致）
  levelUp: { hpGain: 5 }
};

export const KLASS_NAME = { warrior: '战士', rogue: '盗贼', wizard: '法师', healer: '治疗师' };

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

export function xpToNext(level) {
  const lvl = clamp(Math.round(Number(level) || 1), 1, MAX_LEVEL);
  if (lvl < 5) return 25 * lvl;
  if (lvl === 5) return 150;
  return Math.round((((lvl ** 2) * 0.25) + (10 * lvl) + 139.75) / 10) * 10;
}

export function defaultPlayer() {
  return {
    klass: 'warrior',
    level: 1,
    xp: 0,
    hp: BASE_HP,
    maxHp: BASE_HP,
    gold: 0,
    equipment: {
      weapon: 'weapon_warrior_0',
      armor: 'armor_warrior_1',
      head: null,
      shield: null,
      back: null,
      body: null,
      headAccessory: null,
      eyewear: null
    },
    owned: ['weapon_warrior_0', 'armor_warrior_1'],
    pets: [],
    mounts: [],
    currentPet: null,
    currentMount: null,
    appearance: { size: 'broad', skin: '0ff591', shirt: 'broad_shirt_white', hairStyle: 'bangs_1', hairColor: 'black', hairBase: 'base_10' },
    counters: { tasks: 0, habits: 0, pomodoros: 0, faints: 0, battle: 0 },
    bossHp: {},
    bossCleared: [],
    lastDailyCheck: null,
    createdTime: Date.now()
  };
}

/** 补齐老数据里缺失的 player 字段 */
export function ensurePlayer(state) {
  const base = defaultPlayer();
  const p = Object.assign(base, state.player || {});
  p.equipment = Object.assign(base.equipment, (state.player && state.player.equipment) || {});
  p.appearance = Object.assign(base.appearance, (state.player && state.player.appearance) || {});
  p.counters = Object.assign(base.counters, (state.player && state.player.counters) || {});
  for (const key of ['owned', 'pets', 'mounts']) if (!Array.isArray(p[key])) p[key] = [];
  if (!p.bossHp || typeof p.bossHp !== 'object' || Array.isArray(p.bossHp)) p.bossHp = {};
  if (!Array.isArray(p.bossCleared)) p.bossCleared = [];
  if (p.currentPet === undefined) p.currentPet = null;
  if (p.currentMount === undefined) p.currentMount = null;
  // 早期版本把基础头部当成头盔存过，它其实是固定图层
  if (p.equipment.head === 'head_0') p.equipment.head = null;
  p.level = clamp(Math.round(Number(p.level) || 1), 1, MAX_LEVEL);
  p.maxHp = Math.max(1, Number(p.maxHp) || BASE_HP);
  // 老存档补齐升级应得的生命上限
  p.maxHp = Math.max(p.maxHp, BASE_HP + (p.level - 1) * RULES.levelUp.hpGain);
  p.hp = clamp(Number(p.hp) || 0, 0, p.maxHp);
  p.xp = Math.max(0, Number(p.xp) || 0);
  p.gold = Math.max(0, Number(p.gold) || 0);
  state.player = p;
  return p;
}

export function progress(player) {
  const p = player || defaultPlayer();
  const need = xpToNext(p.level);
  return {
    level: p.level,
    xp: p.xp,
    need,
    pct: need > 0 ? clamp(p.xp / need, 0, 1) : 0,
    hp: p.hp,
    maxHp: p.maxHp,
    hpPct: p.maxHp > 0 ? clamp(p.hp / p.maxHp, 0, 1) : 0,
    gold: p.gold,
    klass: p.klass
  };
}

/** 单件装备价值折算成战力分（与 lib/rpg.cjs 的 gearPower 保持一致） */
export function gearPower(value) {
  return Math.round((Number(value) || 0) / 25);
}

/**
 * 战力：等级 + 装备 + 宠物/坐骑 + 成就。
 * gear 传道具目录（rpg/gear-index.json），用来把已穿戴装备折算成分数。
 */
export function power(player, gear, achCount = 0) {
  const p = player || defaultPlayer();
  const eq = p.equipment || {};
  let gearScore = 0;
  for (const slot of Object.keys(eq)) {
    const key = eq[slot];
    if (!key || !gear || !gear[key]) continue;
    gearScore += gearPower(gear[key].v);
  }
  return Math.round(
    (p.level || 1) * 10 + gearScore + (p.pets || []).length * 2 + (p.mounts || []).length * 5 + (achCount || 0) * 3
  );
}

/** 复杂度加成（与 lib/rpg.cjs 的 complexity 保持一致） */
export function complexity(task, subtasks = 0) {
  const t = RULES.task;
  let xp = Math.min(t.subtaskCap, Math.max(0, Number(subtasks) || 0) * t.subtaskXp);
  const len = String(task.content || '').length;
  for (const step of t.noteSteps) if (len >= step.len) xp += step.xp;
  if (task.dueDate && task.allDay === false) xp += t.timedXp;
  if (task.repeat) xp += t.repeatXp;
  return xp;
}

/**
 * 完成一个任务能拿多少。
 * opts: { subtasks, weight, sign }
 */
export function rewardForTask(task, opts = {}) {
  const sign = opts.sign === undefined ? 1 : opts.sign;
  const prio = clamp(Math.round(Number(task && task.priority) || 0), 0, 3);
  const comp = complexity(task || {}, opts.subtasks || 0);
  const weight = clamp(Number(opts.weight) || 1, RULES.task.weightMin, RULES.task.weightMax);

  const xp = Math.round((RULES.task.xp + prio * RULES.task.xpPerPriority + comp) * weight);
  const gold = Math.round((RULES.task.gold + prio * RULES.task.goldPerPriority) * weight) + Math.min(2, Math.floor(comp / 4));
  return { xp: sign * xp, gold: sign * gold, complexity: comp, weight };
}

/** 从 state 里取某个任务的复杂度上下文（子任务数 + 清单倍率） */
export function taskContext(state, task) {
  const subs = (state.tasks || []).filter((t) => t.parentId === task.id && !t.deleted).length;
  const proj = (state.projects || []).find((p) => p.id === task.projectId);
  return { subtasks: subs, weight: Number(proj && proj.xpWeight) || 1 };
}

/**
 * 把一次结算叠加到 state.player 上（乐观更新）。
 * 返回 { xp, gold, hp, levels, fainted }，levels 非空说明升级了。
 */
export function applyDelta(state, delta) {
  const p = ensurePlayer(state);
  const xp = Math.round(Number(delta.xp) || 0);
  const gold = Math.round(Number(delta.gold) || 0);
  const hp = Math.round(Number(delta.hp) || 0);
  const beforeHp = p.hp;

  p.gold = Math.max(0, p.gold + gold);
  p.hp = clamp(p.hp + hp, 0, p.maxHp);
  p.xp += xp;

  const levels = [];
  while (p.level < MAX_LEVEL && p.xp >= xpToNext(p.level)) {
    p.xp -= xpToNext(p.level);
    p.level += 1;
    p.maxHp += RULES.levelUp.hpGain;
    p.hp = Math.min(p.maxHp, p.hp + RULES.levelUp.hpGain);
    levels.push(p.level);
  }
  while (p.xp < 0 && p.level > 1) {
    p.level -= 1;
    p.xp += xpToNext(p.level);
    p.maxHp = Math.max(BASE_HP, p.maxHp - RULES.levelUp.hpGain);
    p.hp = Math.min(p.hp, p.maxHp);
  }
  if (p.xp < 0) p.xp = 0;

  let fainted = false;
  if (hp < 0 && p.hp <= 0) {
    p.level = Math.max(1, p.level - RULES.faint.levelLoss);
    p.gold = Math.floor(p.gold * RULES.faint.goldKeep);
    p.hp = p.maxHp;
    p.counters.faints += 1;
    fainted = true;
  }

  return { xp, gold, hp: p.hp - beforeHp, levels, fainted };
}

/* ------------------------------ 头像合成 ------------------------------ */

const SPRITE_ROOT = 'assets/rpg/';

function itemSprite(key, type, size) {
  if (!key) return '';
  if (type === 'armor') return `${SPRITE_ROOT}gear/armor/${size || 'broad'}_${key}.png`;
  return `${SPRITE_ROOT}gear/${type}/${key}.png`;
}

/** 按 Habitica 的图层顺序（坐骑 → back → … → weapon → 坐骑头 → 宠物）返回图片地址数组 */
export function avatarLayers(player) {
  const p = player || defaultPlayer();
  const eq = p.equipment || {};
  const ap = Object.assign({}, defaultPlayer().appearance, p.appearance || {});
  const layers = [];

  const push = (src) => { if (src) layers.push(src); };

  // 坐骑的身体在所有图层最下面
  if (p.currentMount) push(`${SPRITE_ROOT}stable/mounts/body/Mount_Body_${p.currentMount}.png`);

  push(itemSprite(eq.back, 'back', ap.size));
  push(`${SPRITE_ROOT}customize/skin/skin_${ap.skin}.png`);
  push(`${SPRITE_ROOT}customize/shirts/${ap.shirt}.png`);
  push(`${SPRITE_ROOT}gear/head/head_0.png`);
  push(itemSprite(eq.armor, 'armor', ap.size));
  push(itemSprite(eq.body, 'body', ap.size));
  push(`${SPRITE_ROOT}customize/hair/hair_${ap.hairStyle}_${ap.hairColor}.png`);
  if (ap.hairBase) push(`${SPRITE_ROOT}customize/hair/hair_${ap.hairBase}_${ap.hairColor}.png`);
  push(itemSprite(eq.eyewear, 'eyewear', ap.size));
  push(itemSprite(eq.head, 'head', ap.size));
  push(itemSprite(eq.headAccessory, 'headAccessory', ap.size));
  push(itemSprite(eq.shield, 'shield', ap.size));
  push(itemSprite(eq.weapon, 'weapon', ap.size));

  // 坐骑的头在角色之后，宠物再压在最前面
  if (p.currentMount) push(`${SPRITE_ROOT}stable/mounts/head/Mount_Head_${p.currentMount}.png`);
  else if (p.currentPet) push(`${SPRITE_ROOT}stable/pets/Pet-${p.currentPet}.png`);

  return layers;
}

/**
 * 直接产出可用 innerHTML 的头像。
 * 角色图层都在 90×90 画布上，但人物本身画得偏右（左边留给武器），
 * CSS 会把整体左移一点让「人」视觉居中；
 * 宠物 81×99 贴左下、坐骑 105×105 铺满，尺寸按 Habitica 的原始规则给。
 */
export function avatarHtml(player, size = 90, extraClass = '') {
  const layers = avatarLayers(player);
  return `<span class="rpg-avatar ${extraClass}" style="width:${size}px;height:${size}px">${layers
    .map((src) => {
      let cls = 'lay-body';
      if (src.includes('/stable/pets/')) cls = 'lay-pet';
      else if (src.includes('/stable/mounts/')) cls = 'lay-mount';
      return `<img class="${cls}" src="${src}" alt="" onerror="this.style.display='none'">`;
    })
    .join('')}</span>`;
}
