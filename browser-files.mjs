async function records(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('arctave-open-files', 2);
    request.onupgradeneeded = event => {
      const store = event.oldVersion ? request.transaction.objectStore('files') : request.result.createObjectStore('files');
      store.createIndex('name','name');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const result = operation(tx.objectStore('files'));
      tx.oncomplete = () => resolve(result.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

const get = key => records('readonly', store => store.get(key));
const put = (key, value) => records('readwrite', store => store.put(value, key));
async function post(url, data) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  if (!response.ok) throw Error(await response.text());
  return response;
}
export async function selectFile(input) {
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({ id: 'arctave', types: [
        { description: 'Arctave 架构文件', accept: { 'text/plain': ['.arctave'] } }
      ], excludeAcceptAllOption: true });
      return { handle, file: await handle.getFile() };
    } catch (error) {
      if (error.name === 'AbortError') return null;
      if (error.name !== 'SecurityError' && error.name !== 'NotAllowedError') throw error;
    }
  }
  return new Promise(resolve => {
    input.value = '';
    input.onchange = () => resolve(input.files[0] ? { file: input.files[0] } : null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}
export async function register(selection, folder) {
  const { file, handle } = selection;
  if (!/\.arctave$/i.test(file.name)) throw Error('请选择 .arctave 文件');
  const source = await file.text();
  await post('/validate', { source });
  let key = crypto.randomUUID();
  if (handle) {
    const keys = await records('readonly', store => store.index('name').getAllKeys(file.name));
    for (const candidate of keys) {
      const previous = await get(candidate);
      if (previous?.handle && await handle.isSameEntry(previous.handle)) {
        key = candidate;
        folder ??= previous.folder;
        break;
      }
    }
  }
  await put(key, { name: file.name, handle, source, folder });
  return '/picked?id=' + key;
}
export async function loadPicked() {
  try {
    const key = new URLSearchParams(location.search).get('id');
    const record = await get(key);
    if (!record) throw Error('请重新打开文件');
    let source = record.source;
    if (record.handle && await record.handle.queryPermission({ mode: 'read' }) === 'granted') {
      source = await (await record.handle.getFile()).text();
    }
    const response = await post('/render-picked', { key, name: record.name, source });
    const html = await response.text();
    document.open();
    document.write(html);
    document.close();
  } catch (error) { document.querySelector('#load-status').textContent = '读取失败：' + error.message; }
}
export async function refreshPicked(key) {
  const record = await get(key);
  if (!record?.handle || await record.handle.requestPermission({ mode: 'read' }) !== 'granted') return false;
  record.source = await (await record.handle.getFile()).text();
  await put(key, record);
  return true;
}

export async function installFileBrowser(editor, openFile) {
  const panel = document.querySelector('.file-browser');
  const folderName = panel.querySelector('[data-folder]');
  const list = panel.querySelector('ul');
  const status = panel.querySelector('[role=status]');
  const choose = panel.querySelector('[data-directory]');
  const input = panel.querySelector('input');
  let record, folder, generation = 0;
  let path = editor.picked ? '' : (editor.file ?? '').split('/').slice(0,-1).join('/');
  const join = (prefix, name) => prefix ? prefix + '/' + name : name;
  const report = error => { status.textContent = error.message; };

  function row(name, action, active = false) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    if (active) button.setAttribute('aria-current', 'page');
    button.onclick = () => { if (!active) Promise.resolve(action()).catch(report); };
    item.append(button);
    return item;
  }
  async function render() {
    const version = ++generation;
    try {
      let title, entries = [];
      if (editor.picked && !folder) {
        status.textContent = '选择当前文件所在的文件夹以浏览其他 Arctave 文件。';
        list.replaceChildren(row(editor.name, null, true));
        return;
      }
      if (folder?.handle) {
        title = folder.handle.name;
        let dir = folder.handle;
        for (const part of path.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(part);
        for await (const handle of dir.values()) {
          if (handle.kind === 'directory') entries.push({ name: handle.name, dir: true });
          else if (/\.arctave$/i.test(handle.name)) entries.push({ name: handle.name, handle,
            active: record.handle && handle.name === record.name && await handle.isSameEntry(record.handle) });
        }
      } else {
        const response = folder ? null : await fetch('/files');
        if (response && !response.ok) throw Error(await response.text());
        const catalog = folder ? await get(folder.catalog) : await response.json();
        title = catalog.folder;
        const prefix = path ? path + '/' : '';
        const seen = new Set();
        for (const entry of catalog.files) {
          const relative = folder ? entry.path : entry;
          if (!relative.startsWith(prefix)) continue;
          const [name, next] = relative.slice(prefix.length).split('/');
          if (seen.has(name)) continue;
          seen.add(name);
          entries.push({ name, dir: !!next, file: folder && entry.file,
            active: folder ? folder.catalog === record.folder?.catalog && path === record.folder.path && name === record.name : relative === editor.file });
        }
      }
      if (version !== generation) return;
      const changePath = next => { path = next; return render(); };
      const items = path ? [row('↑ 上一级', () => changePath(path.split('/').slice(0,-1).join('/')))] : [];
      for (const entry of entries.sort((a,b) => Number(!!b.dir) - Number(!!a.dir) || a.name.localeCompare(b.name,'zh-CN',{numeric:true}))) {
        const relative = join(path, entry.name);
        items.push(entry.dir ? row('▸ ' + entry.name, () => changePath(relative)) :
          row(entry.name, () => openFile(async () => folder
            ? register({ file: entry.file ?? await entry.handle.getFile(), handle: entry.handle }, { ...folder, path })
            : '/edit?file=' + encodeURIComponent(relative)), entry.active));
      }
      folderName.textContent = join(title, path);
      list.replaceChildren(...items);
      status.textContent = entries.length ? '' : '此文件夹中没有 Arctave 文件';
    } catch (error) { if (version === generation) report(error); }
  }
  async function selectFolder(next) {
    folder = next;
    path = '';
    // Associate the directory only if it actually contains the selected file.
    if (next.handle && record.handle) {
      const relative = await next.handle.resolve(record.handle);
      if (relative) {
        path = relative.slice(0,-1).join('/');
        record.folder = { ...next, path };
        await put(editor.picked, record);
      }
    }
    return render();
  }
  try {
    if (editor.picked) {
      record = await get(editor.picked);
      folder = record?.folder;
      path = folder?.path ?? '';
      choose.hidden = false;
      choose.onclick = async () => {
        try {
          if (!window.showDirectoryPicker) return input.click();
          const handle = await window.showDirectoryPicker({ id: 'arctave-folder', startIn: record?.handle ?? 'documents' });
          await selectFolder({ handle });
        } catch (error) {
          if (error.name === 'SecurityError') input.click();
          else if (error.name !== 'AbortError') report(error);
        }
      };
      input.onchange = async () => {
        try {
          if (!input.files.length) return;
          const catalog = 'folder:' + crypto.randomUUID();
          const name = input.files[0].webkitRelativePath.split('/')[0];
          const files = [...input.files].filter(f => /\.arctave$/i.test(f.name))
            .map(file => ({ file, path: file.webkitRelativePath.slice(name.length + 1) }));
          await put(catalog, { folder: name, files });
          await selectFolder({ catalog });
        } catch (error) { report(error); }
        finally { input.value = ''; }
      };
    }
    await render();
    window.addEventListener('focus', render);
  } catch (error) { report(error); }
}
export async function savePicked(editor, nodes) {
  const record = await get(editor.picked);
  if (!record) throw Error('请重新打开文件');
  let target = record.handle;
  if (!target) {
    if (!window.showDirectoryPicker) throw Error('当前浏览器无法覆盖所选源文件，请使用「另存为」');
    const dir = await window.showDirectoryPicker({ mode: 'readwrite', startIn: 'documents', id: 'arctave-save' });
    target = await dir.getFileHandle(record.name);
  }
  if (await target.requestPermission({ mode: 'readwrite' }) !== 'granted') throw Error('请允许写入当前 Arctave 源文件');
  const output = await (await post('/serialize', { source: editor.source, nodes })).json();
  const write = async () => {
    const previous = await target.getFile();
    const original = await previous.text();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(original));
    const revision = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    if (revision !== editor.revision) throw Error('磁盘文件已更改，请重新打开核对修改');
    const stream = await target.createWritable();
    try { await stream.write(output.source); await stream.close(); }
    catch (error) { await stream.abort().catch(() => {}); throw error; }
    await put(editor.picked, { ...record, handle: target, source: output.source });
    return output.revision;
  };
  return navigator.locks.request('arctave-write:' + record.name.toLowerCase(), write);
}
