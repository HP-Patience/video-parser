import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon';
import { Segmented, Switch } from '../../components/ChoiceControls';
import { request, type Media, type ParsedVideo } from '../../lib/api';
import type { AISettings, Configuration } from '../../lib/api';
import { workspaceUrl } from '../../lib/api-base';
import { videoDisplayTitle } from '../../lib/projectTitles';
import { formatClock } from '../../lib/format';
import useAgentModels from '../learning/useAgentModels';
import AgentModelPicker from '../learning/AgentModelPicker';
import type { ImageConfig } from './ImageSettings';
import { coverArtwork } from './coverArtwork';
import loader from './ai-generating.html?raw';
import './cover-studio.css';

type Props = { parsed: ParsedVideo; media: Media; config: Configuration | null; visible: boolean; onSettings: (target: 'api' | 'image') => void; onApply: (url: string) => void };
type Mode = 'local' | 'ai';
type Reference = { time: number; caption: string };
type Plan = Reference & { title: string; crop: number };
type Planner = { source: 'summary' | 'transcript' | 'frames'; model: string; base_url: string; configured: boolean; local: boolean };
const sources = { summary: '内容摘要', transcript: '全片字幕', frames: '仅标题和画面' };
type Result = Reference & { image: string };
type Preview = { image: HTMLImageElement; time: number; crop: number };

export default function CoverStudio({ parsed, media, config: workspaceConfig, visible, onSettings, onApply }: Props) {
  const [mode, setMode] = useState<Mode>('local');
  const [config, setConfig] = useState<ImageConfig | null>(null);
  const [manualTitle, setManualTitle] = useState(() => videoDisplayTitle(parsed.project).slice(0, 200));
  const [planner, setPlanner] = useState<Planner | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [manual, setManual] = useState(false);
  const [planConsent, setPlanConsent] = useState(false);
  const [frames, setFrames] = useState<Reference[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [referenceError, setReferenceError] = useState('');
  const [reload, setReload] = useState(0);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  const [busy, setBusy] = useState<'generate' | 'apply' | null>(null);
  const [error, setError] = useState(''), [applied, setApplied] = useState('');
  const [consent, setConsent] = useState(false);
  const [plannerAI, setPlannerAI] = useState<AISettings | null>(workspaceConfig?.ai || null);
  const plannerModels = useAgentModels(plannerAI, !!workspaceConfig?.ai_configured);
  const hasLocalPlanner = !!plannerModels.catalog?.engines.some(entry => entry.installed && entry.enabled !== false && entry.models.length > 0);
  const plannerReady = !!planner && (planner.configured || plannerModels.configured || hasLocalPlanner);
  const auto = plannerReady && !manual;
  const plannerIsLocal = !!planner && (planner.local || plannerModels.native
    || (!!plannerModels.apiSettings?.local && plannerModels.apiSettings.base_url === planner.base_url));
  const needsPlan = auto && !plan;
  const title = auto ? plan?.title || '' : manualTitle;
  const frame = auto ? plan : frames.find(item => item.time === selected);
  const caption = frame?.caption || '';
  const previewKey = `${mode}:${auto ? 'auto' : 'manual'}`;
  const result = previews[previewKey];
  const active = useRef<AbortController | null>(null);
  const project = `/projects/${parsed.project.id}`;
  const path = project + '/cover';
  const resource = encodeURIComponent(media.resource);
  const artwork = useMemo(() => result && result.time === frame?.time ? coverArtwork(result.image, title.trim(), caption.trim(), parsed.project.part, result.crop) : '',
    [result, frame?.time, title, caption, parsed.project.part]);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => { if (workspaceConfig?.ai) setPlannerAI(workspaceConfig.ai); }, [workspaceConfig?.ai]);
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    setReferenceError(''); setPlanConsent(false);
    request<{ references: Reference[]; default_time: number; planner: Planner }>(`${path}/references?resource=${resource}`, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setPlanner(data.planner);
        setFrames(previous => previous.length ? previous : data.references); setSelected(previous => previous ?? data.default_time);
      }).catch(reason => { if (!controller.signal.aborted) setReferenceError(reason.message); });
    return () => controller.abort();
  }, [visible, path, resource, reload]);
  useEffect(() => {
    if (!visible || mode !== 'ai') return;
    const controller = new AbortController();
    setConsent(false); setConfig(null);
    request<ImageConfig>('/image/settings', controller.signal).then(setConfig).catch(reason => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [visible, mode]);

  async function run(action: 'generate' | 'apply') {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller;
    setError(''); setBusy(action);
    try {
      if (action === 'apply') {
        const saved = await request<{ cover_url: string }>(path + '/apply', controller.signal, { image: artwork.split(',')[1] });
        if (!controller.signal.aborted) { setApplied(artwork); onApply(saved.cover_url); }
      } else {
        let material = auto ? plan : frame && { time: frame.time, title, caption, crop: .5 };
        if (needsPlan && planner) {
          material = await request<Plan>(path + '/plan', controller.signal, {
            resource: media.resource, source: planner.source, consent: plannerIsLocal || planConsent,
            model: plannerModels.apiSettings?.model || planner.model, base_url: plannerModels.apiSettings?.base_url || planner.base_url,
            agent: plannerModels.selected,
          });
          if (controller.signal.aborted) return;
          setPlan(material);
        }
        if (!material) return;
        const crop = mode === 'local' ? material.crop : .5;
        const data = await request<Result>(path + '/generate', controller.signal, {
          mode, resource: media.resource, time: material.time, title: material.title.trim(), caption: material.caption.trim(),
          ...(mode === 'ai' && { consent, model: config?.model, base_url: config?.base_url }),
        });
        const image = new Image(); image.src = 'data:image/jpeg;base64,' + data.image;
        await image.decode();
        if (!controller.signal.aborted) {
          setPreviews(previous => ({ ...previous, [previewKey]: { image, time: data.time, crop } }));
        }
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '封面生成失败');
    } finally { active.current = null; setBusy(null); }
  }

  return <div className="cover-studio">
    <div className="cover-output">
      <div className="cover-heading"><h2>{artwork ? '封面预览' : '当前封面'}</h2><small>{artwork ? '1600 × 900' : media.filename}</small></div>
      {busy === 'generate' && visible ? <div className="cover-generating" role="status">
        <iframe title="正在生成封面" sandbox="allow-scripts" srcDoc={loader} />
      </div> : <div className="cover-stage">
        {artwork || parsed.cover_url ? <img src={artwork || parsed.cover_url!} alt={artwork ? '封面预览' : '当前封面'} /> : <Icon name="image" />}
      </div>}
      {artwork && result && busy !== 'generate' && <div className="cover-actions">
        <label className="cover-crop">画面取景<input type="range" min={0} max={100} value={Math.round(result.crop * 100)} disabled={!!busy}
          onChange={e => setPreviews({ ...previews, [previewKey]: { ...result, crop: e.target.valueAsNumber / 100 } })} /></label>
        <a className="button" href={artwork} download={`${title.slice(0, 65)}.jpg`}><Icon name="download" />下载封面</a>
        <button type="button" className="primary" onClick={() => void run('apply')} disabled={!!busy || applied === artwork || !title.trim()}>
          {applied === artwork ? '已设为封面' : busy === 'apply' ? '正在保存…' : '设为封面'}</button>
      </div>}
    </div>
    <div className="cover-controls">
      <h2>生成视频封面</h2>
      <Segmented<Mode> label="生成方式" value={mode} disabled={!!busy} onChange={next => { setMode(next); setError(''); }}
        options={[{ value: 'local', label: '代码生成' }, { value: 'ai', label: 'AI 生图' }]} />
      {referenceError ? <div role="alert" className="error-text">{referenceError} <button type="button" onClick={() => setReload(n => n + 1)}>重试</button></div>
        : !frames.length ? <small role="status">正在读取视频素材…</small> : <>
      <div className="cover-heading">
      {plannerReady ? <Switch label="AI 自动取材" checked={!!auto} disabled={!!busy}
        onChange={next => { setManual(!next); setConsent(false); setError(''); }} />
        : <small>未配置分析模型，当前为手动取材。</small>}
        <button type="button" disabled={!!busy} aria-label="配置分析模型" title="配置分析模型" onClick={() => onSettings('api')}><Icon name="settings" /></button>
      </div>
      {auto && <AgentModelPicker state={plannerModels} disabled={!!busy} />}
      {auto && planner && <div className="cover-reference">
        <div className="cover-heading"><span>{sources[planner.source]}</span><small translate="no" title={plannerModels.apiSettings?.model || plannerModels.selected.model || planner.model}>{plannerModels.apiSettings?.model || plannerModels.selected.model || planner.model}</small></div>
        {plan ? <div className="cover-heading"><span>AI 选图 · <time>{formatClock(plan.time)}</time></span>
          <button type="button" disabled={!!busy} onClick={() => { setPlan(null); setPlanConsent(false); setConsent(false); setError('');
            setPreviews(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => !key.endsWith(':auto')))); }}>重新取材</button></div>
          : <small>全片选图 · 最多 9 张候选画面</small>}
      </div>}
      {needsPlan && planner && !plannerIsLocal && <label className="cover-consent"><input type="checkbox" checked={planConsent} disabled={!!busy} onChange={e => setPlanConsent(e.target.checked)} />
        <span>同意发送标题、上述材料和候选画面至 <b translate="no">{planner.base_url}</b>，长字幕会分段调用，可能产生费用。</span></label>}
      {!needsPlan && <label>封面标题<textarea rows={auto ? 2 : 3} maxLength={200} disabled={!!busy} value={title}
        onChange={e => auto && plan ? setPlan({ ...plan, title: e.target.value }) : setManualTitle(e.target.value)} /></label>}
      {!auto && <div className="cover-reference">
        <div className="cover-heading"><span>参考画面</span><small>16:9</small></div>
        <div className="cover-frames" role="group" aria-label="参考画面">
            {frames.map(item => <button key={item.time} type="button" aria-pressed={item.time === selected} disabled={!!busy}
              onClick={() => { setSelected(item.time); setConsent(false); setError(''); }}>
              <img alt="" src={workspaceUrl(`${project}/preview-frame?resource=${resource}&time=${item.time}`)} />
              <time>{formatClock(item.time)}</time>
            </button>)}
        </div>
      </div>}
      {!needsPlan && <label>{auto ? '封面副标题' : '字幕摘录'}<textarea rows={2} placeholder="可选" value={caption} disabled={!!busy || !frame} maxLength={80}
        onChange={e => { const value = e.target.value; if (auto && plan) setPlan({ ...plan, caption: value });
          else setFrames(items => items.map(item => item.time === selected ? { ...item, caption: value } : item)); }} /></label>}
      </>}
      {mode === 'ai' && <>
        <div className="cover-model"><span translate={config?.configured ? 'no' : undefined}>{config?.configured ? config.model : '未配置'}</span>
          <button type="button" disabled={!!busy} onClick={() => onSettings('image')}><Icon name="settings" />配置生图模型</button></div>
        {config?.configured && <label className="cover-consent"><input type="checkbox" checked={consent} disabled={!!busy} onChange={e => setConsent(e.target.checked)} />
          <span>同意发送封面文案和一张视频帧至 <b translate="no">{config.base_url}</b>，可能产生费用。</span></label>}
      </>}
      <button type="button" className="primary" disabled={!!referenceError || !!busy || (needsPlan ? !plannerIsLocal && !planConsent : !frame || !title.trim()) || (mode === 'ai' && (!consent || !config?.configured))} onClick={() => void run('generate')}>
        <Icon name="image" />{busy === 'generate' ? needsPlan ? '正在分析内容并选图…' : '正在生成封面' : '生成封面'}</button>
      {error && <p role="alert" className="error-text">{error}</p>}
    </div>
  </div>;
}
