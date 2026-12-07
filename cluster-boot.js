try {
  const theme = localStorage.getItem('slurm-dashboard-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch (error) {
  // Storage can be disabled for local files; the dashboard uses its default theme.
}

window.__dashboardReady = false;
window.addEventListener('error', function (event) {
  window.__dashboardError = event.message || 'Unknown script error';
  window.__dashboardErrorLine = event.lineno || null;
});
window.addEventListener('load', function () {
  if (window.__dashboardReady) return;
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.id = 'dashboard-load-error';
  box.textContent = 'Dashboard data did not load. ' +
    (window.__dashboardError ? 'Browser error: ' + window.__dashboardError +
      (window.__dashboardErrorLine ? ' (line ' + window.__dashboardErrorLine + ')' : '') + '. ' : '') +
    'Keep the HTML and companion JavaScript files together, or open the extracted ZIP copy.';
  document.body.insertBefore(box, document.body.firstChild);
});
