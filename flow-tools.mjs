export function installFlowTools(main, { currentNode, parentId, nodePath, incoming, selectData, remember, refresh, inherited }) {
  const preview = document.querySelector('#flow-preview');
  const line = preview.querySelector('[data-preview-wire]');
  const form = document.querySelector('#flow-form');
  const dialog = form.closest('dialog');
  const label = form.elements.label;
  const typeOf = p => p.typeLabel ?? (p.type + (p.array ? '[]' : ''));
  let gesture, pending, highlighted;

  function endpoint(owner, side, name) {
    return { owner, side, port: name && currentNode(owner).ports.find(p => p.name === name) };
  }
  function socketAt(event, hit) {
    if (hit?.closest('#canvas-flows')) {
      // Wires end at the centre of a socket and may win SVG hit testing there.
      for (const item of document.elementsFromPoint(event.clientX, event.clientY)) {
        const socket = item.closest('[data-side],.port[data-port]');
        if (socket?.matches('.port.linked')) {
          const pin = socket.querySelector('i').getBoundingClientRect();
          const x = socket.closest('.rail.out') ? pin.left : pin.right;
          if (Math.hypot(event.clientX-x,event.clientY-pin.top-pin.height/2)>9) continue;
        }
        if (socket) return socket;
      }
    }
    return hit;
  }
  function candidate(hit) {
    const start = gesture.start;
    if (!hit || hit.closest('#canvas-flows')) return;
    const previewChild = hit.closest('[data-preview-child]');
    if (previewChild) {
      const child = previewChild.dataset.previewChild;
      const module = parentId(child);
      if (parentId(module) || parentId(start.owner)) return;
      const external = start.owner !== module;
      if (start.side !== (external ? 'out' : 'in')) return;
      const parent = currentNode(module);
      const fromRef = start.port && ref(start, '');
      const sources = external && fromRef && incoming(module);
      const outer = external && fromRef && currentNode(start.owner).canvasFlows?.find(f =>
        f.from === fromRef && f.to.split('.')[0] === parent.name && sources.get(f.to.split('.')[1])?.length === 1);
      const boundary = external ? endpoint(module, 'in', outer?.to?.split('.')[1]) : start;
      const localSource = boundary.port && ref(boundary, module);
      const target = currentNode(child);
      if (localSource && parent.flows.some(f => f.from === localSource && f.to.split('.')[0] === target.name)) return;
      // A drop on the whole card can reuse an unambiguous matching input.
      const matches = start.port ? target.ports.filter(p => p.direction === 'in' &&
        (p.label ?? p.name) === (start.port.label ?? start.port.name) && typeOf(p) === typeOf(start.port) &&
        (!p.variable || p.variable === start.port.variable) && !parent.flows.some(f => f.to === target.name + '.' + p.name)) : [];
      if (matches.length > 1) return;
      const to = {owner:child, side:'in', port:matches[0]};
      return { scope:module, from:start, to, boundary:external ? boundary : null, outerExists:!!outer, element:previewChild };
    }
    const socket = hit.closest('[data-side], [data-port]');
    const owner = socket?.dataset.owner ?? hit.closest('[data-wire-node]')?.dataset.wireNode;
    if (!owner) return;
    if (owner === start.owner && gesture.boundary) {
      // A module can forward an incoming value directly to its output.
      if (!socket?.matches('[data-output-slot]') || start.side !== 'in') return;
      return { scope: owner, from: start, to: endpoint(owner, 'out'), element: socket };
    }
    // Require a deliberate drop on an opposite socket for feedback.
    if (owner === start.owner && !socket?.matches('.socket,.port,.wire-handle')) return;
    const parent = parentId(start.owner);
    const other = parentId(owner);
    const scope = parent === other ? parent : parent === owner ? owner : other === start.owner ? start.owner : null;
    if (scope == null || (scope && hit.closest('article') !== gesture.article)) return;
    if (scope && currentNode(scope).branchEvent && start.owner !== scope && owner !== scope && owner !== start.owner) return;
    const side = owner === scope || start.owner === scope ? start.side : start.side === 'in' ? 'out' : 'in';
    const end = endpoint(owner, side, socket?.dataset.socket ?? socket?.dataset.port);
    if ((socket?.dataset.side ?? end.port?.direction ?? side) !== side) return;
    if (start.port && end.port && (typeOf(start.port) !== typeOf(end.port) ||
      (start.port.variable && end.port.variable && start.port.variable !== end.port.variable))) return;
    const sourceFirst = start.owner === scope ? start.side === 'in' : start.side === 'out';
    const [from, to] = sourceFirst ? [start, end] : [end, start];
    if (inherited.has(to.port)) return;
    if (inherited.has(from.port) && to.port?.variable && from.port.variable !== to.port.variable) return;
    const links = scope ? currentNode(scope).flows : currentNode(from.owner).canvasFlows ?? [];
    if (gesture.branch && !socket && links.some(f => f.from === ref(from,scope) &&
        f.to.split('.')[0] === currentNode(to.owner).name)) return;
    if (from.port && to.port && links.some(f =>
      f.from === ref(from, scope) && f.to === ref(to, scope))) return;
    return { scope, from, to, element: socket ?? hit.closest('[data-wire-node]') };
  }
  function ref(end, scope) {
    return (end.owner === scope ? 'self' : currentNode(end.owner).name) + '.' + end.port.name;
  }
  function ensurePort(end, info, receiving = false) {
    if (end.port) return;
    const ports = currentNode(end.owner).ports;
    const base = end.side === 'out' ? 'output' : receiving ? 'linkedInput' : 'inlet';
    let index = 1;
    while (ports.some(p => p.name === base + index)) index++;
    end.port = { name: base + index, direction: end.side, ...info };
    ports.push(end.port);
  }
  function addLink(from, to, scope) {
    const source = ref(from, scope);
    const flow = { from: source, to: ref(to, scope) };
    if (scope) {
      const p = to.port.variable ? to.port : from.port;
      flow.variable = { id: p.variable ?? nodePath(scope) + '/' + source, label: p.label ?? p.name, typeLabel: typeOf(p) };
      currentNode(scope).flows.push(flow);
    } else {
      (currentNode(from.owner).canvasFlows ??= []).push(flow);
    }
  }
  function commit({ article, from, to, scope, boundary, outerExists }, info) {
    remember(article);
    ensurePort(from, info);
    if (to) {
      ensurePort(to, info, true);
      if (boundary && !outerExists) {
        ensurePort(boundary, info, true);
        addLink(from, boundary, '');
      }
      addLink(boundary ?? from, to, scope);
    }
    refresh(article, '.canvas');
  }
  function configure(plan) {
    const existing = plan.from.port ?? plan.to?.port;
    if (existing) return commit(plan, { label: existing.label ?? existing.name, typeLabel: typeOf(existing), description: existing.description });
    pending = plan;
    form.querySelector('h2').textContent = plan.to ? '连接数据流' : plan.from.side === 'in' ? '添加输入端口' : '添加输出端口';
    label.value = plan.to ? '数据' : plan.from.side === 'in' ? '输入' : '输出';
    form.elements.description.value = '';
    dialog.showModal();
    label.select();
  }
  form.onsubmit = e => {
    e.preventDefault();
    if (!label.value.trim()) return;
    commit(pending, { label: label.value.trim(), typeLabel: '数据', description: form.elements.description.value.trim() });
    dialog.close();
  };
  form.querySelector('[data-dismiss-flow]').onclick = () => dialog.close();
  function clickSocket(button) {
    if (button.hasAttribute('data-output-slot')) return;
    if (button.dataset.socket) return selectData(button);
    configure({ article: button.closest('article'), from: endpoint(button.dataset.owner, button.dataset.side) });
  }
  main.addEventListener('click', event => {
    const button = event.target.closest('[data-side]');
    if (!button || !main.classList.contains('editing')) return;
    event.stopImmediatePropagation();
    if (event.detail === 0) clickSocket(button);
  }, true);
  main.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !main.classList.contains('editing')) return;
    const hit = socketAt(event,event.target);
    const wire = hit?.closest('#canvas-flows [data-wire-source]');
    const button = wire ?? hit?.closest('[data-side],.port[data-port]');
    if (!button || button.hasAttribute('data-output-slot')) return;
    const owner = wire?.dataset.wireSource ?? button.dataset.owner;
    const article = wire ? document.getElementById(wire.dataset.linkFrom ? owner : wire.dataset.owner) : button.closest('article');
    const boundary = wire ? article.hasAttribute('data-interior') && owner === article.id : button.matches('.boundary-pin');
    const side = wire ? (boundary ? 'in' : 'out') : button.dataset.side ?? (button.closest('.rail.out') ? 'out' : 'in');
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    gesture = {button, article, boundary, branch:!!wire, id:event.pointerId, x:event.clientX, y:event.clientY, moved:false,
      start:endpoint(owner,side,wire?.dataset.wireSocket ?? button.dataset.socket ?? button.dataset.port)};
  });
  function clear() {
    if (!gesture) return;
    const { button, id } = gesture;
    gesture = null;
    if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
    highlighted?.classList.remove('wire-target');
    highlighted = null;
    preview.hidden = true;
  }
  main.addEventListener('pointermove', event => {
    if (gesture?.id !== event.pointerId) return;
    const { x, y, start } = gesture;
    if (!gesture.moved && Math.hypot(event.clientX - x, event.clientY - y) < 5) return;
    gesture.moved = true;
    const plan = candidate(socketAt(event, document.elementFromPoint(event.clientX, event.clientY)));
    highlighted?.classList.remove('wire-target');
    highlighted = plan?.element;
    highlighted?.classList.add('wire-target');
    preview.hidden = false;
    preview.style.color = getComputedStyle(gesture.button).getPropertyValue('--color').trim() ||
      (plan?.element && getComputedStyle(plan.element).getPropertyValue('--color').trim()) || '';
    preview.classList.toggle('ready', !!plan);
    const forward = plan ? plan.from === start : gesture.boundary ? start.side === 'in' : start.side === 'out';
    const [sx,sy,tx,ty] = forward ? [x,y,event.clientX,event.clientY] : [event.clientX,event.clientY,x,y];
    const feedback = plan && plan.from.owner === plan.to.owner && plan.scope !== plan.from.owner;
    if (feedback && !gesture.branch) {
      const card = gesture.article.querySelector('[data-wire-node="' + start.owner + '"]').getBoundingClientRect();
      const right = Math.max(sx,card.right)+24, left = Math.min(tx,card.left)-24;
      line.setAttribute('d', `M${sx} ${sy} H${right} V${card.bottom+32} H${left} V${ty} H${tx}`);
    } else line.setAttribute('d', `M${sx} ${sy} H${(sx+tx)/2} V${ty} H${tx}`);
  });
  main.addEventListener('pointerup', event => {
    if (gesture?.id !== event.pointerId) return;
    const { moved, button, article, branch } = gesture;
    const plan = moved && candidate(socketAt(event, document.elementFromPoint(event.clientX, event.clientY)));
    clear();
    if (plan) configure({ article, ...plan });
    else if (!moved && !branch && !button.matches('.port[data-port]')) clickSocket(button);
  });
  main.addEventListener('lostpointercapture', e => { if (e.pointerId === gesture?.id) clear(); });
  window.addEventListener('blur', clear);
  document.addEventListener('keydown', e => { if (gesture && e.key === 'Escape') clear(); });
}
