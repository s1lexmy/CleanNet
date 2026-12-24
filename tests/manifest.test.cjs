const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const manifest = require('../extension/manifest.json');
const rules = require('../extension/rules/cleanup.json');

function asset(file) {
  return fs.readFileSync(path.join(__dirname, '../extension', file));
}

test('Manifest V3, package version, minimal permissions and local resources', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, require('../package.json').version);
  assert.deepEqual(manifest.permissions, ['declarativeNetRequestWithHostAccess', 'storage', 'alarms', 'contextMenus', 'offscreen', 'clipboardWrite']);
  assert.deepEqual(manifest.host_permissions, ['http://*/*', 'https://*/*']);
  assert.deepEqual(manifest.declarative_net_request.rule_resources, [
    { id: 'cleanup', enabled: true, path: 'rules/cleanup.json' }
  ]);
  assert.ok(asset(manifest.action.default_popup).length);
  assert.ok(asset(manifest.background.service_worker).length);
  for (const size of [16, 32, 48, 128]) {
    const png = asset(manifest.icons[size]);
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});

test('Russian default and equivalent English message catalogs', () => {
  assert.equal(manifest.default_locale, 'ru');
  const ru = require('../extension/_locales/ru/messages.json');
  const en = require('../extension/_locales/en/messages.json');
  assert.deepEqual(Object.keys(ru).sort(), Object.keys(en).sort());
  for (const item of [...Object.values(ru), ...Object.values(en)]) assert.ok(item.message.trim());
});

test('Only top-level GET, with higher-priority exceptions and unique IDs', () => {
  assert.equal(new Set(rules.map(r => r.id)).size, rules.length);
  assert.equal(rules.filter(r => r.action.type === 'redirect').length, 2);
  const redirect = rules.find(r => r.action.type === 'redirect');
  for (const rule of rules) {
    assert.deepEqual(rule.condition.resourceTypes, ['main_frame']);
    assert.deepEqual(rule.condition.requestMethods, ['get']);
    if (rule.action.type === 'redirect') {
      assert.equal(rule.priority, redirect.priority);
      assert.deepEqual(rule.action, redirect.action);
      assert.equal(rule.condition.isUrlFilterCaseSensitive, true);
    } else {
      assert.equal(rule.action.type, 'allow');
      assert.ok(rule.priority > redirect.priority);
    }
  }
});

test('The redirect matches all 21 exact, case-sensitive keys and only removes those keys', () => {
  const keys = [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
    'utm_source_platform', 'utm_creative_format', 'utm_marketing_tactic',
    'fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'yclid', 'ttclid',
    'twclid', 'igshid', 'mc_cid', 'mc_eid'
  ];
  const { action, condition } = rules.find(r => r.action.type === 'redirect');
  assert.deepEqual(action.redirect.transform, { queryTransform: { removeParams: keys } });
  assert.equal(condition.isUrlFilterCaseSensitive, true);
  const filter = new RegExp(rules.filter(r => r.action.type === 'redirect')
    .map(r => r.condition.regexFilter).join('|'));
  for (const key of keys) {
    assert.match('https://example.test/?' + key + '=1', filter);
    assert.match('https://example.test/?q=1&' + key + '=', filter);
    for (const other of [key.toUpperCase(), 'my_' + key, key + '_id']) {
      assert.doesNotMatch('https://example.test/?' + other + '=x', filter);
    }
  }
});

test('Manual cleaning preserves bytes, fragments, duplicate keys and protected addresses', async () => {
  const { policy, defaults } = await import('../extension/policy.mjs');
  const { clean } = policy(rules);
  const state = { ...defaults, sites: ['example.org'], keys: ['MY_tag'] };
  for (const host of ['example.org','sub.example.org']) {
    const url = 'https://' + host + '/?MY_tag=x&gclid=y';
    assert.equal(clean(url,state),url);
  }
  for (const marker of ['token=x','state=y','X-Amz-Signature=s','flag','sig=2']) {
    const url = 'https://other.test/?MY_tag=x&gclid=y&' + marker;
    assert.equal(clean(url,state),url);
  }
  const link = 'https://notexample.org/?MY_tag=y&q=%2f+a&q=b&my_tag=x&gclid=z#utm_source=test';
  const result = 'https://notexample.org/?q=%2f+a&q=b&my_tag=x#utm_source=test';
  assert.equal(clean(link,state),result);
  assert.equal(clean(result,state),result);
  assert.throws(() => clean('javascript:alert(1)',state));
  for (const key of rules[0].action.redirect.transform.queryTransform.removeParams) {
    assert.equal(clean('https://other.test/?'+key+'=x#top',state),'https://other.test/#top');
  }
});

test('Validation, IDN normalization, protected keys, edits and duplicates', async () => {
  const { policy, defaults, domain } = await import('../extension/policy.mjs');
  const { change } = policy(rules);
  assert.equal(domain('ПРИМЕР.РФ.'),'xn--e1afmkfd.xn--p1ai');
  for (const site of ['*.org','https://example.org','example.org/path','com','a..b','user@example.org']) {
    assert.throws(() => domain(site));
  }
  const add = value => change(defaults,{op:'keys',value});
  for (const key of ['q','page','state','access_token','X-Amz-Signature','utm_term','a|b','x.*','', 'x'.repeat(49)]) {
    assert.throws(() => add(key));
  }
  const s = add('tracker');
  assert.throws(() => change(s,{op:'keys',value:'tracker'}));
  assert.deepEqual(change(s,{op:'keys',old:'tracker',value:'ad_id'}).keys,['ad_id']);
});

test('Only supported pause durations and explicit resume', async () => {
  const { policy, defaults, active } = await import('../extension/policy.mjs');
  const { change } = policy(rules);
  for (const value of [5,15,30,60]) {
    const start = Date.now();
    const s = change(defaults,{op:'pause',value});
    assert.ok(s.until >= start+60000*value && s.until <= Date.now()+60000*value);
    assert.ok(!active(s));
    assert.ok(active(change(s,{op:'toggle',value:true})));
  }
  assert.throws(() => change(defaults,{op:'pause',value:1}));
});

test('Backup contains only persistent settings and round-trips without a pause', async () => {
  const { backup, readBackup, validate } = await import('../extension/backup.mjs');
  const { policy } = await import('../extension/policy.mjs');
  const engine = policy(rules);
  const fields = { enabled: false, theme: 'dark', sites: ['example.org'], keys: ['tracking_id'] };
  const data = backup({ ...fields, until: 12345, url: 'https://example.test/', history: ['x'] });
  assert.deepEqual(data, { format: 'CleanNet', version: 1, ...fields });
  const result = await readBackup(new Blob([JSON.stringify(data)]), engine);
  assert.deepEqual(validate(result,engine), { ...fields, until: 0 });
});

test('Reject malformed, oversized, incompatible and unsafe backups', async () => {
  const { backup, readBackup, validate, maxBytes } = await import('../extension/backup.mjs');
  const { policy, defaults } = await import('../extension/policy.mjs');
  const engine = policy(rules);
  const good = backup(defaults);
  for (const bad of [null, 1, 'CleanNet', [], {}, { ...good, format:'Other' },
    { ...good, version: 2 }, { ...good, version:'1' }, { ...good, enabled:1 },
    { ...good, enabled:'true' }, { ...good, theme:'auto' }, { ...good, until:12345 },
    { ...good, history:[] }, { ...good, keys: {} }, { ...good, sites:null },
    { ...good, keys:[null] }, { ...good, sites:[{}] }, { ...good, keys:['foo','foo'] },
    { ...good, sites:['Example.org','example.org.'] }, { ...good, sites:['https://example.org/'] },
    { ...good, keys:['foo','state'] }, { ...good, keys:['utm_creative_format'] },
    { ...good, keys:['q'] }, { ...good, keys:['x.*'] }, { ...good, keys:['token'] },
    { ...good, sites:Array.from({length:101},(_,i) => i+'.example.org') }]) {
    assert.throws(() => validate(bad,engine));
  }
  for (const raw of ['', '{', '[]', new Uint8Array([0xff]), JSON.stringify(good)+' '.repeat(maxBytes)]) {
    await assert.rejects(readBackup(new Blob([raw]),engine));
  }
  assert.deepEqual(defaults, { enabled:true, until:0, sites:[], keys:[], theme:'system' });
});

test('Context menu registers HTTP(S) link and page actions only', async t => {
  const { registerMenu, menuURL } = await import('../extension/menu.mjs');
  const items = [];
  global.chrome = {
    i18n: { getMessage: key => key },
    contextMenus: { removeAll: done => done(), create: item => items.push(item) }
  };
  t.after(() => { delete global.chrome; });
  registerMenu();
  assert.deepEqual(items.map(i => i.contexts), [['link'],['page']]);
  assert.deepEqual(items[0].targetUrlPatterns,manifest.host_permissions);
  for (const item of items) {
    assert.deepEqual(item.documentUrlPatterns, manifest.host_permissions);
    assert.equal(item.title, 'copyClean');
    assert.equal(menuURL({menuItemId:item.id,linkUrl:'link',pageUrl:'page'}),item.contexts[0]);
  }
  assert.equal(menuURL({menuItemId:'other',pageUrl:'page'}),undefined);
});
