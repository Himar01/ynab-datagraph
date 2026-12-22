// Aplica el aspecto elegido antes de que se dibuje la página. El resto está en client/theme.ts.
const chosen = localStorage.getItem('aspecto');
if (chosen === 'light' || chosen === 'dark') document.documentElement.style.colorScheme = chosen;
