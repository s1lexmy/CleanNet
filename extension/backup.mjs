import { defaults } from './policy.mjs';

const schema = { format: 'CleanNet', version: 1 };
export const maxBytes = 64 * 1024;

// Explicit allowlist: never serialize the storage object, pause or inputs.
export function backup({ enabled, theme, sites, keys }) {
  return { ...schema, enabled, theme, sites, keys };
}

export function validate(data, engine) {
  const fields = Object.keys(backup(defaults));
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).length !== fields.length ||
      fields.some(key => !Object.hasOwn(data, key)) ||
      data.format !== schema.format || typeof data.enabled !== 'boolean') {
    throw Error('badFile');
  }
  if (data.version !== schema.version) throw Error('badVersion');

  // Use the same validators, limits and normalization as individual edits.
  let state = engine.change(defaults, { op: 'theme', value: data.theme });
  state.enabled = data.enabled;
  for (const op of ['sites', 'keys']) {
    const list = data[op];
    if (!Array.isArray(list) || list.length > 100) throw Error('badFile');
    for (const value of list) {
      if (typeof value !== 'string' || value !== value.trim() || !value) throw Error('badFile');
      state = engine.change(state, { op, value });
    }
  }
  return state;
}

export async function readBackup(file, engine) {
  if (!file.size || file.size > maxBytes) throw Error('badFile');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  return backup(validate(JSON.parse(text), engine));
}
