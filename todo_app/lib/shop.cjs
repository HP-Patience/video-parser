'use strict';
/**
 * 商店与换装：金币购买装备、切换装备槽、更换外观。
 *
 * 道具目录来自 tools/build-rpg-data.cjs 生成的 public/rpg/gear-index.json，
 * 这里只做「校验 + 扣钱 + 写 player」，数值规则仍在 rpg.cjs。
 * 所有函数直接修改传入的 state，失败时抛出带中文 message 的错误。
 */
const fs = require('fs');
const path = require('path');
const rpg = require('./rpg.cjs');

const ROOT = path.join(__dirname, '..');
const INDEX_FILE = path.join(ROOT, 'public', 'rpg', 'gear-index.json');
const APPEARANCE_FILE = path.join(ROOT, 'public', 'rpg', 'appearance.json');
const STABLE_FILE = path.join(ROOT, 'public', 'rpg', 'stable.json');

/** 宠物与坐骑的定价（金币） */
const PET_PRICE = 15;
const MOUNT_PRICE = 30;

const SLOTS = ['weapon', 'armor', 'head', 'shield', 'back', 'body', 'headAccessory', 'eyewear'];
const SLOT_NAME = {
  weapon: '武器', armor: '护甲', head: '头盔', shield: '副手',
  back: '背饰', body: '饰装', headAccessory: '头饰', eyewear: '眼镜'
};
const SLOT_ALIAS = Object.fromEntries(Object.entries(SLOT_NAME).map(([k, v]) => [v, k]));

function normalizeSlot(slot) {
  const s = String(slot || '').trim();
  if (SLOTS.includes(s)) return s;
  return SLOT_ALIAS[s] || null;
}

let cacheIndex = null;
let cacheAppearance = null;
let cacheStable = null;
let maps = null;

function catalog() {
  if (!cacheIndex) {
    if (!fs.existsSync(INDEX_FILE)) {
      throw new Error('缺少道具目录，先运行 npm run rpg 生成 public/rpg/gear-index.json');
    }
    cacheIndex = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
  }
  return cacheIndex;
}

function appearance() {
  if (!cacheAppearance) {
    if (!fs.existsSync(APPEARANCE_FILE)) {
      throw new Error('缺少外观清单，先运行 npm run rpg 生成 public/rpg/appearance.json');
    }
    cacheAppearance = JSON.parse(fs.readFileSync(APPEARANCE_FILE, 'utf8'));
  }
  return cacheAppearance;
}

function stable() {
  if (!cacheStable) {
    if (!fs.existsSync(STABLE_FILE)) {
      throw new Error('缺少宠物清单，先运行 npm run rpg 生成 public/rpg/stable.json');
    }
    cacheStable = JSON.parse(fs.readFileSync(STABLE_FILE, 'utf8'));
    maps = {
      pets: new Map(cacheStable.pets.map((p) => [p.key, p])),
      mounts: new Map(cacheStable.mounts.map((m) => [m.key, m]))
    };
  }
  return cacheStable;
}

function petInfo(key) {
  stable();
  return maps.pets.get(key) || null;
}

function mountInfo(key) {
  stable();
  return maps.mounts.get(key) || null;
}

/** 宠物目录（带价格与是否可喂养为坐骑） */
function petCatalog() {
  const s = stable();
  return s.pets.map((p) => ({
    key: p.key,
    name: p.name,
    egg: p.egg,
    potion: p.potion,
    file: p.file,
    price: PET_PRICE,
    mountable: maps.mounts.has(p.key)
  }));
}

function resolvePet(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  stable();
  if (maps.pets.has(raw)) return maps.pets.get(raw);
  const lower = raw.toLowerCase();
  const exact = [...maps.pets.values()].filter((p) => p.name.toLowerCase() === lower);
  if (exact.length === 1) return exact[0];
  const fuzzy = [...maps.pets.values()].filter((p) => p.name.toLowerCase().includes(lower) || p.key.toLowerCase().includes(lower));
  if (fuzzy.length === 1) return fuzzy[0];
  if (fuzzy.length > 1) {
    const err = new Error(`「${raw}」匹配到 ${fuzzy.length} 只宠物，请写得更具体或直接用 key：\n` +
      fuzzy.slice(0, 10).map((p) => `  ${p.key}  ${p.name}`).join('\n'));
    err.code = 'AMBIGUOUS';
    throw err;
  }
  return null;
}

/** 可购买的道具（有标价且允许购买），按类型分组 */
function shopList(opts = {}) {
  const idx = catalog();
  const type = opts.type && SLOTS.includes(opts.type) ? opts.type : null;
  const list = [];
  for (const key of Object.keys(idx)) {
    const it = idx[key];
    if (!it.b || !(it.v > 0)) continue;
    if (type && it.t !== type) continue;
    list.push({ key, name: it.n, type: it.t, klass: it.k, value: it.v, sprite: it.s });
  }
  list.sort((a, b) => a.value - b.value || a.name.localeCompare(b.name, 'en'));
  return list;
}

/** 已拥有的道具，按类型分组 */
function ownedList(state, type) {
  const idx = catalog();
  const p = rpg.ensure(state);
  return p.owned
    .map((key) => {
      const it = idx[key];
      if (!it) return null;
      if (type && it.t !== type) return null;
      return { key, name: it.n, type: it.t, klass: it.k, value: it.v, sprite: it.s, equipped: p.equipment[it.t] === key };
    })
    .filter(Boolean)
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'en'));
}

function itemInfo(key) {
  const it = catalog()[key];
  if (!it) return null;
  return { key, name: it.n, type: it.t, klass: it.k, value: it.v, sprite: it.s, canBuy: Boolean(it.b) };
}

/** 支持用 key 或名称查道具（名称可模糊，但必须唯一） */
function resolveItem(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const idx = catalog();
  if (idx[raw]) return itemInfo(raw);

  const lower = raw.toLowerCase();
  const exact = Object.keys(idx).filter((k) => idx[k].n && idx[k].n.toLowerCase() === lower);
  if (exact.length === 1) return itemInfo(exact[0]);
  const fuzzy = Object.keys(idx).filter((k) => idx[k].n && idx[k].n.toLowerCase().includes(lower));
  if (fuzzy.length === 1) return itemInfo(fuzzy[0]);
  if (fuzzy.length > 1) {
    const err = new Error(`「${raw}」匹配到 ${fuzzy.length} 件装备，请写得更具体或直接用 key：\n` +
      fuzzy.slice(0, 10).map((k) => `  ${k}  ${idx[k].n}`).join('\n'));
    err.code = 'AMBIGUOUS';
    throw err;
  }
  return null;
}

/* ------------------------------ 购买 ------------------------------ */

function buy(state, key) {
  const p = rpg.ensure(state);
  const it = itemInfo(key);
  if (!it) throw new Error(`没有这件装备：${key}`);
  if (p.owned.includes(key)) throw new Error(`已经拥有「${it.name}」`);
  if (!it.canBuy) throw new Error(`「${it.name}」不在商店出售`);
  if (!(it.value > 0)) throw new Error(`「${it.name}」没有标价`);
  if (p.gold < it.value) {
    throw new Error(`金币不够：「${it.name}」要 ${it.value}，你现在有 ${p.gold}`);
  }

  p.gold -= it.value;
  p.owned.push(key);
  rpg.logEvent(state, { type: 'buy', gold: -it.value, note: `购买 ${it.name}` });
  return { player: p, item: it };
}

/* ------------------------------ 装备 ------------------------------ */

function equip(state, slot, key) {
  const p = rpg.ensure(state);
  const slotKey = normalizeSlot(slot);
  if (!slotKey) throw new Error(`未知的装备槽：${slot}（可用：${SLOTS.join(' / ')}）`);

  if (key == null || key === '' || key === 'none' || key === '-') {
    p.equipment[slotKey] = null;
    return { player: p, item: null };
  }
  const it = itemInfo(key);
  if (!it) throw new Error(`没有这件装备：${key}`);
  if (it.type !== slotKey) throw new Error(`「${it.name}」属于${SLOT_NAME[it.type] || it.type}，不能装到${SLOT_NAME[slotKey]}`);
  if (!p.owned.includes(key)) {
    throw new Error(`还没有「${it.name}」，先去商店买（${it.value} 金币）`);
  }
  p.equipment[slotKey] = key;
  return { player: p, item: it };
}

/* ------------------------------ 外观 ------------------------------ */

const APPEARANCE_KEYS = ['size', 'skin', 'shirt', 'hairStyle', 'hairBase', 'hairColor'];

function setAppearance(state, patch) {
  const p = rpg.ensure(state);
  const a = appearance();
  const next = Object.assign({}, p.appearance);
  const applied = {};

  for (const key of APPEARANCE_KEYS) {
    if (patch[key] === undefined) continue;
    const value = String(patch[key]);
    if (key === 'size') {
      if (!a.sizes.includes(value)) throw new Error(`体型只能是 ${a.sizes.join(' / ')}`);
      applied.size = value;
    } else if (key === 'skin') {
      if (!a.skinTones.includes(value)) throw new Error(`未知肤色：${value}`);
      applied.skin = value;
    } else if (key === 'shirt') {
      if (!a.shirts.some((s) => s.name === value)) throw new Error(`未知衬衫：${value}`);
      applied.shirt = value;
    } else if (key === 'hairStyle') {
      if (!a.hairStyles.includes(value)) throw new Error(`未知发型：${value}`);
      applied.hairStyle = value;
    } else if (key === 'hairBase') {
      if (!a.hairStyles.includes(value)) throw new Error(`未知后发：${value}`);
      applied.hairBase = value;
    } else if (key === 'hairColor') {
      if (!a.hairColors.includes(value)) throw new Error(`未知发色：${value}`);
      applied.hairColor = value;
    }
  }
  if (!Object.keys(applied).length) throw new Error('没有要改的外观项');

  Object.assign(next, applied);
  // 换体型时衬衫要跟着换前缀，否则会穿错尺寸
  if (applied.size) {
    const m = /^(broad|slim)_shirt_(.+)$/.exec(next.shirt);
    if (m) next.shirt = `${applied.size}_shirt_${m[2]}`;
  }
  p.appearance = next;
  return { player: p, appearance: next };
}

/* ------------------------------ 宠物 / 坐骑 ------------------------------ */

function buyPet(state, key) {
  const p = rpg.ensure(state);
  const pet = petInfo(key);
  if (!pet) throw new Error(`没有这只宠物：${key}`);
  if (p.pets.includes(key)) throw new Error(`已经养着「${pet.name}」了`);
  if (p.gold < PET_PRICE) throw new Error(`金币不够：领养「${pet.name}」要 ${PET_PRICE}，你现在有 ${p.gold}`);

  p.gold -= PET_PRICE;
  p.pets.push(key);
  if (!p.currentPet) p.currentPet = key; // 第一只自动跟随
  rpg.logEvent(state, { type: 'pet', gold: -PET_PRICE, note: `领养 ${pet.name}` });
  return { player: p, pet };
}

function setPet(state, key) {
  const p = rpg.ensure(state);
  if (key == null || key === '' || key === 'none') {
    p.currentPet = null;
    return { player: p, pet: null };
  }
  const pet = petInfo(key);
  if (!pet) throw new Error(`没有这只宠物：${key}`);
  if (!p.pets.includes(key)) throw new Error(`还没有「${pet.name}」，先去领养（${PET_PRICE} 金币）`);
  p.currentPet = key;
  return { player: p, pet };
}

function feedPet(state, key) {
  const p = rpg.ensure(state);
  const pet = petInfo(key);
  if (!pet) throw new Error(`没有这只宠物：${key}`);
  if (!p.pets.includes(key)) throw new Error(`先领养「${pet.name}」才能喂养`);
  if (p.mounts.includes(key)) throw new Error(`「${pet.name}」已经是坐骑了`);
  if (!mountInfo(key)) throw new Error(`「${pet.name}」没有坐骑形态`);
  if (p.gold < MOUNT_PRICE) throw new Error(`金币不够：喂养「${pet.name}」要 ${MOUNT_PRICE}，你现在有 ${p.gold}`);

  p.gold -= MOUNT_PRICE;
  p.mounts.push(key);
  rpg.logEvent(state, { type: 'mount', gold: -MOUNT_PRICE, note: `喂养 ${pet.name}` });
  return { player: p, mount: mountInfo(key) };
}

function setMount(state, key) {
  const p = rpg.ensure(state);
  if (key == null || key === '' || key === 'none') {
    p.currentMount = null;
    return { player: p, mount: null };
  }
  const mount = mountInfo(key);
  if (!mount) throw new Error(`没有这只坐骑：${key}`);
  if (!p.mounts.includes(key)) throw new Error(`「${mount.name}」还不是坐骑，先喂养`);
  p.currentMount = key;
  return { player: p, mount };
}

/* ------------------------------ 自定义奖励 ------------------------------ */

/** 花金币兑换一个现实奖励（看剧、奶茶之类），奖励条目本身由前端/CLI 维护 */
function redeemReward(state, id) {
  const p = rpg.ensure(state);
  if (!Array.isArray(state.rewards)) state.rewards = [];
  const reward = state.rewards.find((x) => x.id === id);
  if (!reward) throw new Error('找不到这个奖励');
  if (reward.archived) throw new Error('这个奖励已归档');

  const price = Math.max(0, Number(reward.price) || 0);
  if (p.gold < price) {
    throw new Error(`金币不够：「${reward.name}」要 ${price}，你现在有 ${p.gold}`);
  }

  p.gold -= price;
  reward.redeemCount = (Number(reward.redeemCount) || 0) + 1;
  reward.lastRedeemedAt = Date.now();
  reward.modifiedTime = Date.now();
  rpg.logEvent(state, { type: 'redeem', gold: -price, note: `兑换 ${reward.name}` });
  return { player: p, reward };
}

module.exports = {
  SLOTS,
  SLOT_NAME,
  normalizeSlot,
  catalog,
  appearance,
  stable,
  shopList,
  ownedList,
  itemInfo,
  resolveItem,
  buy,
  equip,
  setAppearance,
  PET_PRICE,
  MOUNT_PRICE,
  petInfo,
  mountInfo,
  petCatalog,
  resolvePet,
  buyPet,
  setPet,
  feedPet,
  setMount,
  redeemReward
};
