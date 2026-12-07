import { GrammarUtils } from 'langium';
import { parseArctave } from './arctave.mjs';

function visit(nodes, fn, parent = '') {
  for (const node of nodes) {
    const path = parent + '/' + node.name;
    fn(node, path);
    visit(node.children, fn, path);
  }
}

export function editorNodes(nodes) {
  visit(nodes, (node, path) => { node.origin = path; });
  return nodes;
}

// Apply edits against the original syntax tree, so unchanged statements and
// the whitespace and comments between them survive a canvas save.
export function writeArctave(source, nodes) {
  const original = parseArctave(source);
  const templates = new Map();
  visit(original.components, (node, path) => templates.set(path, node));
  const values = new Map();
  visit(nodes, node => {
    for (const port of node.ports) if (port.variable) values.set(port.variable, port);
  });
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const quote = JSON.stringify;
  const description = item => item.description ? ' @description(' + quote(item.description) + ')' : '';
  const portStatement = p => p.direction + ' ' + p.name + ' ' + quote(p.label ?? p.name) + ': ' + quote(p.typeLabel ?? (p.type + (p.array ? '[]' : ''))) + description(p) + ';';
  const flowStatement = f => 'flow ' + f.from + ' -> ' + f.to + ';';
  function apply(start, end, edits) {
    let result = source.slice(start, end);
    for (const [a, b, text] of edits.sort((a, b) => b[0] - a[0] || b[1] - a[1])) {
      result = result.slice(0, a - start) + text + result.slice(b - start);
    }
    return result;
  }
  function component(node, path, inherited, depth) {
    const old = templates.get(node.origin);
    const indent = '  '.repeat(depth);
    const storage = node.storage ?? [];
    const storedValue = value => '@data(' + quote(value) + ');';
    const position = node.position && '@position(' + node.position.x + ', ' + node.position.y + ');';
    const branch = node.branchEvent && '@branch(' + quote(node.branchEvent) + ');';
    if (!old) {
      const note = node.note === undefined ? '' : newline + indent + '  note ' + quote(node.note) + ';';
      const children = node.children.map(c => component(c, path + '/' + c.name, inherited, depth + 1));
      const body = [...node.ports.map(portStatement), ...children, ...node.orders.map(seq => 'order ' + seq.join(' -> ') + ';'), ...node.flows.map(flowStatement)];
      if (node.displayOrder?.length) body.push('@layout(' + node.displayOrder.join(', ') + ');');
      if (position) body.unshift(position);
      if (branch) body.unshift(branch);
      body.push(...storage.map(storedValue));
      return 'node ' + node.name + (node.label === undefined ? '' : ' ' + quote(node.label)) + ' {' + note +
        body.map(line => newline + indent + '  ' + line).join('') + newline + indent + '}';
    }
    const edits = [], extra = [];
    const replace = (token, text) => edits.push([token.offset, token.end, text]);
    const field = (obj, name) => GrammarUtils.findNodeForProperty(obj.$cstNode, name);
    if (node.branchEvent !== old.branch?.event) {
      if (old.branch) replace(old.branch.$cstNode, branch ?? '');
      else if (branch) extra.push(branch);
    }
    if (node.note !== old.notes[0]) {
      if (!old.notes.length) extra.push('note ' + quote(node.note) + ';');
      else if (node.note !== undefined) replace(field(old, 'notes'), quote(node.note));
      else {
        const keyword = GrammarUtils.findNodesForKeyword(old.$cstNode, 'note')[0];
        const end = GrammarUtils.findNodesForKeyword(old.$cstNode, ';').find(t => t.offset >= field(old, 'notes').end);
        edits.push([keyword.offset, end.end, '']);
      }
    }
    function editDescription(decl, item) {
      if ((decl.description?.text ?? '') === (item.description ?? '')) return;
      if (decl.description) replace(decl.description.$cstNode, description(item).trimStart());
      else {
        const end = decl.$cstNode.end - 1;
        edits.push([end, end, description(item)]);
      }
    }
    old.stored.forEach((entry, i) => {
      if (i >= storage.length) replace(entry.$cstNode, '');
      else if (storage[i] !== entry.value) replace(field(entry, 'value'), quote(storage[i]));
    });
    extra.push(...storage.slice(old.stored.length).map(storedValue));
    if (node.position?.x !== old.position?.x || node.position?.y !== old.position?.y) {
      if (old.position) replace(old.position.$cstNode, position ?? '');
      else if (position) extra.push(position);
    }
    if (node.name !== old.name) replace(field(old, 'name'), node.name);
    if (node.label !== old.label) {
      if (old.label !== undefined) replace(field(old, 'label'), quote(node.label));
      else {
        const pos = field(old, 'name').end;
        edits.push([pos, pos, ' ' + quote(node.label)]);
      }
    }
    const scope = new Map(inherited);
    for (const v of old.variables) {
      const id = path + '/' + v.name;
      scope.set(v.name, id);
      const info = values.get(id);
      if (info) editDescription(v, info);
      for (const key of ['label', 'typeLabel']) {
        if (info && v[key] !== info[key]) replace(field(v, key), quote(info[key]));
      }
    }
    const declarations = new Map(old.ports.map(p => [p.name ?? p.variable, p]));
    for (const port of node.ports) {
      const decl = declarations.get(port.name);
      declarations.delete(port.name);
      if (!decl) {
        extra.push(portStatement(port));
        continue;
      }
      if (!port.variable && (decl.variable || decl.direction !== port.direction)) {
        replace(decl.$cstNode, portStatement(port));
      } else if (port.variable) {
        if (scope.get(decl.variable) === port.variable) continue;
        let alias = [...scope].find(([, id]) => id === port.variable)?.[0];
        if (!alias) {
          alias = decl.variable;
          while (scope.has(alias)) alias += '_';
          scope.set(alias, port.variable);
          extra.push('var ' + alias + ' ' + quote(port.label) + ': ' + quote(port.typeLabel) + description(port) + ';');
        }
        if (alias !== decl.variable) replace(field(decl, 'variable'), alias);
      } else {
        editDescription(decl, port);
        if (port.label !== decl.label) {
          if (decl.label !== undefined) replace(field(decl, 'label'), quote(port.label));
          else {
            const pos = field(decl, 'name').end;
            edits.push([pos, pos, ' ' + quote(port.label)]);
          }
        }
        const originalType = decl.typeLabel ?? (decl.typeName + (decl.array ? '[]' : ''));
        if (port.typeLabel !== undefined && port.typeLabel !== originalType) {
          const token = field(decl, 'typeLabel') ?? field(decl, 'typeName');
          edits.push([token.offset, field(decl, 'array')?.end ?? token.end, quote(port.typeLabel)]);
        }
      }
    }
    for (const decl of declarations.values()) replace(decl.$cstNode, '');
    for (const child of old.children) {
      const next = node.children.find(c => c.name === child.name);
      replace(child.$cstNode, next ? component(next, path + '/' + next.name, scope, depth + 1) : '');
    }
    const keepSteps = old.steps.length > 0 && old.steps.length === node.children.length &&
      node.children.every((child, i) => child.name === 'Step' + (i + 1) && child.note === old.steps[i] &&
        child.label === undefined && !child.children.length && !child.ports.length && !child.storage?.length) &&
      JSON.stringify(node.orders) === JSON.stringify([node.children.map(child => child.name)]);
    for (const keyword of keepSteps ? [] : GrammarUtils.findNodesForKeyword(old.$cstNode, 'step')) {
      const value = GrammarUtils.findNodesForProperty(old.$cstNode, 'steps').find(t => t.offset > keyword.offset);
      const end = GrammarUtils.findNodesForKeyword(old.$cstNode, ';').find(t => t.offset >= value.end);
      edits.push([keyword.offset, end.end, '']);
    }
    for (const child of keepSteps ? [] : node.children.filter(c => !old.children.some(o => o.name === c.name))) {
      extra.push(component(child, path + '/' + child.name, scope, depth + 1));
    }
    if (!keepSteps) node.orders.forEach((seq, i) => {
      if (JSON.stringify(old.orders[i]?.names) === JSON.stringify(seq)) return;
      const text = 'order ' + seq.join(' -> ') + ';';
      if (old.orders[i]) replace(old.orders[i].$cstNode, text);
      else extra.push(text);
    });
    for (const order of old.orders.slice(node.orders.length)) replace(order.$cstNode, '');
    const implicit = [...new Set([...node.orders.flat(), ...node.children.map(c => c.name)])];
    const layout = node.displayOrder ?? implicit;
    if (JSON.stringify(layout) !== JSON.stringify(old.layout?.names ?? implicit)) {
      const statement = layout.length ? '@layout(' + layout.join(', ') + ');' : '';
      if (old.layout) replace(old.layout.$cstNode, statement);
      else if (statement) extra.push(statement);
    }
    for (const flow of old.flows) {
      if (!node.flows.some(f => f.from === flow.source.owner + '.' + flow.source.port &&
        f.to === flow.target.owner + '.' + flow.target.port)) replace(flow.$cstNode, '');
    }
    for (const flow of node.flows) {
      if (!old.flows.some(f => flow.from === f.source.owner + '.' + f.source.port &&
        flow.to === f.target.owner + '.' + f.target.port)) extra.push(flowStatement(flow));
    }
    if (extra.length) {
      const pos = old.$cstNode.end - 1;
      edits.push([pos, pos, newline + extra.map(s => indent + '  ' + s).join(newline) + newline + indent]);
    }
    return apply(old.$cstNode.offset, old.$cstNode.end, edits);
  }
  const roots = new Map(nodes.map(n => [n.name, n]));
  const serialize = n => component(n, '/' + n.name, new Map(), 0);
  const edits = original.components.map(c => {
    const node = roots.get(c.name);
    roots.delete(c.name);
    return [c.$cstNode.offset, c.$cstNode.end, node ? serialize(node) : ''];
  });
  const links = new Set(nodes.flatMap(n => (n.canvasFlows ?? []).map(flowStatement)));
  for (const f of original.flows) {
    const key = flowStatement({ from: f.source.owner + '.' + f.source.port, to: f.target.owner + '.' + f.target.port });
    if (!links.delete(key)) edits.push([f.$cstNode.offset, f.$cstNode.end, '']);
  }
  let result = apply(0, source.length, edits);
  const additions = Array.from(roots.values(), serialize).concat([...links]);
  if (additions.length) {
    if (result && !result.endsWith('\n')) result += newline;
    result += additions.join(newline) + newline;
  }
  return result;
}
