import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const EVIDENCE_STATES = ['correct', 'partial', 'misconception'];
const INTERVAL_GAP_MS = 24 * 60 * 60 * 1000;
const INTERVAL_NORMAL_MS = 7 * 24 * 60 * 60 * 1000;
const LEARNING_FILE = path.join('data', 'learning.json');

const text = (value, max = Infinity) => {
  const clean = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return clean && clean.length <= max ? clean : '';
};
const conceptKey = (value) => text(value).toLocaleLowerCase();
const validTime = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));

export function emptyLearning() {
  return { schema: 1, entries: [] };
}

function storedEntry(entry, fallbackId = '') {
  if (!entry || typeof entry !== 'object') return null;
  const concept = text(entry.concept, 40);
  const state = EVIDENCE_STATES.includes(entry.state) ? entry.state : '';
  const note = text(entry.note, 120);
  const qa = text(entry.qa, 80);
  const sourceQa = text(entry.sourceQa, 80);
  const thread = text(entry.thread, 80);
  if (concept.length < 2 || !state || note.length < 4 || !qa || !sourceQa || !thread || !validTime(entry.at)) return null;
  return { id: text(entry.id, 80) || fallbackId, at: new Date(entry.at).toISOString(), concept, state, note, qa, sourceQa, thread };
}

export function normalizeEvidence(items, context = {}) {
  const { qa, sourceQa, thread, at } = context;
  if (!Array.isArray(items) || !text(qa, 80) || !text(sourceQa, 80) || !text(thread, 80) || !validTime(at)) return [];
  const baseId = text(context.id, 80) || randomUUID();
  const out = [];
  for (const item of items) {
    if (out.length >= 3) break;
    const entry = storedEntry({ ...item, qa, sourceQa, thread, at, id: out.length ? `${baseId}-${out.length + 1}` : baseId });
    if (entry) out.push(entry);
  }
  return out;
}

function normalizeStore(store) {
  const result = emptyLearning();
  if (!store || typeof store !== 'object' || !Array.isArray(store.entries)) return result;
  for (const entry of store.entries) {
    const clean = storedEntry(entry);
    if (clean && !result.entries.some((old) => old.id && old.id === clean.id)) result.entries.push(clean);
  }
  return result;
}

export function mergeEvidence(store, entries) {
  const result = normalizeStore(store);
  for (const entry of Array.isArray(entries) ? entries : []) {
    const clean = storedEntry(entry);
    if (!clean || result.entries.some((old) => old.id && old.id === clean.id)) continue;
    result.entries.push(clean);
  }
  return result;
}

export function learningPath(dir) {
  return path.join(dir, LEARNING_FILE);
}

export function readLearning(dir) {
  const file = learningPath(dir);
  if (!fs.existsSync(file)) return emptyLearning();
  try {
    const store = JSON.parse(fs.readFileSync(file, 'utf8'));
    const clean = normalizeStore(store);
    const errors = validateLearning(store);
    if (errors.length) clean.error = 'learning.json 不是合法的学习证据文件：' + errors.join('；');
    return clean;
  } catch (error) {
    return { ...emptyLearning(), error: 'learning.json 不是合法 JSON：' + error.message };
  }
}

export function writeLearning(dir, store) {
  const clean = normalizeStore(store);
  const errors = validateLearning(clean);
  if (errors.length) throw new Error('学习证据格式不对：' + errors.join('；'));
  const file = learningPath(dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

export function validateLearning(store) {
  const errors = [];
  if (store?.error) errors.push(String(store.error));
  if (!store || typeof store !== 'object' || Array.isArray(store)) return [...errors, 'learning.json 必须是对象'];
  if (store.schema !== 1) errors.push('learning.json 的 schema 必须是 1');
  if (!Array.isArray(store.entries)) return [...errors, 'learning.json 的 entries 必须是数组'];
  const ids = new Set();
  store.entries.forEach((entry, index) => {
    const at = `第 ${index + 1} 条证据`;
    if (!entry || typeof entry !== 'object') { errors.push(`${at}必须是对象`); return; }
    if (!text(entry.id, 80)) errors.push(`${at}缺 id`);
    else if (ids.has(entry.id)) errors.push(`${at}的 id 重复：${entry.id}`);
    ids.add(entry.id);
    if (text(entry.concept, 40).length < 2) errors.push(`${at}的 concept 要是 2 到 40 字`);
    if (!EVIDENCE_STATES.includes(entry.state)) errors.push(`${at}的 state 只能是 correct、partial 或 misconception`);
    if (text(entry.note).length < 4 || text(entry.note).length > 120) errors.push(`${at}的 note 要是 4 到 120 字`);
    if (!validTime(entry.at)) errors.push(`${at}的 at 要是时间`);
    for (const key of ['qa', 'sourceQa', 'thread']) if (!text(entry[key], 80)) errors.push(`${at}缺 ${key}`);
  });
  return errors;
}

export function latestEvidence(store, validQaIds = null) {
  const valid = validQaIds == null ? null : validQaIds instanceof Set ? validQaIds : new Set(validQaIds);
  const latest = new Map();
  (Array.isArray(store?.entries) ? store.entries : []).forEach((entry, order) => {
    const clean = storedEntry(entry);
    if (!clean || (valid && !valid.has(clean.qa))) return;
    const key = conceptKey(clean.concept);
    const current = latest.get(key);
    const ms = Date.parse(clean.at);
    if (!current || ms > current.ms || (ms === current.ms && order > current.order)) latest.set(key, { entry: clean, ms, order });
  });
  return [...latest.values()].sort((a, b) => b.ms - a.ms || b.order - a.order).map((item) => item.entry);
}

function timeMs(value) {
  if (value == null || value === '') return NaN;
  return value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(String(value));
}

export function pickRecall(models, now = Date.now()) {
  const current = timeMs(now);
  if (!Number.isFinite(current)) return null;
  const one = new Map();
  for (const model of Array.isArray(models) ? models : []) {
    const source = text(model?.source?.qa, 80);
    if (!source) continue;
    const tried = timeMs(model.lastTriedAt);
    if (!Number.isFinite(tried)) continue;
    const key = `${model.slug || ''}\0${source}`;
    const kept = timeMs(model.at);
    const old = one.get(key);
    if (!old || (Number.isFinite(kept) && kept >= old.kept)) one.set(key, { model, tried, kept: Number.isFinite(kept) ? kept : 0, source });
  }
  const due = [];
  for (const item of one.values()) {
    const gap = item.model.state === 'partial' || item.model.state === 'misconception';
    const wait = gap ? INTERVAL_GAP_MS : INTERVAL_NORMAL_MS;
    if (current - item.tried >= wait) due.push({ ...item, gap });
  }
  due.sort((a, b) => Number(b.gap) - Number(a.gap) || a.tried - b.tried || a.kept - b.kept || String(a.model.slug).localeCompare(String(b.model.slug)) || a.source.localeCompare(b.source));
  return due[0]?.model || null;
}
