const patterns = ['http://*/*', 'https://*/*'];
const linkId = 'copy-clean-link';
const pageId = 'copy-clean-page';

export function registerMenu() {
  const title = chrome.i18n.getMessage('copyClean');
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      title, id: linkId, contexts: ['link'], documentUrlPatterns: patterns, targetUrlPatterns: patterns
    });
    chrome.contextMenus.create({
      title, id: pageId, contexts: ['page'], documentUrlPatterns: patterns
    });
  });
}

export function menuURL(info) {
  if (info.menuItemId === linkId) return info.linkUrl;
  if (info.menuItemId === pageId) return info.pageUrl;
}

// One offscreen document per profile. Serialize clicks and close after each write.
let pending = Promise.resolve();
export function copyMenuItem(info, engine, state) {
  const url = menuURL(info);
  if (!url) return;
  const text = engine.clean(url, state);
  const task = pending.then(async () => {
    await chrome.offscreen.createDocument({
      url: 'clipboard.html',
      reasons: ['CLIPBOARD'],
      justification: chrome.i18n.getMessage('copyClean')
    });
    try {
      const ok = await chrome.runtime.sendMessage({ type: 'writeCleanLink', text });
      if (!ok) throw Error('copyFail');
    } finally {
      await chrome.offscreen.closeDocument();
    }
  });
  pending = task.catch(() => {});
  return task;
}
