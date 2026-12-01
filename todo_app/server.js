'use strict';
/**
 * 滴答清单 · 个人版 —— 本地服务
 * 只监听 127.0.0.1，数据保存在 data/store.json，每次写入做原子替换并保留历史备份。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const store = require('./lib/store.cjs');
const rpg = require('./lib/rpg.cjs');
const shop = require('./lib/shop.cjs');
const review = require('./lib/review.cjs');
const achievements = require('./lib/achievements.cjs');
const { calendarFeed } = require('./lib/calendar-feed.cjs');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const STORE_FILE = store.STORE_FILE;
const DATA_DIR = store.DATA_DIR;
const DESKTOP_CHILD = process.env.DIDA_DESKTOP_CHILD === '1';

store.ensureDirs();

/** 当前战力：等级 + 装备（按道具目录折算）+ 宠物/坐骑 + 已解锁成就 */
function powerOf(state) {
  const p = rpg.ensure(state);
  let gearScore = 0;
  try {
    const cat = shop.catalog();
    for (const slot of Object.keys(p.equipment || {})) {
      const key = p.equipment[slot];
      if (key && cat[key]) gearScore += rpg.gearPower(cat[key].v);
    }
  } catch (_) {}
  achievements.check(state);
  const unlocked = achievements.progressList(state).filter((a) => a.unlocked).length;
  return rpg.power(p, { gearScore, achievements: unlocked });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav'
};

const readStore = store.readStore;
const writeStore = store.writeStore;

/* --------------------------------- HTTP --------------------------------- */

function sendJson(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req, limit = 32 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const target = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!target.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  fs.stat(target, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 Not Found');
      return;
    }
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(target).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const p = url.pathname;

  try {
    if (p === '/api/calendar.ics' && req.method === 'GET') {
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || '')) {
        return sendJson(res, 403, { error: '仅支持本机日历订阅' });
      }
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(calendarFeed(readStore().tasks));
    }

    if (p === '/api/state' && req.method === 'GET') {
      return sendJson(res, 200, readStore());
    }

    if (p === '/api/state' && (req.method === 'PUT' || req.method === 'POST')) {
      const body = JSON.parse(await readBody(req));
      // 兼容旧格式（直接发 state）与新格式（{ state, base }）
      const incomingRaw = body && body.state ? body.state : body;
      const base = body && body.state ? body.base : null;
      const disk = readStore();
      // 合并过程会就地修改 disk 里的对象，结算比对需要改之前的副本
      const diskSnapshot = JSON.parse(JSON.stringify(disk));

      let incoming = store.normalize(incomingRaw);
      let merged = false;
      if (base) {
        // 三路合并：界面只覆盖自己改过的部分，别人（CLI / 另一个窗口）的改动保留
        const combined = store.mergeStates(store.normalize(base), disk, incoming);
        merged = JSON.stringify(combined) !== JSON.stringify(incoming);
        incoming = combined;
      }
      incoming.rev = disk.rev;
      // RPG 结算：比对磁盘版本与本次提交（完成/取消任务、习惯达标、番茄），再补当日过期检查
      const rpgResult = rpg.tick(incoming, diskSnapshot);
      const freshAchv = achievements.check(incoming);
      await writeStore(incoming);

      if (base && merged) {
        // 只告诉前端"发生了合并"，不把整份状态推回去（避免打断正在编辑的界面）
        return sendJson(res, 200, { ok: true, rev: incoming.rev, updatedAt: incoming.updatedAt, merged: true, rpg: rpgResult, player: incoming.player, achievements: freshAchv });
      }
      return sendJson(res, 200, { ok: true, rev: incoming.rev, updatedAt: incoming.updatedAt, rpg: rpgResult, player: incoming.player, achievements: freshAchv });
    }

    // 成就进度（会顺带补发历史成就，但不落盘 —— 下次保存时自然带上）
    if (p === '/api/achievements' && req.method === 'GET') {
      const state = readStore();
      achievements.check(state);
      const list = achievements.progressList(state);
      return sendJson(res, 200, {
        ok: true,
        unlocked: list.filter((a) => a.unlocked).length,
        total: list.length,
        list
      });
    }

    // 周期回顾：界面的「回顾」页直接用服务端算好的结果，避免前后端两套统计逻辑
    if (p === '/api/review' && req.method === 'GET') {
      const period = url.searchParams.get('period') || 'week';
      const state = readStore();
      return sendJson(res, 200, { ok: true, report: review.build(state, { period }) });
    }

    // 商店 / 换装 / 外观：player 的改动统一走服务端，避免和自动结算打架
    if (p === '/api/rpg' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        prices: { pet: shop.PET_PRICE, mount: shop.MOUNT_PRICE },
        counts: { pets: shop.stable().pets.length, mounts: shop.stable().mounts.length },
        bosses: rpg.BOSSES
      });
    }

    if (p === '/api/rpg' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const state = readStore();
      let result;
      try {
        if (body.action === 'buy') {
          result = shop.buy(state, String(body.key || ''));
        } else if (body.action === 'equip') {
          result = shop.equip(state, String(body.slot || ''), body.key == null ? null : String(body.key));
        } else if (body.action === 'appearance') {
          result = shop.setAppearance(state, body.patch || {});
        } else if (body.action === 'buyPet') {
          result = shop.buyPet(state, String(body.key || ''));
        } else if (body.action === 'pet') {
          result = shop.setPet(state, body.key == null ? null : String(body.key));
        } else if (body.action === 'feed') {
          result = shop.feedPet(state, String(body.key || ''));
        } else if (body.action === 'mount') {
          result = shop.setMount(state, body.key == null ? null : String(body.key));
        } else if (body.action === 'redeem') {
          result = shop.redeemReward(state, String(body.id || ''));
        } else if (body.action === 'challenge') {
          result = rpg.challenge(state, String(body.id || ''), { power: powerOf(state) });
        } else {
          return sendJson(res, 400, { ok: false, error: `未知操作：${body.action}` });
        }
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: String(err && err.message ? err.message : err) });
      }
      const freshAchv = achievements.check(state);
      await writeStore(state);
      return sendJson(res, 200, {
        ok: true,
        player: state.player,
        item: result.item || null,
        boss: result && result.boss ? result : null,
        achievements: freshAchv
      });
    }

    if (p === '/api/export' && req.method === 'GET') {
      const body = JSON.stringify(readStore(), null, 2);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="dida-backup-${new Date().toISOString().slice(0, 10)}.json"`
      });
      return res.end(body);
    }

    if (p === '/api/backups' && req.method === 'GET') {
      return sendJson(res, 200, { backups: store.listBackups().slice(0, 30) });
    }

    if (p === '/api/backups/restore' && req.method === 'POST') {
      const { name } = JSON.parse(await readBody(req));
      const safe = path.basename(String(name || ''));
      const file = path.join(store.BACKUP_DIR, safe);
      if (!fs.existsSync(file)) return sendJson(res, 404, { error: '备份不存在' });
      const data = store.normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
      await writeStore(data);
      return sendJson(res, 200, { ok: true, state: readStore() });
    }

    if (p === '/api/health') {
      return sendJson(res, 200, { ok: true, pid: process.pid, data: STORE_FILE, rev: readStore().rev });
    }

    if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'not found' });

    return serveStatic(req, res, p);
  } catch (err) {
    console.error('[http]', err);
    return sendJson(res, 500, { error: String(err && err.message ? err.message : err) });
  }
});

const PREFERRED_PORT = Number(process.env.DIDA_PORT || 7819);

function listen(port, attempt = 0) {
  function onError(err) {
    server.removeListener('listening', onListening);
    if (err.code === 'EADDRINUSE' && attempt < 20) {
      listen(port + 1, attempt + 1);
    } else {
      console.error('启动失败：', err.message);
      process.exit(1);
    }
  }
  function onListening() {
    server.removeListener('error', onError);
    ready(server.address().port);
  }
  server.once('error', onError);
  server.listen(port, '127.0.0.1', onListening);
}

function ready(port) {
  try {
    fs.writeFileSync(path.join(DATA_DIR, 'port.txt'), String(port), 'utf8');
  } catch (_) {}
  if (DESKTOP_CHILD) {
    console.log(port);
    return;
  }
  const addr = `http://127.0.0.1:${port}/`;
  console.log('');
  console.log('  滴答清单 · 今天双视图已启动');
  console.log('  ' + addr);
  console.log('  数据文件：' + STORE_FILE);
  console.log('  关闭此窗口即可退出');
  console.log('');
  if (process.env.DIDA_OPEN === '1') openBrowser(addr);
}

function openBrowser(url) {
  const { spawn } = require('child_process');
  const candidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(process.env['ProgramFiles'] || 'C:/Program Files', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(process.env['ProgramFiles'] || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe')
  ];
  const exe = candidates.find((f) => fs.existsSync(f));
  if (exe) {
    spawn(exe, [`--app=${url}`, '--window-size=1180,820'], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  }
}

if (DESKTOP_CHILD) {
  process.stdin.on('end', () => process.exit(0));
  process.stdin.resume();
}
listen(PREFERRED_PORT);
