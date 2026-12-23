(() => {
  const defaultModel = '默认模型';
  let catalog = { defaultModel: null, defaultEffort: null, models: [], settings: {} };
  let overrideModel, overrideEffort, effortModel;
  const presets = ['default', 'auto_review', 'full_access'];
  const key = 'vl-original-settings';
  const get = (storage, name) => { try { return JSON.parse(window[storage].getItem(name)); } catch { return null; } };
  const put = (storage, name, value) => { try { window[storage].setItem(name, JSON.stringify(value)); return true; } catch { return false; } };
  const saved = get('localStorage', key);
  const settings = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  const media = matchMedia('(prefers-color-scheme: dark)');
  const modelInfo = (id) => catalog.models.find((model) => model.id === id);
  const effortsFor = (id) => modelInfo(id)?.efforts ?? [];
  const appModel = () => modelInfo(catalog.settings.model)?.id ?? catalog.defaultModel ?? defaultModel;
  const selectedModel = () => modelInfo(overrideModel)?.id ?? appModel();
  const baselineEffort = (id) => {
    const saved = catalog.settings;
    if (id === appModel() && (!saved.model || saved.model === id) && effortsFor(id).includes(saved.effort)) return saved.effort;
    return id === catalog.defaultModel ? catalog.defaultEffort ?? '' : modelInfo(id)?.defaultEffort ?? '';
  };
  const selectedEffort = (id) => {
    return effortModel === id && effortsFor(id).includes(overrideEffort) ? overrideEffort : baselineEffort(id);
  };
  const view = () => {
    const id = selectedModel();
    return { available_models: [...new Set([catalog.defaultModel, ...catalog.models.map((m) => m.id)].filter(Boolean))],
      chat_model: id, thinking_depth: selectedEffort(id), model_capabilities: [] };
  };
  const preferences = () => {
    const id = selectedModel();
    return { model: id === appModel() ? undefined : id,
      effort: selectedEffort(id) !== baselineEffort(id) ? selectedEffort(id) : undefined };
  };

  window.vlComposer = {
    mount(target, { onSubmit, ...options }) {
      let permission = presets.includes(settings.permission) ? settings.permission : 'default';
      const palette = {
        accent: 'accent', 'accent-hover': 'accent', bg: 'paper', sidebar: 'paper', elevated: 'sheet', fg: 'ink',
        'text-secondary': 'ink-2', 'text-tertiary': 'ink-3', border: 'rule', hover: 'paper', selection: 'accent-soft',
      };
      const theme = () => {
        const css = getComputedStyle(target);
        return Object.entries(palette).map(([name, value]) => ['--theme-' + name, css.getPropertyValue('--' + value).trim()]);
      };
      const api = {
        getSettings: view,
        setChatModel(model) {
          if (!modelInfo(model) && model !== catalog.defaultModel) throw new Error('未知模型');
          overrideModel = model === appModel() ? undefined : model;
          return view();
        },
        setThinkingDepth(value) {
          const id = selectedModel();
          if (!effortsFor(id).includes(value)) throw new Error('这个模型不支持该档位');
          effortModel = id;
          overrideEffort = value;
          return view();
        },
        setActivePermissionPreset(value) {
          if (!presets.includes(value)) throw new Error('未知联网选项');
          settings.permission = permission = value;
          put('localStorage', key, settings);
        },
        attachmentIngest(file) {
          if (file.kind !== 'text' || typeof file.text !== 'string') throw new Error('当前模型附件入口只接受文本文件。');
          const size = new TextEncoder().encode(file.text).length;
          if (size > 32000 || file.text.includes('\0') || file.text.includes('\uFFFD')) throw new Error('请选择不超过 32 KB 的 UTF-8 文本。');
          return { id: file.id, size_bytes: size, extracted_text: file.text, storage_dir: '', original_path: null, sha256: null, message: null };
        },
      };
      const instance = window.VibeOriginalComposer.mount(target, {
        ...options, effortsFor, permission, tokens: Object.fromEntries(theme()), api,
        onSubmit({ text, attachments }) {
          const files = attachments.slice(0, 3).map((file) => ({ name: file.name.slice(0, 200), text: file.extractedText || '' }));
          if (!text.trim() && !files.length) return false;
          return onSubmit(text.trim() || '请帮我理解这些附件。', { ...preferences(), files, permission });
        },
      });
      if (options.compact) {
        const style = document.createElement('style');
        // The archived composer sets an inline minimum during textarea autosizing.
        style.textContent = '.composer-textarea { min-height: var(--vl-composer-min-height, 24px) !important; }';
        instance.root.append(style);
      }
      const syncTheme = () => {
        for (const [name, value] of theme()) instance.element.style.setProperty(name, value);
        const mode = document.documentElement.dataset.theme;
        const dark = mode ? mode === 'dark' : media.matches;
        instance.root.querySelector('[data-original-ready]')?.classList.toggle('dark', dark);
        instance.root.querySelector('[data-original-portals]')?.classList.toggle('dark', dark);
      };
      const mounted = new MutationObserver(() => { if (instance.root.querySelector('[data-original-ready]')) { mounted.disconnect(); syncTheme(); } });
      mounted.observe(instance.root, { childList: true, subtree: true });
      media.addEventListener('change', syncTheme);
      document.addEventListener('vl-theme-change', syncTheme);
      if (/^https?:$/.test(location.protocol)) {
        const refresh = () => fetch('/api/composer-settings', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).then((result) => {
          if (!Array.isArray(result?.models) || !result.settings) return;
          catalog = result;
          instance.update({});
        }).catch(() => { /* current Codex default remains usable */ });
        refresh();
        window.addEventListener('pageshow', (event) => { if (event.persisted) refresh(); });
      }
      const current = { ...options };
      return { root: instance.root, update(next) {
        if (!Object.keys(next).some((key) => !Object.is(current[key], next[key]))) return;
        Object.assign(current, next);
        instance.update(next);
      },
        hasAttachments: () => Boolean(instance.root.querySelector('[data-vl-has-attachments="true"]')),
        options: () => ({ ...preferences(), permission }),
        focus: () => instance.root.querySelector('textarea')?.focus({ preventScroll: true }) };
    },
    stash: (slug, data) => put('sessionStorage', 'vl-first:' + slug, data),
    take(slug) {
      const name = 'vl-first:' + slug;
      const first = get('sessionStorage', name);
      try { sessionStorage.removeItem(name); } catch { /* storage unavailable */ }
      return first;
    },
  };
})();
