import { $, t, connect } from '../ui.js';
import { active, domain, exception } from '../policy.mjs';

$('version').textContent = 'v' + chrome.runtime.getManifest().version;
$('label').textContent = t('cleanup');
let host;
try {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = new URL(tab.url);
  if (['http:', 'https:'].includes(url.protocol)) host = domain(url.hostname);
} catch { /* Restricted tabs and unsupported hosts have no site action. */ }

function action(label, click) {
  const button = document.createElement('button');
  button.textContent = label;
  button.onclick = click;
  return button;
}

const send = connect(s => {
  const on = active(s);
  const match = host && exception(host, s.sites);
  const status = s.until ? 'paused' : !on ? 'disabled' : match ? 'excluded' : 'enabled';
  document.body.dataset.enabled = String(on && !match);
  $('status').textContent = t(status);
  $('hint').textContent = s.until ? t('until') + ' ' + new Date(s.until).toLocaleTimeString([], {
    hour: '2-digit', minute: '2-digit'
  }) : t(status === 'enabled' ? 'enabledHint' : 'disabledHint');
  $('toggle').disabled = false;
  $('toggle').setAttribute('aria-checked', String(on));
  $('toggle').onclick = () => send('toggle', !on);
  $('times').hidden = !s.enabled;
  $('times').firstElementChild.hidden = !!s.until;
  $('times').lastElementChild.replaceChildren(...(s.until
    ? [action(t('resume'), () => send('toggle', true))]
    : [5,15,30,60].map(n => action(n + ' ' + t('minutes'), () => send('pause', n)))));
  $('host').textContent = match || host || t('noSite');
  $('siteAction').hidden = !host;
  $('siteAction').textContent = t(match ? 'include' : 'exclude');
  $('siteAction').onclick = () => send('sites', match ? null : host, match);
});
