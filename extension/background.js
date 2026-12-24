import { policy, defaults, active } from './policy.mjs';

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
  const next = message?.op ? engine.change(state, message) : state;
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

chrome.runtime.onInstalled.addListener(() => queue());
chrome.runtime.onStartup.addListener(() => queue());
chrome.alarms.onAlarm.addListener(a => { if (a.name === alarm) queue(); });
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message.type !== 'cleanup') return;
  queue(message).then(reply, e => reply({ error: e.message }));
  return true;
});
