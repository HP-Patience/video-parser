// 角色页：等级、经验、血量、金币、装备、外观与商店
import { S } from '../store.js';
import { esc } from '../util.js';
import { icon } from '../icons.js';
import { menu, modal, toast } from '../ui.js';
import { ensurePlayer, progress, avatarHtml, KLASS_NAME, RULES, power, gearPower } from '../rpg.js';

const SLOTS = [
  { key: 'weapon', name: '武器' },
  { key: 'armor', name: '护甲' },
  { key: 'head', name: '头盔' },
  { key: 'shield', name: '副手' },
  { key: 'body', name: '饰装' },
  { key: 'eyewear', name: '眼镜' },
  { key: 'headAccessory', name: '头饰' },
  { key: 'back', name: '背饰' }
];

const APPEARANCE_ROWS = [
  { key: 'size', label: '体型' },
  { key: 'hairStyle', label: '刘海' },
  { key: 'hairBase', label: '后发' },
  { key: 'hairColor', label: '发色' },
  { key: 'shirt', label: '衬衫' },
  { key: 'skin', label: '肤色' }
];

const ASSET = 'assets/rpg/';

const data = { gear: null, appearance: null, stable: null, achievements: null, bosses: null, prices: { pet: 15, mount: 30 } };
let loading = null;
let shopType = 'weapon';
let elRef = null;
let ctxRef = null;

function loadData() {
  if (data.gear && data.appearance && data.stable) return Promise.resolve(data);
  if (!loading) {
    loading = Promise.all([
      fetch('rpg/gear-index.json', { cache: 'force-cache' }).then((r) => (r.ok ? r.json() : {})),
      fetch('rpg/appearance.json', { cache: 'force-cache' }).then((r) => (r.ok ? r.json() : {})),
      fetch('rpg/stable.json', { cache: 'force-cache' }).then((r) => (r.ok ? r.json() : {})),
      fetch('/api/rpg', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/achievements', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    ])
      .then(([gear, appearance, stable, cfg, achv]) => {
        data.gear = gear || {};
        data.appearance = appearance || {};
        data.stable = stable && stable.pets ? stable : { pets: [], mounts: [] };
        if (cfg && cfg.prices) data.prices = cfg.prices;
        if (cfg && Array.isArray(cfg.bosses)) data.bosses = cfg.bosses;
        if (achv && Array.isArray(achv.list)) data.achievements = achv.list;
        return data;
      })
      .catch(() => {
        data.gear = {};
        data.appearance = {};
        data.stable = { pets: [], mounts: [] };
        return data;
      });
  }
  return loading;
}

function barClass(pct) {
  if (pct >= 0.66) return 'good';
  if (pct >= 0.33) return 'mid';
  return 'low';
}

function fmtTime(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function gearSpritePath(key, type, size) {
  const it = data.gear && data.gear[key];
  if (it && it.s) return ASSET + it.s;
  if (!key) return '';
  return type === 'armor' ? `${ASSET}gear/armor/${size || 'broad'}_${key}.png` : `${ASSET}gear/${type}/${key}.png`;
}

/* ------------------------------ 交互 ------------------------------ */

async function act(action, okMsg) {
  const res = await S.rpgAction(action);
  if (!res.ok) {
    toast(res.error, 'info');
    return false;
  }
  if (okMsg) toast(typeof okMsg === 'function' ? okMsg(res) : okMsg);
  await refreshAchievements();
  if (elRef) renderPlayer(elRef, ctxRef);
  return true;
}

function openEquipPicker(anchor, slot) {
  const p = ensurePlayer(S.state);
  const owned = p.owned
    .filter((key) => data.gear[key] && data.gear[key].t === slot.key)
    .map((key) => ({ key, meta: data.gear[key] }));

  const items = [
    { label2: `${slot.name}（${owned.length} 件）` },
    ...owned.map((x) => ({
      label: x.meta.n,
      checked: p.equipment[slot.key] === x.key,
      onClick: () => act({ action: 'equip', slot: slot.key, key: x.key }, `已装备 ${x.meta.n}`)
    })),
    ...(owned.length ? [{ sep: true }] : []),
    { label: '卸下', icon: 'close', onClick: () => act({ action: 'equip', slot: slot.key, key: null }, `已卸下${slot.name}`) },
    {
      label: '去商店挑一件',
      icon: 'crown',
      onClick: () => {
        shopType = slot.key;
        if (elRef) renderPlayer(elRef, ctxRef);
      }
    }
  ];
  menu(anchor, items, { width: 220 });
}

function pickerOption(kind, value, label, previewHtml) {
  const p = ensurePlayer(S.state);
  const current = p.appearance[kind] === value;
  return `<button class="rpg-pick${current ? ' on' : ''}" data-kind="${kind}" data-value="${esc(value)}">
    <span class="rpg-pick-art">${previewHtml}</span>
    <span class="rpg-pick-label">${esc(label)}</span>
  </button>`;
}

function openAppearanceSheet() {
  const p = ensurePlayer(S.state);
  const m = modal({
    title: '更换形象',
    width: 460,
    body: `<p class="rpg-sheet-tip">选一项继续，改完看上面的头像即可。</p><div class="rpg-appear-list">${appearanceHtml(p)}</div>`,
    footer: `<button class="btn" data-close>关闭</button>`
  });
  m.box.querySelectorAll('[data-appear]').forEach((node) => {
    node.addEventListener('click', () => {
      const row = APPEARANCE_ROWS.find((r) => r.key === node.dataset.appear);
      m.close();
      setTimeout(() => openAppearancePicker(node.dataset.appear, row ? row.label : '外观'), 140);
    });
  });
  m.box.querySelector('[data-close]').onclick = () => m.close();
}

function openAppearancePicker(kind, label) {
  const p = ensurePlayer(S.state);
  const ap = p.appearance;
  const a = data.appearance || {};
  const size = ap.size;
  let body = '';

  if (kind === 'size') {
    body = `<div class="rpg-pick-grid">${(a.sizes || ['broad', 'slim'])
      .map((s) => pickerOption('size', s, s === 'broad' ? '宽身' : '瘦身',
        `<img src="${ASSET}customize/shirts/${s}_shirt_white.png" alt="">`))
      .join('')}</div>`;
  } else if (kind === 'hairStyle' || kind === 'hairBase') {
    const prefix = kind === 'hairStyle' ? 'bangs_' : 'base_';
    const styles = (a.hairStyles || []).filter((s) => s.startsWith(prefix));
    body = `<div class="rpg-pick-grid">${styles
      .map((s) => pickerOption(kind, s, s.replace(prefix, ''),
        `<img src="${ASSET}customize/hair/hair_${s}_${ap.hairColor}.png" alt="">`))
      .join('')}</div>`;
  } else if (kind === 'hairColor') {
    body = `<div class="rpg-pick-grid">${(a.hairColors || [])
      .map((c) => pickerOption('hairColor', c, c,
        `<img src="${ASSET}customize/hair/hair_${ap.hairStyle}_${c}.png" alt="">`))
      .join('')}</div>`;
  } else if (kind === 'shirt') {
    body = `<div class="rpg-pick-grid">${(a.shirtColors || [])
      .map((c) => pickerOption('shirt', `${size}_shirt_${c}`, c,
        `<img src="${ASSET}customize/shirts/${size}_shirt_${c}.png" alt="">`))
      .join('')}</div>`;
  } else if (kind === 'skin') {
    body = `<div class="rpg-pick-grid">${(a.skinTones || [])
      .map((t) => pickerOption('skin', t, t,
        `<img src="${ASSET}customize/skin/skin_${t}.png" alt="">`))
      .join('')}</div>`;
  }

  modal({
    title: label,
    width: 620,
    body: body || '<p class="rpg-empty">素材清单还没生成，先运行 npm run rpg</p>',
    onMount: (box, close) => {
      box.querySelectorAll('.rpg-pick').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const ok = await act(
            { action: 'appearance', patch: { [btn.dataset.kind]: btn.dataset.value } },
            '外观已更新'
          );
          if (ok) close();
        });
      });
    }
  });
}

/* ------------------------------ 宠物 / 坐骑 ------------------------------ */

let mountSet = null;

function petByKey(key) {
  return (data.stable && data.stable.pets ? data.stable.pets : []).find((p) => p.key === key) || null;
}

function mountByKey(key) {
  return (data.stable && data.stable.mounts ? data.stable.mounts : []).find((m) => m.key === key) || null;
}

function hasMountForm(key) {
  if (!mountSet) mountSet = new Set((data.stable && data.stable.mounts ? data.stable.mounts : []).map((m) => m.key));
  return mountSet.has(key);
}

function openPetMenu(anchor, key) {
  const p = ensurePlayer(S.state);
  const pet = petByKey(key);
  const label = pet ? pet.name : key;
  const following = p.currentPet === key;
  const isMount = p.mounts.includes(key);
  const riding = p.currentMount === key;

  const items = [{ label2: label }];
  items.push({
    label: following ? '取消跟随' : '带在身边',
    icon: 'check',
    checked: following,
    onClick: () => act({ action: 'pet', key: following ? null : key }, following ? '已收起宠物' : `带上了${label}`)
  });

  if (isMount) {
    items.push({
      label: riding ? '停止骑乘' : '骑乘',
      icon: 'arrowUp',
      checked: riding,
      onClick: () => act({ action: 'mount', key: riding ? null : key }, riding ? '已下坐骑' : `骑上了${label}`)
    });
  } else if (hasMountForm(key)) {
    items.push({
      label: `喂养为坐骑（${data.prices.mount} 金币）`,
      icon: 'crown',
      onClick: () => act({ action: 'feed', key }, () => `${label} 长大了，现在可以骑`)
    });
  }

  menu(anchor, items, { width: 240 });
}

function openAdopt() {
  const p = ensurePlayer(S.state);
  const all = (data.stable && data.stable.pets ? data.stable.pets : []).slice();
  const owned = new Set(p.pets);

  const body = `<div class="rpg-adopt-head">
      <input class="rpg-search" type="text" placeholder="搜索宠物名或蛋名，例如 dragon / RoyalPurple" autocomplete="off" spellcheck="false" />
      <span class="rpg-adopt-tip">每只 ${data.prices.pet} 金币</span>
    </div>
    <div class="rpg-pet-grid" data-grid></div>`;

  modal({
    title: '领养宠物',
    width: 700,
    body,
    onMount: (box) => {
      const input = box.querySelector('.rpg-search');
      const grid = box.querySelector('[data-grid]');

      const draw = () => {
        const q = input.value.trim().toLowerCase();
        const list = all
          .filter((x) => !owned.has(x.key))
          .filter((x) => !q || x.name.toLowerCase().includes(q) || x.key.toLowerCase().includes(q))
          .slice(0, 240);
        if (!list.length) {
          grid.innerHTML = '<p class="rpg-empty">没有匹配的宠物（或者你已经全养完了）</p>';
          return;
        }
        grid.innerHTML = list.map((x) => `<button class="rpg-adopt" data-key="${x.key}" title="${esc(x.name)}">
          <img src="${ASSET}${x.file}" alt="" onerror="this.style.opacity=0.12">
          <span class="rpg-adopt-name">${esc(x.name)}</span>
          <span class="rpg-adopt-price">${data.prices.pet} 金</span>
        </button>`).join('');

        grid.querySelectorAll('.rpg-adopt').forEach((node) => {
          node.addEventListener('click', async () => {
            const key = node.dataset.key;
            const res = await S.rpgAction({ action: 'buyPet', key });
            if (!res.ok) return toast(res.error, 'info');
            owned.add(key);
            node.remove();
            toast(`领养了 ${(petByKey(key) || {}).name || key}`);
            if (elRef) renderPlayer(elRef, ctxRef);
          });
        });
      };

      input.addEventListener('input', draw);
      draw();
      setTimeout(() => input.focus(), 30);
    }
  });
}

function petCardHtml(p) {
  const pets = data.stable && data.stable.pets ? data.stable.pets : [];
  const total = pets.length;
  const mounted = p.currentMount ? (mountByKey(p.currentMount) || {}).name : '';
  const curPet = p.currentPet ? (petByKey(p.currentPet) || {}).name : '';
  const thumbs = p.pets.slice(0, 48).map((key) => {
    const pet = petByKey(key);
    const on = p.currentPet === key;
    return `<button class="rpg-pet${on ? ' on' : ''}" data-pet="${key}" title="${esc(pet ? pet.name : key)}">
      <img src="${ASSET}${pet ? pet.file : ''}" alt="" onerror="this.style.opacity=0.12">
    </button>`;
  }).join('');

  return `<section class="rpg-card rpg-pets">
    <h3>宠物
      <span class="rpg-shop-gold">已养 ${p.pets.length} / ${total}</span>
      <button class="rpg-link" data-act="adopt">领养</button>
    </h3>
    ${curPet ? `<p class="rpg-pet-bond">「${esc(curPet)}」陪你完成 ${p.counters.tasks} 个任务、专注 ${p.counters.pomodoros} 次</p>` : ''}
    ${mounted ? `<p class="rpg-pet-mount">正在骑乘：${esc(mounted)}</p>` : ''}
    ${thumbs
      ? `<div class="rpg-pet-row">${thumbs}</div>`
      : '<p class="rpg-empty">还没有宠物，点「领养」花 ' + data.prices.pet + ' 金币带一只回家</p>'}
    ${p.pets.length > 48 ? `<p class="rpg-tip">只显示前 48 只，共 ${p.pets.length} 只</p>` : ''}
  </section>`;
}

/* ------------------------------ 成就 ------------------------------ */

async function refreshAchievements() {
  try {
    const res = await fetch('/api/achievements', { cache: 'no-store' });
    const j = await res.json();
    if (j && Array.isArray(j.list)) data.achievements = j.list;
  } catch (_) { /* ignore */ }
}

function openAchievements() {
  const list = data.achievements || [];
  const unlocked = list.filter((a) => a.unlocked).sort((a, b) => (b.at || 0) - (a.at || 0));
  const locked = list.filter((a) => !a.unlocked).sort((a, b) => b.pct - a.pct);
  const item = (a) => `<div class="ach-item${a.unlocked ? '' : ' locked'}">
      <span class="ach-emoji">${a.emoji}</span>
      <span class="ach-main">
        <span class="ach-name">${esc(a.name)}</span>
        <span class="ach-desc">${esc(a.desc)}</span>
        ${a.unlocked
          ? `<span class="ach-when">${new Date(a.at).toLocaleDateString('zh-CN')} 解锁</span>`
          : `<span class="ach-bar"><i style="width:${a.pct}%"></i></span>`}
      </span>
      ${a.unlocked ? `<span class="ach-check">✓</span>` : `<span class="ach-num">${a.value}/${a.target}</span>`}
    </div>`;

  modal({
    title: `成就 ${unlocked.length} / ${list.length}`,
    width: 660,
    body: `<div class="ach-grid">${unlocked.concat(locked).map(item).join('')}</div>`
  });
}

function achievementsCardHtml() {
  const list = data.achievements;
  if (!list) return '';
  const unlocked = list.filter((a) => a.unlocked);
  const next = list.filter((a) => !a.unlocked).sort((a, b) => b.pct - a.pct).slice(0, 3);

  return `<section class="rpg-card rpg-ach">
    <h3>成就
      <span class="rpg-shop-gold">已解锁 ${unlocked.length} / ${list.length}</span>
      <button class="rpg-link" data-act="achievements">全部</button>
    </h3>
    ${unlocked.length
      ? `<div class="ach-row">${unlocked.slice(0, 12).map((a) => `<span class="ach-chip" title="${esc(a.desc)}"><i>${a.emoji}</i>${esc(a.name)}</span>`).join('')}</div>`
      : '<p class="rpg-empty">还没有成就，完成第一个任务就能拿到「开张」</p>'}
    ${next.length
      ? `<div class="ach-next">${next.map((a) => `<div class="ach-prog">
          <span class="ach-prog-name">${a.emoji} ${esc(a.name)}</span>
          <span class="ach-bar"><i style="width:${a.pct}%"></i></span>
          <span class="ach-num">${a.value}/${a.target}</span>
        </div>`).join('')}</div>`
      : ''}
  </section>`;
}

/* ------------------------------ Boss ------------------------------ */

function bossCardHtml(p, pw) {
  const bosses = data.bosses || [];
  if (!bosses.length) return '';
  const battle = Number(p.counters.battle) || 0;
  const rows = bosses
    .map((b) => {
      const cleared = (p.bossCleared || []).includes(b.id);
      const hp = cleared ? 0 : (p.bossHp || {})[b.id] || b.hp;
      const lackPower = pw < b.power;
      const lackCost = battle < b.cost;
      const disabled = cleared || lackPower || lackCost;
      const pct = Math.max(0, Math.min(100, Math.round((1 - hp / b.hp) * 100)));
      return `<div class="boss-row${cleared ? ' cleared' : ''}">
        <div class="boss-head">
          <span class="boss-name">${esc(b.name)}</span>
          ${cleared ? '<span class="boss-tag done">已通关</span>' : lackPower ? `<span class="boss-tag">战力需 ${b.power}</span>` : '<span class="boss-tag ok">可挑战</span>'}
          <span class="spacer"></span>
          <span class="boss-cost">${b.cost} 战绩点</span>
        </div>
        <p class="boss-desc">${esc(b.desc)}</p>
        <div class="boss-hp"><i style="width:${pct}%"></i></div>
        <div class="boss-foot">
          <span class="boss-hpnum">${hp} / ${b.hp} HP</span>
          <span class="spacer"></span>
          <button class="btn${disabled ? '' : ' primary'}" data-boss="${b.id}" ${disabled ? 'disabled' : ''}>${cleared ? '已通关' : '挑战'}</button>
        </div>
      </div>`;
    })
    .join('');
  return `<section class="rpg-card rpg-boss">
    <h3>Boss <span class="rpg-shop-gold">战绩点 ${battle}</span></h3>
    <p class="rpg-tip">完成任务 +1 战绩点，专注一次 +2；战力越高单次伤害越大。</p>
    <div class="boss-list">${rows}</div>
  </section>`;
}

/* ------------------------------ 渲染 ------------------------------ */

function heroHtml(p, pr, pw) {
  return `<section class="rpg-hero">
    <div class="rpg-hero-art" data-act="appearance" title="点击更换形象">
      ${avatarHtml(p, 180, 'rpg-hero-avatar')}
      <span class="rpg-hero-edit">${icon('edit', 13)}</span>
    </div>
    <div class="rpg-hero-main">
      <div class="rpg-hero-head">
        <h2>Lv ${pr.level}</h2>
        <span class="rpg-klass">${KLASS_NAME[p.klass] || p.klass}</span>
        <span class="rpg-power" title="战力 = 等级×10 + 装备 + 宠物/坐骑 + 成就">${icon('flag', 13)} 战力 ${pw}</span>
        <span class="rpg-gold">${icon('crown', 14)} ${pr.gold}</span>
      </div>
      <div class="rpg-bar-row">
        <span class="rpg-bar-label">经验</span>
        <span class="rpg-bar"><i class="xp" style="width:${(pr.pct * 100).toFixed(1)}%"></i></span>
        <span class="rpg-bar-num">${pr.xp} / ${pr.need}</span>
      </div>
      <div class="rpg-bar-row">
        <span class="rpg-bar-label">生命</span>
        <span class="rpg-bar"><i class="hp ${barClass(pr.hpPct)}" style="width:${(pr.hpPct * 100).toFixed(1)}%"></i></span>
        <span class="rpg-bar-num">${pr.hp} / ${pr.maxHp}</span>
      </div>
      <div class="rpg-counters">
        <span>完成任务 <b>${p.counters.tasks}</b></span>
        <span>习惯打卡 <b>${p.counters.habits}</b></span>
        <span>专注番茄 <b>${p.counters.pomodoros}</b></span>
        <span>倒下 <b>${p.counters.faints}</b></span>
      </div>
    </div>
  </section>`;
}

/* 装备素材是 90×90 的「穿戴画布」，道具本身只画在中间一小块（实测 24~48px），
   直接塞进 20px 就只剩一两个像素的点，看着像图标丢了。这里按不透明像素的真实
   范围裁剪后再等比缩放，图标才清晰。结果按图片路径缓存，同一轮渲染不重复计算。 */
const iconCache = new Map();
const ICON_OUT = 40; // 2x，适配高分屏

function cropGearIcon(src) {
  if (iconCache.has(src)) return Promise.resolve(iconCache.get(src));
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const cx = cv.getContext('2d', { willReadFrequently: true });
        cx.drawImage(img, 0, 0);
        const d = cx.getImageData(0, 0, w, h).data;
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;
        for (let y = 0; y < h; y += 1) {
          for (let x = 0; x < w; x += 1) {
            if (d[(y * w + x) * 4 + 3] > 8) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX < 0) {
          iconCache.set(src, null);
          resolve(null);
          return;
        }
        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        const out = document.createElement('canvas');
        out.width = ICON_OUT;
        out.height = ICON_OUT;
        const ox = out.getContext('2d');
        const scale = Math.min(ICON_OUT / bw, ICON_OUT / bh);
        ox.imageSmoothingEnabled = false;
        ox.drawImage(cv, minX, minY, bw, bh,
          (ICON_OUT - bw * scale) / 2, (ICON_OUT - bh * scale) / 2, bw * scale, bh * scale);
        const url = out.toDataURL();
        iconCache.set(src, url);
        resolve(url);
      } catch (err) {
        iconCache.set(src, null);
        resolve(null);
      }
    };
    img.onerror = () => {
      iconCache.set(src, null);
      resolve(null);
    };
    img.src = src;
  });
}

function hydrateGearIcons(root) {
  root.querySelectorAll('img[data-spr]').forEach(async (img) => {
    const src = img.dataset.spr;
    const url = await cropGearIcon(src);
    if (!img.isConnected) return;
    img.src = url || src; // 裁剪失败时退回原图，至少不空着
  });
}

function slotsHtml(p) {
  const size = p.appearance.size;
  return SLOTS.map((slot) => {
    const key = p.equipment[slot.key];
    const it = key ? data.gear && data.gear[key] : null;
    const pow = it ? gearPower(it.v) : 0;
    // 槽位名在前、图标在后：8 个槽位的名称因此左对齐成一列（图标有无都不会挤动名称）
    return `<button class="rpg-slot${key ? '' : ' empty'}" data-slot="${slot.key}">
      <span class="rpg-slot-label">${slot.name}</span>
      <span class="rpg-slot-ico">${key ? `<img data-spr="${gearSpritePath(key, slot.key, size)}" alt="" onerror="this.remove()">` : ''}</span>
      <span class="rpg-slot-name">${key ? esc(it ? it.n : key) : '未装备'}</span>
      ${pow ? `<span class="rpg-slot-pow">+${pow}</span>` : ''}
    </button>`;
  }).join('');
}

function appearanceHtml(p) {
  const ap = p.appearance;
  const a = data.appearance || {};
  const labels = {
    size: ap.size === 'slim' ? '瘦身' : '宽身',
    hairStyle: String(ap.hairStyle || '').replace(/^bangs_/, ''),
    hairBase: String(ap.hairBase || '').replace(/^base_/, ''),
    hairColor: ap.hairColor,
    shirt: String(ap.shirt || '').replace(/^(broad|slim)_shirt_/, ''),
    skin: ap.skin
  };
  const count = {
    size: (a.sizes || []).length,
    hairStyle: (a.hairStyles || []).filter((s) => s.startsWith('bangs_')).length,
    hairBase: (a.hairStyles || []).filter((s) => s.startsWith('base_')).length,
    hairColor: (a.hairColors || []).length,
    shirt: (a.shirtColors || []).length,
    skin: (a.skinTones || []).length
  };
  return APPEARANCE_ROWS.map((row) => `<button class="rpg-appear" data-appear="${row.key}">
    <span class="rpg-appear-label">${row.label}</span>
    <span class="rpg-appear-value">${esc(labels[row.key] || '—')}</span>
    <span class="rpg-appear-count">共 ${count[row.key] || 0}</span>
  </button>`).join('');
}

function shopHtml(p) {
  const tabs = SLOTS.map((s) => `<button class="rpg-tab${shopType === s.key ? ' on' : ''}" data-tab="${s.key}">${s.name}</button>`).join('');
  const items = Object.keys(data.gear || {})
    .map((key) => ({ key, meta: data.gear[key] }))
    .filter((x) => x.meta.t === shopType && x.meta.b && x.meta.v > 0)
    .sort((a, b) => a.meta.v - b.meta.v);

  const cards = items.map((x) => {
    const owned = p.owned.includes(x.key);
    const equipped = p.equipment[x.meta.t] === x.key;
    const afford = p.gold >= x.meta.v;
    return `<div class="rpg-shop-card${equipped ? ' on' : ''}${owned ? ' owned' : ''}" data-key="${x.key}"
      title="${esc(x.meta.n)} · ${x.meta.v} 金币">
      <img class="rpg-shop-art" src="${ASSET}${x.meta.s || ''}" alt="" onerror="this.style.opacity=0.12">
      <span class="rpg-shop-name">${esc(x.meta.n)}</span>
      <span class="rpg-shop-price${!owned && !afford ? ' short' : ''}">${
        equipped ? '装备中' : owned ? '已拥有' : `${x.meta.v} 金`
      }</span>
    </div>`;
  }).join('');

  return `<div class="rpg-tabs">${tabs}</div>
    <div class="rpg-shop-grid">${cards || '<p class="rpg-empty">这个分类没有在售装备</p>'}</div>`;
}

function eventsHtml() {
  const events = (S.state.events || []).slice(-12).reverse();
  if (!events.length) return '<p class="rpg-empty">还没有结算记录，去完成一个任务试试</p>';
  return events.map((e) => {
    const bits = [];
    if (e.xp) bits.push(`<b class="${e.xp > 0 ? 'gain' : 'loss'}">${e.xp > 0 ? '+' : ''}${e.xp} XP</b>`);
    if (e.gold) bits.push(`<b class="${e.gold > 0 ? 'gain' : 'loss'}">${e.gold > 0 ? '+' : ''}${e.gold} 金币</b>`);
    if (e.hp) bits.push(`<b class="${e.hp > 0 ? 'gain' : 'loss'}">${e.hp > 0 ? '+' : ''}${e.hp} HP</b>`);
    return `<div class="rpg-event">
      <span class="rpg-event-time">${fmtTime(e.t)}</span>
      <span class="rpg-event-note">${esc(e.note || e.type)}</span>
      <span class="rpg-event-delta">${bits.join(' ') || '—'}</span>
    </div>`;
  }).join('');
}

export function renderPlayer(el, ctx) {
  elRef = el;
  ctxRef = ctx;
  const p = ensurePlayer(S.state);
  const pr = progress(p);
  const pw = power(p, data.gear, data.achievements ? data.achievements.filter((a) => a.unlocked).length : 0);

  el.innerHTML = `<div class="rpg-page">
    ${heroHtml(p, pr, pw)}
    <section class="rpg-cols">
      <div class="rpg-card">
        <h3>装备</h3>
        <div class="rpg-slots">${slotsHtml(p)}</div>
      </div>
      <div class="rpg-card">
        <h3>外观</h3>
        <div class="rpg-appear-list">${appearanceHtml(p)}</div>
      </div>
    </section>

    <section class="rpg-cols">
      ${data.stable ? petCardHtml(p) : ''}
      ${achievementsCardHtml()}
    </section>

    ${bossCardHtml(p, pw)}

    <section class="rpg-card rpg-shop">
      <h3>商店 <span class="rpg-shop-gold">${icon('crown', 13)} ${pr.gold}</span></h3>
      <div class="rpg-shop-body">${data.gear ? shopHtml(p) : '<p class="rpg-empty">正在载入道具…</p>'}</div>
    </section>

    <section class="rpg-cols">
      <div class="rpg-card">
        <h3>最近结算</h3>
        <div class="rpg-events">${eventsHtml()}</div>
      </div>
      <div class="rpg-card">
        <h3>当前规则</h3>
        <div class="rpg-rule-list">
          <span>完成任务 <b>+${RULES.task.xp}</b> 起，优先级每级 <b>+${RULES.task.xpPerPriority}</b></span>
          <span>难度加成：子任务每个 <b>+${RULES.task.subtaskXp}</b>（上限 +${RULES.task.subtaskCap}）、备注越长越多、定时/重复各 <b>+1</b></span>
          <span>清单经验倍率 <b>${RULES.task.weightMin}x–${RULES.task.weightMax}x</b>（清单「⋯」→ 经验倍率）</span>
          <span>习惯达标 <b>+${RULES.habit.xp} XP / +${RULES.habit.gold} 金币</b></span>
          <span>番茄结束 <b>+${RULES.pomodoro.xp} XP / +${RULES.pomodoro.gold} 金币</b></span>
          <span>过期任务每个 <b>−${RULES.daily.hpPerTask} HP</b>，每日上限 <b>−${RULES.daily.hpCap}</b></span>
          <span>血量归零 <b>掉一级 · 金币减半 · 回满血</b></span>
          <span>升级 <b>+${RULES.levelUp.hpGain} 生命上限</b>，战力随之提高（战力 = 等级×10 + 装备 + 宠物/坐骑 + 成就）</span>
          <span>宠物每只 <b>+2 战力</b>、坐骑每个 <b>+5 战力</b>，装备按价值折算战力</span>
        </div>
      </div>
    </section>
  </div>`;

  hydrateGearIcons(el);

  el.querySelectorAll('[data-boss]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const ok = await act({ action: 'challenge', id: btn.dataset.boss }, (res) => {
        const r = res.boss;
        if (!r) return '挑战完成';
        if (r.cleared) return `击败「${r.boss.name}」 +${r.gold} 金币 +${r.xp} XP`;
        return `造成 ${r.damage} 点伤害，剩 ${r.hp} HP`;
      });
      if (!ok) btn.disabled = false;
    })
  );

  el.querySelectorAll('.rpg-slot').forEach((node) => {
    node.addEventListener('click', () => {
      const slot = SLOTS.find((s) => s.key === node.dataset.slot);
      if (!data.gear) return toast('道具目录还没载入完', 'info');
      openEquipPicker(node, slot);
    });
  });

  el.querySelectorAll('[data-appear]').forEach((node) => {
    node.addEventListener('click', () => {
      if (!data.appearance) return toast('外观清单还没载入完', 'info');
      const row = APPEARANCE_ROWS.find((r) => r.key === node.dataset.appear);
      openAppearancePicker(node.dataset.appear, row ? row.label : '外观');
    });
  });

  el.querySelector('[data-act="appearance"]')?.addEventListener('click', () => {
    if (!data.appearance) return toast('外观清单还没载入完', 'info');
    openAppearanceSheet();
  });

  el.querySelectorAll('[data-tab]').forEach((node) => {
    node.addEventListener('click', () => {
      shopType = node.dataset.tab;
      renderPlayer(el, ctx);
    });
  });

  el.querySelectorAll('.rpg-shop-card').forEach((node) => {
    node.addEventListener('click', async () => {
      const key = node.dataset.key;
      const meta = data.gear[key];
      if (!meta) return;
      if (p.owned.includes(key)) {
        if (p.equipment[meta.t] === key) return toast('已经装备着了', 'info');
        await act({ action: 'equip', slot: meta.t, key }, `已装备 ${meta.n}`);
      } else {
        await act({ action: 'buy', key }, (res) => `买入 ${(res.item && res.item.name) || meta.n}（剩余 ${res.player.gold} 金币）`);
      }
    });
  });

  el.querySelectorAll('.rpg-pet').forEach((node) => {
    node.addEventListener('click', () => openPetMenu(node, node.dataset.pet));
  });

  el.querySelector('[data-act="adopt"]')?.addEventListener('click', () => {
    if (!data.stable) return toast('宠物清单还没载入完', 'info');
    openAdopt();
  });

  el.querySelector('[data-act="achievements"]')?.addEventListener('click', () => {
    if (!data.achievements) return toast('成就还没载入完', 'info');
    openAchievements();
  });

  if (!data.gear || !data.appearance || !data.stable) {
    loadData().then(() => { if (elRef === el) renderPlayer(el, ctx); });
  }
}
