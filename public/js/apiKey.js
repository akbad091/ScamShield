// ============================================================
//  apiKey.js lets a visitor use their own API key, from any company of the list.
//  The key is a secret, so it stays only in the memory of this page:
//    - It is never written in the storage of the browser or in a cookie.
//    - When the page is closed or loaded again, the key is gone.
//    - It is sent only to our server, with each analysis. The server uses it and forgets it.
//  app.js calls ownKey.fields() to add the key to a request, and
//  ownKey.ask() when the visitor wants to scan a file without a key.
// ============================================================

// The ( () => { ... } )() makes a closed box: the other files cannot read the
// variables inside. They only get what "return" gives.
const ownKey = (() => {
  const find = (id) => document.getElementById(id);
  // null = no key: the site uses its own keys, but only for a typed message.
  let apiKey = null;
  // The company of the key. The server finds it: { id, name }.
  let company = null;

  function show(message, isError = false) {
    find('key-status').textContent = message;
    find('key-status').classList.toggle('text-high', isError);
  }

  // Show the field for the key, or the list of models.
  function showStep() {
    find('key-form').hidden = apiKey !== null;
    find('key-active').hidden = apiKey === null;
    find('key-badge').textContent = apiKey === null ? 'Optional' : 'Active';
    find('file-badge').hidden = apiKey !== null;
  }

  // Job: ask the server if the key works, and show the models of this key.
  async function check(event) {
    event.preventDefault();
    const typedKey = find('key-input').value.trim();
    if (!typedKey) return show('Please paste your API key first.', true);

    find('key-check').disabled = true;
    show('Checking your key...');
    try {
      const response = await fetch('/api/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: typedKey, company: find('key-company').value }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) return show(data?.error || 'Could not check your key. Please try again.', true);

      apiKey = typedKey;
      company = data.company;
      find('key-input').value = ''; // the key is not in the page anymore
      find('key-model').replaceChildren(...data.models.map(({ id, label }) => new Option(label, id)));
      showStep();
      show(`Your ${company.name} key works. Choose a model, then upload a file or analyze a message.`);
      find('key-model').focus();
    } catch {
      show('Cannot reach the server. Please try again.', true);
    } finally {
      find('key-check').disabled = false;
    }
  }

  function remove() {
    apiKey = null;
    company = null;
    find('key-input').value = '';
    find('key-model').replaceChildren();
    showStep();
    show('Your key was removed from this page.');
    find('key-input').focus();
  }

  // Job: open the panel and explain why the key is needed.
  function ask() {
    find('key-panel').open = true;
    show('To scan a file or a photo, add your own API key first. A Groq key is free. A typed message does not need a key.');
    find('key-panel').scrollIntoView({ block: 'center' });
    find('key-input').focus({ preventScroll: true });
  }

  find('key-form').addEventListener('submit', check);
  find('key-remove').addEventListener('click', remove);

  return {
    // Returns: { apiKey, company, model }, or {} if there is no key
    fields: () => (apiKey === null ? {} : { apiKey, company: company.id, model: find('key-model').value }),
    isActive: () => apiKey !== null,
    ask,
  };
})();
