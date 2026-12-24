const message = chrome.i18n.getMessage;
const toggle = document.querySelector('#toggle');
const error = document.querySelector('[role="alert"]');

document.documentElement.lang = chrome.i18n.getUILanguage().startsWith('en') ? 'en' : 'ru';
document.querySelector('#version').textContent = 'v' + chrome.runtime.getManifest().version;
document.querySelector('#label').textContent = message('cleanup');

function render(enabled) {
  const state = enabled === null ? 'unknown' : enabled ? 'enabled' : 'disabled';
  document.body.dataset.enabled = String(enabled);
  toggle.setAttribute('aria-checked', String(enabled === true));
  toggle.disabled = enabled === null;
  document.querySelector('#status').textContent = message(state);
  document.querySelector('#hint').textContent = enabled === null ? '' : message(state + 'Hint');
}

async function refresh(enabled) {
  toggle.disabled = true;
  error.hidden = true;
  try {
    const response = await chrome.runtime.sendMessage({ type: 'cleanup', enabled });
    if (typeof response?.enabled !== 'boolean') throw new Error('Cleanup state unavailable');
    render(response.enabled);
  } catch (reason) {
    console.error(reason);
    render(null);
    error.textContent = message('error');
    error.hidden = false;
  }
}

toggle.addEventListener('click', () => {
  const enabled = toggle.getAttribute('aria-checked') === 'true';
  refresh(!enabled);
});

refresh();
