// Inlined into the preview only. This must run even if the game script never arrives.
(() => {
  const url = new URL(location.href);
  let failed = false;
  function recover() {
    const boot = document.getElementById('boot');
    if (!boot || boot.querySelector('#retry-preview')) return;
    const retry = new URL(url.href);
    retry.searchParams.set('reloadBuild', String(Date.now()));
    const safe = new URL(retry.href);
    if (safe.searchParams.has('strains')) {
      safe.searchParams.delete('strains');
      safe.searchParams.set('playtest', '2');
      safe.searchParams.set('mutants', '1');
    }
    safe.searchParams.set('r', '2d');
    const note = document.createElement('div');
    note.id = 'retry-preview';
    note.style.cssText = 'text-align:center;margin:0 14px;line-height:1.4;font-size:14px';
    note.textContent = failed ? 'The preview could not start.' : 'Still loading? Try a fresh copy or use 2D.';
    const buttons = document.createElement('div');
    for (const [label, link] of [['Reload preview', retry], ['Play in 2D', safe]]) {
      const a = document.createElement('a');
      a.textContent = label;
      a.href = link.href;
      a.style.cssText = 'margin:8px 4px;display:inline-block;background:#5ef2ff;color:#09131d;padding:11px;border-radius:7px;font-weight:700;text-decoration:none';
      buttons.append(a);
    }
    note.append(buttons);
    if (failed) {
      const status = boot.querySelector('h1')?.previousElementSibling;
      if (status) status.textContent = 'Check your connection and try again.';
    }
    boot.querySelector('h1')?.remove();
    boot.querySelector('p')?.remove();
    boot.querySelector('nav')?.remove();
    boot.append(note);
  }
  window.addEventListener('error', (event) => {
    if (event.target instanceof HTMLScriptElement && event.target.type === 'module') {
      // An old cached index can refer to a bundle removed by a new Pages deployment.
      if (!url.searchParams.has('reloadBuild')) {
        url.searchParams.set('reloadBuild', String(Date.now()));
        location.replace(url.href);
        return;
      }
    } else if (!(event instanceof ErrorEvent)) return;
    failed = true;
    recover();
  }, true);
  setTimeout(recover, 12000);
})();
