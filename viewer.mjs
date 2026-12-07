import { fileBar, fileDialogs, fileBrowser, installFileMenu } from './file-menu.mjs';
import { installFlowTools } from './flow-tools.mjs';
import { installCanvasFlows } from './canvas-flows.mjs';
import { syncVariables, variableNetwork } from './variables.mjs';
import { readFileSync } from 'node:fs';
import { installModulePanel } from './module-panel.mjs';

export const greytower = readFileSync(new URL('./assets/greytower.woff2', import.meta.url));

function childNames(node) {
  if (node.branchEvent) return ['true','false'];
  return [...new Set([...(node.displayOrder ?? node.orders.flat()), ...node.children.map(child => child.name)])];
}

function createDiagramRenderer(childNames, readOnly = false) {
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const modeButton = readOnly ? '' : '<button class="mode" aria-pressed="false">编辑模式</button>';

  function portRail(ports, direction, owner) {
    return `<div class="rail ${direction}">${ports.filter(p => p.direction === direction).map(p =>
      `<div class="port" title="${escape(p.description ?? '')}" data-owner="${owner}" data-port="${escape(p.name)}"><span>${escape(p.label ?? p.name)}</span><i></i></div>`
    ).join('')}</div>`;
  }

  function sockets(node, id, interiorFlows) {
    const handles = readOnly ? [] : ['in', 'out'].map(dir => {
      const label = dir === 'in' ? '输入' : '输出';
      const hint = '单击添加' + label + '，拖动连接节点';
      return `<button type="button" class="wire-handle ${dir}" data-side="${dir}" data-owner="${id}" aria-label="${hint}" title="${hint}"><span>⊕</span></button>`;
    });
    if (interiorFlows) return handles.join('') + ['in','out'].map(dir => {
      const ports = node.ports.filter(p => p.direction === dir);
      return `<div class="interior-sockets ${dir}">${ports.map(p => {
        const label = escape(p.label ?? p.name);
        const freeOutput = dir === 'out' && !interiorFlows.some(f => f.from === node.name + '.' + p.name);
        const tag = readOnly ? 'span' : 'button';
        return `<${tag} class="socket ${dir}" data-owner="${id}" data-side="${dir}" data-socket="${escape(p.name)}" aria-label="${label}" title="${escape(p.description || p.label || p.name)}">${freeOutput ? '<span class="port-tag">' + label + '</span>' : ''}</${tag}>`;
      }).join('')}</div>`;
    }).join('');
    if (readOnly) return '';
    const ports = node.ports.map(p => `<button class="socket ${p.direction}" data-owner="${id}" data-side="${p.direction}" data-socket="${escape(p.name)}" aria-label="${escape(p.label ?? p.name)}" title="${escape(p.description || (p.label ?? p.name) + ' · 拖动连接，单击选中，双击编辑')}">${p.direction === 'in' ? '⇥' : '⇢'} <span>${escape(p.label ?? p.name)}</span></button>`).join('');
    return handles.join('') + (ports ? '<div class="socket-list">' + ports + '</div>' : '');
  }
  function framed(node, id, button) {
    return `<div class="step-frame" data-wire-node="${id}" title="${escape(node.note ?? '')}">${button}${sockets(node, id)}</div>`;
  }
  function previewRows(node, id, interactive) {
    const children = new Map(node.children.map(c => [c.name, c]));
    const names = childNames(node);
    const links = new Set(node.orders.flatMap(seq => seq.slice(1).map((to, i) => seq[i] + ':' + to)));
    return names.map((name, i) => {
      const c = children.get(name);
      const connected = links.has(names[i - 1] + ':' + name);
      const label = escape(c.label ?? name), title = escape(c.note ?? name);
      if (!interactive) return `<span class="preview-row${connected ? ' connected' : ''}" title="${title}">${label}</span>`;
      const childId = id + '-' + name;
      return `<div class="step-frame" data-preview-child="${childId}"><button class="step${connected ? ' connected' : ''}" data-open="${childId}" title="${title}">${label}</button></div>`;
    }).join('');
  }
  function componentButton(node, id) {
    const label = escape(node.label ?? node.name);
    const content = node.children.length
      ? `<span class="node-caption">${label}</span><span class="child-preview">${previewRows(node,id,false)}</span>`
      : label;
    return `<button class="step" data-open="${id}" title="${escape(node.note ?? '')}">${content}</button>`;
  }
  function nodeCard(node, id, linked = false) {
    const title = escape(node.label ?? node.name);
    const heading = linked ? `<button class="open-node" data-open="${id}">${title}</button>` : title;
    return `<div class="box" data-wire-node="${id}" data-container="${id}" title="${escape(node.note ?? '')}">
          <details class="node" open><summary>${heading}</summary>
            ${node.branchEvent ? '<div class="branch-event">' + escape(node.branchEvent) + '</div>' : ''}<div class="steps">${previewRows(node,id,true)}</div>
          </details>
          ${sockets(node, id)}
        </div>`;
  }

  function connectedPair(node, ids, children) {
    if (children.size !== 2 || node.ports.length || !node.flows.length) return '';
    const [first] = node.flows;
    const left = children.get(first.from.split('.')[0]);
    const right = children.get(first.to.split('.')[0]);
    if (!left || !right || left === right) return '';
    if (!node.flows.every(f => f.from.startsWith(left.name + '.') && f.to.startsWith(right.name + '.'))) return '';

    const wires = node.flows.map(({variable}, index) => `<div class="wire parameter" title="${escape(variable.description ?? '')}" data-flow="${index}"><b>${escape(variable.label)}</b><i></i></div>`).join('');
    const unused = (n, end) => n.ports.filter(p => !node.flows.some(f => f[end] === n.name + '.' + p.name));
    return `<section class="pair">
      ${portRail(left.ports, 'in', ids.get(left.name))}${nodeCard(left, ids.get(left.name), true)}
      <div class="bridge">${wires}<div class="unlinked">${portRail(unused(left, 'from'), 'out', ids.get(left.name))}${portRail(unused(right, 'to'), 'in', ids.get(right.name))}</div></div>
      ${nodeCard(right, ids.get(right.name), true)}${portRail(right.ports, 'out', ids.get(right.name))}
    </section>`;
  }

  function diagram(node, id, parent, interior, editingOverview = false) {
    const status = '<small class="status" role="status"></small>';
    if (!node) return `<article id="${id}"><nav><button class="mode" aria-pressed="false">编辑模式</button> <button data-first-node>添加第一个节点</button></nav><div class="workspace">${status}<div class="canvas" tabindex="-1"></div></div></article>`;
    const ids = new Map(node.children.map(c => [c.name, id + '-' + c.name]));
    const children = new Map(node.children.map(c => [c.name, c]));
    if (interior) {
      const tag = readOnly ? 'span' : 'button';
      function pins(side) {
        return node.ports.filter(p => p.direction === side).map(p =>
          `<${tag} class="boundary-pin ${side}" title="${escape([p.description, !readOnly && side === 'in' && '外部输入，可拖动连接；变量信息在来源节点编辑'].filter(Boolean).join('\n'))}" data-owner="${id}" data-side="${side}" data-socket="${escape(p.name)}">
            <i></i><strong>${escape(p.label ?? p.name)}</strong>
            ${side === 'in' ? '<small>' + escape(interior.get(p.name)?.join('、') ?? '模块输入') + '</small>' : ''}</${tag}>`).join('');
      }
      // Rank connected children by data flow. Give the first successor its
      // predecessor's lane and put parallel successors in the next free lane.
      const names = childNames(node);
      const parents = new Map(names.map(name => [name, new Set()]));
      for (const flow of node.flows) {
        const from = flow.from.split('.')[0], to = flow.to.split('.')[0];
        if (from !== to && parents.has(from) && parents.has(to)) parents.get(to).add(from);
      }
      const columns = new Map(), active = new Set();
      function column(name) {
        if (columns.has(name)) return columns.get(name);
        active.add(name);
        let col = 1;
        for (const parent of parents.get(name)) if (!active.has(parent)) col = Math.max(col, column(parent) + 1);
        active.delete(name);
        columns.set(name, col);
        return col;
      }
      names.forEach(column);
      const occupied = new Map(), rows = new Map();
      for (const name of [...names].sort((a,b) => columns.get(a) - columns.get(b))) {
        const col = columns.get(name);
        if (!occupied.has(col)) occupied.set(col, new Set());
        const lanes = [...parents.get(name)].filter(p => rows.has(p)).map(p => rows.get(p));
        let row = lanes.find(r => !occupied.get(col).has(r)) ?? lanes[0] ?? 1;
        while (occupied.get(col).has(row)) row++;
        occupied.get(col).add(row);
        rows.set(name, row);
      }
      const countColumns = Math.max(1, ...columns.values());
      const steps = names.map(name => {
        const child = children.get(name), childId = ids.get(name);
        const count = Math.max(...['in','out'].map(dir => child.ports.filter(p => p.direction === dir).length));
        return `<div class="step-frame" data-wire-node="${childId}" style="--pin-count:${count};grid-area:${rows.get(name)} / ${columns.get(name)}">${componentButton(child,childId)}${sockets(child, childId, node.flows)}</div>`;
      }).join('');
      const addOutput = readOnly ? '' : `<button type="button" class="output-slot" data-owner="${id}" data-side="out" data-output-slot title="将数据流拖到这里，添加模块输出">${node.ports.some(p => p.direction === 'out') ? '＋ 添加模块输出' : '模块输出'}</button>`;
      return `<article id="${id}" data-interior><nav><button data-exit>← 返回上层</button><${tag} data-inspect="${id}" title="${escape(node.note ?? '')}">${escape(node.label ?? node.name)}</${tag}>${node.branchEvent ? '<span class="branch-event">' + escape(node.branchEvent) + '</span>' : ''}${modeButton}</nav>
        ${status}<div class="canvas interior" data-container="${id}" tabindex="-1" style="--columns:${countColumns}"><section>${pins('in')}</section><div class="components">${steps}</div><section class="module-outputs" aria-label="模块输出">${pins('out')}${addOutput}</section></div></article>`;
    }
    const participants = new Set();
    function endpoint(ref) {
      const [owner] = ref.split('.');
      if (owner === 'self') return `<span title="${escape(ref)}">本节点</span>`;
      participants.add(owner);
      const child = children.get(owner);
      return framed(child, ids.get(owner), componentButton(child,ids.get(owner)));
    }
    const edges = node.flows.map((f, index) => `<div class="edge">
      ${endpoint(f.from)}<div class="parameter" title="${escape(f.variable.description ?? '')}" data-flow="${index}"><b>${escape(f.variable.label)}</b><i></i></div>${endpoint(f.to)}
    </div>`).join('');
    const feedback = node.flows.some(f => f.from.split('.')[0] === f.to.split('.')[0] && !f.from.startsWith('self.'));
    const graphOnly = !editingOverview && !feedback && edges && !node.ports.length && participants.size === children.size;
    const count = Math.max(1, ...['in','out'].map(dir => node.ports.filter(p => p.direction === dir).length));
    const pair = !editingOverview && connectedPair(node, ids, children);
    const sortList = pair || graphOnly ? `<div class="sort-list" aria-label="子节点顺序">${childNames(node).map(name =>
      framed(children.get(name), ids.get(name), `<button data-open="${ids.get(name)}">${escape(children.get(name).label ?? name)}</button>`)
    ).join('')}</div>` : '';
    const placed = !parent && node.position;
    const longest = Math.max(...[node, ...node.children].map(c => [...(c.label ?? c.name)].length));
    const cardWidth = Math.min(448, 280 + Math.min(4, node.children.length) * 16 + Math.max(0, longest - 10) * 6);
    const placement = placed ? `class="placed" style="--node-x:${Number(placed.x)}px;--node-y:${Number(placed.y)}px"` : '';
    const panel = `<article id="${id}" ${placement} ${parent ? 'hidden' : ''}>
      <nav>${parent ? '<button data-back="' + parent + '">← 返回上层</button>' : ''}${modeButton}</nav>
      <div class="workspace">${status}<div class="canvas" data-container="${id}" style="--card-width:${cardWidth}px" tabindex="-1">
      ${sortList ? '<div class="parent-ports" data-wire-node="' + id + '"><span class="parent-title" title="' + escape(node.note ?? '') + '">' + escape(node.label ?? node.name) + '</span>' + sockets(node, id) + '</div>' : ''}${sortList}
      ${pair || (graphOnly ? `<section class="board"><details open><summary title="${escape(node.note ?? '')}">${escape(node.label ?? node.name)}</summary>${edges}</details></section>` : `<div class="diagram" style="--ports:${count}">
        ${portRail(node.ports, 'in', id)}
        ${nodeCard(node, id)}${portRail(node.ports, 'out', id)}
      </div>`)}
      </div></div></article>`;
    return readOnly ? panel : panel + node.children.map(c => diagram(c, ids.get(c.name), id)).join('');
  }
  return diagram;
}

function graphLookup(getNodes) {
  function currentNode(id) {
    const [root, ...path] = id.slice(1).split('-');
    return path.reduce((parent, name) => parent.children.find(child => child.name === name), getNodes()[root]);
  }

  const parentId = id => id.includes('-') ? id.slice(0, id.lastIndexOf('-')) : '';
  function incoming(id) {
    const nodes = getNodes();
    const owner = parentId(id);
    const parent = owner && currentNode(owner);
    const siblings = parent ? parent.children : nodes;
    const flows = parent ? parent.flows : nodes.flatMap(n => n.canvasFlows ?? []);
    const sources = new Map();
    for (const flow of flows) {
      const [to, port] = flow.to.split('.');
      if (to !== currentNode(id).name) continue;
      const [from, output] = flow.from.split('.');
      const source = parent && from === 'self' ? parent : siblings.find(n => n.name === from);
      const label = source.ports.find(p => p.name === output)?.label ?? output;
      if (!sources.has(port)) sources.set(port, []);
      sources.get(port).push((source.label ?? source.name) + ' · ' + label);
    }
    return sources;
  }

  return {parentId,currentNode,incoming};
}

function installCanvasPan(main) {
  let panX = 0, panY = 0, panStart, panned = false;
  main.addEventListener('pointerdown', event => {
    panned = false;
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.target.closest(
      '.tools,button,summary,.box,.board,.sort-list,.parent-ports,[data-wire-node],[data-port],[data-flow]'
    )) return;
    panStart = { id: event.pointerId, x: event.clientX - panX, y: event.clientY - panY };
    event.target.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  main.addEventListener('pointermove', event => {
    if (panStart?.id !== event.pointerId) return;
    const x = event.clientX - panStart.x, y = event.clientY - panStart.y;
    if (!panned && Math.hypot(x - panX, y - panY) < 4) return;
    panned = true;
    panX = x;
    panY = y;
    main.classList.add('panning');
    main.style.setProperty('--pan-x', x + 'px');
    main.style.setProperty('--pan-y', y + 'px');
  });
  function endPan(event) {
    if (panStart?.id !== event.pointerId) return;
    panStart = undefined;
    main.classList.remove('panning');
    if (event.target.hasPointerCapture(event.pointerId)) event.target.releasePointerCapture(event.pointerId);
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) main.addEventListener(type, endPan);

  return {
    get x() { return panX; },
    get y() { return panY; },
    get moved() { return panned; },
    reset() {
      panX = panY = 0;
      main.style.removeProperty('--pan-x');
      main.style.removeProperty('--pan-y');
    }
  };
}

function navigationTarget(target) {
  const card = target.closest('[data-wire-node],.pair,.board');
  if (!card || target.closest('.inline-name')) return;
  const article = card.closest('article');
  return article.hasAttribute('data-interior') ? card.dataset.wireNode : article.id;
}

function canBrowseNode(node) {
  if (node.children.length) return true;
  const notice = document.getElementById('navigation-notice');
  notice.textContent = '当前节点没有子节点';
  notice.hidden = false;
  clearTimeout(canBrowseNode.timer);
  canBrowseNode.timer = setTimeout(() => { notice.hidden = true; }, 1800);
  return false;
}

function startReader(diagram, nodes, installCanvasFlows) {
  const main = document.querySelector('main');
  const {currentNode,parentId,incoming} = graphLookup(() => nodes);
  const pan = installCanvasPan(main);
  const update = installCanvasFlows(main, () => nodes, new Set(), () => {});
  let current;
  function open(id) {
    current = id;
    pan.reset();
    main.innerHTML = id ? diagram(currentNode(id),id,null,incoming(id)) :
      nodes.map((node,i) => diagram(node,'n'+i,null,null,true)).join('');
    update();
  }
  main.addEventListener('click', event => {
    if (event.target.closest('[data-exit]')) open(parentId(current));
    if (event.target.closest('.node>summary')) event.preventDefault();
  });
  main.addEventListener('dblclick', event => {
    const id = navigationTarget(event.target);
    if (!pan.moved && id && canBrowseNode(currentNode(id))) open(id);
  });
  main.addEventListener('keydown', event => {
    const id = navigationTarget(event.target);
    if (event.key === 'Enter' && id) {
      event.preventDefault();
      if (canBrowseNode(currentNode(id))) open(id);
    }
  });
  update();
}

function startViewer(createDiagramRenderer, childNames, installFileMenu, browserFiles, installFlowTools, installCanvasFlows, syncVariables, installModulePanel) {
  const diagram = createDiagramRenderer(childNames);
  const main = document.querySelector('main');
  const dialog = document.querySelector('dialog');
  const form = dialog.querySelector('form');
  const label = form.elements.namedItem('label');
  const source = document.getElementById('model').textContent;
  const editor = JSON.parse(document.getElementById('disk-editor')?.textContent ?? 'null');
  const saveButton = document.querySelector('[data-save]');
  const diskStatus = document.querySelector('#disk-status');
  let savedModel = source;
  let saving = false;
  const dirty = () => editor && JSON.stringify(nodes) !== savedModel;
  let nodes = JSON.parse(source);
  const {parentId,currentNode,incoming} = graphLookup(() => nodes);
  let editing = false;
  let selection;
  let selectedId;
  let selectedData;
  let draggedId;
  let draggingPalette = false;
  const ghost = document.querySelector('#node-ghost');
  const emptyDragImage = document.createElement('canvas');
  emptyDragImage.width = emptyDragImage.height = 1;
  function moveGhost(event) {
    ghost.hidden = false;
    const blank = main.contains(event.target) && dropTarget(event) === main;
    const x = Math.max(0, Math.min(blank ? event.clientX - ghost.offsetWidth / 2 : event.clientX + 12, innerWidth - ghost.offsetWidth));
    const y = Math.max(0, Math.min(blank ? event.clientY : event.clientY + 12, innerHeight - ghost.offsetHeight));
    ghost.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
  }
  function endPaletteDrag() {
    draggingPalette = false;
    ghost.hidden = true;
  }
  let clipboard;
  let pasteOwner;
  const undoStack = [];
  const redoStack = [];
  const edgeSelector = '[data-flow],[data-port]';
  let trail = [];
  const inherited = new Set();
  function selectedArticle() {
    const panels = [...main.querySelectorAll('article:not([hidden])')];
    return panels.find(p => selectedId === p.id || selectedId?.startsWith(p.id + '-')) ?? panels[0];
  }
  const inspector = installModulePanel({getNode: currentNode, article: selectedArticle,
    editing: () => editing, remember, refresh, bindName, bindText, fixedArm});
  const tools = document.querySelector('#tool-sidebar');
  tools.querySelector('button').onclick = e => {
    const closed = tools.classList.toggle('collapsed');
    e.currentTarget.setAttribute('aria-expanded', String(!closed));
    updateLinks();
  };

  function draw() {
    endPaletteDrag();
    inherited.clear();
    if (trail.length) {
      const id = trail.at(-1);
      const node = currentNode(id);
      const { groups } = variableNetwork(nodes);
      for (const port of node.ports.filter(p => p.direction === 'in')) {
        for (const item of groups.get(port) ?? [port]) inherited.add(item);
      }
      main.innerHTML = diagram(node, id, null, incoming(id));
      return;
    }
    main.innerHTML = nodes.map((node, i) => diagram(node, 'n' + i, null, null, editing)).join('');
    if (!nodes.length && (!editor || editor.file)) {
      main.innerHTML = diagram(null, 'n0', null);
    }
  }

  if (!nodes.length) draw();
  function fixedArm(id) {
    const parent = id && parentId(id);
    return !!(parent && currentNode(parent).branchEvent);
  }
  function bindText(input, read, write, optional = false) {
    let original = read(), recorded = false;
    function apply() {
      const value = input.value.trim();
      if (input.readOnly || (!optional && !value) || value === read()) return;
      if (!recorded) { remember(selectedArticle()); recorded = true; }
      write(value);
      updateSaveState();
    }
    input.onfocus = () => { original = read(); recorded = false; };
    input.oninput = event => { if (!event.isComposing) apply(); };
    input.oncompositionend = apply;
    input.onchange = apply;
    input.onblur = () => { apply(); input.value = read(); };
    return () => { input.value = original; apply(); };
  }
  function bindName(input, id) {
    const node = currentNode(id);
    input.readOnly = !editing || fixedArm(id);
    return bindText(input, () => node.label ?? node.name, value => {
      node.label = value;
      const selector = '[data-open="'+id+'"],[data-inspect="'+id+'"],.box[data-container="'+id+'"] > .node > summary';
      for (const el of main.querySelectorAll(selector)) {
        if (!el.contains(input) && !el.querySelector('button')) (el.querySelector('.node-caption') ?? el).textContent = value;
      }
      updateLinks();
    });
  }
  const selectedSelector = () => selectedId && selectedId.includes('-') ? '[data-open="' + selectedId + '"]' : '.canvas';
  function selectNode(id) {
    selectedData = undefined;
    markSelection();
    selectedId = id;
    for (const panel of main.querySelectorAll('.placed')) panel.classList.toggle('selected', editing && panel.id === id);
    for (const button of main.querySelectorAll('[data-open]')) {
      if (editing) button.setAttribute('aria-pressed', String(button.dataset.open === id));
      else button.removeAttribute('aria-pressed');
    }
  }
  function markSelection() {
    for (const el of main.querySelectorAll('.data-selected')) el.classList.remove('data-selected');
    if (selectedData) for (const el of main.querySelectorAll(selectedData.selector)) el.classList.add('data-selected');
  }
  function selectData(control) {
    if (!editing) return;
    clearTimeout(pendingInspector);
    const d = control.dataset, owner = d.owner ?? control.closest('article').id;
    const port = d.socket ?? d.port;
    selectNode(undefined);
    inspector.show(undefined);
    if (d.linkFrom) {
      selectedData = { from: d.linkFrom, to: d.linkTo, selector: '[data-link-from="'+d.linkFrom+'"][data-link-to="'+d.linkTo+'"]' };
    } else if (d.flow !== undefined) {
      selectedData = { owner, index: Number(d.flow), selector: '#'+owner+' [data-flow="'+d.flow+'"],[data-owner="'+owner+'"][data-flow="'+d.flow+'"]' };
    } else {
      selectedData = { owner, port, selector: '[data-owner="'+owner+'"]:is([data-socket="'+port+'"],.port[data-port="'+port+'"])' };
    }
    markSelection();
    control.focus({ preventScroll: true });
  }
  installFlowTools(main, { currentNode, parentId, nodePath, incoming, selectData, remember, refresh, inherited });
  const updateLinks = installCanvasFlows(main, () => nodes, inherited, markSelection);
  updateLinks();

  const pan = installCanvasPan(main);

  function setEditing(value) {
    const changed = value !== editing;
    editing = value;
    if (changed && !trail.length) draw();
    tools.hidden = !editing && !editor;
    for (const tool of tools.querySelectorAll('.palette-node')) tool.hidden = !editing || (editor && !editor.file);
    main.classList.toggle('editing', editing);
    updateLinks();
    for (const button of main.querySelectorAll('.mode')) {
      button.setAttribute('aria-pressed', String(editing));
    }
    selectNode(editing ? selectedId : undefined);
    if (inspector.id) inspector.show(selectedId);
    for (const button of main.querySelectorAll('[data-open]')) button.draggable = editing && !fixedArm(button.dataset.open);
    for (const edge of main.querySelectorAll(edgeSelector)) {
      if (editing) {
        edge.tabIndex = 0;
        edge.setAttribute('role', 'button');

      } else {
        edge.removeAttribute('tabindex');
        edge.removeAttribute('role');

      }
    }
  }

  function edit(control, insertion, rename = false) {
    if (!editing) return;
    const article = control.closest('article') ?? document.getElementById(control.dataset.owner);
    const node = insertion?.position ? undefined : currentNode(insertion?.owner ?? (rename ? selectedId : control.dataset.owner) ?? article.id);
    if (rename) {
      if (fixedArm(selectedId)) return;
      const card = control.closest('[data-wire-node]');
      const heading = control.closest('[data-open],summary') ?? card?.querySelector(':scope > [data-open],.node > summary,.parent-title')
        ?? article.querySelector('[data-open="' + selectedId + '"]') ?? article.querySelector('[data-inspect],.board summary,.node > summary');
      const title = heading?.querySelector('.node-caption') ?? heading;
      if (!title || main.querySelector('.inline-name')) return;
      const input = document.createElement('input');
      input.className = 'inline-name';
      input.setAttribute('aria-label', '节点名称');
      input.value = node.label ?? node.name;
      const previous = [...title.childNodes];
      title.replaceChildren(input);
      const revert = bindName(input, selectedId);
      let finished = false;
      function finish(commit) {
        if (finished) return;
        finished = true;
        if (!commit) revert();
        else input.onchange();
        title.replaceChildren(...previous);
        title.textContent = node.label ?? node.name;
      }
      input.onblur = () => finish(true);
      input.onkeydown = e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault(); e.stopPropagation(); finish(e.key === 'Enter');
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') finish(true);
      };
      for (const type of ['pointerdown','click','dblclick','dragstart']) input.addEventListener(type, e => e.stopPropagation());
      input.focus(); input.select();
      return;
    }
    const port = node?.ports.find(p => p.name === (control.dataset.port ?? control.dataset.socket));
    const variable = port ?? node?.flows[control.dataset.flow]?.variable;
    if (inherited.has(port ?? variable) || (!port && node?.flows[control.dataset.flow]?.from.startsWith('self.'))) return;
    selection = { article, node, port, variable, control, insertion };
    const branch = insertion?.tool === 'branch';
    form.elements.branchEvent.closest('label').hidden = !branch;
    form.elements.branchEvent.disabled = !branch;
    form.elements.branchEvent.value = '';
    dialog.querySelector('h2').textContent = variable ? '编辑变量' : branch ? '创建分支节点' : insertion?.position ? '创建节点' : node ? '添加子节点' : '添加第一个节点';
    dialog.querySelector('#field-name').textContent = variable ? '变量名称' : '节点名称';
    form.elements.description.value = variable?.description ?? '';
    label.value = variable?.label ?? port?.name ?? (branch ? '分支' : '');
    dialog.showModal();
    label.select();
  }

  let pendingInspector;
  function navigate(id) {
    clearTimeout(pendingInspector);
    if (id && !editing && !canBrowseNode(currentNode(id))) return;
    if (id) trail.push(id);
    else trail.pop();
    selectedId = pasteOwner = undefined;
    inspector.show(undefined);
    pan.reset();
    draw();
    setEditing(editing);
  }
  function hitNode(target) {
    if (target.closest('[data-port],[data-flow],[data-side],.inline-name')) return;
    const card = target.closest('[data-open],[data-wire-node],[data-inspect],.board>details>summary');
    if (card) return card.dataset.open ?? card.dataset.wireNode ?? card.dataset.inspect ?? card.closest('article').id;
  }
  main.addEventListener('click', event => {
    clearTimeout(pendingInspector);
    if (pan.moved && event.detail) return;
    const button = event.target.closest('button');
    if (button?.matches('.mode')) return setEditing(!editing);
    if (button?.hasAttribute('data-first-node')) return edit(button);
    if (button?.matches('[data-exit],[data-back]')) return navigate();
    const edge = event.target.closest(edgeSelector);
    if (editing && edge) return selectData(edge);
    const id = hitNode(event.target);
    if (id) {
      event.preventDefault();
      selectNode(id);
      // Leave the second click reachable if opening the sidebar would cover this node.
      if (!inspector.id && event.detail && event.clientX > innerWidth - Math.min(260, innerWidth * .45)) {
        pendingInspector = setTimeout(() => { if (selectedId === id) inspector.show(id); }, 500);
      } else inspector.show(id);
      return;
    }
    if (!button && !event.target.closest(edgeSelector)) {
      pasteOwner = event.target.closest('[data-container]')?.dataset.container;
      selectNode(undefined);
      inspector.show(undefined);
    }
  });

  main.addEventListener('dblclick', event => {
    if (pan.moved) return;
    const id = navigationTarget(event.target);
    if (id && id !== trail.at(-1)) return navigate(id);
    const edge = event.target.closest(edgeSelector + ',[data-socket]');
    if (edge) return edit(edge);
  });
  main.addEventListener('keydown', event => {
    if (editing && event.target.matches(edgeSelector) && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      edit(event.target);
    }
  });
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();

  function snapshot(article) {
    return { nodes: structuredClone(nodes), selectedId, selectedData, trail: [...trail], articleId: article.id,
      visible: [...main.querySelectorAll('article:not([hidden])')].map(panel => panel.id) };
  }

  function remember(article) {
    undoStack.push(snapshot(article));
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  }

  function restore(from, to, article) {
    if (!from.length) return;
    const entry = from.pop();
    to.push(snapshot(article));
    nodes = entry.nodes; trail = entry.trail;
    selectedId = entry.selectedId;
    pasteOwner = undefined;
    refresh(entry.articleId, selectedSelector(), entry.visible);
    selectedData = entry.selectedData;
    markSelection();
  }

  function removeSelected() {
    const parent = currentNode(parentId(selectedId));
    const name = currentNode(selectedId).name;
    parent.children = parent.children.filter(child => child.name !== name);
    parent.orders = parent.orders.map(seq => seq.filter(step => step !== name)).filter(seq => seq.length);
    removeLocalFlows(parentId(selectedId), flow =>
      flow.from.startsWith(name + '.') || flow.to.startsWith(name + '.'));
    if (parent.displayOrder) parent.displayOrder = parent.displayOrder.filter(step => step !== name);
    selectedId = undefined;
  }

  // Only prune destinations touched by this edit. Unconnected inputs elsewhere
  // may be deliberate public ports.
  function pruneInput(owner, port) {
    const node = currentNode(owner);
    node.ports = node.ports.filter(p => p.direction !== 'in' || p.name !== port);
    removeLocalFlows(owner, f => f.from === 'self.' + port);
  }
  function cleanGeneratedInputs() {
    let count = 0;
    function visit(children, incoming, parentId) {
      const targets = new Set(incoming.map(f => f.to));
      children.forEach((node, index) => {
        const id = parentId ? parentId + '-' + node.name : 'n' + index;
        for (const p of node.ports) {
          // Legacy editor-created child cards used NodeN / inputN for sockets.
          // Explicit interface ports and standalone top-level inputs are valid.
          if (p.direction === 'in' && ((parentId && /^Node\d+(?:_\d+)*$/.test(node.name) && /^input\d+$/.test(p.name)) ||
            /^linkedInput\d+$/.test(p.name)) && !targets.has(node.name + '.' + p.name)) {
            pruneInput(id,p.name);
            count++;
          }
        }
        visit(node.children,node.flows,id);
      });
    }
    visit(nodes,nodes.flatMap(n => n.canvasFlows ?? []),'');
    return count;
  }
  function removeCanvasFlows(matches) {
    const affected = new Set();
    for (const root of nodes) if (root.canvasFlows) {
      root.canvasFlows = root.canvasFlows.filter(flow => {
        if (!matches(flow)) return true;
        affected.add(flow.to);
        return false;
      });
      if (!root.canvasFlows.length) delete root.canvasFlows;
    }
    for (const ref of affected) {
      if (nodes.some(n => n.canvasFlows?.some(f => f.to === ref))) continue;
      const [name, port] = ref.split('.');
      const index = nodes.findIndex(n => n.name === name);
      if (index >= 0) pruneInput('n' + index, port);
    }
  }
  function removeLocalFlows(owner, matches) {
    const node = currentNode(owner);
    const affected = new Set();
    node.flows = node.flows.filter(flow => {
      if (!matches(flow)) return true;
      affected.add(flow.to);
      return false;
    });
    for (const ref of affected) {
      if (node.flows.some(flow => flow.to === ref)) continue;
      const [name, port] = ref.split('.');
      if (name === 'self') {
        if (!hasConsumer(owner, port)) node.ports = node.ports.filter(p => p.name !== port);
      } else if (node.children.some(child => child.name === name)) {
        pruneInput(owner + '-' + name, port);
      }
    }
  }
  function hasConsumer(owner, port) {
    const parent = parentId(owner);
    const flows = parent ? currentNode(parent).flows : nodes.flatMap(n => n.canvasFlows ?? []);
    const ref = currentNode(owner).name + '.' + port;
    return flows.some(flow => flow.from === ref);
  }

  function nodePath(id) {
    const [root, ...names] = id.slice(1).split('-');
    return '/' + [nodes[root].name, ...names].join('/');
  }

  function rebaseVariables(node, oldPath, newPath) {
    const rebase = id => id.startsWith(oldPath + '/') ? newPath + id.slice(oldPath.length) : id;
    for (const port of node.ports) if (port.variable) port.variable = rebase(port.variable);
    for (const flow of node.flows) flow.variable.id = rebase(flow.variable.id);
    for (const child of node.children) rebaseVariables(child, oldPath, newPath);
  }

  function insertNode(owner, child, anchor, after, oldPath) {
    const parent = currentNode(owner);
    const names = childNames(parent);
    const base = child.name;
    let suffix = 2;
    while (names.includes(child.name)) child.name = base + '_' + suffix++;
    if (oldPath) rebaseVariables(child, oldPath, nodePath(owner) + '/' + child.name);
    delete child.position;
    delete child.canvasFlows;
    parent.children.push(child);
    names.splice(anchor ? names.indexOf(anchor) + Number(after) : names.length, 0, child.name);
    parent.displayOrder = names;
    if (anchor) {
      for (const seq of parent.orders) {
        const at = seq.indexOf(anchor);
        if (at >= 0) seq.splice(at + Number(after), 0, child.name);
      }
    } else if (parent.orders.length === 1) parent.orders[0].push(child.name);
    selectedId = owner + '-' + child.name;
  }

  function placeRoot(position, item) {
    let index = nodes.length + 1;
    while (nodes.some(n => n.name === 'Node' + index)) index++;
    const child = structuredClone(item.node);
    child.name = 'Node' + index;
    child.position = position;
    delete child.canvasFlows;
    if (item.path) rebaseVariables(child, item.path, '/' + child.name);
    const visible = [...main.querySelectorAll('article:not([hidden])')].map(el => el.id);
    selectedId = 'n' + nodes.length;
    nodes.push(child);
    pasteOwner = undefined;
    refresh(selectedId, '.canvas', [...visible, selectedId]);
  }

  function runCommand(command, article) {
    if (!editing || dialog.open || !article) return;
    if (command === 'undo') return restore(undoStack, redoStack, article);
    if (command === 'redo') return restore(redoStack, undoStack, article);
    if (selectedData && command === 'delete') {
      const { owner, index, port, from, to } = selectedData;
      const boundaryOutput = port && owner === trail.at(-1) &&
        currentNode(owner).ports.some(p => p.name === port && p.direction === 'out');
      if (boundaryOutput && hasConsumer(owner, port)) {
        if (currentNode(owner).flows.some(f => f.to === 'self.' + port)) {
          remember(article);
          removeLocalFlows(owner, f => f.to === 'self.' + port);
          refresh(article, '.canvas');
        }
        document.getElementById(article.id).querySelector('.status').textContent = '此输出仍连接上层模块，已保留输出端口。';
        return;
      }
      remember(article);
      if (from) {
        removeCanvasFlows(f => f.from === from && f.to === to);
      } else {
        const node = currentNode(owner);
        if (index !== undefined) {
          const selectedFlow = node.flows[index];
          removeLocalFlows(owner, flow => flow === selectedFlow);
        }
        else {
          node.ports = node.ports.filter(p => p.name !== port);
          removeLocalFlows(owner, f => f.from === 'self.' + port || f.to === 'self.' + port);
          const ref = node.name + '.' + port;
          if (parentId(owner)) {
            removeLocalFlows(parentId(owner), f => f.from === ref || f.to === ref);
          } else removeCanvasFlows(f => f.from === ref || f.to === ref);
        }
      }
      selectedData = undefined;
      return refresh(article, '.canvas');
    }
    const rootSelected = !trail.length && selectedId === article.id && !!currentNode(article.id)?.position;
    const local = rootSelected || (selectedId && selectedId.startsWith(article.id + '-'));
    if (command === 'rename' && selectedId) return edit(article, null, true);
    if (command === 'paste' ? !clipboard : !local) return;

    const inCanvas = pasteOwner && article.querySelector('[data-container="' + pasteOwner + '"]');
    const arm = fixedArm(selectedId);
    if (arm && ['delete','cut','duplicate'].includes(command)) return;
    const intoArm = arm && command === 'paste';
    const owner = intoArm ? selectedId : local && !rootSelected ? parentId(selectedId) : inCanvas ? pasteOwner : article.id;
    if (command === 'paste' && !rootSelected && currentNode(owner)?.branchEvent) return;
    const anchor = local && !intoArm ? currentNode(selectedId).name : null;
    const copy = () => ({ node: structuredClone(currentNode(selectedId)), path: nodePath(selectedId) });
    if (command === 'cut' || command === 'copy') clipboard = copy();
    if (command === 'copy') return;
    remember(article);
    if (rootSelected) {
      if (command === 'cut' || command === 'delete') {
        const index = Number(selectedId.slice(1));
        const visible = [...main.querySelectorAll('article:not([hidden])')].flatMap(panel => {
          const [, root, path] = /^n(\d+)(.*)$/.exec(panel.id);
          return +root === index ? [] : ['n' + (+root > index ? +root - 1 : root) + path];
        });
        const prefix = nodes[index].name + '.';
        removeCanvasFlows(f => f.from.startsWith(prefix) || f.to.startsWith(prefix));
        nodes.splice(index, 1);
        selectedId = pasteOwner = undefined;
        return refresh(visible[0] ?? 'n0', '.canvas', visible.length ? visible : ['n0']);
      }
      const {x, y} = currentNode(selectedId).position;
      return placeRoot({ x: x + 32, y: y + 32 }, command === 'duplicate' ? copy() : clipboard);
    }
    if (command === 'paste' && !trail.length && (!nodes.length || (!local && !inCanvas && clipboard.node.position))) {
      const {x, y} = clipboard.node.position ?? { x: 180, y: 100 };
      return placeRoot({ x: x + 32, y: y + 32 }, clipboard);
    }
    if (command === 'cut' || command === 'delete') {
      pasteOwner = owner;
      removeSelected();
    } else {
      const item = command === 'duplicate' ? copy() : clipboard;
      insertNode(owner, structuredClone(item.node), anchor, true, item.path);
    }
    refresh(article, selectedSelector());
  }

  document.addEventListener('keydown', event => {
    if (!editing || document.querySelector('dialog[open], #file-menu:not([hidden])') || event.defaultPrevented || event.isComposing || event.altKey ||
      event.target.closest('input,textarea,select,[contenteditable=true]')) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') return selectNode(undefined);
    const shortcut = event.ctrlKey || event.metaKey;
    const command = shortcut
      ? ({ c:'copy', x:'cut', v:'paste', d:'duplicate', z:event.shiftKey ? 'redo' : 'undo', y:'redo' })[key]
      : ({ delete:'delete', f2:'rename' })[key];
    if (!command) return;
    const article = event.target.closest('article') ?? selectedArticle();
    event.preventDefault();
    if (!event.repeat) runCommand(command, article);
  });

  document.addEventListener('dragstart', event => {
    const tool = event.target.closest('.palette-node');
    if (editing && tool) {
      draggingPalette = tool.dataset.tool;
      ghost.querySelector('strong').textContent = tool.textContent;
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData('text/plain', tool.textContent);
      event.dataTransfer.setDragImage(emptyDragImage, 0, 0);
      moveGhost(event);
      return;
    }
    const button = event.target.closest('[data-open]');
    if (!editing || !button || fixedArm(button.dataset.open)) return;
    draggedId = button.dataset.open;
    selectNode(draggedId);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', draggedId);
  });

  function dropTarget(event) {
    if (editing && draggingPalette) {
      const target = event.target.closest('.step,.sort-list [data-open],.box[data-container]');
      if (target) {
        if (target.dataset.container && currentNode(target.dataset.container).branchEvent) return;
        return target;
      }
      if (event.target.closest('.board,.pair,.parent-ports,.sort-list,.port,.tools,nav,button')) return;
      if (trail.length && currentNode(trail.at(-1)).branchEvent) return;
      return trail.length ? main.querySelector('.interior') : main;
    }
    const button = event.target.closest('[data-open]');
    const id = button?.dataset.open;
    if (editing && draggedId && id && id !== draggedId && parentId(id) === parentId(draggedId)) return button;
  }

  function insertAfter(event, button) {
    const rect = button.getBoundingClientRect();
    return button.closest('.sort-list')
      ? event.clientX >= rect.left + rect.width / 2
      : event.clientY >= rect.top + rect.height / 2;
  }

  function clearDropMark() {
    main.querySelector('[data-drop]')?.removeAttribute('data-drop');
  }
  document.addEventListener('dragover', event => {
    if (draggingPalette) moveGhost(event);
  });
  document.addEventListener('dragleave', event => {
    if (draggingPalette && !event.relatedTarget) ghost.hidden = true;
  });
  function allowDrop(event) {
    clearDropMark();
    const target = dropTarget(event);
    if (!target) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = draggingPalette ? 'copy' : 'move';
    if (target !== main) target.dataset.drop = target.dataset.container || fixedArm(target.dataset.open) ? 'inside' : insertAfter(event, target) ? 'after' : 'before';
  }
  main.addEventListener('dragenter', allowDrop);
  main.addEventListener('dragover', allowDrop);
  document.addEventListener('dragend', () => {
    draggedId = undefined;
    endPaletteDrag();
    clearDropMark();
  });
  main.addEventListener('drop', event => {
    const target = dropTarget(event);
    if (!target) return;
    event.preventDefault();
    if (draggingPalette) {
      const tool = draggingPalette;
      endPaletteDrag();
      clearDropMark();
      if (target === main) {
        const rect = main.getBoundingClientRect();
        const article = main.querySelector('article:not([hidden])');
        if (!article) return;
        return edit(article, { tool, position: { x: Math.round(event.clientX - rect.left - pan.x),
          y: Math.round(event.clientY - rect.top - pan.y) } });
      }
      const sibling = target.dataset.open;
      if (fixedArm(sibling)) return edit(target, { tool, owner:sibling });
      return edit(target, { tool, owner: target.dataset.container ?? parentId(sibling),
        anchor: sibling && currentNode(sibling).name, after: sibling && insertAfter(event, target) });
    }
    remember(target.closest('article'));
    const parent = currentNode(parentId(draggedId));
    const moved = currentNode(draggedId).name;
    const anchor = currentNode(target.dataset.open).name;
    const after = insertAfter(event, target);
    const names = childNames(parent).filter(name => name !== moved);
    names.splice(names.indexOf(anchor) + Number(after), 0, moved);
    parent.displayOrder = names;
    if (parent.orders.length <= 1) {
      parent.orders = [names.slice()];
    } else {
      // Move the step next to the drop target while retaining the other execution paths.
      parent.orders = parent.orders.map(seq => {
        const remaining = seq.filter(name => name !== moved);
        const index = remaining.indexOf(anchor);
        if (index >= 0) remaining.splice(index + Number(after), 0, moved);
        return remaining;
      }).filter(seq => seq.length);
      if (!parent.orders.some(seq => seq.includes(anchor))) {
        parent.orders.push(after ? [anchor, moved] : [moved, anchor]);
      }
    }
    draggedId = undefined;
    refresh(target.closest('article'), '[data-open="' + selectedId + '"]');
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    for (const input of [label, form.elements.branchEvent]) {
      if (!input.disabled && !input.value.trim()) {
        input.setCustomValidity('请输入有效内容');
        input.reportValidity();
        input.setCustomValidity('');
        return;
      }
    }
    const { node, article, port, variable, control, insertion } = selection;
    remember(article);
    let focus;
    if (variable) {
      const info = { label: label.value.trim(), description: form.elements.description.value.trim() };
      syncVariables(nodes, port ?? variable, info);
      focus = port ? '[data-owner="' + control.dataset.owner + '"]:is([data-port="' + port.name + '"],[data-socket="' + port.name + '"])' : '[data-flow="' + control.dataset.flow + '"]';
    } else {
      const child = { name: 'Node' + ((node?.children.length ?? 0) + 1), label: label.value.trim(),
        ports: [], children: [], orders: [], flows: [] };
      if (form.elements.description.value.trim()) child.note = form.elements.description.value.trim();
      if (insertion?.tool === 'branch') {
        child.branchEvent = form.elements.branchEvent.value.trim();
        child.children = ['true','false'].map(name => ({ name, ports:[], children:[], orders:[], flows:[] }));
      }
      if (insertion?.position) {
        dialog.close();
        return placeRoot(insertion.position, { node: child });
      }
      if (insertion) insertNode(insertion.owner, child, insertion.anchor, insertion.after);
      else nodes.push(child);
      focus = selectedSelector();
    }
    dialog.close();
    refresh(article, focus);
  });

  function refresh(article, focus, visibleIds) {
    cleanGeneratedInputs();
    syncVariables(nodes);
    const id = typeof article === 'string' ? article : article.id;
    const visible = new Set(visibleIds ?? [...main.querySelectorAll('article:not([hidden])')].map(el => el.id));
    draw();
    for (const panel of main.querySelectorAll('article')) panel.hidden = !visible.has(panel.id);
    setEditing(true);
    const panel = document.getElementById(id);
    const candidates = [...panel.querySelectorAll(focus)];
    candidates.find(el => el.checkVisibility())?.focus();
    updateSaveState();
  }

  function updateSaveState() {
    const changed = dirty();
    saveButton.disabled = saving || !changed;
    diskStatus.textContent = !editor.file ? '' : saving ? '正在保存…' : changed ? '有未保存的修改' : '已与磁盘同步';
  }

  if (editor) {
    savedModel = JSON.stringify(nodes);
    if (cleanGeneratedInputs()) draw();
    async function save() {
      if (saving || !dirty() || dialog.open) return;
      const submitted = JSON.stringify(nodes);
      saving = true;
      updateSaveState();
      try {
        if (editor.picked) {
          diskStatus.textContent = '正在保存到 Arctave 源文件…';
          editor.revision = await browserFiles.savePicked(editor, JSON.parse(submitted));
        } else {
          const response = await fetch('/save?file=' + encodeURIComponent(editor.file), {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nodes: JSON.parse(submitted), revision: editor.revision, source: editor.source })
          });
          if (!response.ok) throw Error(await response.text());
          editor.revision = (await response.json()).revision;
        }
        savedModel = submitted;
      } catch (error) {
        saving = false;
        updateSaveState();
        if (error.name !== 'AbortError') diskStatus.textContent = '保存失败：' + error.message;
        return;
      }
      saving = false;
      updateSaveState();
    }
    let leaving = false;
    window.addEventListener('pageshow', () => { leaving = false; });
    installFileMenu(editor, {
      save, dirty, browserFiles, busy: () => saving,
      payload: () => ({ nodes, source: editor.source }),
      leave(url) { leaving = true; location.assign(url); }
    });
    window.addEventListener('beforeunload', event => {
      if (!leaving && (dirty() || saving)) { event.preventDefault(); event.returnValue = ''; }
    });
    setEditing(true);
    updateSaveState();
  }
}

export function render(nodes, editor = null) {
  const diagram = createDiagramRenderer(childNames, !editor);
  const data = JSON.stringify(nodes).replaceAll('<', '\\u003c');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>架构节点</title>
<style>
${editor ? '@font-face{font-family:Greytower;src:url("/assets/greytower.woff2") format("woff2");font-display:swap}' : ''}
main:not(.editing) [data-first-node]{display:none}
*{box-sizing:border-box}body{margin:0;background:#faf8f3;color:#322e28;font-family:Greytower,Georgia,"Times New Roman","Songti SC",SimSun,serif}
article{container-type:inline-size;padding:0 0 1rem}button,summary{font:inherit;color:inherit;cursor:pointer}button{background:none}summary:focus-visible,button:focus-visible{outline:3px solid #457dbc;outline-offset:3px}
.diagram{display:grid;grid-template-columns:31% 40% 29%;width:88%;margin:2.3cqw auto 0;align-items:stretch}
.box{border:.26cqw solid #586d88;border-radius:1.7cqw;background:#efeeeb;overflow:hidden;display:grid}
.node{display:flex;flex-direction:column;min-height:max(16cqw,calc(var(--ports)*8.8cqw + 12cqw))}
.node>summary{text-align:center;list-style:none;background:#dcddde;border-radius:1.4cqw;padding:1.5cqw .8cqw;font-size:3.25cqw;line-height:1.22;overflow-wrap:anywhere}
.steps{padding:4.5cqw 2.9cqw 0;display:grid;gap:3.9cqw}.steps:empty{padding:0}.step{position:relative;min-height:8.1cqw;border:.24cqw solid #ceccc8;border-radius:.9cqw;background:transparent;font-size:2.6cqw;overflow-wrap:anywhere;padding:.7cqw}.step:hover{background:#e4e5e2;border-color:#97a3ab}.connected:before{content:'';position:absolute;height:4.1cqw;width:.22cqw;background:#a6a39c;left:50%;bottom:calc(100% + .18cqw)}
.steps:last-child{padding-bottom:3cqw}
.rail{display:flex;flex-direction:column;justify-content:space-evenly;padding:8cqw 0 5cqw;min-width:0}.in{--color:#3585ff;text-align:right}.out{--color:#11a246}
.port{position:relative;display:flex;flex-direction:column;gap:.7cqw;overflow-wrap:anywhere}.port span,.port small{padding:0 2.2cqw;font-size:2.8cqw;line-height:1.1}.port small{color:var(--color);font-size:2.35cqw}.port i{position:relative;height:.32cqw;background:var(--color)}.port i:before{content:'';position:absolute;right:0;top:50%;transform:translateY(-50%);border-left:1.5cqw solid var(--color);border-block:.78cqw solid transparent}.port i:after{content:'';position:absolute;top:50%;width:1.75cqw;height:1.75cqw;border-radius:50%;background:var(--color);transform:translate(-50%,-50%)}.in i:after{left:100%}.out i:after{left:0}
nav{margin:1rem 6%;font:14px/1.6 Greytower,system-ui;color:#59636c}nav:empty{display:none}nav button{border:0;padding:5px}
@media(max-width:650px){article{min-width:620px}body{overflow-x:auto}}
.board{margin:4cqw auto;width:90%;padding:2.5cqw 3cqw;border:2px solid #596e85;border-radius:15px;background:#efeeeb}.board summary{font-size:clamp(18px,3cqw,36px)}
.edge{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr) minmax(0,1fr);align-items:center;margin:2em 0;overflow-wrap:anywhere}
.edge .step-frame>[data-open],.edge>button,.edge>span{padding:1.1em .4em;border:2px solid #76889a;border-radius:9px;background:#faf9f5;text-align:center;font-size:clamp(16px,2.7cqw,30px)}.edge .step-frame>[data-open]:hover{background:#dfe5e9}
.parameter{display:grid;gap:7px;text-align:center;color:#277052}.parameter b,.parameter small{padding:0 .7em}.parameter b{color:#32322d;font-weight:500;font-size:clamp(16px,2.6cqw,29px)}.parameter small{font-size:clamp(13px,2cqw,23px)}.parameter i{height:3px;position:relative;background:currentColor}.parameter i:after{content:'';position:absolute;right:0;top:50%;transform:translateY(-50%);border-left:10px solid;border-block:5px solid transparent}

.open-node{border:0;padding:0}.open-node:hover{text-decoration:underline}.pair{display:grid;grid-template-columns:15fr 25fr 20fr 25fr 15fr;align-items:stretch;margin:4cqw 1.5cqw;--ports:2}
.pair .box{border-width:2px;border-radius:1.3cqw;min-width:0}.pair .node>summary{font-size:2.75cqw;padding:1.4cqw 0}.pair .steps{padding:3cqw 1.5cqw 0;gap:2.7cqw}.pair .step{min-height:5.5cqw;font-size:2.2cqw;border-width:2px}.pair .connected:before{height:2.9cqw}.pair .rail{padding:3cqw 0 1cqw}.pair .port span,.pair .port small{font-size:1.8cqw;padding:0 .9cqw}.pair .port small{font-size:1.55cqw}.pair .port i:after{width:1cqw;height:1cqw}
.bridge{display:flex;flex-direction:column;justify-content:center;position:relative;gap:1em}.wire b{font-size:2.15cqw}.wire small{font-size:1.8cqw}.wire i:before{content:'';position:absolute;left:0;top:50%;width:1.2cqw;height:1.2cqw;border-radius:50%;background:currentColor;transform:translate(-50%,-50%)}.unlinked{display:flex;justify-content:space-between}.unlinked .rail{width:70%;padding:0}.unlinked .rail:empty,.unlinked:not(:has(.port)){display:none}.unlinked .in{margin-left:auto}.unlinked .port span,.unlinked .port small{font-size:1.5cqw}
article:has(.canvas>.board){min-width:0}
nav{display:flex;gap:.7rem;align-items:center;flex-wrap:wrap}nav .mode{margin-left:auto}nav .mode,.tools button,dialog button{border:1px solid #98a39f;border-radius:6px;padding:.4rem .8rem;background:#faf9f5}
.editing .mode,dialog button[type=submit]{background:#33644e;color:white;border-color:#33644e}.tools{display:none}.editing [data-flow]{cursor:pointer;border-radius:5px}.editing .parameter[data-flow]:is(:hover,:focus-visible){background:#dce9dd;outline:2px solid #638b75}
dialog{width:min(24rem,90vw);color:inherit;background:#faf8f3;border:1px solid #919b96;border-radius:12px;padding:1.5rem;font:15px/1.5 Greytower,system-ui}dialog::backdrop{background:#202c2759}dialog h2{font-size:1.2rem;margin:0 0 1rem}dialog label{display:grid;gap:.3rem;margin:.8rem 0}dialog input{font:inherit;border:1px solid #98a39f;border-radius:5px;padding:.45rem}dialog footer{display:flex;justify-content:flex-end;gap:.5rem;margin-top:1rem}
dialog [hidden]{display:none}
.sort-list{display:none}.editing .sort-list{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center;margin:1rem 6%;font:14px Greytower,system-ui}.sort-list::before{content:'执行顺序'}.sort-list button{border:1px solid #98a39f;border-radius:6px;padding:.4rem .8rem}
.editing [data-open]{cursor:grab}.editing [data-open][aria-pressed=true]{outline:3px solid #33644e;outline-offset:-3px;background:#dce9dd}.editing [data-drop=before]{box-shadow:0 -4px #33644e}.editing [data-drop=after]{box-shadow:0 4px #33644e}.sort-list [data-drop=before]{box-shadow:-4px 0 #33644e}.sort-list [data-drop=after]{box-shadow:4px 0 #33644e}
.editing [data-port]{cursor:pointer;border-radius:5px}.editing [data-port]:is(:hover,:focus-visible){background:#e6ecf2;outline:2px solid var(--color)}
.canvas{min-width:0;container-type:inline-size}.canvas:focus{outline:none}.editing .workspace{display:grid;grid-template-columns:clamp(115px,13vw,172px) minmax(0,1fr);gap:12px;align-items:start;padding:0 12px}
.editing .tools{display:grid;position:sticky;top:12px;gap:.6rem;padding:14px 10px;border:1px solid #c7cec8;border-radius:10px;background:#f3f3ee;color:#334139;font:14px/1.5 Greytower,system-ui}.tools h2{margin:0;font-size:15px}.tools small{color:#57665c}.status:empty{display:none}
.palette-node{cursor:grab;user-select:none;border:1px solid #718678;border-radius:6px;padding:.6rem;text-align:center;background:#fff}.palette-node:active{cursor:grabbing}
.editing [data-drop=inside]{outline:3px dashed #33644e;outline-offset:-3px}
#node-ghost{position:fixed;top:0;left:0;z-index:100;pointer-events:none;user-select:none;display:flex;align-items:center;opacity:.8;font:14px/1.3 Greytower,system-ui}
#node-ghost[hidden]{display:none}#node-ghost strong{display:grid;place-items:center;width:82px;height:50px;border:2px solid #586d88;border-radius:9px;background:#efeeeb;color:#322e28}
#node-ghost span{position:relative;width:48px;padding-bottom:3px;border-bottom:3px solid currentColor;text-align:center;color:#2474ed;background:#faf8f3d9}
#node-ghost span:last-child{color:#118442}#node-ghost span::after{content:'';position:absolute;right:-1px;bottom:-6px;border-left:8px solid;border-block:5px solid transparent}
#node-ghost span:last-child::before{content:'';position:absolute;left:-3px;bottom:-5px;width:7px;height:7px;border-radius:50%;background:currentColor}
.file-bar{display:flex;align-items:center;flex-wrap:wrap;gap:.8rem;padding:.75rem 3%;border-bottom:1px solid #c7cec8;background:#f3f3ee;font:14px/1.5 Greytower,system-ui}.menu-anchor{position:relative}.file-bar button{font:inherit;border:0;padding:.45rem .75rem;text-align:left;border-radius:5px}.file-bar button:hover:enabled{background:#e0e8e1}#file-toggle{background:#e4e9e1}#file-menu{position:absolute;z-index:5;top:calc(100% + 5px);left:0;width:12rem;padding:5px;background:#faf8f3;border:1px solid #b6c0b8;border-radius:8px;box-shadow:0 5px 16px #26362a26}#file-menu button{display:block;width:100%}#file-menu button:disabled{opacity:.45}#name-dialog [role=alert]{color:#9c332c}#name-dialog [role=alert]:empty{display:none}
.step-frame{display:contents}.wire-handle,.socket-list,.parent-ports{display:none}
.editing [data-wire-node]{position:relative}.editing .step-frame{display:grid;min-width:0}.editing .step-frame>[data-open]{width:100%;padding-inline:22px}
.editing .parent-ports{display:block;margin:1rem 6%;width:fit-content;max-width:88%;padding:.4rem 26px;border:1px solid #87958b;border-radius:8px}
.editing .wire-handle{position:absolute;z-index:1;inset-block:0;width:19px;display:grid;align-items:center;padding:0;border:0;background:transparent;color:var(--color);cursor:crosshair;touch-action:none;user-select:none}
.editing .wire-handle.in{left:0}.editing .wire-handle.out{right:0}.wire-handle span{display:grid;place-items:center;width:17px;height:17px;font:bold 16px/1 Greytower,system-ui;border-radius:50%;background:#fff;opacity:.64}
.editing .wire-handle:is(:hover,:focus-visible){background:color-mix(in srgb,var(--color) 14%,transparent)}.wire-handle:is(:hover,:focus-visible) span{opacity:1}
.editing .socket-list{display:flex;align-items:center;justify-content:center;align-self:end;flex-wrap:wrap;gap:3px;padding:3px 21px}.editing .socket{font:12px/1.3 Greytower,system-ui;color:var(--color);background:#faf9f5;border:1px solid currentColor;border-radius:5px;padding:2px 5px;cursor:crosshair;touch-action:none;overflow-wrap:anywhere;max-width:100%}
.editing .wire-target{outline:3px solid #16834e;outline-offset:-3px;background:#e0eee5}
#flow-preview{position:fixed;inset:0;pointer-events:none;z-index:101;color:#698097}#flow-preview.ready{color:#16834e}#flow-preview svg{width:100%;height:100%}
#canvas-flows{position:absolute;inset:0;z-index:1;width:100%;height:100%;overflow:visible;pointer-events:none}
#canvas-flows path{fill:none;stroke:#39865c;stroke-width:2.5px}
#canvas-flows .wire-hit path{stroke-width:14px;opacity:0;pointer-events:none}
.editing #canvas-flows .wire-hit path{pointer-events:stroke;cursor:crosshair}
.editing #canvas-flows [data-wire-source]{cursor:crosshair}
.editing #canvas-flows path{pointer-events:stroke;cursor:pointer}
body{display:flex;flex-direction:column;min-height:100vh}
main{position:relative;flex:1;width:100%;max-width:none;display:flow-root;overflow:clip}
main>article:not(.placed){max-width:1440px;margin-inline:auto}
main>article:not([data-interior]){pointer-events:none}
main>article:not([data-interior]) :is(.box,.port,.board,.pair,.sort-list,.parent-ports,nav button){pointer-events:auto}
.placed:not([hidden]),.editing .placed .workspace,.placed .workspace{display:contents}
.canvas{translate:calc(var(--pan-x,0px) + var(--align-x,0px)) calc(var(--pan-y,0px) + var(--align-y,0px))}
#canvas-flows{translate:var(--pan-x,0px) var(--pan-y,0px)}
main.panning,main.panning *{cursor:grabbing!important;user-select:none}
.file-bar,article nav{position:relative;z-index:3}.tools{z-index:3}
article nav{pointer-events:none}article nav button{pointer-events:auto}
.placed>.workspace>.canvas{position:absolute;width:min(320px,94vw);left:var(--node-x);top:var(--node-y);transform:translateX(-50%);pointer-events:none}
.placed .canvas :is(.box,.port,.board,.pair,.sort-list,.parent-ports){pointer-events:auto}
.placed .diagram{margin:0;width:100%;grid-template-columns:minmax(0,1fr) 56% minmax(0,1fr)}
.placed .diagram .box{border-width:2px;border-radius:10px}.placed .diagram .node{min-height:76px}
.placed .diagram summary{font-size:18px;padding:8px 20px}.placed .diagram .step{font-size:14px}
.placed .diagram .rail{padding:8px 0}.placed .diagram .port span,.placed .diagram .port small{font-size:12px}
.editing .placed.selected .diagram>.box{outline:2px solid #33644e;outline-offset:2px}
.placed>nav,.editing .placed .tools{display:none}
main:not(:has(article:not(.placed,[hidden])))>.placed:not([hidden]):not(.placed:not([hidden])~.placed)>nav{display:flex}
main.editing:not(:has(article:not(.placed,[hidden])))>.placed:not([hidden]):not(.placed:not([hidden])~.placed) .tools{display:grid;margin-left:12px;width:clamp(115px,13vw,172px)}
.canvas>.diagram,.placed .canvas>.diagram{width:min(100%,calc(var(--card-width) + 260px));grid-template-columns:minmax(0,1fr) min(68%,var(--card-width)) minmax(0,1fr);align-items:stretch}
.placed>.workspace>.canvas{width:min(95vw,calc(var(--card-width) + 260px))}
.canvas>.diagram .box{border:2px solid #586d88;border-radius:14px}
.canvas>.diagram .node{min-height:max(148px,calc(var(--ports)*58px))}
.canvas>.diagram .node>summary{font-size:22px;padding:12px 24px;border-radius:12px}
.canvas>.diagram .steps:not(:empty){padding:14px 22px;gap:14px}
.canvas>.diagram .step{font-size:16px;min-height:40px;border-width:2px}.canvas>.diagram .connected:before{height:16px}
.canvas>.diagram .rail{padding:8px 0}.canvas>.diagram .port span,.canvas>.diagram .port small{font-size:14px;padding:0 8px}
.canvas>.diagram .port i{height:2px}.canvas>.diagram .port i:after{width:9px;height:9px}
.port.linked span,.port.linked small,.port.linked i:before{display:none}.port.linked i{background:transparent}
.socket.linked span{display:none}.inline-name{font:inherit;text-align:center;width:100%;min-width:0;border:1px solid #5681ad;border-radius:4px;background:white}
#file-menu{max-height:calc(100vh - 4rem);overflow:auto}
#recent-files{position:fixed;box-sizing:border-box;width:16rem;max-height:calc(100vh - 8px);overflow:auto;padding:5px;background:#faf8f3;border:1px solid #b6c0b8;border-radius:8px;box-shadow:0 5px 16px #26362a26}
#recent-files button{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#canvas-flows text{font:15px Greytower,system-ui;text-anchor:middle;fill:#244235;paint-order:stroke;stroke:#faf8f3;stroke-width:5px;stroke-linejoin:round}
.editing #canvas-flows text{pointer-events:visiblePainted;cursor:text}
.editor-shell{flex:1;display:flex;align-items:stretch;min-height:0}.editor-shell main{min-width:0}
.editing .workspace{display:block;padding:0}.editing .placed .workspace{display:contents}
#tool-sidebar,#module-panel{font:14px/1.5 Greytower,system-ui;color:#334139;background:#f3f3ee;padding:14px;box-sizing:border-box}
#tool-sidebar{width:154px;flex:none;border-right:1px solid #c7cec8}
#tool-sidebar:not([hidden]){display:block}#tool-sidebar.collapsed{width:46px;padding:12px 4px}
#tool-sidebar button,#module-panel button{font:inherit;border:1px solid #bdc7be;border-radius:6px;background:#fafaf7;padding:4px 8px}
#tool-sidebar>button{display:flex;justify-content:space-between;align-items:center;width:100%;margin-bottom:12px}
#tool-sidebar.collapsed>button{justify-content:center}#tool-sidebar.collapsed>button b,#tool-sidebar.collapsed .palette-node,#tool-sidebar.collapsed .file-browser{display:none}
#tool-sidebar>button span::after{content:'‹'}#tool-sidebar.collapsed>button span::after{content:'›'}
.file-browser{margin-top:18px;border-top:1px solid #c7cec8;padding-top:12px}.file-browser summary{font-weight:600}.file-browser small{display:block;overflow-wrap:anywhere;margin:8px 0;color:#526359}.file-browser ul{list-style:none;margin:0;padding:0;max-height:55vh;overflow:auto}.file-browser li button{display:block;width:100%;text-align:left;overflow-wrap:anywhere}.file-browser li+li{margin-top:3px}#tool-sidebar .file-browser li button{border:0;background:transparent}#tool-sidebar .file-browser li button:is(:hover,[aria-current="page"]){background:#dee8df;color:#254b36}
#module-panel{position:fixed;z-index:4;top:64px;bottom:0;right:0;width:min(260px,45vw);overflow:auto;border-left:1px solid #c7cec8}
#module-panel header,#module-panel li{display:flex;align-items:center;gap:6px}#module-panel header{justify-content:space-between}
#module-panel h3{font-size:14px}#module-panel ol{display:grid;gap:6px;padding:0}
#module-panel input{font:inherit;min-width:0;width:100%;padding:6px}#module-panel button{flex:none}
.panel-note{display:grid;gap:4px;margin-top:12px}.panel-note textarea{font:inherit;width:100%;resize:vertical;padding:6px}.panel-name{flex:1;min-width:0;display:grid;gap:4px}.panel-name input{font-weight:600}
dialog label[hidden],#module-panel label[hidden]{display:none}.branch-event{padding:4px 12px;text-align:center;color:#465d50;overflow-wrap:anywhere}.palette-node+.palette-node{margin-top:6px}dialog textarea{font:inherit;width:100%;resize:vertical;border:1px solid #98a39f;border-radius:5px;padding:.45rem}
.interior{--wire-gap:64px;--gaps:calc((var(--columns) - 1) * var(--wire-gap));display:grid;grid-template-columns:minmax(max-content,220px) minmax(calc(var(--columns) * 150px + var(--gaps)),calc(var(--columns) * 340px + var(--gaps))) minmax(90px,220px);justify-content:safe center;gap:var(--wire-gap);align-items:start;padding:32px 4%;min-height:300px}
.interior section,.interior .components{display:grid;align-content:start;gap:24px}.interior .step-frame{display:grid;position:relative}
.interior .components{grid-template-columns:repeat(var(--columns),minmax(0,1fr));align-items:center;column-gap:var(--wire-gap)}.interior .step{font-size:18px;min-height:max(80px,calc((var(--pin-count) + 1)*44px));border-width:2px;background:#efeeeb}
.step:has(>.child-preview){padding:12px 20px;min-width:0}
.node-caption{display:block;font-weight:600;overflow-wrap:anywhere}
.child-preview{display:grid;gap:8px;margin-top:10px}
.preview-row{position:relative;display:block;padding:4px 8px;border:1px solid #c9c9c4;border-radius:6px;background:#faf9f5;font-size:14px;line-height:1.3;overflow-wrap:anywhere}
.preview-row.connected::before{height:8px;width:1px;bottom:calc(100% + 1px)}
.output-slot{display:none;order:2147483647}.editing .output-slot{display:block;position:relative;padding:10px 16px;border:1px dashed #69927b;border-radius:8px;color:#33644e;cursor:default}.editing .output-slot::before{content:'';position:absolute;left:-5px;top:50%;transform:translateY(-50%);width:8px;height:8px;border:1px solid #39865c;border-radius:50%;background:#faf8f3}.editing .output-slot.wire-target{background:#deefdf;border-style:solid}.editing .port[data-port]{touch-action:none;cursor:crosshair}
.interior-sockets{position:absolute;inset-block:0;display:flex;flex-direction:column;justify-content:space-evenly;align-items:center;width:0;pointer-events:none;z-index:2}
.module-outputs:has(.boundary-pin){border-inline-start:1px solid #c7cec8;padding-left:6px}.interior .module-outputs{gap:12px}.module-outputs .boundary-pin{border-radius:5px}.interior-sockets.in{left:0}.interior-sockets.out{right:0}
.interior .interior-sockets .socket{pointer-events:auto;flex:none;width:12px;max-width:none;height:12px;border:1px solid white;border-radius:50%;padding:0;background:var(--color);cursor:crosshair;touch-action:none}
.interior .wire-handle{align-items:start;padding-top:3px}
.interior .socket{position:relative}.port-tag{position:absolute;left:calc(100% + 3px);top:50%;transform:translateY(-50%);font:13px/1.4 Greytower,serif;color:var(--color);max-width:calc(var(--wire-gap) - 16px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#canvas-flows path[data-description]{pointer-events:stroke}#canvas-flows text[data-description]{pointer-events:bounding-box}
.editing #canvas-flows [data-inherited]{cursor:default}
.editing :is(.boundary-pin,.socket,.port,.parameter).data-selected{box-shadow:0 0 0 2px color-mix(in srgb,var(--color) 42%,transparent)}
.editing #canvas-flows path.data-selected,.editing #canvas-flows path:focus-visible{filter:drop-shadow(0 0 2px currentColor)}
.boundary-pin{position:relative;display:grid;justify-items:end;overflow-wrap:anywhere;text-align:right;border:0;padding:8px 20px 8px 2px;color:#334139;touch-action:none}
.boundary-pin i{position:absolute;right:0;top:50%;width:12px;height:12px;border-radius:50%;background:#3585ff;transform:translateY(-50%)}.editing .boundary-pin{cursor:crosshair}
.boundary-pin.out{justify-items:start;text-align:left;padding:8px 2px 8px 20px}.boundary-pin.out i{left:0;background:#11a246}.boundary-pin small{color:#586b72}
.interior>section:first-child{row-gap:4px}.boundary-pin.in{padding-block:4px;max-width:220px}
.boundary-pin i,.boundary-pin.out i{background:var(--color)}.boundary-pin strong,.boundary-pin small,.port span,.parameter,.parameter b{color:var(--color)}
</style>${editor ? `${fileBar}<script type="application/json" id="disk-editor">${JSON.stringify(editor).replaceAll('<', '\\u003c')}</script>` : ''}<div class="editor-shell">${editor ? `<aside id="tool-sidebar" class="tools" hidden><button aria-expanded="true" aria-label="展开或收起工具面板"><b>工具面板</b><span></span></button><div class="palette-node" data-tool="node" draggable="true">节点</div><div class="palette-node" data-tool="branch" draggable="true">分支节点</div>${fileBrowser}</aside>` : ''}<main>${nodes.map((n,i)=>diagram(n,'n'+i,null,null,!editor)).join('')}</main></div>
${editor ? `<aside id="module-panel" aria-label="模块数据" hidden><header><label class="panel-name">节点名称<input name="nodeName" autocomplete="off"></label><button data-close-panel aria-label="关闭模块数据">×</button></header><label class="panel-note">节点描述（可选）<textarea name="nodeNote" rows="3"></textarea></label><label class="panel-note" hidden>分支事件<input name="condition" required></label><section data-storage hidden><h3>存储数据</h3><ol></ol></section></aside>
<div id="node-ghost" aria-hidden="true" hidden><span>输入</span><strong>节点</strong><span>输出</span></div>
<dialog aria-labelledby="edit-title"><form><h2 id="edit-title"></h2>
<label><span id="field-name"></span><input name="label" required></label>
<label hidden>分支事件<input name="branchEvent" required disabled></label><label>备注（可选）<textarea name="description" rows="2"></textarea></label>
<footer><button type="button" data-cancel>取消</button><button type="submit">确定</button></footer></form></dialog>
<div id="flow-preview" hidden aria-hidden="true"><svg><defs><marker id="flow-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="currentColor"/></marker></defs><path data-preview-wire fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="6 4" marker-end="url(#flow-arrow)"/></svg></div>
<dialog aria-labelledby="flow-title"><form id="flow-form"><h2 id="flow-title"></h2><label>变量名称<input name="label" required></label><label>备注（可选）<textarea name="description" rows="2"></textarea></label><footer><button type="button" data-dismiss-flow>取消</button><button type="submit">确定</button></footer></form></dialog>
${fileDialogs}` : ''}
<div id="navigation-notice" role="status" hidden style="position:fixed;bottom:2rem;left:50%;transform:translateX(-50%);z-index:1000;pointer-events:none;padding:.55em 1em;border-radius:.5em;background:#263c32;color:white"> </div>
<script type="application/json" id="model">${data}</script>
<script${editor ? ' type="module"' : ''}>${editor ? 'import * as browserFiles from "/browser-files.mjs";' : ''}const variableNetwork = ${variableNetwork};
const graphLookup = ${graphLookup}, installCanvasPan = ${installCanvasPan}, navigationTarget = ${navigationTarget}, canBrowseNode = ${canBrowseNode};
${editor ? `(${startViewer})(${createDiagramRenderer}, ${childNames}, ${installFileMenu}, browserFiles, ${installFlowTools}, ${installCanvasFlows}, ${syncVariables}, ${installModulePanel});` :
  `(${startReader})((${createDiagramRenderer})(${childNames},true), JSON.parse(document.getElementById('model').textContent), ${installCanvasFlows});` }</script></html>`;
}
