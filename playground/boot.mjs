const startup = document.getElementById('startup');

export function showFailure(message) {
  startup.setAttribute('role', 'alert');
  startup.classList.add('error');
  startup.firstElementChild.textContent = message;
  startup.querySelector('a').hidden = false;
  startup.hidden = false;
  startup.scrollIntoView({ block: 'nearest' });
}

import('./main.mjs').catch(() => {
  showFailure('Could not start the editor. Check that the site files are available and your browser supports WebAssembly.');
});
