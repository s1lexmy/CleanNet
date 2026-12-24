import { policy, defaults, active } from './policy.mjs';
import { validate } from './backup.mjs';
import { registerMenu, copyMenuItem } from './menu.mjs';

const dnr = chrome.declarativeNetRequest;
const alarm = 'resume';
let engine;
let current;

async function apply(state, force) {
  const enabled = active(state);
  const desired = engine.dynamic(state);
  const previous = await dnr.getDynamicRules();
  const installed = (await dnr.getEnabledRulesets()).includes('cleanup');
  // Install static safety guards before enabling custom redirects.
  if (enabled && !installed) await dnr.updateEnabledRulesets({ enableRulesetIds: ['cleanup'] });
  if (force || JSON.stringify(desired) !== JSON.stringify(current)) {
    await dnr.updateDynamicRules({ removeRuleIds: previous.map(r => r.id), addRules: desired });
    current = desired;
  }
  if (!enabled && installed) await dnr.updateEnabledRulesets({ disableRulesetIds: ['cleanup'] });
  if (state.until) await chrome.alarms.create(alarm, { when: state.until });
  else await chrome.alarms.clear(alarm);
}

async function reconcile(message) {
  engine ??= policy(await (await fetch('rules/cleanup.json')).json());
  const before = await chrome.storage.local.get(defaults);
  const state = { ...before };
  if (state.until <= Date.now()) state.until = 0;
  // Some 0.2 user rules are now built in.
  state.keys = state.keys.filter(key => !engine.isBuiltin(key));
  let next = state;
  if (message?.op === 'import') next = validate(message.value, engine);
  else if (message?.op) next = engine.change(state, message);
  const patch = Object.fromEntries(Object.entries(next).filter(([k,v]) =>
    JSON.stringify(v) !== JSON.stringify(before[k])));
  try {
    await apply(next, !message);
    if (Object.keys(patch).length) await chrome.storage.local.set(patch);
  } catch (error) {
    await apply(before, true);
    throw error;
  }
  return next;
}

let pending = Promise.resolve();
function queue(message) {
  const task = pending.then(() => reconcile(message));
  pending = task.catch(e => console.error(e.message));
  return task;
}

chrome.runtime.onInstalled.addListener(() => {
  registerMenu();
  queue();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const tabId = tab?.id;
  try {
    const state = await queue({});
    await copyMenuItem(info, engine, state);
    await chrome.action.setBadgeText({ tabId, text: '' });
    await chrome.action.setTitle({ tabId, title: 'CleanNet' });
  } catch {
    await chrome.action.setBadgeText({ tabId, text: '!' });
    await chrome.action.setTitle({ tabId, title: chrome.i18n.getMessage('menuError') });
  }
});

chrome.runtime.onStartup.addListener(() => queue());
chrome.alarms.onAlarm.addListener(a => { if (a.name === alarm) queue(); });
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message.type !== 'cleanup') return;
  queue(message).then(reply, e => reply({ error: e.message }));
  return true;
});
