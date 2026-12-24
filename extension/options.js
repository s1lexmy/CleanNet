import { $, t, connect, notify } from './ui.js';
import { backup, readBackup } from './backup.mjs';
import { policy } from './policy.mjs';

const engine = policy(await (await fetch('rules/cleanup.json')).json());
document.title = 'CleanNet · ' + t('settings');
$('version').textContent = 'v' + chrome.runtime.getManifest().version;
let state;

function clean() {
  $('feedback').textContent = t('menuTip');
  const raw = $('original').value.trim();
  $('result').value = '';
  if (raw && state) {
    try {
      $('result').value = engine.clean(raw, state);
      if ($('result').value === raw) $('feedback').textContent = t('unchanged');
    } catch { $('feedback').textContent = t('badUrl'); }
  }
  $('copy').disabled = !$('result').value;
}
$('original').oninput = clean;
if (location.hash === '#original') $('original').focus();
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('result').value);
    $('feedback').textContent = t('copied');
  } catch { $('feedback').textContent = t('copyFail'); }
};

function panel(type, icon, info, label, placeholder, empty) {
  const el = $('panel').content.firstElementChild.cloneNode(true);
  $('lists').append(el);
  el.querySelector('i').textContent = icon;
  el.querySelector('h2 span').textContent = t(type);
  el.querySelector('p').textContent = t(info);
  const form = el.querySelector('form');
  const [input, submit, cancel] = form.elements;
  const list = el.querySelector('ul');
  input.placeholder = placeholder;
  input.setAttribute('aria-label', t(label));
  cancel.textContent = t('cancel');
  let old;
  function edit(value) {
    old = value;
    input.value = value || '';
    cancel.hidden = !value;
    submit.textContent = t(value ? 'save' : 'add');
    if (value) input.focus();
    notify();
  }
  edit();
  cancel.onclick = () => edit();
  form.onsubmit = async event => {
    event.preventDefault();
    if (await send(type, input.value, old)) edit();
  };
  function render(items) {
    el.querySelector('small').textContent = items.length;
    list.replaceChildren();
    if (!items.length) list.textContent = t(empty);
    for (const item of items) {
      const li = document.createElement('li');
      const name = document.createElement('strong');
      name.textContent = item;
      li.append(name);
      for (const key of type === 'sites' ? ['remove'] : ['edit','remove']) {
        const button = document.createElement('button');
        button.textContent = t(key);
        button.onclick = async () => {
          if (key === 'edit') edit(item);
          else if (await send(type, null, item) && old === item) edit();
        };
        li.append(button);
      }
      list.append(li);
    }
  }
  return { render, reset: () => edit() };
}

const sites = panel('sites', '◎', 'siteInfo', 'domain', 'example.org', 'emptySites');
const keys = panel('keys', '#', 'keyInfo', 'param', 'campaign_id', 'emptyKeys');
const send = connect(s => {
  state = s;
  $('importFile').disabled = $('exportFile').disabled = false;
  for (const btn of $('theme').children) {
    btn.setAttribute('aria-pressed', btn.dataset.t === s.theme);
    btn.onclick = () => send('theme', btn.dataset.t);
  }
  sites.render(s.sites);
  keys.render(s.keys);
  clean();
});

function transferStatus(key, invalid = false) {
  $('transferStatus').classList.toggle('invalid', invalid);
  $('transferStatus').textContent = key ? t(key) : '';
}

$('exportFile').onclick = () => {
  const blob = new Blob([JSON.stringify(backup(state), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.download = 'CleanNet-settings.json';
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  transferStatus('downloaded');
};

let candidate;
const preview = $('preview');
$('importFile').onclick = () => $('file').click();
$('file').onchange = async () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (!file) return;
  transferStatus();
  try {
    candidate = await readBackup(file, engine);
    $('previewProtection').textContent = t(candidate.enabled ? 'enabled' : 'disabled');
    $('previewTheme').textContent = t(candidate.theme);
    $('previewSites').textContent = candidate.sites.join(', ') || t('emptyList');
    $('previewKeys').textContent = candidate.keys.join(', ') || t('emptyList');
    preview.showModal();
  } catch (error) {
    candidate = undefined;
    transferStatus(error.message === 'badVersion' ? 'badVersion' : 'badFile', true);
  }
};

$('cancelImport').onclick = () => preview.close();
preview.onclose = () => { candidate = undefined; };
$('confirmImport').onclick = async () => {
  if (!candidate) return;
  const data = candidate;
  preview.close();
  if (await send('import', data)) {
    // Drop unsaved edits referencing entries from the previous lists.
    sites.reset();
    keys.reset();
    transferStatus('imported');
  } else {
    transferStatus('error', true);
  }
};
