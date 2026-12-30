// Runs in <head>. Dark is the default; the choice is remembered in this browser.
const THEME_KEY = 'theme';

function savedTheme() {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null; // storage can be blocked by the browser
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const next = theme === 'light' ? 'dark' : 'light';
  document.getElementById('theme-toggle')?.setAttribute('aria-label', `Switch to ${next} mode`);
}

applyTheme(savedTheme() === 'light' ? 'light' : 'dark');

document.addEventListener('DOMContentLoaded', () => {
  applyTheme(document.documentElement.dataset.theme); // the button exists now
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // The theme still changes, it is just not remembered.
    }
  });
});
