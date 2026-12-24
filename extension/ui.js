export const t = key => chrome.i18n.getMessage(key);
export const $ = id => document.getElementById(id);
document.documentElement.lang = chrome.i18n.getUILanguage().startsWith('en') ? 'en' : 'ru';
document.querySelectorAll('[data-t]').forEach(node => node.textContent = t(node.dataset.t));

export function notify(key) {
  const box = document.querySelector('[role=alert]');
  box.hidden = !key;
  box.textContent = key ? t(key) : '';
}

export function connect(render) {
  let seq = 0;
  async function send(op, value, old) {
    const id = ++seq;
    try {
      const state = await chrome.runtime.sendMessage({ type: 'cleanup', op, value, old });
      if (state.error) throw Error(state.error);
      if (id === seq) {
        document.documentElement.dataset.theme = state.theme;
        render(state);
      }
      notify();
      return true;
    } catch (e) {
      notify(['badSite','badKey','duplicate','limit'].includes(e.message) ? e.message : 'error');
      return false;
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local') send(); });
  send();
  return send;
}
