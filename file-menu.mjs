const actions = [
  ['new', '新建文件…'], ['open', '打开文件…'], ['recent', '最近打开 ▸'],
  ['save', '保存'], ['save-as', '另存为…'],
  ['export', '导出 HTML…'], ['reload', '从磁盘重新加载'], ['close', '关闭文件']
];

export const fileBar = `<header class="file-bar"><strong>Arctave 本地编辑器</strong>
  <div class="menu-anchor"><button id="file-toggle" aria-haspopup="menu" aria-expanded="false" aria-controls="file-menu">文件 ▾</button>
  <div id="file-menu" role="menu" aria-label="文件" hidden>${actions.map(([id, title]) =>
    `<button role="menuitem" data-file-action="${id}" ${id === 'save' ? 'data-save' : id === 'recent' ? 'aria-expanded="false" aria-controls="recent-files"' : ''}>${title}</button>` +
    (id === 'recent' ? '<div id="recent-files" role="group" aria-label="最近打开" hidden></div>' : '')
  ).join('')}</div></div>
  <input id="open-arctave" type="file" accept=".arctave" hidden><span id="current-file"></span><span id="disk-status" role="status"></span></header>`;

export const fileDialogs = `<dialog id="name-dialog" aria-labelledby="name-title"><form><h2 id="name-title"></h2>
  <label>文件名<input name="filename" required autocomplete="off" placeholder="文件名.arctave"></label>
  <small>可指定工作目录中已有的子文件夹。</small><p role="alert"></p>
  <footer><button type="button" data-dismiss>取消</button><button type="submit">确定</button></footer></form></dialog>`;

export const fileBrowser = `<details open class="file-browser"><summary>文件浏览器</summary><small data-folder></small>
  <ul aria-label="当前文件夹"></ul><small role="status"></small><button type="button" data-directory hidden>选择所在文件夹…</button>
  <input type="file" webkitdirectory multiple hidden></details>`;

export function installFileMenu(editor, { save, dirty, busy, payload, leave, browserFiles }) {
  const toggle = document.querySelector('#file-toggle');
  const menu = document.querySelector('#file-menu');
  const dialog = document.querySelector('#name-dialog');
  const form = dialog.querySelector('form');
  const filename = form.elements.filename;
  const errorText = dialog.querySelector('[role=alert]');
  const diskStatus = document.querySelector('#disk-status');
  let naming;
  let pending = false;
  const displayName = editor.name ?? editor.file;
  const historyKey = editor.recentKey + ':list';
  const recentList = menu.querySelector('#recent-files');
  const recentToggle = menu.querySelector('[data-file-action=recent]');
  const currentUrl = editor.picked ? '/picked?id=' + editor.picked : '/edit?file=' + encodeURIComponent(editor.file);
  let history = [];
  try {
    history = JSON.parse(localStorage.getItem(historyKey) || '[]').filter(item =>
      typeof item?.name === 'string' && typeof item.url === 'string' && /^\/(edit\?file=.+|picked\?id=[a-f0-9-]{36})$/.test(item.url));
  } catch {}
  try {
    if (editor.file) {
      history = [{name:displayName, url:currentUrl}, ...history.filter(item => item.url !== currentUrl)].slice(0,10);
      localStorage.setItem(historyKey, JSON.stringify(history));
      localStorage.setItem(editor.recentKey, currentUrl);
    }
    else localStorage.removeItem(editor.recentKey);
  } catch {}
  document.querySelector('#current-file').textContent = displayName ?? '未打开文件';
  document.title = (displayName ? displayName + ' · ' : '') + 'Arctave 本地编辑器';
  for (const item of menu.querySelectorAll('button')) {
    if (!editor.file && !['new', 'open', 'recent'].includes(item.dataset.fileAction)) item.disabled = true;
  }
  recentToggle.disabled = !history.length;
  for (const {name,url} of history) {
    const button = document.createElement('button');
    button.setAttribute('role','menuitem');
    button.dataset.recentUrl = url;
    button.textContent = button.title = name;
    recentList.append(button);
  }
  function positionRecent() {
    if (recentList.hidden) return;
    const row = recentToggle.getBoundingClientRect();
    const left = menu.getBoundingClientRect().right;
    recentList.style.left = left + 'px';
    recentList.style.maxWidth = Math.max(0, window.innerWidth - left - 4) + 'px';
    recentList.style.top = Math.max(4, Math.min(row.top, window.innerHeight - recentList.offsetHeight - 4)) + 'px';
  }
  window.addEventListener('resize', positionRecent);
  window.addEventListener('scroll', positionRecent, true);
  function expandRecent(open) {
    recentList.hidden = !open;
    recentToggle.setAttribute('aria-expanded',String(open));
    if (open) positionRecent();
  }
  function showMenu(open) {
    menu.hidden = !open;
    if (!open) expandRecent(false);
    toggle.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('button:enabled').focus();
  }
  toggle.onclick = () => showMenu(menu.hidden);
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.menu-anchor')) showMenu(false);
  });
  menu.onfocusout = event => {
    if (!event.relatedTarget?.closest('.menu-anchor')) showMenu(false);
  };
  toggle.onkeydown = event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); showMenu(true); }
  };
  menu.onkeydown = event => {
    const items = [...menu.querySelectorAll('button:enabled')].filter(item => !item.closest('[hidden]'));
    if (event.key === 'Escape') { showMenu(false); toggle.focus(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      items[(items.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    }
  };
  const editUrl = file => '/edit?file=' + encodeURIComponent(file);
  const canLeave = () => !dirty() || confirm('当前文件有未保存的修改。放弃这些修改并继续？');
  browserFiles.installFileBrowser(editor, async resolveUrl => {
    if (busy() || pending || document.querySelector('dialog[open]')) return;
    pending = true;
    try {
      const url = await resolveUrl();
      if (!busy() && canLeave()) leave(url);
    } finally { pending = false; }
  });
  async function openPicker() {
    pending = true;
    try {
      const selection = await browserFiles.selectFile(document.querySelector('#open-arctave'));
      if (!selection || !canLeave()) return;
      leave(await browserFiles.register(selection));
    } catch (error) {
      diskStatus.textContent = '打开失败：' + error.message;
    } finally {
      pending = false;
    }
  }
  async function post(url, data) {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (!response.ok) throw Error(await response.text());
    return response;
  }
  async function action(id) {
    showMenu(false);
    toggle.focus();
    if (busy() || pending || document.querySelector('dialog[open]')) return;
    if (id === 'open') return openPicker();
    if (id === 'new' || id === 'save-as') {
      naming = id;
      dialog.querySelector('h2').textContent = id === 'new' ? '新建文件' : '另存为';
      filename.value = id === 'new' ? '' : displayName.slice(0, -'.arctave'.length) + '-副本.arctave';
      errorText.textContent = '';
      dialog.showModal();
      filename.select();
    } else if (id === 'save') save();
    else if (id === 'export') {
      post('/export', payload()).then(response => response.blob()).then(blob => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = displayName.split('/').pop().slice(0, -'.arctave'.length) + '.html';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      }).catch(error => { diskStatus.textContent = '导出失败：' + error.message; });
    } else if (id === 'reload' && editor.picked) {
      try {
        if (await browserFiles.refreshPicked(editor.picked)) {
          if (canLeave()) leave(location.href);
        } else await openPicker();
      } catch (error) { diskStatus.textContent = '重新加载失败：' + error.message; }
    } else if (canLeave()) leave(id === 'close' ? '/workspace' : editUrl(editor.file));
  }
  menu.onclick = event => {
    if (event.target.closest('[data-file-action=recent]')) return expandRecent(recentList.hidden);
    const recent = event.target.closest('[data-recent-url]');
    if (recent) {
      showMenu(false);
      if (recent.dataset.recentUrl !== currentUrl && !busy() && !pending && canLeave()) leave(recent.dataset.recentUrl);
      return;
    }
    const item = event.target.closest('[data-file-action]');
    if (item) action(item.dataset.fileAction);
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (pending || (naming === 'new' && !canLeave())) return;
    pending = true;
    form.querySelector('[type=submit]').disabled = true;
    try {
      const data = naming === 'new' ? {} : payload();
      const response = await post('/' + naming, { ...data, name: filename.value });
      leave(editUrl((await response.json()).file));
    } catch (error) { errorText.textContent = error.message; }
    finally { pending = false; form.querySelector('[type=submit]').disabled = false; }
  };
  dialog.oncancel = event => { if (pending) event.preventDefault(); };
  for (const button of document.querySelectorAll('[data-dismiss]')) {
    button.onclick = () => { if (!pending) button.closest('dialog').close(); };
  }
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const id = key === 'o' ? 'open' : key === 's' ? event.shiftKey ? 'save-as' : 'save' : null;
    if (!id) return;
    event.preventDefault();
    if (!event.repeat && !document.querySelector('dialog[open]') && (editor.file || id === 'open')) action(id);
  });
}
