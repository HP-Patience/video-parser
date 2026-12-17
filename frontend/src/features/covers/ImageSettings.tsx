import { useEffect, useRef, useState } from 'react';
import { request } from '../../lib/api';

export type ImageConfig = { base_url: string; model: string; key_saved: boolean; configured: boolean };

export default function ImageSettings({ focusRequest }: { focusRequest: number }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<ImageConfig | null>(null);
  const [url, setUrl] = useState(''), [model, setModel] = useState(''), [key, setKey] = useState('');
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  function load(value: ImageConfig) {
    setSaved(value); setUrl(value.base_url); setModel(value.model); setKey('');
  }
  useEffect(() => {
    const controller = new AbortController();
    request<ImageConfig>('/image/settings', controller.signal).then(load).catch(reason => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!focusRequest) return;
    setOpen(true);
    const frame = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusRequest, !!saved]);
  async function save(clear = false) {
    setBusy(true); setError(''); setNotice('');
    try {
      const value = await request<ImageConfig>('/image/settings', new AbortController().signal, {
        base_url: url.trim(), model: model.trim(), api_key: key.trim() || undefined, clear_key: clear,
      });
      load(value); setNotice(clear ? '密钥已清除' : '生图配置已保存');
    } catch (reason) { setError(reason instanceof Error ? reason.message : '保存失败'); }
    finally { setBusy(false); }
  }
  const keepKey = saved?.key_saved && saved.base_url === url.trim().replace(/\/+$/, '');
  return <section className="model-source" aria-labelledby="image-model-title">
    <div className="model-source-row">
      <div className="model-source-copy"><h3 id="image-model-title">生图模型</h3>
        <span className="model-source-state" translate={saved?.configured ? 'no' : undefined}>{saved?.configured ? saved.model : '未配置'}</span>
      </div>
      <button type="button" aria-label="配置生图模型" aria-expanded={open} aria-controls="image-model-fields" onClick={() => setOpen(!open)}>{open ? '收起' : '配置'}</button>
    </div>
    {error && <p role="alert" className="error-text">{error}</p>}
    <div className="model-source-config" id="image-model-fields" hidden={!open}>
      <div className="settings-form-fields" onChange={() => setNotice('')}>
        <div className="settings-field"><label htmlFor="image-url">Base URL</label>
          <input ref={field} id="image-url" type="url" disabled={!saved || busy} placeholder="https://api.openai.com/v1" value={url} onChange={e => setUrl(e.target.value)} /></div>
        <div className="settings-field"><label htmlFor="image-key">API Key</label>
          <input id="image-key" type="password" disabled={!saved || busy} autoComplete="off" placeholder={keepKey ? '已保存，留空保留' : '本机服务可留空'} value={key} onChange={e => setKey(e.target.value)} /></div>
        <div className="settings-field"><label htmlFor="image-model">模型 ID</label>
          <input id="image-model" type="text" disabled={!saved || busy} placeholder="gpt-image-1" value={model} onChange={e => setModel(e.target.value)} /></div>
      </div>
      <p className="settings-hint">OpenAI Images · /images/edits · b64_json</p>
      <div className="settings-actions">
        <button type="button" className="primary" disabled={busy || !url.trim() || !model.trim()} onClick={() => void save()}>保存生图配置</button>
        {keepKey && <button type="button" disabled={busy} onClick={() => void save(true)}>清除已保存的密钥</button>}
        {notice && <span role="status">{notice}</span>}
      </div>
    </div>
  </section>;
}
