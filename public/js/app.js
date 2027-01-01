// ============================================================
//  app.js controls the page in the browser.
//  What happens when the user clicks "Analyze Message":
//    1. check the message              -> analyze
//    2. show the scanning screen       -> showView
//    3. send the message to the server -> fetch
//    4. show the result                -> showResult
//    5. load the history again         -> loadHistory
//
//  Security: all text from the user, the AI or the database is written with
//  textContent, never innerHTML. So a message with HTML code cannot run.
// ============================================================

// ---------- CONSTANTS (values that do not change) ----------
// The biggest message. The same limit is in server/services/validate.js.
const MAX_LENGTH = 2000;
// The text of a file can be longer. compressText.js makes it this size or smaller.
const MAX_FILE_LENGTH = 6000;
// The score bar has 20 small pieces.
const SEGMENTS = 20;
// Show the scanning screen for 700 milliseconds or more.
const MIN_SCAN_MS = 700; // avoids a flash of the loading screen

// A short name: $("message") finds the element with id="message" in the page.
const $ = (id) => document.getElementById(id);
const textarea = $('message');
const analyzeButton = $('analyze-button');

// The text, the icon and the colors for each level.
// Write the full class names, so that Tailwind can find them.
const RISK = {
  LOW: { label: 'LOW RISK', icon: 'icon-low', text: 'text-low', fill: 'bg-low', card: 'bg-low-bg border-low-line' },
  MEDIUM: { label: 'MEDIUM RISK', icon: 'icon-alert', text: 'text-medium', fill: 'bg-medium', card: 'bg-medium-bg border-medium-line' },
  HIGH: { label: 'HIGH RISK', icon: 'icon-alert', text: 'text-high', fill: 'bg-high', card: 'bg-high-bg border-high-line' },
};
// The categories of warning signs that have an icon.
const ICONS = ['urgency', 'link', 'sensitive', 'reward', 'other'];

// The analysis that is running now. null = nothing is running.
// An AbortController is a "stop button" for a request.
let currentRequest = null; // AbortController of the analysis in progress
// The file that we are reading now. null = no file.
let currentFile = null;
// true when the text in the box comes from a file.
let isFileText = false;
// The small images that we send to the AI (a photo or a scanned PDF).
let currentImages = [];

// ---------- SMALL HELPERS ----------

// Job:     create one HTML element.
// Takes:   tag       -> the type, for example "p" or "li"
//          className -> the CSS classes
//          text      -> the text inside (optional)
// Returns: the new element (it is not in the page yet)
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Job:   show one screen and hide the two others.
// Takes: name -> "home", "scanning" or "result"
function showView(name) {
  for (const view of ['home', 'scanning', 'result']) {
    $(`view-${view}`).hidden = view !== name;
  }
}

// Job:   show an error under the text box.
// Takes: message -> the error. An empty text hides it.
function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

// The biggest text for the box now.
const maxLength = () => (isFileText ? MAX_FILE_LENGTH : MAX_LENGTH);

// Job: update the "0 / 2,000" text, and turn off the button if the message is too long.
function updateCounter() {
  const tooLong = textarea.value.trim().length > maxLength();
  // toLocaleString writes 1500 as "1,500".
  const count = textarea.value.length.toLocaleString('en-US');
  $('counter').textContent = `${count} / ${maxLength().toLocaleString('en-US')}${tooLong ? ' - too long' : ''}`;
  // toggle adds the red color if tooLong is true, and removes it if false.
  $('counter').classList.toggle('text-high', tooLong);
  analyzeButton.disabled = tooLong;
}

// Job:  put a text in the box (an example, or an empty text).
// When JavaScript changes the box, the "input" event does not run.
// This is why we call updateCounter ourselves.
// fromFile = true if the text comes from a file
function setMessage(text, fromFile = false) {
  textarea.value = text;
  isFileText = fromFile;
  showError('');
  updateCounter();
  // Forget the file: its text must not replace the new message.
  currentFile = null;
  $('file-button').disabled = false;
  $('file-status').textContent = '';
  setImages([]);
}

// ---------- FILES ----------
// Job:   remember the images and show them under the text box.
// Takes: images -> a list of "data:image/jpeg..." texts. An empty list hides them.
function setImages(images) {
  currentImages = images;
  $('image-list').replaceChildren(
    ...images.map((source, i) => {
      const image = element('img', 'max-h-40 rounded-lg border border-strong-line');
      image.src = source;
      image.alt = `Image ${i + 1} to analyze`;
      return image;
    })
  );
  $('image-preview').hidden = images.length === 0;
}

// Job:     say what happened with the file. We must say it when a part is missing.
// Takes:   name -> the name of the file, and the result of readFile
// Returns: a text for the user
function describeFile(name, { message, images, isCut, hasMorePages, originalLength }) {
  if (images.length > 0) {
    const pages = hasMorePages ? ` Only the first ${images.length} pages are used.` : '';
    return `${name} is ready.${pages} The AI will look at the image. Click Analyze Message.`;
  }
  const size = (length) => length.toLocaleString('en-US');
  const parts = [`Text of ${name} added.`];
  if (originalLength > message.length) {
    parts.push(`It was long, so we compressed it from ${size(originalLength)} to ${size(message.length)} characters and kept the most suspicious parts.`);
  } else if (isCut) {
    parts.push('Some links of the file are missing.');
  }
  if (hasMorePages) parts.push('The file has too many pages: the last pages were not read.');
  return [...parts, 'Check it, then click Analyze Message.'].join(' ');
}

// A file or a photo needs the visitor's own API key. The server checks this too.
// Returns: true if we can continue. If not, it opens the panel for the key.
function hasKeyForFile() {
  if (ownKey.isActive()) return true;
  ownKey.ask();
  return false;
}

// Job:   read a file and put its text or its images in the box. The user checks it, then clicks Analyze.
// Takes: file -> the file that the user chose
// The code that reads the file is in fileText.js.
async function loadFile(file) {
  setMessage('');
  currentFile = file;
  $('file-button').disabled = true;
  $('file-status').textContent = `Reading ${file.name}...`;
  try {
    const { readFile } = await import('/js/fileText.js');
    const result = await readFile(file, MAX_FILE_LENGTH);
    if (currentFile !== file) return; // the user chose another message
    setMessage(result.message, true);
    setImages(result.images);
    $('file-status').textContent = describeFile(file.name, result);
    textarea.focus({ preventScroll: true });
  } catch (err) {
    if (currentFile !== file) return;
    setMessage('');
    // A FileError has a message for the user. Another error is technical.
    showError(err.name === 'FileError' ? err.message : 'Could not read this file. Please try again.');
  }
}

// Job:   leave the scanning or result screen and go to a part of the home page.
// Takes: target -> the id of the part, or "top"
function goTo(target) {
  // Stop the running analysis, if there is one.
  currentRequest?.abort();
  currentRequest = null;
  showView('home');
  if (target === 'top') window.scrollTo({ top: 0 });
  else $(target).scrollIntoView();
}

// ---------- SHOW THE RESULT ----------
// Job:   put the AI result in the page.
// Takes: data    -> the result from the server
//        message -> the text that the user sent
function showResult(data, message) {
  const style = RISK[data.riskLevel];

  // --- STEP A: The main card (level, title, summary, score) ---
  $('risk-card').className = `flex flex-col items-start gap-[11px] rounded-[15px] border px-[15px] py-4 lg:gap-[13px] lg:px-[21px] lg:py-5 ${style.card}`;
  $('risk-icon').className = `icon size-[15px] ${style.icon}`;
  $('risk-badge').className = `flex items-center gap-1.5 rounded-lg border border-inherit px-2 py-[5px] text-[11px] leading-4 font-bold tracking-[1.05px] ${style.text}`;
  $('risk-label').textContent = style.label;
  $('headline').textContent = data.headline;
  $('summary').textContent = data.summary;
  $('score').textContent = `${data.riskScore} / 100`;
  $('score').className = `text-xs leading-4 ${style.text}`;

  // --- STEP B: The score bar ---
  // How many pieces have a color? Example: 91 / 100 x 20 = 18.2 -> 18
  // Array.from makes 20 pieces, and i is the number of the piece (0 to 19).
  // replaceChildren removes the old pieces and adds the new ones.
  const filled = Math.round((data.riskScore / 100) * SEGMENTS);
  $('meter').replaceChildren(
    ...Array.from({ length: SEGMENTS }, (_, i) =>
      element('span', `h-[7px] flex-1 rounded-[3px] ${i < filled ? style.fill : 'bg-meter-off'}`)
    )
  );

  // --- STEP C: The warning signs ---
  // map() makes one list item for each sign.
  $('warnings').replaceChildren(
    ...data.warningSigns.map((sign) => {
      const item = element('li', 'flex items-start gap-[9px] rounded-[9px] border border-card-line bg-inset px-2.5 py-[9px]');
      // Do we know this category? No: use "other".
      const category = ICONS.includes(sign.category) ? sign.category : 'other';
      const icon = element('span', `icon size-4 icon-${category} ${style.text}`);
      // The icon is only decoration, so screen readers skip it.
      icon.setAttribute('aria-hidden', 'true');
      const copy = element('div', 'flex min-w-0 flex-col gap-0.5 leading-[19px]');
      copy.append(element('h3', 'text-sm font-semibold', sign.title), element('p', 'text-[13px] text-muted', sign.description));
      item.append(icon, copy);
      return item;
    })
  );
  // Show "no warnings" only when the list is empty.
  $('no-warnings').hidden = data.warningSigns.length > 0;

  // --- STEP D: The recommendations (the advice) ---
  // i starts at 0, so i + 1 shows 1, 2, 3...
  $('recommendations').replaceChildren(
    ...data.recommendations.map((text, i) => {
      const item = element('li', 'flex items-start gap-2');
      item.append(
        element('span', 'rounded-md border border-accent-line bg-accent-tile px-1.5 py-0.5 text-[11px] leading-[15px] font-bold text-cyan-soft', i + 1),
        element('p', 'flex-1 text-sm leading-5 text-body', text)
      );
      return item;
    })
  );

  // --- STEP E: Show the screen ---
  $('reviewed').textContent = message || 'The image that you sent.';
  showView('result');
  window.scrollTo({ top: 0, behavior: 'instant' });
  // Move the focus to the title, so screen readers read the result.
  $('result-title').focus({ preventScroll: true });
}

// ---------- ANALYZE (the main function) ----------
// Job:  check the message, send it to the server, show the result or an error.
// Runs: when the user sends the form
async function analyze(event) {
  // Stop the normal action of the form (it reloads the page).
  event.preventDefault();

  // --- STEP A: Check the message ---
  const message = textarea.value.trim();
  if (!message && currentImages.length === 0) return showError('Please paste a message first.');
  if (message.length > maxLength()) return;
  // The visitor can remove the key after they choose a file.
  if ((isFileText || currentImages.length > 0) && !hasKeyForFile()) return;

  showError('');

  // --- STEP B: Prepare the stop button ---
  // Stop after 30 seconds. The server stops waiting for the AI after 25 seconds,
  // so normally the server answers first.
  const controller = new AbortController();
  currentRequest = controller;
  const timeout = setTimeout(() => controller.abort('timeout'), 30000);

  // --- STEP C: Show the scanning screen ---
  showView('scanning');
  window.scrollTo({ top: 0, behavior: 'instant' });
  // Restart the animation: remove the class, make the browser update, add it again.
  // Reading offsetWidth makes the browser update now.
  $('progress').classList.remove('scan-progress');
  void $('progress').offsetWidth;
  $('progress').classList.add('scan-progress');

  try {
    // --- STEP D: Send the message ---
    // Promise.all waits for two things: the answer AND the 700 milliseconds.
    // We only need the first one, so we write [response].
    const [response] = await Promise.all([
      fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          source: isFileText ? 'file' : 'message',
          ...(currentImages.length > 0 && { images: currentImages }),
          ...ownKey.fields(), // the visitor's own API key, if there is one (apiKey.js)
        }),
        signal: controller.signal,
      }),
      new Promise((resolve) => setTimeout(resolve, MIN_SCAN_MS)),
    ]);

    // --- STEP E: Read the answer ---
    // If it is not JSON, data is null (no crash).
    const data = await response.json().catch(() => null);
    if (currentRequest !== controller) return; // the user left this screen
    // throw = stop here and go to catch.
    if (!response.ok || !data) throw new Error(data?.error || 'The server could not analyze the message.');
    if (!RISK[data.riskLevel]) throw new Error('The server sent an unexpected answer.');
    showResult(data, message);
    loadHistory();
  } catch (err) {
    // --- STEP F: There is a problem. Go back and show an error ---
    if (currentRequest !== controller) return;
    goTo('analyzer');
    // Which problem? 1. too slow  2. no connection (TypeError)  3. an error from the server
    if (controller.signal.reason === 'timeout') showError('The request took too long. Please try again.');
    else if (err instanceof TypeError) showError('Cannot reach the server. Check that it is running.');
    else showError(err.message);
  } finally {
    // finally always runs: with a result, with an error, or after a return.
    clearTimeout(timeout);
    if (currentRequest === controller) currentRequest = null;
  }
}

// ---------- HISTORY ----------

// Job: show an error in the history part. An empty text hides it.
function showHistoryError(message) {
  $('history-error').textContent = message;
  $('history-error').hidden = !message;
}

// Job:   delete one analysis.
// Takes: id     -> the number in the database
//        row    -> the line in the page
//        button -> the "Delete" button of this line
async function deleteHistoryItem(id, row, button) {
  // Ask first. If the user says no, stop.
  if (!window.confirm('Delete this analysis? This cannot be undone.')) return;

  showHistoryError('');
  // Block the button, so the user cannot click two times.
  button.disabled = true;
  try {
    const response = await fetch(`/api/history/${id}`, { method: 'DELETE' });
    // 404 means it was already deleted, for example in another tab.
    if (!response.ok && response.status !== 404) throw new Error(`Status ${response.status}`);
    // Remove the line, then move the focus: the button is not there anymore.
    row.remove();
    $('history-title').focus({ preventScroll: true });
    await loadHistory(); // brings in the next older entry, if there is one
  } catch {
    // It did not work: the user can click again.
    button.disabled = false;
    showHistoryError('Could not delete this analysis. Please try again.');
  }
}

// Job:  read the last analyses from the server and show them.
// Runs: when the page opens, after an analysis, and after a delete
async function loadHistory() {
  try {
    const response = await fetch('/api/history');
    const data = await response.json();
    // A problem, or no database? The history part stays as it is (hidden at the start).
    if (!response.ok || !data.enabled) return;

    // Make one line for each analysis: the date, the level, the summary, the button.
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
    // The list is empty? Show "No analyses yet."
    $('history-list').replaceChildren(...(items.length ? items : [element('li', 'text-sm text-muted', 'No analyses yet.')]));
    $('history').hidden = false;
  } catch {
    // We do nothing here. History is optional, and the analyzer works without it.
  }
}

// ---------- EVENTS (what the user does) ----------

// One listener for all the clicks of the page.
// closest() looks at the clicked element and its parents.
document.addEventListener('click', (event) => {
  // 1. A link with data-target: go to this part of the page.
  const link = event.target.closest('[data-target]');
  if (link) {
    event.preventDefault();
    goTo(link.dataset.target);
  }
  // 2. An example button: put the example in the box. SAMPLES is in samples.js.
  const example = event.target.closest('[data-example]');
  if (example) setMessage(SAMPLES[Number(example.dataset.example)]);
  // 3. A reset button: empty the box and go back to it.
  if (event.target.closest('[data-reset]')) {
    setMessage('');
    goTo('analyzer');
    textarea.focus({ preventScroll: true });
  }
});

// Each time the user types: hide the error and count again.
textarea.addEventListener('input', () => {
  showError('');
  updateCounter();
});
// The button opens the window to choose a file.
$('file-button').addEventListener('click', () => {
  if (hasKeyForFile()) $('file-input').click();
});
$('file-input').addEventListener('change', (event) => {
  const [file] = event.target.files;
  if (file) loadFile(file);
  // Empty the input, so the user can choose the same file again.
  event.target.value = '';
});
$('image-remove').addEventListener('click', () => {
  setMessage('');
  textarea.focus();
});
// The user pastes a screenshot (Ctrl+V): use it like a file. A pasted text works as before.
textarea.addEventListener('paste', (event) => {
  const [file] = event.clipboardData.files;
  if (!file) return;
  event.preventDefault();
  if (hasKeyForFile()) loadFile(file);
});
// The user sends the form: start the analysis.
$('analyze-form').addEventListener('submit', analyze);

// ---------- START ----------
// These two lines run when the page opens.
updateCounter();
loadHistory();
