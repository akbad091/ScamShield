// ============================================================
//  apiKey.js lets a visitor use their own Groq API key.
//  The key is a secret, so it stays only in the memory of this page:
//    - It is never written in the storage of the browser or in a cookie.
//    - When the page is closed or loaded again, the key is gone.
//    - It is sent only to our server, with each analysis. The server uses it and forgets it.
//  app.js calls ownKey.fields() to add the key to a request.
// ============================================================

// The ( () => { ... } )() makes a closed box: the other files cannot read the
// variables inside. They only get what "return" gives.
const ownKey = (() => {
  const find = (id) => document.getElementById(id);
  // null = no key: the site uses its own key.
  let apiKey = null;

  function show(message, isError = false) {
    find('key-status').textContent = message;
    find('key-status').classList.toggle('text-high', isError);
  }

  // Show the field for the key, or the list of models.
  function showStep() {
    find('key-form').hidden = apiKey !== null;
    find('key-active').hidden = apiKey === null;
    find('key-badge').textContent = apiKey === null ? 'Optional' : 'Active';
  }

  // Job: ask the server if the key works, and show the models of this key.
  async function check(event) {
    event.preventDefault();
    const typedKey = find('key-input').value.trim();
    if (!typedKey) return show('Please paste your Groq API key first.', true);

    find('key-check').disabled = true;
    show('Checking your key...');
    try {
      const response = await fetch('/api/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: typedKey }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) return show(data?.error || 'Could not check your key. Please try again.', true);

      apiKey = typedKey;
      find('key-input').value = ''; // the key is not in the page anymore
      find('key-model').replaceChildren(...data.models.map(({ id, label }) => new Option(label, id)));
      showStep();
      show('Your key works. Choose a model, then analyze a message.');
      find('key-model').focus();
    } catch {
      show('Cannot reach the server. Please try again.', true);
    } finally {
      find('key-check').disabled = false;
    }
  }

  function remove() {
    apiKey = null;
    find('key-input').value = '';
    find('key-model').replaceChildren();
    showStep();
    show('Your key was removed from this page.');
    find('key-input').focus();
  }

  find('key-form').addEventListener('submit', check);
  find('key-remove').addEventListener('click', remove);

  return {
    // Returns: { apiKey, model }, or {} if there is no key
    fields: () => (apiKey === null ? {} : { apiKey, model: find('key-model').value }),
  };
})();
