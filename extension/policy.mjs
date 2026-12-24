export const defaults = { enabled: true, until: 0, sites: [], keys: [], theme: 'system' };
export const active = s => s.enabled && !s.until;

export function domain(value) {
  const raw = value.trim();
  if (/[\s\\/:@?#%*]/.test(raw)) throw Error('badSite');
  let host;
  try { host = new URL('https://' + raw).hostname.replace(/\.$/, ''); }
  catch { throw Error('badSite'); }
  if (host.length > 253 || (!host.includes('.') && host !== 'localhost') ||
      host.split('.').some(x => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))) {
    throw Error('badSite');
  }
  return host;
}

export function exception(host, sites) {
  host = host.replace(/\.$/, '');
  return sites.find(site => host === site || host.endsWith('.' + site));
}

export function policy(rules) {
  const builtin = rules[0].action.redirect.transform.queryTransform.removeParams;
  const guards = rules.filter(r => r.action.type === 'allow').map(r => new RegExp(r.condition.regexFilter, 'i'));
  const protectedURL = url => guards.some(re => re.test(url));

  function change(state, { op, value, old }) {
    const s = structuredClone(state);
    if (op === 'toggle' && typeof value === 'boolean') return { ...s, enabled: value, until: 0 };
    if (op === 'pause' && [5,15,30,60].includes(value) && active(s)) {
      return { ...s, until: Date.now() + value * 60000 };
    }
    if (op === 'theme' && ['light','dark','system'].includes(value)) return { ...s, theme: value };
    if (!['sites','keys'].includes(op)) throw Error('error');
    const list = s[op];
    const index = old === undefined ? list.length : list.indexOf(old);
    if (index < 0) throw Error('error');
    if (value === null && old !== undefined) {
      list.splice(index, 1);
      return s;
    }
    const item = op === 'sites' ? domain(value) : value.trim();
    if (op === 'keys' && (!/^[a-zA-Z0-9_-]{1,48}$/.test(item) ||
        protectedURL('https://example.test/?' + item + '=1') ||
        /^(q|query|search|page|limit|offset|id|password|key|redirect|url|next|return_url)$/i.test(item))) {
      throw Error('badKey');
    }
    if ((op === 'keys' && builtin.includes(item)) || list.some((x,i) => x === item && i !== index)) {
      throw Error('duplicate');
    }
    if (index >= 100) throw Error('limit');
    list[index] = item;
    return s;
  }

  function dynamic(s) {
    if (!active(s)) return [];
    const scope = { resourceTypes: ['main_frame'], requestMethods: ['get'] };
    const removeParams = [...new Set([...builtin, ...s.keys])];
    const result = s.keys.map((key,i) => ({
      id: 100 + i, priority: 2,
      condition: { ...scope, isUrlFilterCaseSensitive: true, regexFilter: '[?&]' + key + '=' },
      action: { type: 'redirect', redirect: { transform: { queryTransform: { removeParams } } } }
    }));
    if (s.sites.length) result.push({
      id: 1, priority: 4, action: { type: 'allow' },
      condition: { ...scope, requestDomains: s.sites.flatMap(x => [x, x + '.']) }
    });
    return result;
  }

  function clean(input, s) {
    const raw = input.trim();
    let url;
    try { url = new URL(raw); } catch { throw Error('badUrl'); }
    if (!/^https?:\/\//i.test(raw) || /[\r\n\t\\]/.test(raw) || url.username || url.password) throw Error('badUrl');
    const hash = raw.indexOf('#');
    const base = hash < 0 ? raw : raw.slice(0, hash);
    const start = base.indexOf('?');
    if (start < 0 || exception(url.hostname, s.sites) || protectedURL(url.href.split('#')[0])) return raw;
    const keys = new Set([...builtin, ...s.keys]);
    const query = base.slice(start + 1).split('&').filter(pair => !keys.has(pair.split('=',1)[0]));
    return base.slice(0,start) + (query.length ? '?' + query.join('&') : '') + raw.slice(base.length);
  }
  return { change, dynamic, clean, isBuiltin: key => builtin.includes(key) };
}
