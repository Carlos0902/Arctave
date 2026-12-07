// A connected group, including fan-out and shared Arctave declarations, carries one value.
export function variableNetwork(nodes) {
  const adjacent = new Map(), aliases = new Map(), inputs = new Set();
  function link(a, b) {
    if (!adjacent.has(a)) adjacent.set(a, []);
    if (!adjacent.has(b)) adjacent.set(b, []);
    adjacent.get(a).push(b);
    adjacent.get(b).push(a);
  }
  function visit(children, flows, self) {
    const byName = new Map(children.map(n => [n.name, n]));
    function endpoint(ref) {
      const [owner, name] = ref.split('.');
      const node = self && owner === 'self' ? self : byName.get(owner);
      return node.ports.find(p => p.name === name);
    }
    for (const f of flows) {
      const a = endpoint(f.from), b = endpoint(f.to);
      link(a, b);
      inputs.add(b);
      if (f.variable) link(a, f.variable);
    }
    for (const n of children) {
      for (const p of n.ports) {
        if (!p.variable) continue;
        if (aliases.has(p.variable)) link(p, aliases.get(p.variable));
        aliases.set(p.variable, p);
      }
      visit(n.children, n.flows, n);
    }
  }
  visit(nodes, nodes.flatMap(n => n.canvasFlows ?? []));
  const groups = new Map();
  for (const first of adjacent.keys()) {
    if (groups.has(first)) continue;
    const group = new Set([first]);
    for (const item of group) {
      groups.set(item, group);
      for (const peer of adjacent.get(item) ?? []) group.add(peer);
    }
  }
  return { groups, inputs };
}

export function syncVariables(nodes, edited, change) {
  const { groups, inputs } = variableNetwork(nodes);
  for (const group of edited ? [groups.get(edited) ?? new Set([edited])] : new Set(groups.values())) {
    const members = [...group];
    const source = members.find(p => p.variable) ?? members.find(p => p.direction && !inputs.has(p)) ?? members[0];
    const label = change?.label ?? source.label ?? source.name;
    const typeOf = p => p.typeLabel ?? (p.type + (p.array ? '[]' : ''));
    const typeLabel = change?.typeLabel ?? typeOf(source);
    const description = change?.description ?? source.description ?? members.find(p => p.description)?.description;
    for (const item of group) {
      if ((item.label ?? item.name) !== label) item.label = label;
      if (typeOf(item) !== typeLabel) item.typeLabel = typeLabel;
      if (description) item.description = description;
      else delete item.description;
    }
  }
}
