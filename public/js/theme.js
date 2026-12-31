// ============================================================
//  theme.js changes the colors: dark mode or light mode.
//  Dark is the default. The browser remembers the choice.
//  It runs in <head>, before the page is visible,
//  so the user does not see the wrong colors first.
// ============================================================

// The name we use to save the choice in the browser.
const THEME_KEY = 'theme';

// ---------- FUNCTION 1: savedTheme ----------
// Job:     read the saved choice.
// Returns: "light" or "dark", or null if nothing is saved
// localStorage is a small storage in the browser. It stays after you close the page.
function savedTheme() {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null; // storage can be blocked by the browser
  }
}

// ---------- FUNCTION 2: applyTheme ----------
// Job:   show the theme on the page.
// Takes: theme -> "light" or "dark"
// It writes data-theme on the <html> tag. The CSS reads it and changes the colors.
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  // The button does the opposite: in light mode it says "Switch to dark mode".
  const next = theme === 'light' ? 'dark' : 'light';
  // aria-label is the text for screen readers (blind users).
  // The ?. means: if the button does not exist yet, do nothing.
  document.getElementById('theme-toggle')?.setAttribute('aria-label', `Switch to ${next} mode`);
}

// ---------- START ----------
// Runs now. Anything that is not "light" becomes "dark".
applyTheme(savedTheme() === 'light' ? 'light' : 'dark');

// DOMContentLoaded = the browser finished reading the HTML.
document.addEventListener('DOMContentLoaded', () => {
  applyTheme(document.documentElement.dataset.theme); // the button exists now
  // On each click: take the other theme, show it, and save it.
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
