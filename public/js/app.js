// All text from the user, the AI or the database is written with textContent, never innerHTML.
const MAX_LENGTH = 2000;
const SEGMENTS = 20;
const MIN_SCAN_MS = 700; // avoids a flash of the loading screen

const $ = (id) => document.getElementById(id);
const textarea = $('message');
const analyzeButton = $('analyze-button');

// Full class names so that Tailwind can find them.
const RISK = {
  LOW: { label: 'LOW RISK', icon: 'icon-low', text: 'text-low', fill: 'bg-low', card: 'bg-[#183431] border-[#2f584c]' },
  MEDIUM: { label: 'MEDIUM RISK', icon: 'icon-alert', text: 'text-medium', fill: 'bg-medium', card: 'bg-[#342c2b] border-[#5d4936]' },
  HIGH: { label: 'HIGH RISK', icon: 'icon-alert', text: 'text-high', fill: 'bg-high', card: 'bg-[#352332] border-[#663744]' },
};
const ICONS = ['urgency', 'link', 'sensitive', 'reward', 'other'];

let currentRequest = null; // AbortController of the analysis in progress

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showView(name) {
  for (const view of ['home', 'scanning', 'result']) {
    $(`view-${view}`).hidden = view !== name;
  }
}

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

function updateCounter() {
  const tooLong = textarea.value.trim().length > MAX_LENGTH;
  const count = textarea.value.length.toLocaleString('en-US');
  $('counter').textContent = `${count} / 2,000${tooLong ? ' - too long' : ''}`;
  $('counter').classList.toggle('text-high', tooLong);
  analyzeButton.disabled = tooLong;
}

function setMessage(text) {
  textarea.value = text;
  showError('');
  updateCounter();
}

// Leaves the scanning or result screen and goes to a part of the home page.
function goTo(target) {
  currentRequest?.abort();
  currentRequest = null;
  showView('home');
  if (target === 'top') window.scrollTo({ top: 0 });
  else $(target).scrollIntoView();
}

function showResult(data, message) {
  const style = RISK[data.riskLevel];

  $('risk-card').className = `flex flex-col items-start gap-[11px] rounded-[15px] border px-[15px] py-4 lg:gap-[13px] lg:px-[21px] lg:py-5 ${style.card}`;
  $('risk-icon').className = `icon size-[15px] ${style.icon}`;
  $('risk-badge').className = `flex items-center gap-1.5 rounded-lg border border-inherit px-2 py-[5px] text-[11px] leading-4 font-bold tracking-[1.05px] ${style.text}`;
  $('risk-label').textContent = style.label;
  $('headline').textContent = data.headline;
  $('summary').textContent = data.summary;
  $('score').textContent = `${data.riskScore} / 100`;
  $('score').className = `text-xs leading-4 ${style.text}`;

  const filled = Math.round((data.riskScore / 100) * SEGMENTS);
  $('meter').replaceChildren(
    ...Array.from({ length: SEGMENTS }, (_, i) =>
      element('span', `h-[7px] flex-1 rounded-[3px] ${i < filled ? style.fill : 'bg-meter-off'}`)
    )
  );

  $('warnings').replaceChildren(
    ...data.warningSigns.map((sign) => {
      const item = element('li', 'flex items-start gap-[9px] rounded-[9px] border border-[#283a52] bg-[#101a2d] px-2.5 py-[9px]');
      const category = ICONS.includes(sign.category) ? sign.category : 'other';
      const icon = element('span', `icon size-4 icon-${category} ${style.text}`);
      icon.setAttribute('aria-hidden', 'true');
      const copy = element('div', 'flex min-w-0 flex-col gap-0.5 leading-[19px]');
      copy.append(element('h3', 'text-sm font-semibold', sign.title), element('p', 'text-[13px] text-muted', sign.description));
      item.append(icon, copy);
      return item;
    })
  );
  $('no-warnings').hidden = data.warningSigns.length > 0;

  $('recommendations').replaceChildren(
    ...data.recommendations.map((text, i) => {
      const item = element('li', 'flex items-start gap-2');
      item.append(
        element('span', 'rounded-md border border-[#286276] bg-[#173b4d] px-1.5 py-0.5 text-[11px] leading-[15px] font-bold text-[#86eaf3]', i + 1),
        element('p', 'flex-1 text-sm leading-5 text-[#d5e6f2]', text)
      );
      return item;
    })
  );

  $('reviewed').textContent = message;
  showView('result');
  window.scrollTo({ top: 0, behavior: 'instant' });
  $('result-title').focus({ preventScroll: true });
}

async function analyze(event) {
  event.preventDefault();
  const message = textarea.value.trim();
  if (!message) return showError('Please paste a message first.');
  if (message.length > MAX_LENGTH) return;

  showError('');
  const controller = new AbortController();
  currentRequest = controller;
  const timeout = setTimeout(() => controller.abort('timeout'), 30000);

  showView('scanning');
  window.scrollTo({ top: 0, behavior: 'instant' });
  // Restart the progress bar animation
  $('progress').classList.remove('scan-progress');
  void $('progress').offsetWidth;
  $('progress').classList.add('scan-progress');

  try {
    const [response] = await Promise.all([
      fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
        signal: controller.signal,
      }),
      new Promise((resolve) => setTimeout(resolve, MIN_SCAN_MS)),
    ]);
    const data = await response.json().catch(() => null);
    if (currentRequest !== controller) return; // the user left this screen
    if (!response.ok || !data) throw new Error(data?.error || 'The server could not analyze the message.');
    if (!RISK[data.riskLevel]) throw new Error('The server sent an unexpected answer.');
    showResult(data, message);
    loadHistory();
  } catch (err) {
    if (currentRequest !== controller) return;
    goTo('analyzer');
    if (controller.signal.reason === 'timeout') showError('The request took too long. Please try again.');
    else if (err instanceof TypeError) showError('Cannot reach the server. Check that it is running.');
    else showError(err.message);
  } finally {
    clearTimeout(timeout);
    if (currentRequest === controller) currentRequest = null;
  }
}

function showHistoryError(message) {
  $('history-error').textContent = message;
  $('history-error').hidden = !message;
}

async function deleteHistoryItem(id, row, button) {
  if (!window.confirm('Delete this analysis? This cannot be undone.')) return;

  showHistoryError('');
  button.disabled = true;
  try {
    const response = await fetch(`/api/history/${id}`, { method: 'DELETE' });
    // 404 means it was already deleted, for example in another tab.
    if (!response.ok && response.status !== 404) throw new Error(`Status ${response.status}`);
    row.remove();
    $('history-title').focus({ preventScroll: true });
    await loadHistory(); // brings in the next older entry, if there is one
  } catch {
    button.disabled = false;
    showHistoryError('Could not delete this analysis. Please try again.');
  }
}

async function loadHistory() {
  try {
    const response = await fetch('/api/history');
    const data = await response.json();
    if (!response.ok || !data.enabled) return;

    const items = data.items.map((item) => {
      const row = element('li', 'flex items-start gap-3 rounded-[13px] border border-card-line bg-card p-3 lg:p-[17px]');
      const date = new Date(item.createdAt).toLocaleString('en-GB');
      const button = element('button', 'chip shrink-0 hover:text-high disabled:opacity-40', 'Delete');
      button.type = 'button';
      button.setAttribute('aria-label', `Delete analysis from ${date}`);
      button.addEventListener('click', () => deleteHistoryItem(item.id, row, button));
      const copy = element('div', 'min-w-0 flex-1');
      copy.append(
        element('p', `text-[11px] font-bold tracking-[1.05px] ${RISK[item.riskLevel].text}`, `${item.riskLevel} RISK · ${date}`),
        element('p', 'mt-1 text-sm text-muted', item.summary)
      );
      row.append(copy, button);
      return row;
    });
    $('history-list').replaceChildren(...(items.length ? items : [element('li', 'text-sm text-muted', 'No analyses yet.')]));
    $('history').hidden = false;
  } catch {
    // History is optional, so the analyzer keeps working without it.
  }
}

document.addEventListener('click', (event) => {
  const link = event.target.closest('[data-target]');
  if (link) {
    event.preventDefault();
    goTo(link.dataset.target);
  }
  const example = event.target.closest('[data-example]');
  if (example) setMessage(SAMPLES[Number(example.dataset.example)]);
  if (event.target.closest('[data-reset]')) {
    setMessage('');
    goTo('analyzer');
    textarea.focus({ preventScroll: true });
  }
});

textarea.addEventListener('input', () => {
  showError('');
  updateCounter();
});
$('analyze-form').addEventListener('submit', analyze);

updateCounter();
loadHistory();
