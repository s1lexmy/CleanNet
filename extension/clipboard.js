// The async Clipboard API requires focus. An offscreen document cannot take focus.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message.type !== 'writeCleanLink') return;
  const field = document.querySelector('textarea');
  try {
    field.value = message.text;
    field.select();
    reply(document.execCommand('copy'));
  } finally {
    field.value = '';
  }
});
