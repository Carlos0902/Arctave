export function installModulePanel({ getNode, article, remember, refresh, editing, bindName, bindText, fixedArm }) {
  const panel = document.querySelector('#module-panel');
  const list = panel.querySelector('ol');
  const name = panel.querySelector('[name="nodeName"]');
  const note = panel.querySelector('[name="nodeNote"]');
  const condition = panel.querySelector('[name="condition"]');
  let revertName;
  let id;
  function change(fn) {
    const owner = article();
    if (!id || !editing() || !owner) return;
    remember(owner);
    const node = getNode(id);
    fn(node);
    if (!node.storage?.length) delete node.storage;
    refresh(owner, '.canvas');
  }
  function show(next) {
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    id = next;
    panel.hidden = !id;
    if (!id) return;
    const node = getNode(id);
    name.value = node.label ?? node.name;
    name.readOnly = !editing() || fixedArm(id);
    revertName = bindName(name, id);
    condition.closest('label').hidden = !node.branchEvent;
    condition.value = node.branchEvent ?? '';
    condition.readOnly = !editing();
    note.value = node.note ?? '';
    note.readOnly = !editing();
    bindText(condition, () => node.branchEvent ?? '', value => {
      node.branchEvent = value;
      for (const el of document.querySelectorAll('#'+id+' > nav .branch-event, [data-container="'+id+'"] > .node > .branch-event')) el.textContent = value;
    });
    const revertNote = bindText(note, () => node.note ?? '', value => {
      if (value) node.note = value;
      else delete node.note;
      for (const el of document.querySelectorAll('[data-open="'+id+'"],[data-wire-node="'+id+'"][title],[data-inspect="'+id+'"],#'+id+' .board > details > summary,[data-wire-node="'+id+'"] > .parent-title')) el.title = value;
    }, true);
    note.onkeydown = event => {
      if (!event.isComposing && event.key === 'Escape') { revertNote(); note.blur(); }
    };
    list.replaceChildren();
    (node.storage ?? []).forEach((value, index) => {
      const row = document.createElement('li');
      const field = document.createElement('input');
      field.value = value;
      field.readOnly = !editing();
      field.setAttribute('aria-label', '数据项 ' + (index + 1));
      bindText(field, () => node.storage[index], value => { node.storage[index] = value; });
      field.onkeydown = e => {
        if (!e.isComposing && (e.key === 'Enter' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's'))) field.blur();
      };
      row.append(field);
      if (editing()) {
        const remove = document.createElement('button');
        remove.textContent = '×';
        remove.setAttribute('aria-label', '移除第 ' + (index + 1) + ' 项');
        remove.onclick = () => change(node => node.storage.splice(index, 1));
        row.append(remove);
      }
      list.append(row);
    });
    panel.querySelector('[data-storage]').hidden = !list.childElementCount;
  }
  name.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Escape') revertName();
    if (['Escape','Enter'].includes(e.key) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's')) name.blur();
  };
  panel.querySelector('[data-close-panel]').onclick = () => show(undefined);
  return { show, get id() { return id; } };
}
