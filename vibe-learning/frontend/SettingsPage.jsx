import { useEffect, useRef, useState } from 'react';

const endpoint = '/api/composer-settings';
const defaults = { model: null, effort: null };
const labels = { none: '无', minimal: '极低', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高' };

function availableSettings(catalog, saved) {
  const model = catalog.models.some((entry) => entry.id === saved.model) ? saved.model : null;
  const entry = catalog.models.find((item) => item.id === (model ?? catalog.defaultModel));
  return { model, effort: model === saved.model && entry?.efforts.includes(saved.effort) ? saved.effort : null };
}

export default function SettingsPage() {
  const [catalog, setCatalog] = useState(null);
  const [saved, setSaved] = useState(defaults);
  const [draft, setDraft] = useState(defaults);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({ text: '正在读取设置…' });
  const loaded = useRef(false);
  const say = (text, error = false) => setStatus({ text, error });

  useEffect(() => {
    // Fast Refresh 会重跑这个 effect，但已读取的设置不应覆盖未保存的选择。
    if (loaded.current) return;
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(endpoint);
        if (!response.ok) throw Error();
        const data = await response.json();
        if (cancelled) return;
        const next = availableSettings(data, data.settings);
        loaded.current = true;
        setCatalog(data);
        setSaved(data.settings);
        setDraft(next);
        if (!data.models.length) say('未读取到 Codex 的模型列表。', true);
        else if (next.model !== data.settings.model || next.effort !== data.settings.effort) say('上次保存的模型或档位已不在列表中。', true);
        else say('');
      } catch {
        if (!cancelled) say('读取设置失败，请刷新重试。', true);
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  const active = catalog?.models.find((entry) => entry.id === (draft.model ?? catalog.defaultModel));
  const normal = draft.model && draft.model !== catalog?.defaultModel ? active?.defaultEffort : catalog?.defaultEffort;
  const canSave = catalog && !busy && (draft.model !== saved.model || draft.effort !== saved.effort);
  const canReset = catalog && !busy && (saved.model || saved.effort || draft.model || draft.effort);

  async function store(value) {
    setBusy(true);
    say('正在保存…');
    try {
      const response = await fetch(endpoint, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
      if (response.status === 400) return say('当前模型或推理档位已不可用。刷新页面后再选。', true);
      if (!response.ok) throw Error();
      const { settings } = await response.json();
      setSaved(settings);
      setDraft(availableSettings(catalog, settings));
      say(value.model || value.effort ? '已保存' : '已恢复跟随 Codex');
    } catch {
      say('保存失败，请重试。', true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <a href="/">← 返回首页</a>
      <h1>设置</h1>
      <form aria-labelledby="prefs" onSubmit={(event) => { event.preventDefault(); if (canSave) store(draft); }}>
        <h2 id="prefs">问答默认值</h2>
        <div className="row">
          <label htmlFor="model">默认模型</label>
          <select id="model" value={draft.model ?? ''} disabled={busy || !catalog?.models.length}
            onChange={(event) => { setDraft({ model: event.target.value || null, effort: null }); say(''); }}>
            {catalog && <option value="">{catalog.defaultModel ? `跟随 Codex（${catalog.defaultModel}）` : '跟随 Codex'}</option>}
            {catalog?.models.map(({ id }) => <option key={id} value={id}>{id}</option>)}
          </select>
        </div>
        <div className="row">
          <label htmlFor="effort">推理强度</label>
          <select id="effort" value={draft.effort ?? ''} disabled={busy || !active?.efforts.length}
            onChange={(event) => { setDraft({ ...draft, effort: event.target.value || null }); say(''); }}>
            {catalog && <option value="">{normal ? `默认（${labels[normal] ?? normal}）` : '默认'}</option>}
            {active?.efforts.map((id) => <option key={id} value={id}>{labels[id] ?? id} ({id})</option>)}
          </select>
        </div>
        <div className="actions">
          <button type="submit" id="save" disabled={!canSave}>保存</button>
          <button type="button" id="reset" disabled={!canReset} onClick={() => store(defaults)}>恢复跟随 Codex</button>
        </div>
        <p id="status" role="status" aria-live="polite" className={status.error ? 'error' : undefined}>{status.text}</p>
      </form>
    </main>
  );
}
