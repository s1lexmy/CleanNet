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
  assert.deepEqual(manifest.permissions, ['declarativeNetRequestWithHostAccess', 'storage']);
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
  assert.equal(rules.filter(r => r.action.type === 'redirect').length, 1);
  const redirect = rules.find(r => r.action.type === 'redirect');
  for (const rule of rules) {
    assert.deepEqual(rule.condition.resourceTypes, ['main_frame']);
    assert.deepEqual(rule.condition.requestMethods, ['get']);
    if (rule !== redirect) {
      assert.equal(rule.action.type, 'allow');
      assert.ok(rule.priority > redirect.priority);
    }
  }
});

test('The redirect matches all 18 exact, case-sensitive keys and only removes those keys', () => {
  const keys = [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
    'fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'yclid', 'ttclid',
    'twclid', 'igshid', 'mc_cid', 'mc_eid'
  ];
  const { action, condition } = rules.find(r => r.action.type === 'redirect');
  assert.deepEqual(action.redirect.transform, { queryTransform: { removeParams: keys } });
  assert.equal(condition.isUrlFilterCaseSensitive, true);
  const filter = new RegExp(condition.regexFilter);
  for (const key of keys) {
    assert.match('https://example.test/?' + key + '=1', filter);
    assert.match('https://example.test/?q=1&' + key + '=', filter);
    for (const other of [key.toUpperCase(), 'my_' + key, key + '_id']) {
      assert.doesNotMatch('https://example.test/?' + other + '=x', filter);
    }
  }
});
