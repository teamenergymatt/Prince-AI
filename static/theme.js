const key = 'prince.theme';

export function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

export function currentTheme() {
  try {
    return localStorage.getItem(key) || 'system';
  } catch {
    return 'system';
  }
}

export function saveTheme(theme) {
  applyTheme(theme);
  try {
    localStorage.setItem(key, theme);
  } catch {
    // The current page keeps the selected appearance when storage is blocked.
  }
}

applyTheme(currentTheme());
