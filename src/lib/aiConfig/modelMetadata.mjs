export const DEFAULT_ASSISTANT_WINDOW = 32768;
const WINDOW_FIELDS = ['context_length', 'context_window', 'max_context_length', 'contextWindow',
  'max_position_embeddings', 'max_model_len', 'inputTokenLimit', 'max_input_tokens'];

export function validContextWindow(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 4096 && n <= 2000000 ? n : null;
}

export function modelEndpoint(url) {
  return String(url || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
}

export function modelWindowKey(url, model) {
  return JSON.stringify([modelEndpoint(url), String(model || '').trim()]);
}

export function resolveModelWindow(url, model, overrides, detected) {
  const manual = validContextWindow(overrides?.[modelWindowKey(url, model)]);
  const automatic = validContextWindow(detected);
  return { manual, automatic, effective: manual || automatic || DEFAULT_ASSISTANT_WINDOW };
}

export function modelContextWindow(model) {
  if (!model || typeof model !== 'object') return null;
  for (const source of [model, model.top_provider, model.metadata, model.capabilities]) {
    for (const key of WINDOW_FIELDS) {
      const value = validContextWindow(source?.[key]);
      if (value) return value;
    }
  }
  return null;
}

export function normalizeModelOptions(response) {
  const models = Array.isArray(response && response.data)
    ? response.data
    : Array.isArray(response) ? response : [];
  const seen = new Set();
  return models.map((model) => {
    const id = model && typeof model === 'object' ? (model.id || model.name) : model;
    if (id == null || !String(id).trim()) return null;
    const value = String(id);
    if (seen.has(value)) return null;
    seen.add(value);
    return { id: value, contextWindow: modelContextWindow(model) };
  }).filter(Boolean).sort((a, b) => a.id.localeCompare(b.id));
}
