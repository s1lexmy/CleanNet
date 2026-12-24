const ruleset = 'cleanup';
const rules = chrome.declarativeNetRequest;

// Chromium resets static rulesets on extension updates. Keep only the preference.
async function reconcile(requested) {
  const { enabled } = await chrome.storage.local.get({ enabled: true });
  const target = requested ?? enabled;
  const active = (await rules.getEnabledRulesets()).includes(ruleset);
  if (active !== target) {
    await rules.updateEnabledRulesets(target
      ? { enableRulesetIds: [ruleset] }
      : { disableRulesetIds: [ruleset] });
  }
  if (enabled !== target) await chrome.storage.local.set({ enabled: target });
  return target;
}

// Serialize installation and popup requests, including clicks from different windows.
let pending = Promise.resolve();
function update(requested) {
  const result = pending.then(() => reconcile(requested));
  pending = result.catch(error => console.error(error));
  return result;
}

chrome.runtime.onInstalled.addListener(() => update());

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type !== 'cleanup' || sender.id !== chrome.runtime.id) return;
  if (message.enabled !== undefined && typeof message.enabled !== 'boolean') return;

  update(message.enabled).then(enabled => reply({ enabled }), () => reply({ error: true }));
  return true;
});
