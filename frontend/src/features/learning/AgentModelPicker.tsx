import type { AgentTarget } from '../../lib/api';
import Select from '../../components/Select';
import type { SelectEntry } from '../../components/Select';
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
  const modelOptions: SelectEntry[] = [];
  if (!state.apiProviders.length || (selected.engine === 'api' && !selected.provider_id)) {
    modelOptions.push({ label: 'API', options: [{
      value: 'api|',
      label: state.apiModel ? (compact ? state.apiModel : 'API · ' + state.name + ' · ' + state.apiModel) : 'API（模型设置）',
      translate: state.apiModel ? false : undefined,
    }] });
  }
  for (const provider of state.apiProviders.filter(provider => provider.models.length > 0)) {
    modelOptions.push({ label: 'API · ' + provider.name, disabled: !provider.configured,
      options: provider.models.map(model => ({
        value: valueOf({ engine: 'api', provider_id: provider.id, model }),
        label: compact ? model : provider.name + ' · ' + model,
        translate: false,
      })) });
  }
  if (!apiKnown) modelOptions.push({ value: valueOf(selected), label: '所选供应商或模型已移除', disabled: true });
  for (const engine of ENGINES) {
    const entry = state.catalog?.engines.find(item => item.id === engine.id);
    const models = entry?.models.filter(model => shown({ engine: engine.id, model: model.id })) || [];
    const engineDefault = shown({ engine: engine.id, model: '' });
    const unlisted = selected.engine === engine.id && !currentKnown;
    if (!engineDefault && !models.length && !unlisted) continue;
    modelOptions.push({ label: engine.name, disabled: !entry?.installed || entry.enabled === false, options: [
      ...(engineDefault ? [{ value: engine.id + '|', label: engine.name + ' · 跟随工具默认模型' }] : []),
      ...models.map(model => ({ value: valueOf({ engine: engine.id, model: model.id }),
        label: compact ? model.label : engine.name + ' · ' + model.label, title: model.id, translate: false })),
      ...(unlisted ? [{ value: valueOf(selected), label: engine.name + ' · ' + selected.model, translate: false }] : []),
    ] });
  }
  return <div className="agent-controls">
    <div className="agent-model-row">
      <Select className="agent-model-picker" ariaLabel="引擎与模型"
        title={compact ? [state.name, state.model?.label || selected.model || state.apiModel].filter(Boolean).join(' · ') : undefined}
        value={valueOf(selected)} disabled={locked} onChange={choose} options={modelOptions} />
      {state.efforts.length > 0 && (compact
        ? <EffortSlider key={valueOf(selected)} levels={state.efforts} value={selected.effort} disabled={locked}
            onSelect={effort => state.select({ ...selected, effort })} />
        : <Select className="agent-effort" ariaLabel="推理强度" value={selected.effort} disabled={locked}
          onChange={effort => state.select({ ...selected, effort })} options={[
            { value: '', label: '默认强度' },
            ...state.efforts.map(level => ({ value: level, label: level, translate: false })),
          ]} />)}

    </div>
    {source?.enabled === false && <p className="agent-error" role="alert">所选 Agent 已关闭，请在设置中开启或明确选择其他工具。</p>}
    {state.error && <p className="agent-error" role="alert">{state.error}</p>}
  </div>;
}
