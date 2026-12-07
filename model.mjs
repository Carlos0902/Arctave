import { syncVariables } from './variables.mjs';

function unique(items, description) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item)) throw Error(description + ' 重名: ' + item);
    seen.add(item);
  }
}

export function compileNodes(components, path = '', inherited = new Map()) {
  unique(components.map(c => c.name), path + ' 节点');
  return components.map(c => {
    const location = path + '/' + c.name;
    const fail = message => { throw Error(location + ': ' + message); };
    unique(c.variables.map(v => v.name), location + ' 变量');
    const scope = new Map(inherited);
    for (const v of c.variables) {
      scope.set(v.name, { id: location + '/' + v.name, label: v.label, typeLabel: v.typeLabel, description: v.description?.text });
    }
    const ports = c.ports.map(({ name, direction, label, typeLabel, typeName, array, variable, description }) => {
      if (!variable) return { name, direction, label, typeLabel, type: typeName, array, description: description?.text };
      const definition = scope.get(variable);
      if (!definition) fail('未声明的变量 ' + variable);
      return { name: name ?? variable, direction, variable: definition.id, label: definition.label, typeLabel: definition.typeLabel, description: definition.description };
    });
    unique(ports.map(p => p.name), location + ' 端口');
    if (c.notes.length > 1) fail('仅允许一条备注');
    const children = compileNodes(c.children, location, scope);
    const orders = c.orders.map(o => o.names);
    // Preserve the sequence of steps in first-generation Arctave files.
    if (c.steps.length) {
      if (children.length || orders.length) fail('请将旧 step 转换为 node 后再混用');
      children.push(...c.steps.map((name, i) => ({
        name: 'Step' + (i + 1), note: name, ports: [], children: [], orders: [], flows: []
      })));
      orders.push(children.map(n => n.name));
    }
    const byName = new Map(children.map(n => [n.name, n]));
    if (c.branch) {
      if (!c.branch.event.trim()) fail('请填写分支事件');
      if (children.length !== 2 || !['true','false'].every(name => byName.has(name) && !byName.get(name).label))
        fail('分支节点需要固定的 true 和 false 子节点');
      if (orders.length || c.layout) fail('分支由事件结果选择，不能设置执行或排列顺序');
      if (c.flows.some(f => f.source.owner !== 'self' && f.target.owner !== 'self' && f.source.owner !== f.target.owner))
        fail('true 和 false 是互斥分支，不能互相连接');
    }
    if (c.layout) {
      unique(c.layout.names, location + ' 布局节点');
      if (c.layout.names.some(name => !byName.has(name))) fail('布局引用了未知节点');
    }
    if (byName.has('self')) fail('self 保留给当前节点');
    for (const name of orders.flat()) {
      if (!byName.has(name)) fail('未知的执行节点 ' + name);
    }
    const flows = compileFlows(c.flows, byName, ports, location, fail);
    return { name: c.name, label: c.label, kind: c.kind, trigger: c.trigger, note: c.notes[0], ports, children, orders, flows,
      ...(c.branch && { branchEvent: c.branch.event }),
      ...(c.layout && { displayOrder: c.layout.names }),
      ...(c.position && { position: { x: c.position.x, y: c.position.y } }),
      ...(c.stored.length && { storage: c.stored.map(item => item.value) }) };
  });
}

function compileFlows(flows, byName, ports, location, fail) {
  function resolve({ owner, port }, source) {
    const local = ports !== null && owner === 'self';
    const available = local ? ports : byName.get(owner)?.ports;
    const endpoint = available?.find(p => p.name === port);
    const label = owner + '.' + port;
    if (!endpoint) fail('未知端口 ' + label);
    const direction = local === source ? 'in' : 'out';
    if (endpoint.direction !== direction) fail('端口方向错误 ' + label);
    return { endpoint, label };
  }
  return flows.map(f => {
    const from = resolve(f.source, true);
    const to = resolve(f.target, false);
    if (from.endpoint.type && to.endpoint.type &&
        (from.endpoint.type !== to.endpoint.type || from.endpoint.array !== to.endpoint.array))
      fail('端口类型不匹配 ' + from.label + ' → ' + to.label);
    if (from.endpoint.variable && to.endpoint.variable && from.endpoint.variable !== to.endpoint.variable)
      fail('一条边只能传递一个变量 ' + from.label + ' → ' + to.label);
    const p = to.endpoint.variable ? to.endpoint : from.endpoint;
    return { from: from.label, to: to.label, variable: {
      id: p.variable ?? location + '/' + from.label,
      label: p.label ?? p.name, typeLabel: p.typeLabel ?? (p.type + (p.array ? '[]' : ''))
    } };
  });
}

export function compileDocument(components, links) {
  const nodes = compileNodes(components);
  const byName = new Map(nodes.map(node => [node.name, node]));
  const flows = compileFlows(links, byName, null, '', message => { throw Error(message); });
  for (const {from, to} of flows) {
    const source = byName.get(from.split('.')[0]);
    (source.canvasFlows ??= []).push({ from, to });
  }
  syncVariables(nodes);
  return nodes;
}
