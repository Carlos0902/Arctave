// Root nodes share the page canvas. Anchor their links to the rendered port rails
// so scrolling, resizing and expanding a card keep the endpoints attached.
export function installCanvasFlows(main, getNodes, inherited, markSelection) {
  const ns = 'http://www.w3.org/2000/svg';
  const layer = document.createElementNS(ns, 'svg');
  layer.id = 'canvas-flows';
  const arrow = document.createElementNS(ns, 'marker');
  arrow.id = 'canvas-arrow';
  arrow.setAttribute('viewBox', '0 0 10 10');
  arrow.setAttribute('refX', '9');
  arrow.setAttribute('refY', '5');
  arrow.setAttribute('markerWidth', '5');
  arrow.setAttribute('markerHeight', '5');
  arrow.setAttribute('orient', 'auto');
  const head = document.createElementNS(ns, 'polygon');
  head.setAttribute('points', '0,0 10,5 0,10');
  head.setAttribute('fill', 'context-stroke');
  arrow.append(head);
  let frame;
  let colors = new Map();
  // Alternate distant hues and keep the values dark enough for wire labels.
  const palette = [
    '#2158a2', '#b24c09', '#007665', '#9d356a', '#566d0a', '#6244a1',
    '#985a00', '#156885', '#af3340', '#287440', '#864486', '#735720',
    '#364795', '#a54421', '#147a80', '#96395a', '#41652d', '#75459d',
    '#895800', '#22699c', '#993a31', '#35715a', '#804467', '#5c6526'
  ];

  function colorPorts(nodes) {
    const { groups } = variableNetwork(nodes);
    const byId = new Map();
    function visit(node, id) {
      byId.set(id, node);
      for (const child of node.children) visit(child, id + '-' + child.name);
    }
    nodes.forEach((node,i) => visit(node, 'n' + i));
    colors = new Map();
    let next = 0;
    for (const node of byId.values()) for (const port of node.ports) {
      if (colors.has(port)) continue;
      const color = palette[next++ % palette.length];
      for (const item of groups.get(port) ?? [port]) colors.set(item, color);
    }
    for (const el of main.querySelectorAll('.port,.socket,.boundary-pin,.parameter[data-flow]')) {
      const owner = byId.get(el.dataset.owner ?? el.closest('article').id);
      const item = el.hasAttribute('data-flow') ? owner.flows[el.dataset.flow].variable :
        owner.ports.find(p => p.name === (el.dataset.socket ?? el.dataset.port));
      el.style.setProperty('--color', colors.get(item));
    }
  }

  function describe(element, description) {
    if (!description) return;
    element.dataset.description = description;
    const title = document.createElementNS(ns, 'title');
    title.textContent = description;
    element.prepend(title);
  }
  const metrics = document.createElement('canvas').getContext('2d');
  const nameWidth = v => metrics.measureText(v.label ?? v.name).width;
  let labels = [], obstaclesForLabels = [], wireBounds = [], pendingLabels = [];
  function reserveSegment(horizontal, axis, lo, hi) {
    wireBounds.push(horizontal
      ? {left:lo, right:hi, top:axis-4, bottom:axis+4}
      : {left:axis-4, right:axis+4, top:lo, bottom:hi});
  }
  function caption(path, variable, x, y) {
    const half = nameWidth(variable) / 2 + 4;
    const bounds = (x,y) => ({ left:x-half, right:x+half, top:y-24, bottom:y-4 });
    const overlap = (a,b) => Math.max(0, Math.min(a.right,b.right)-Math.max(a.left,b.left)) *
      Math.max(0, Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
    const occupied = [...labels,...obstaclesForLabels,...wireBounds];
    const cost = box => occupied.reduce((total,b) => total + overlap(box,b),0);
    let best = cost(bounds(x,y));
    if (best) {
      const length = path.getTotalLength();
      for (const fraction of [.5,.45,.55,.4,.6,.35,.65,.25,.75,.15,.85,.08,.92]) {
        const p = path.getPointAtLength(length*fraction);
        for (const offset of [0,28]) {
          const score = cost(bounds(p.x,p.y+offset));
          if (score < best) { x = p.x; y = p.y+offset; best = score; }
        }
        if (!best) break;
      }
    }
    labels.push(bounds(x,y));
    const text = document.createElementNS(ns, 'text');
    text.style.fill = colors.get(variable);
    text.style.setProperty('--color',colors.get(variable));
    Object.assign(text.dataset, path.dataset);
    describe(text, variable.description);
    text.setAttribute('x', x);
    text.setAttribute('y', y-8);
    text.append(variable.label ?? variable.name);
    return text;
  }
  function appendWire(paths, path, variable, position, showLabel = true) {
    path.style.color = path.style.stroke = colors.get(variable);
    path.style.setProperty('--color',colors.get(variable));
    const hit = document.createElementNS(ns,'g');
    const stroke = document.createElementNS(ns,'path');
    stroke.setAttribute('d',path.getAttribute('d'));
    hit.append(stroke);
    hit.classList.add('wire-hit');
    hit.style.setProperty('--color',colors.get(variable));
    Object.assign(hit.dataset,path.dataset);
    paths.append(hit);
    paths.append(path);
    if (position.fork) {
      const dot = document.createElementNS(ns,'circle');
      dot.setAttribute('cx',position.fork.x);
      dot.setAttribute('cy',position.fork.y);
      dot.setAttribute('r','3.5');
      dot.style.fill = colors.get(variable);
      paths.append(dot);
    }
    if (showLabel && !position.fork) pendingLabels.push({path,variable,position});
    else path.setAttribute('aria-label', variable.label ?? variable.name);
  }
  function finishPaths(paths) {
    layer.replaceChildren(arrow, paths);
    for (const {path,variable,position} of pendingLabels)
      layer.append(caption(path,variable,position.x,position.y));
  }

  // Place sockets at their peers' heights while reserving room for other
  // sockets and their text on the same rail.
  const socketRadius = 6;
  const railPadding = 30;
  function alignPorts(rail, ports, sourceRows) {
    if (!rail || !sourceRows.size) return;
    const bounds = rail.getBoundingClientRect();
    const slots = ports.filter(p => p.checkVisibility()).map(port => {
      const rect = port.getBoundingClientRect();
      const pin = (port.querySelector('i') ?? port).getBoundingClientRect();
      const center = pin.top + pin.height/2;
      const rows = sourceRows.get(port.dataset.port ?? port.dataset.socket);
      const desired = rows?.reduce((best,y) => Math.abs(y-center) < Math.abs(best-center) ? y : best) ?? center;
      return {port,center,desired,above:Math.max(socketRadius,center-rect.top),below:Math.max(socketRadius,rect.bottom-center)};
    }).sort((a,b) => a.desired-b.desired);
    if (!slots.length) return;
    const height = slots.reduce((total,s) => total+s.above+s.below,0);
    const spare = bounds.height-height;
    if (spare < 0) return;
    const padding = Math.min(railPadding,spare/(slots.length+1));
    const gap = Math.min(34,(spare-2*padding)/Math.max(1,slots.length-1));
    let limit = bounds.bottom-padding;
    for (let i=slots.length-1;i>=0;i--) {
      const s = slots[i];
      s.latest = limit-s.below;
      limit = s.latest-s.above-gap;
    }
    let top = bounds.top+padding;
    for (const s of slots) {
      const y = Math.min(s.latest,Math.max(top+s.above,s.desired));
      s.port.style.translate = '0 ' + (y-s.center) + 'px';
      top = y+s.below+gap;
    }
  }

  // Feedback needs space on three sides of its own card, but creates no
  // dependency between columns. Reserve the same tracks the router will use.
  function feedbackGroups(flows) {
    const groups = new Map();
    for (const f of flows) {
      const [name] = f.from.split('.');
      if (name === 'self' || name !== f.to.split('.')[0]) continue;
      if (!groups.has(name)) groups.set(name,[]);
      groups.get(name).push(f);
    }
    return groups;
  }
  const loopSide = count => count ? 22 + (count-1)*12 : 0;
  const loopBelow = count => count ? 32 + (count-1)*26 : 0;

  function routingOrder(flows, endpoint) {
    const items = flows.map((flow,index) => ({flow,index,a:endpoint(flow.from,true),b:endpoint(flow.to,false)}))
      .filter(item => item.a && item.b);
    // Route forward traffic first. For returns, lay the longest trunk first
    // so nearer receivers can tap into it in their own column gap.
    const rank = ({a,b}) => a.x >= b.x ? 2 : Math.abs(a.y-b.y)<0.04 ? 0 : 1;
    return items.sort((l,r) => rank(l)-rank(r) || (r.a.x-r.b.x)-(l.a.x-l.b.x) || l.index-r.index);
  }

  function router(boxes, loops, endpoint) {
    const used = [];
    const trackGap = 14;
    const tracksByFlow = new Map();
    for (const group of loops.values()) {
      // Lower sockets take the inner track. This nests parallel loops even
      // when their declarations were written in the opposite order.
      group.map(flow => ({flow, height:(endpoint(flow.from,true)?.y ?? 0)+(endpoint(flow.to,false)?.y ?? 0)}))
        .sort((a,b) => b.height-a.height)
        .forEach(({flow},i) => tracksByFlow.set(flow,i+1));
    }
    let bottom = Math.max(0, ...boxes.map(box => box.bottom)) + 36;
    return function route(path, a, b, flow, variable) {
      const endpointNames = [flow.from.split('.')[0],flow.to.split('.')[0]];
      const obstacles = boxes.filter(box => !endpointNames.includes(box.name));
      const mid = (a.x + b.x) / 2;
      const labelWidth = variable ? nameWidth(variable) + 8 : 0;
      const candidates = [];
      function offer(turns, fork = null, upperReturn = false) {
        const points = [fork ?? a, ...turns, b];
        const segments = [];
        let overlap = 0, length = 0, crossings = 0;
        for (let i = 1; i < points.length; i++) {
          const p = points[i-1], q = points[i];
          if (p.x === q.x && p.y === q.y) continue;
          const h = p.y === q.y;
          const axis = h ? p.y : p.x;
          const lo = Math.min(h ? p.x : p.y, h ? q.x : q.y);
          const hi = Math.max(h ? p.x : p.y, h ? q.x : q.y);
          if (obstacles.some(r => h
            ? axis > r.top-2 && axis < r.bottom+2 && lo < r.right+2 && hi > r.left-2
            : axis > r.left-2 && axis < r.right+2 && lo < r.bottom+2 && hi > r.top-2)) return;
          // A branch can start anywhere along the tree. Its path must also
          // clear the bodies of its source and receiver.
          if (fork && boxes.some(r => h
            ? axis > r.top+2 && axis < r.bottom-2 && lo < r.right-2 && hi > r.left+2
            : axis > r.left+2 && axis < r.right-2 && lo < r.bottom-2 && hi > r.top+2)) return;
          for (const s of used) {
            if (h === s.h && Math.abs(axis-s.axis) < 10) {
              const shared = Math.max(0, Math.min(hi,s.hi) - Math.max(lo,s.lo));
              if (fork && shared && s.origin === flow.from && axis === s.axis) return;
              overlap += shared;
            } else if (h !== s.h && s.axis > lo && s.axis < hi && axis > s.lo && axis < s.hi) crossings++;
          }
          length += hi-lo;
          segments.push({h, axis, lo, hi, end:h ? q.x : q.y, origin:flow.from});
        }
        const longest = Math.max(0,...segments.filter(s => s.h).map(s => s.hi-s.lo));
        if (!segments.length) return;
        const cost = length + 24*(segments.length-1) + 80*crossings + 4*overlap + (fork ? 0 : Math.max(0,labelWidth-longest));
        candidates.push({segments, overlap, cost, fork, upperReturn});
      }
      const count = tracksByFlow.get(flow);
      const loop = count && boxes.find(r => r.name === endpointNames[0]);
      if (loop) {
        const x = Math.max(a.x,loop.right)+loopSide(count);
        const z = Math.min(b.x,loop.left)-loopSide(count);
        const y = loop.bottom+loopBelow(count);
        offer([{x,y:a.y},{x,y},{x:z,y},{x:z,y:b.y}]);
      } else if (a.x < b.x) {
        if (Math.abs(a.y-b.y) < 0.04) {
          // DOM geometry is rounded to fractional layout pixels.
          b = {...b,y:a.y};
          offer([]);
        }
        else {
          const clearance = Math.min(28,(b.x-a.x)/4);
          const tracks = [mid, b.x-labelWidth, a.x+labelWidth, a.x+clearance, b.x-clearance,
            ...boxes.flatMap(r => [r.left-28,r.right+28]),
            ...used.filter(s => !s.h).flatMap(s => [s.axis-trackGap,s.axis+trackGap])];
          for (const x of new Set(tracks)) if (x >= a.x+clearance && x <= b.x-clearance) offer([{x,y:a.y},{x,y:b.y}]);
        }
      }
      if (loop ? !candidates.length : !candidates.some(c => !c.overlap)) {
        const outerY = Math.max(bottom,a.y+32,b.y+32);
        // Try the nearest clear edge of each intervening obstacle. For a
        // return link the lane must also clear the two endpoint cards.
        const forward = a.x < b.x;
        const corridor = (forward ? obstacles : boxes).filter(r =>
          r.left < Math.max(a.x,b.x)+28 && r.right > Math.min(a.x,b.x)-28);
        const lanes = new Set([outerY]);
        for (const r of corridor) {
          if (r.top > 46) lanes.add(r.top-20);
          lanes.add(r.bottom+20);
        }
        for (const s of used) if (s.h && s.origin !== flow.from &&
            s.lo < Math.max(a.x,b.x) && s.hi > Math.min(a.x,b.x)) {
          if (s.axis-trackGap >= 24) lanes.add(s.axis-trackGap);
          lanes.add(s.axis+trackGap);
        }
        const tracks = used.filter(s => !s.h).map(s => s.axis);
        const exits = [a.x+28, ...tracks.filter(x => x >= a.x+16 && x < a.x+90).map(x => x+trackGap)];
        const entries = [b.x-28, ...tracks.filter(x => x <= b.x-16 && x > b.x-90).map(x => x-trackGap)];
        for (const y of lanes) for (const x of new Set(exits)) for (const z of new Set(entries)) {
          if (forward && x >= z) continue;
          if (!forward && boxes.some(r => endpointNames.includes(r.name) && y > r.top-8 && y < r.bottom+8)) continue;
          offer([{x,y:a.y},{x,y},{x:z,y},{x:z,y:b.y}],null,!forward && y < Math.max(a.y,b.y));
        }
      }
      if (!loop) for (const s of used) {
        if (s.origin !== flow.from) continue;
        if (s.h) {
          if (s.hi-s.lo < 16 || Math.abs(s.axis-b.y)<1) continue;
          // A fork can slide along its trunk. Try both sides of occupied
          // vertical tracks whose runs overlap this branch's height.
          const tracks = used.filter(t => !t.h && t.origin !== flow.from &&
            t.lo < Math.max(s.axis,b.y) && t.hi > Math.min(s.axis,b.y));
          const inset = Math.min(24,(s.hi-s.lo)/3);
          for (const preferred of new Set([b.x-28,(s.lo+s.hi)/2,...tracks.flatMap(t => [t.axis-trackGap,t.axis+trackGap])])) {
            const x = Math.max(s.lo+inset,Math.min(s.hi-inset,preferred));
            if (x > b.x-16) continue;
            offer([{x,y:b.y}],{x,y:s.axis},a.x>=b.x && s.axis<Math.max(a.y,b.y));
          }
        } else if (s.axis <= b.x-12 && b.y >= s.lo && b.y <= s.hi) {
          offer([],{x:s.axis,y:b.y});
        }
      }
      if (!candidates.length) {
        const y = Math.max(bottom,a.y+32,b.y+32);
        bottom = y+48;
        reserveSegment(true,a.y,a.x,a.x+16);
        reserveSegment(false,a.x+16,a.y,y);
        reserveSegment(true,y,Math.min(a.x+16,b.x-16),Math.max(a.x+16,b.x-16));
        reserveSegment(false,b.x-16,b.y,y);
        reserveSegment(true,b.y,b.x-16,b.x);
        path.setAttribute('d', `M${a.x} ${a.y} h16 V${y} H${b.x-16} V${b.y} H${b.x}`);
        return {x:mid,y};
      }
      const best = candidates.sort((l,r) => Number(l.upperReturn)-Number(r.upperReturn) || l.cost-r.cost)[0];
      for (const s of best.segments) if (s.h && s.axis >= bottom) bottom = s.axis+48;
      used.push(...best.segments);
      for (const s of best.segments) reserveSegment(s.h,s.axis,s.lo,s.hi);
      const start = best.fork ?? a;
      path.setAttribute('d', `M${start.x} ${start.y}` + best.segments.map(s => (s.h ? ' H' : ' V') + s.end).join(''));
      const run = best.segments.filter(s => s.h).sort((l,r) => (r.hi-r.lo)-(l.hi-l.lo))[0];
      return {x:run ? (run.lo+run.hi)/2 : mid,y:run ? run.axis : (a.y+b.y)/2,fork:best.fork};
    };
  }

  function paint() {
    frame = undefined;
    labels = [];
    wireBounds = [];
    pendingLabels = [];
    metrics.font = '15px Greytower,system-ui';
    const nodes = getNodes();
    const scene = layer.getBoundingClientRect();
    for (const port of main.querySelectorAll('.rail .port,.interior-sockets .socket')) port.style.translate = '';
    const inside = main.querySelector('[data-interior]');
    if (inside) {
      const [root, ...names] = inside.id.slice(1).split('-');
      const node = names.reduce((n, name) => n.children.find(c => c.name === name), nodes[root]);
      const paths = document.createDocumentFragment();
      // Reset the previous paint's boundary layout before measuring sources.
      for (const pin of inside.querySelectorAll('.boundary-pin')) {
        pin.style.order = '';
        pin.style.marginTop = '';
      }
      const needsLabel = flow => !flow.from.startsWith('self.');
      const gap = node.flows.filter(needsLabel).reduce((width, flow) =>
        Math.max(width, Math.ceil(nameWidth(flow.variable)) + 48), 64);
      const loops = feedbackGroups(node.flows);
      const widestLoop = loopSide(Math.max(0,...Array.from(loops.values(),group => group.length)));
      inside.querySelector('.interior').style.setProperty('--wire-gap', Math.max(gap,widestLoop*2+20) + 'px');
      function anchor(ref, output) {
        const [owner, port] = ref.split('.');
        const id = owner === 'self' ? inside.id : inside.id + '-' + owner;
        const socket = inside.querySelector('[data-owner="' + id + '"][data-socket="' + port + '"]');
        const pin = socket?.querySelector('i');
        const target = pin ?? (socket?.checkVisibility() ? socket : inside.querySelector('[data-open="' + id + '"]'));
        const rect = target.getBoundingClientRect();
        return { x: (pin || socket?.checkVisibility() ? rect.x + rect.width / 2 : output ? rect.right : rect.left) - scene.left,
          y: rect.y + rect.height / 2 - scene.top };
      }
      // Within each lane, align actual ports even when cards have different heights
      // or a connection uses the second or third socket on a card.
      const components = inside.querySelector('.components');
      components.style.gridTemplateRows = '';
      components.style.paddingBottom = '';
      const lanes = new Map();
      for (const frame of inside.querySelectorAll('.components > .step-frame')) {
        const row = frame.style.gridRowStart;
        if (!lanes.has(row)) lanes.set(row, []);
        lanes.get(row).push(frame);
        frame.style.height = '';
        frame.style.alignSelf = 'start';
        frame.style.marginTop = '';
        frame.style.translate = '';
      }
      // Start from the compact card layout before fitting multi-source inputs.
      const framesByName = new Map([...lanes.values()].flat().map(f => [f.dataset.wireNode.slice(inside.id.length + 1), f]));
      for (const [name, frame] of [...framesByName].sort((a,b) => a[1].style.gridColumnStart - b[1].style.gridColumnStart)) {
        const ports = [...frame.querySelectorAll('.interior-sockets.in .socket')];
        const incoming = node.flows.filter(f => f.to.split('.')[0] === name && f.from.split('.')[0] !== name);
        // Keep boundary lanes clear of intermediate cards, and sort within
        // each group by the physical position of its sources.
        for (const boundary of [true,false]) {
          const sources = new Map(incoming.filter(f => f.from.startsWith('self.') === boundary)
            .map(f => [f.to.split('.')[1], anchor(f.from,true).y]));
          const sorted = ports.filter(p => sources.has(p.dataset.socket))
            .sort((a,b) => sources.get(a.dataset.socket)-sources.get(b.dataset.socket));
          let next = 0;
          for (let i = 0; i < ports.length; i++) {
            if (sources.has(ports[i].dataset.socket)) ports[i] = sorted[next++];
          }
        }
        const returnInputs = new Set((loops.get(name) ?? []).map(flow => flow.to.split('.')[1]));
        ports.sort((a,b) => Number(returnInputs.has(a.dataset.socket))-Number(returnInputs.has(b.dataset.socket)));
        ports.forEach((port,i) => { port.style.order = i; });
      }
      for (const frames of lanes.values()) {
        const offsets = new Map();
        for (const frame of frames.sort((a,b) => Number(a.style.gridColumnStart) - Number(b.style.gridColumnStart))) {
          const name = frame.dataset.wireNode.slice(inside.id.length + 1);
          const link = node.flows.find(f => f.to.split('.')[0] === name && offsets.has(f.from.split('.')[0]));
          const offset = link ? offsets.get(link.from.split('.')[0]) + anchor(link.from,true).y - anchor(link.to,false).y : 0;
          offsets.set(name, offset);
        }
        const top = Math.min(...offsets.values());
        const margins = Array.from(offsets.values(), offset => offset - top);
        frames.forEach((frame, i) => { frame.style.marginTop = margins[i] + 'px'; });
      }
      // Centre merges between their producers. Process each column in screen
      // order and reserve room for the next card when a merge moves down.
      const bottoms = new Map();
      // Stretching a receiver must not stretch the same grid row beneath
      // its producers. Keep their measured tracks and reserve column space below.
      components.style.gridTemplateRows = getComputedStyle(components).gridTemplateRows;
      const gridBounds = components.getBoundingClientRect();
      const ordered = [...framesByName].sort(([,a],[,b]) => a.style.gridColumnStart - b.style.gridColumnStart ||
        a.style.gridRowStart - b.style.gridRowStart);
      // Plan a shared row for each module input before fitting its receiver.
      // A feed that skips a column needs a clear lane past that column, even
      // if the source and destination could otherwise use the same height.
      const boundaryRows = new Map();
      for (const pin of inside.querySelectorAll('.boundary-pin.in')) {
        const ref = 'self.' + pin.dataset.socket;
        const targets = node.flows.filter(f => f.from === ref && framesByName.has(f.to.split('.')[0]));
        if (!targets.length) continue;
        const column = f => Number(framesByName.get(f.to.split('.')[0]).style.gridColumnStart);
        const last = Math.max(...targets.map(column));
        const far = targets.filter(f => column(f) === last);
        const ys = far.map(f => anchor(f.to,false).y+scene.top).sort((a,b) => a-b);
        const between = ordered.filter(([,frame]) => Number(frame.style.gridColumnStart)<last)
          .map(([,frame]) => frame.getBoundingClientRect());
        boundaryRows.set(ref,{far,between,wanted:ys[Math.floor(ys.length/2)],half:pin.getBoundingClientRect().height/2});
      }
      const reserved = [];
      for (const row of [...boundaryRows.values()].sort((a,b) => b.between.length-a.between.length || a.wanted-b.wanted)) {
        const choices = [row.wanted,...row.between.flatMap(r => [r.top-20,r.bottom+20]),
          ...reserved.flatMap(r => [r.y-r.half-row.half-6,r.y+r.half+row.half+6])];
        const fits = y => row.between.every(r => y <= r.top-16 || y >= r.bottom+16) &&
          reserved.every(r => Math.abs(y-r.y) >= row.half+r.half+4);
        row.y = choices.filter(fits).sort((a,b) => Math.abs(a-row.wanted)-Math.abs(b-row.wanted))[0];
        reserved.push(row);
      }
      const headroom = Math.max(0,...reserved.map(r => gridBounds.top+railPadding+socketRadius-r.y));
      for (const row of reserved) row.y += headroom;
      for (const [name, frame] of ordered) {
        const col = Number(frame.style.gridColumnStart);
        const rect = frame.getBoundingClientRect();
        const links = node.flows.filter(f => f.to.split('.')[0] === name &&
          Number(framesByName.get(f.from.split('.')[0])?.style.gridColumnStart) < col);
        const shifts = links.map(f => anchor(f.from,true).y - anchor(f.to,false).y).sort((a,b) => a-b);
        const middle = Math.floor(shifts.length/2);
        const ideal = shifts.length ? (shifts[middle] + shifts[Math.floor((shifts.length-1)/2)]) / 2 : headroom;
        const top = bottoms.get(col) ?? gridBounds.top;
        const rows = new Map();
        for (const f of links) {
          const port = f.to.split('.')[1];
          if (!rows.has(port)) rows.set(port,[]);
          rows.get(port).push(anchor(f.from,true).y + scene.top);
        }
        let boundaryTarget = false;
        for (const row of reserved) for (const f of row.far) {
          const [dest,port] = f.to.split('.');
          if (dest !== name) continue;
          if (!rows.has(port)) rows.set(port,[]);
          rows.get(port).push(row.y);
          boundaryTarget = true;
        }
        let cardTop = Math.max(top,rect.top+ideal);
        let height = rect.height;
        if (boundaryTarget || (rows.size > 1 && new Set(links.map(f => f.from.split('.')[0])).size > 1)) {
          // Each input can meet one producer row. Fan-in to the same socket
          // cannot be straightened by making the card taller.
          const targets = [...rows].map(([port,ys]) => {
            const center = anchor(name+'.'+port,false).y + scene.top;
            return ys.reduce((best,y) => Math.abs(y-center) < Math.abs(best-center) ? y : best);
          });
          const inset = socketRadius + railPadding;
          const first = Math.min(...targets)-inset, last = Math.max(...targets)+inset;
          height = Math.max(height,last-Math.max(first,top));
          cardTop = Math.max(top,Math.min(first,Math.max(cardTop,last-height)));
          frame.style.height = height+'px';
        }
        frame.style.translate = '0 ' + (cardTop-rect.top) + 'px';
        bottoms.set(col, cardTop+height+24+loopBelow(loops.get(name)?.length));
        // A long link may skip a column. Offer the receiver the nearest
        // unobstructed row, so the wire can finish its detour before that card.
        for (const f of links) {
          const [owner] = f.from.split('.');
          const port = f.to.split('.')[1];
          const sourceCol = Number(framesByName.get(owner).style.gridColumnStart);
          if (sourceCol+1 >= col || rows.get(port).length !== 1) continue;
          const between = ordered.filter(([,peer]) => {
            const c = Number(peer.style.gridColumnStart);
            return sourceCol < c && c < col;
          }).map(([,peer]) => peer.getBoundingClientRect());
          const [wanted] = rows.get(port);
          const clear = y => between.every(r => y <= r.top-16 || y >= r.bottom+16);
          if (clear(wanted)) continue;
          const inset = railPadding+socketRadius;
          const choices = between.flatMap(r => [r.top-20,r.bottom+20]).filter(y =>
            y >= cardTop+inset && y <= cardTop+height-inset && clear(y));
          choices.sort((a,b) => Math.abs(a-wanted)-Math.abs(b-wanted));
          if (choices.length) rows.set(port,[choices[0]]);
        }
        const rail = frame.querySelector('.interior-sockets.in');
        for (const f of node.flows) {
          const [source] = f.from.split('.'), [dest,port] = f.to.split('.');
          if (dest === name && (source === name || Number(framesByName.get(source)?.style.gridColumnStart)>col) && !rows.has(port))
            rows.set(port,[cardTop+height]);
        }
        if (rail) alignPorts(rail,[...rail.children],rows);
      }
      const gridBottom = gridBounds.bottom;
      components.style.paddingBottom = Math.max(0, ...Array.from(bottoms.values(), y => Math.ceil(y - 24 - gridBottom))) + 'px';
      // Move output sockets toward the final receiver positions as well.
      // Include forwarded outputs when positioning their boundary pins below.
      for (const [name,frame] of ordered) {
        const rows = new Map();
        for (const f of node.flows) {
          const [owner,port] = f.from.split('.');
          const dest = framesByName.get(f.to.split('.')[0]);
          if (owner !== name || !dest || Number(dest.style.gridColumnStart) <= Number(frame.style.gridColumnStart)) continue;
          if (!rows.has(port)) rows.set(port,[]);
          rows.get(port).push(anchor(f.to,false).y + scene.top);
        }
        const rail = frame.querySelector('.interior-sockets.out');
        if (rail) alignPorts(rail,[...rail.children],rows);
      }
      const boxes = [...framesByName].map(([name, frame]) => {
        const r = frame.getBoundingClientRect();
        return { name, left:r.left-scene.left, right:r.right-scene.left,
          top:r.top-scene.top, bottom:r.bottom-scene.top };
      });
      // Lay out inputs first so a forwarded module output can use the final
      // position of its source. Use CSS order without changing the Arctave model.
      for (const side of ['in','out']) {
        const input = side === 'in';
        const pins = [...inside.querySelectorAll('.boundary-pin.' + side)];
        for (const pin of pins) pin.style.marginTop = '';
        const targets = pins.map(pin => {
          const ref = 'self.' + pin.dataset.socket;
          const peers = node.flows.filter(f => input ? f.from === ref && !f.to.startsWith('self.') : f.to === ref)
            .map(f => anchor(input ? f.to : f.from, !input));
          const originX = anchor(ref,input).x;
          // At fan-out, prefer a clear horizontal connection, then minimize
          // the vertical travel to the remaining peers.
          const rows = peers.map(p => ({
            y:p.y,
            blocked:boxes.some(r => r.right > Math.min(originX,p.x)+2 && r.left < Math.max(originX,p.x)-2 &&
              p.y > r.top-2 && p.y < r.bottom+2),
            travel:peers.reduce((sum,q) => sum+Math.abs(p.y-q.y),0)
          }));
          const desired = boundaryRows.get(ref)?.y;
          rows.sort((a,b) => Number(a.blocked)-Number(b.blocked) ||
            (desired !== undefined ? Math.abs(a.y+scene.top-desired)-Math.abs(b.y+scene.top-desired) : 0) ||
            a.travel-b.travel || a.y-b.y);
          return { pin, ref, y: rows[0]?.y ?? Infinity };
        });
        targets.sort((a,b) => a.y - b.y);
        targets.forEach(({pin}, i) => { pin.style.order = i; });
        for (const {pin,ref,y} of targets) if (Number.isFinite(y)) {
          pin.style.marginTop = Math.max(0, y - anchor(ref,input).y) + 'px';
        }
      }
      obstaclesForLabels = boxes;
      const route = router(boxes,loops,anchor);
      for (const {index:i,flow,a,b} of routingOrder(node.flows,anchor)) {
        const path = document.createElementNS(ns, 'path');
        const showLabel = needsLabel(flow);
        const label = route(path, a, b, flow, showLabel ? flow.variable : null);
        const readOnly = inherited.has(flow.variable);
        if (readOnly) path.dataset.inherited = '';
        describe(path, flow.variable.description || (readOnly ? '外部输入，请在来源节点编辑变量' : ''));
        path.setAttribute('marker-end', 'url(#canvas-arrow)');
        path.dataset.owner = inside.id;
        path.dataset.flow = i;
        const [owner,port] = flow.from.split('.');
        path.dataset.wireSource = owner === 'self' ? inside.id : inside.id+'-'+owner;
        path.dataset.wireSocket = port;
        appendWire(paths, path, flow.variable, label, showLabel);
      }
      finishPaths(paths);
      markSelection();
      return;
    }
    const roots = new Map(nodes.map((node, i) => [node.name, { node, id: 'n' + i }]));
    const cards = new Map();
    for (const [name, {id}] of roots) {
      const panel = document.getElementById(id);
      if (panel.hidden) continue;
      const canvas = panel.querySelector('.canvas');
      canvas.style.removeProperty('--align-x');
      canvas.style.removeProperty('--align-y');
      const box = canvas.querySelector('.diagram>.box,.pair,.board');
      if (box) cards.set(name, { name, canvas, box, incoming: [], outgoing: [], connected: false });
    }
    const links = nodes.flatMap(n => n.canvasFlows ?? []);
    const loops = feedbackGroups(links);
    for (const f of links) {
      const source = cards.get(f.from.split('.')[0]), target = cards.get(f.to.split('.')[0]);
      if (!source || !target || source === target) continue;
      source.connected = target.connected = true;
      source.outgoing.push(target);
      target.incoming.push(f);
    }
    const connected = [...cards.values()].filter(c => c.connected);
    // In a feedback loop keep the direction carrying more wires forward.
    // Acyclic dependencies are always placed before their consumers.
    const pending = new Set(connected);
    while (pending.size) {
      let next, best = -Infinity;
      for (const card of pending) {
        const incoming = card.incoming.filter(f => pending.has(cards.get(f.from.split('.')[0]))).length;
        if (!incoming) { next = card; break; }
        const score = card.outgoing.filter(dest => pending.has(dest)).length - incoming;
        if (score > best) { next = card; best = score; }
      }
      next.col = Math.max(0,...next.incoming.map(f => (cards.get(f.from.split('.')[0]).col ?? -1)+1));
      pending.delete(next);
    }
    const occupied = [];
    function place(card, x, y) {
      const rect = card.box.getBoundingClientRect();
      const side = loopSide(loops.get(card.name)?.length), below = loopBelow(loops.get(card.name)?.length);
      for (const other of occupied.toSorted((a,b) => a.bottom-b.bottom)) {
        const sides = side+loopSide(loops.get(other.name)?.length)+32;
        const limit = other.bottom+loopBelow(loops.get(other.name)?.length)+32;
        if (x < other.right+sides && x+rect.width > other.left-sides &&
          y < limit && y+rect.height+below > other.top-32) y = limit;
      }
      card.canvas.style.setProperty('--align-x', (x - rect.left + scene.left) + 'px');
      card.canvas.style.setProperty('--align-y', (y - rect.top + scene.top) + 'px');
      occupied.push({name:card.name, left:x, right:x+rect.width, top:y, bottom:y+rect.height});
    }
    if (connected.length) {
      const columns = [];
      for (const card of connected) (columns[card.col] ??= []).push(card);
      let x = 72;
      const top = 88;
      for (const group of columns) {
        let y = top;
        for (const card of group) {
          const link = card.incoming.find(f => cards.get(f.from.split('.')[0]).col < card.col);
          if (link) {
            const a = endpoint(link.from,true), b = endpoint(link.to,false);
            if (a && b) y = Math.max(y, a.y - b.y + card.box.getBoundingClientRect().top - scene.top);
          }
          place(card, x, y);
          const rows = new Map();
          for (const f of card.incoming) {
            if (cards.get(f.from.split('.')[0]).col >= card.col) continue;
            const source = endpoint(f.from,true);
            if (!source) continue;
            const port = f.to.split('.')[1];
            if (!rows.has(port)) rows.set(port,[]);
            rows.get(port).push(source.y + scene.top);
          }
          const rail = card.canvas.querySelector('.diagram > .rail.in');
          for (const f of card.incoming) {
            const [source] = f.from.split('.'), [,port] = f.to.split('.');
            if (cards.get(source).col >= card.col && !rows.has(port)) rows.set(port,[card.box.getBoundingClientRect().bottom]);
          }
          if (rail) alignPorts(rail,[...rail.children],rows);
          y = occupied.at(-1).bottom + loopBelow(loops.get(card.name)?.length) + 64;
        }
        x += Math.max(...group.map(c => c.box.getBoundingClientRect().width)) + 200;
      }
    }
    for (const card of cards.values()) if (!card.connected) {
      const rect = card.box.getBoundingClientRect();
      place(card, rect.left - scene.left, rect.top - scene.top);
    }
    for (const card of connected) {
      const rows = new Map();
      for (const f of roots.get(card.name).node.canvasFlows ?? []) {
        const dest = cards.get(f.to.split('.')[0]);
        if (!dest || dest.col <= card.col) continue;
        const target = endpoint(f.to,false);
        if (!target) continue;
        const port = f.from.split('.')[1];
        if (!rows.has(port)) rows.set(port,[]);
        rows.get(port).push(target.y + scene.top);
      }
      const rail = card.canvas.querySelector('.diagram > .rail.out');
      if (rail) alignPorts(rail,[...rail.children],rows);
    }
    obstaclesForLabels = occupied;
    function endpoint(ref, output) {
      const [owner, name] = ref.split('.');
      const { node, id } = roots.get(owner);
      const panel = document.getElementById(id);
      if (panel.hidden) return;
      const rail = panel.querySelector('.port[data-owner="' + id + '"][data-port="' + name + '"] i');
      if (!rail?.checkVisibility()) return;
      const rect = rail.getBoundingClientRect();
      return { x: (output ? rect.left : rect.right) - scene.left, y: rect.y + rect.height / 2 - scene.top,
        id, name, port: node.ports.find(p => p.name === name) };
    }
    const paths = document.createDocumentFragment();
    const route = router(occupied,loops,endpoint);
    for (const {flow,a,b} of routingOrder(links,endpoint)) {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('marker-end', 'url(#canvas-arrow)');
      const variable = b.port.variable ? b : a;
      const position = route(path, a, b, flow, variable.port);
      path.dataset.owner = variable.id;
      path.dataset.port = variable.name;
      path.dataset.linkFrom = flow.from;
      path.dataset.linkTo = flow.to;
      path.dataset.wireSource = a.id;
      path.dataset.wireSocket = a.name;
      const label = variable.port.label ?? variable.name;
      describe(path, variable.port.description ?? label);
      appendWire(paths, path, variable.port, position);
    }
    finishPaths(paths);
    markSelection();
  }
  function schedule() {
    frame ??= requestAnimationFrame(paint);
  }
  const observer = new ResizeObserver(schedule);
  document.fonts.ready.then(schedule);
  main.addEventListener('toggle', schedule, true);
  return function update() {
    if (!layer.isConnected) main.prepend(layer);
    colorPorts(getNodes());
    for (const el of main.querySelectorAll('.linked')) el.classList.remove('linked');
    const roots = new Map(getNodes().map((node,i) => [node.name,'n'+i]));
    for (const node of main.querySelector('[data-interior]') ? [] : getNodes()) for (const flow of node.canvasFlows ?? []) {
      if ([flow.from, flow.to].some(ref => document.getElementById(roots.get(ref.split('.')[0])).hidden)) continue;
      for (const ref of [flow.from, flow.to]) {
        const [owner, port] = ref.split('.');
        const id = roots.get(owner);
        const panel = document.getElementById(id);
        for (const el of panel.querySelectorAll('[data-owner="'+id+'"]:is(.port[data-port="'+port+'"],.socket[data-socket="'+port+'"])')) el.classList.add('linked');
      }
    }
    observer.disconnect();
    observer.observe(main);
    for (const canvas of main.querySelectorAll('article:not([hidden]) .canvas')) observer.observe(canvas);
    schedule();
  };
}
