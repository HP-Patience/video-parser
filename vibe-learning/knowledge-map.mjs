import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { latestEvidence } from './learning.mjs';

export const MAP_RELATIONS = ['needs', 'contains', 'contrasts', 'causes'];
const NODE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX_CANDIDATES = 24;
const MAX_NODES = 16;
const MAX_EDGES = 24;
const text = (value, max = Infinity) => typeof value === 'string' && value.trim() && value.trim().length <= max ? value.trim() : '';
const normalized = (value) => text(value).replace(/\s+/g, '').toLocaleLowerCase();
const sourceSet = (candidate) => new Set(Array.isArray(candidate?.sources) ? candidate.sources : []);

function sortAtDesc(a, b) {
  return String(b.at || '').localeCompare(String(a.at || ''));
}

export function collectMapCandidates(evidence, models) {
  const out = [];
  const byName = new Map();
  const add = (name, summary, sources, at, state = null, evidence = null) => {
    const cleanName = text(name, 60);
    const cleanSummary = text(summary, 160) || cleanName;
    const cleanSources = [...new Set((Array.isArray(sources) ? sources : []).filter((source) => text(source, 80)))];
    if (!cleanName || !cleanSources.length) return;
    const key = normalized(cleanName);
    const old = byName.get(key);
    if (old) {
      old.sources = [...new Set(old.sources.concat(cleanSources))];
      if (String(at || '') > String(old.at || '')) { old.at = at || ''; old.summary = cleanSummary; }
      if (state) old.state = state;
      if (evidence) old.evidence = [...(old.evidence || []), evidence];
      return;
    }
    if (out.length >= MAX_CANDIDATES) return;
    const candidate = { id: 'c' + (out.length + 1), name: cleanName, summary: cleanSummary, sources: cleanSources, at: at || '', state, evidence: evidence ? [evidence] : [] };
    out.push(candidate);
    byName.set(key, candidate);
  };
  const entries = latestEvidence(evidence).slice().sort(sortAtDesc);
  for (const entry of entries) add(entry.concept, entry.note, [entry.sourceQa || entry.qa], entry.at, entry.state, entry);
  for (const model of (Array.isArray(models) ? models : []).slice().sort(sortAtDesc)) {
    add(model.title || model.alt || '思维模型', model.alt || model.title, [model.source?.qa || model.qa], model.at, model.state, null);
  }
  return out;
}

export function knowledgeReady(candidates) {
  return Array.isArray(candidates) && new Set(candidates.map((candidate) => normalized(candidate?.name)).filter(Boolean)).size >= 5;
}

function candidateMap(candidates) {
  return new Map((Array.isArray(candidates) ? candidates : []).map((candidate) => [candidate.id, candidate]));
}

function rawNodeSourceIds(node, candidates) {
  if (!Array.isArray(node?.candidates) || !node.candidates.length) return null;
  const map = candidateMap(candidates);
  const used = new Set();
  for (const id of node.candidates) {
    if (typeof id !== 'string' || used.has(id) || !map.has(id)) return null;
    used.add(id);
  }
  return [...used];
}

export function validateKnowledgeMap(raw, context = {}) {
  const errors = [];
  const candidates = Array.isArray(context.candidates) ? context.candidates : [];
  const candidateIds = new Set(candidates.map((candidate) => candidate.id));
  const candidateSources = new Set(candidates.flatMap((candidate) => candidate.sources || []));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, value: null, errors: ['知识地图必须是对象'] };
  const nodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const edges = Array.isArray(raw.edges) ? raw.edges : [];
  if (nodes.length < 5 || nodes.length > MAX_NODES) errors.push(`节点数量必须是 5 到 ${MAX_NODES} 个`);
  if (edges.length > MAX_EDGES) errors.push(`关系不能超过 ${MAX_EDGES} 条`);
  const ids = new Set();
  const nodeCandidates = new Map();
  for (const node of nodes) {
    if (!NODE_ID.test(node?.id || '') || ids.has(node.id)) { errors.push('节点 id 必须唯一且只用小写字母、数字和连字符'); continue; }
    ids.add(node.id);
    if (text(node.name, 60).length < 1 || text(node.summary, 160).length < 1) errors.push(`节点 ${node.id} 缺 name 或 summary`);
    const used = rawNodeSourceIds(node, candidates);
    if (!used) errors.push(`节点 ${node.id} 引用了不存在或重复的候选`);
    else {
      if (used.some((id) => nodeCandidates.has(id))) errors.push(`候选不能同时放进两个节点：${used.find((id) => nodeCandidates.has(id))}`);
      for (const id of used) nodeCandidates.set(id, node.id);
    }
  }
  const edgeKeys = new Set();
  for (const edge of edges) {
    const key = `${edge?.from}|${edge?.to}|${edge?.type}`;
    if (!ids.has(edge?.from) || !ids.has(edge?.to)) errors.push('关系端点必须是已有节点');
    if (edge?.from === edge?.to) errors.push('关系不能指向自己');
    if (!MAP_RELATIONS.includes(edge?.type)) errors.push('关系类型不在允许列表里');
    if (edgeKeys.has(key)) errors.push('关系不能重复');
    edgeKeys.add(key);
    if (text(edge?.note, 160).length < 4) errors.push('每条关系要有原因');
    if (!candidateSources.has(edge?.source)) errors.push('关系来源必须是候选中的问答');
    const fromNode = nodes.find((node) => node.id === edge?.from);
    const toNode = nodes.find((node) => node.id === edge?.to);
    const endpointSources = new Set([...(fromNode?.candidates || []), ...(toNode?.candidates || [])].flatMap((id) => candidateMap(candidates).get(id)?.sources || []));
    if (edge?.source && !endpointSources.has(edge.source)) errors.push('关系来源必须属于关系两端的候选');
  }
  if (nodes.length && !candidates.length) errors.push('知识地图没有候选来源');
  if (errors.length) return { ok: false, value: null, errors };
  return {
    ok: true,
    value: {
      nodes: nodes.map((node) => ({ id: node.id, name: text(node.name, 60), summary: text(node.summary, 160), candidates: [...node.candidates] })),
      edges: edges.map((edge) => ({ from: edge.from, to: edge.to, type: edge.type, note: text(edge.note, 160), source: edge.source })),
    },
    errors: [],
  };
}

export function enrichKnowledgeMap(raw, { candidates, generatedAt, basisDigest: digest }) {
  const map = candidateMap(candidates);
  const latest = latestEvidence({ schema: 1, entries: candidates.flatMap((candidate) => candidate.evidence || []) });
  const stateByName = new Map(latest.map((entry) => [normalized(entry.concept), entry.state]));
  return {
    schema: 1,
    generatedAt,
    basisDigest: digest,
    nodes: raw.nodes.map((node) => {
      const selected = node.candidates.map((id) => map.get(id)).filter(Boolean);
      return {
        id: node.id,
        name: node.name,
        summary: node.summary,
        candidates: node.candidates,
        sources: [...new Set(selected.flatMap((candidate) => candidate.sources || []))],
        state: stateByName.get(normalized(node.name)) || selected.find((candidate) => candidate.state)?.state || null,
      };
    }),
    edges: raw.edges.map((edge) => ({ ...edge })),
  };
}

export function basisDigest(candidates, models) {
  const basis = {
    candidates: (Array.isArray(candidates) ? candidates : []).map((candidate) => [candidate.id, candidate.name, candidate.at, candidate.sources]).sort(),
    models: (Array.isArray(models) ? models : []).map((model) => [model.slug, model.qa, model.i, model.at]).sort(),
  };
  return createHash('sha256').update(JSON.stringify(basis)).digest('hex');
}

export function knowledgePath(dir) {
  return path.join(dir, 'data', 'knowledge-map.json');
}

export function readKnowledgeMap(dir) {
  const file = knowledgePath(dir);
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
