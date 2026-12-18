import type { AgentTarget } from '../../lib/api';
import { targetFromKey, targetKey } from './agentPreferences';
import type { AgentModelsState } from './useAgentModels';
import EffortSlider from './EffortSlider';
import './agent-models.css';

const valueOf = targetKey;
const ENGINES = [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'Codex' }, { id: 'opencode', name: 'OpenCode' }, { id: 'dsh', name: 'DeepSeek Harness' }] as const;

type Props = { state: AgentModelsState; disabled?: boolean; compact?: boolean; onManage?: (button: HTMLButtonElement) => void };
export default function AgentModelPicker({ state, disabled = false, compact = false }: Props) {
  const selected = state.selected;
  const source = state.catalog?.engines.find(item => item.id === selected.engine);
  const currentKnown = !selected.model || source?.models.some(item => item.id === selected.model);
  const locked = disabled || state.refreshing;
  // Only targets enabled in Settings are offered; the current choice always stays visible so the select remains truthful.
  const shown = (target: Pick<AgentTarget, 'engine' | 'model'>) => state.enabled(target) || valueOf(target) === valueOf(selected);
  function choose(value: string) {
    const target = targetFromKey(value);
    if (target) state.select(target);
  }
  const apiKnown = !selected.provider_id || state.apiProviders.some(provider => provider.id === selected.provider_id && provider.models.includes(selected.model));
  return <div className="agent-controls">
    <div className="agent-model-row">
      <select aria-label="引擎与模型" title={compact ? [state.name, state.model?.label || selected.model || state.apiModel].filter(Boolean).join(' · ') : undefined} value={valueOf(selected)} disabled={locked} onChange={event => choose(event.target.value)}>
        {(!state.apiProviders.length || (selected.engine === 'api' && !selected.provider_id)) && <optgroup label="API"><option value="api|" translate={state.apiModel ? 'no' : 'yes'}>{state.apiModel ? (compact ? state.apiModel : 'API · ' + state.name + ' · ' + state.apiModel) : 'API（模型设置）'}</option></optgroup>}
        {state.apiProviders.filter(provider => provider.models.length > 0).map(provider => <optgroup key={provider.id} label={'API · ' + provider.name} disabled={!provider.configured}>
          {provider.models.map(model => <option key={model} translate="no" value={valueOf({ engine: 'api', provider_id: provider.id, model })}>{compact ? model : provider.name + ' · ' + model}</option>)}
        </optgroup>)}
        {!apiKnown && <option value={valueOf(selected)} disabled>所选供应商或模型已移除</option>}
        {ENGINES.map(engine => {
          const entry = state.catalog?.engines.find(item => item.id === engine.id);
          const models = entry?.models.filter(model => shown({ engine: engine.id, model: model.id })) || [];
          const engineDefault = shown({ engine: engine.id, model: '' });
          const unlisted = selected.engine === engine.id && !currentKnown;
          if (!engineDefault && !models.length && !unlisted) return null;
          return <optgroup key={engine.id} label={engine.name} disabled={!entry?.installed || entry.enabled === false}>
            {engineDefault && <option value={engine.id + '|'}>{engine.name} · 跟随工具默认模型</option>}
            {models.map(model => <option key={model.id} value={valueOf({ engine: engine.id, model: model.id })} title={model.id} translate="no">{compact ? model.label : engine.name + ' · ' + model.label}</option>)}
            {unlisted && <option value={valueOf(selected)} translate="no">{engine.name + ' · ' + selected.model}</option>}
          </optgroup>;
        })}
      </select>
      {state.efforts.length > 0 && (compact
        ? <EffortSlider key={valueOf(selected)} levels={state.efforts} value={selected.effort} disabled={locked}
            onSelect={effort => state.select({ ...selected, effort })} />
        : <select className="agent-effort" aria-label="推理强度" value={selected.effort} disabled={locked}
        onChange={event => state.select({ ...selected, effort: event.target.value })}>
        <option value="">默认强度</option>{state.efforts.map(level => <option key={level} translate="no" value={level}>{level}</option>)}
      </select>)}

    </div>
    {source?.enabled === false && <p className="agent-error" role="alert">所选 Agent 已关闭，请在设置中开启或明确选择其他工具。</p>}
    {state.error && <p className="agent-error" role="alert">{state.error}</p>}
  </div>;
}
