#!/usr/bin/env node
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, renameSync, rmSync, realpathSync, lstatSync, linkSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArctave } from './arctave.mjs';
import { editorNodes, writeArctave } from './source-writer.mjs';
import { render, greytower } from './viewer.mjs';
import { serve, supervise } from './service.mjs';

const root = realpathSync(resolve(process.argv[2] ?? fileURLToPath(new URL('./examples/', import.meta.url))));
const port = Number(process.env.PORT ?? 4173);
const revision = source => createHash('sha256').update(source).digest('hex');
const recentKey = 'arctave-recent:' + revision(root);

function list(dir = root, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const name = prefix + entry.name;
    if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules')
      return list(join(dir, entry.name), name + '/');
    return entry.isFile() && /\.arctave$/i.test(entry.name) ? [name] : [];
  }).sort();
}
function writeSource(path, source, create = false) {
  parseArctave(source);
  const temp = path + '.' + randomUUID();
  try {
    writeFileSync(temp, source, { flag: 'wx' });
    if (create) linkSync(temp, path);
    else renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
function destination(input) {
  if (typeof input !== 'string') throw Error('请输入文件名');
  let name = input.trim().replaceAll('\\', '/');
  if (!name || name.endsWith('/')) throw Error('请输入文件名');
  if (!name.toLowerCase().endsWith('.arctave')) name += '.arctave';
  else name = name.slice(0, -'.arctave'.length) + '.arctave';
  const parts = name.split('/');
  if (parts.some(p => !p || p.startsWith('.') || /[<>:"|?*\x00-\x1f]/.test(p) ||
    /[ .]$/.test(p) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p) || p.toLowerCase() === 'node_modules'))
    throw Error('请输入工作目录内的有效文件名');
  let dir = root;
  for (const part of parts.slice(0, -1)) {
    dir = join(dir, part);
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw Error('目标文件夹不存在');
  }
  return name;
}
const server = createServer(async (req, res) => {
  function send(status, body, type = 'text/plain') {
    res.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
    res.end(body);
  }
  try {
    const address = server.address().port;
    if (!['localhost:' + address, '127.0.0.1:' + address].includes(req.headers.host))
      return send(403, '仅支持本机访问');
    const origin = 'http://' + req.headers.host;
    const url = new URL(req.url, origin);
    if (req.method === 'GET' && url.pathname === '/assets/greytower.woff2') {
      res.writeHead(200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'private, max-age=86400' });
      return res.end(greytower);
    }
    if (req.method === 'GET' && url.pathname === '/health')
      return send(200, JSON.stringify({ service: 'arctave-editor', pid: process.pid }), 'application/json');
    if (req.method === 'GET' && url.pathname === '/browser-files.mjs') {
      return send(200, readFileSync(new URL('./browser-files.mjs', import.meta.url), 'utf8'), 'text/javascript');
    }
    if (req.method === 'GET' && url.pathname === '/picked') {
      return send(200, '<!doctype html><meta charset="utf-8"><title>Arctave 本地编辑器</title><p id="load-status">正在读取文件…</p><a href="/workspace">返回编辑器</a><script type="module">import {loadPicked} from "/browser-files.mjs";loadPicked()</script>', 'text/html');
    }
    const files = list();
    if (req.method === 'GET' && url.pathname === '/files')
      return send(200, JSON.stringify({ folder: basename(root) || root, files }), 'application/json');
    if (url.pathname === '/' && req.method === 'GET') {
      const choices = files.map(file => '/edit?file=' + encodeURIComponent(file));
      return send(200, `<!doctype html><meta charset="utf-8"><title>Arctave 本地编辑器</title><script>
        const choices = ${JSON.stringify(choices).replaceAll('<', '\\u003c')};
        let next = choices[0] || '/workspace';
        try {
          const last = localStorage.getItem(${JSON.stringify(recentKey)});
          if (last) next = choices.includes(last) || /^\\/picked\\?id=[a-f0-9-]{36}$/.test(last) ? last : '/workspace';
        } catch {}
        location.replace(next);
      </script>`, 'text/html');
    }
    const file = url.searchParams.get('file');
    const path = files.includes(file) ? join(root, file) : null;
    if (req.method === 'GET' && url.pathname === '/workspace')
      return send(200, render([], { file: null, recentKey }), 'text/html');
    if (req.method === 'GET' && url.pathname === '/edit') {
      if (!path) return send(404, '找不到该 Arctave 文件，请从编辑器重新打开');
      const source = readFileSync(path, 'utf8');
      const nodes = editorNodes(parseArctave(source).nodes);
      return send(200, render(nodes, { file, name: file, recentKey,
        source, revision: revision(source) }), 'text/html');
    }
    if (req.method !== 'POST' || !['/render-picked', '/validate', '/serialize', '/save', '/new', '/save-as', '/export'].includes(url.pathname)) return send(404, '未知请求');
    if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
      return send(403, '请从本地编辑器保存');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16 * 1024 * 1024) return send(413, '文件过大');
      chunks.push(chunk);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (url.pathname === '/render-picked' || url.pathname === '/validate') {
      const parsed = parseArctave(data.source);
      if (url.pathname === '/validate') return send(200, 'OK');
      return send(200, render(editorNodes(parsed.nodes), { file: data.name, name: data.name, recentKey,
        picked: data.key, source: data.source, revision: revision(data.source) }), 'text/html');
    }
    if (url.pathname === '/serialize') {
      const source = writeArctave(data.source, data.nodes);
      parseArctave(source);
      return send(200, JSON.stringify({ source, revision: revision(source) }), 'application/json');
    }
    if (url.pathname === '/new' || url.pathname === '/save-as') {
      const name = destination(data.name);
      const source = url.pathname === '/new'
        ? 'node Root ' + JSON.stringify(name.split('/').pop().slice(0, -'.arctave'.length)) + ' {\n}\n'
        : writeArctave(data.source, data.nodes);
      writeSource(join(root, name), source, true);
      return send(201, JSON.stringify({ file: name }), 'application/json');
    }
    if (url.pathname === '/export') {
      const source = writeArctave(data.source, data.nodes);
      return send(200, render(parseArctave(source).nodes), 'text/html');
    }
    if (!path) return send(404, '找不到该 Arctave 文件');
    const current = readFileSync(path, 'utf8');
    if (data.revision !== revision(current)) return send(409, '磁盘上的文件已更改。请保留当前页面，在新标签页打开最新版本核对修改。');
    const source = writeArctave(data.source, data.nodes);
    writeSource(path, source);
    send(200, JSON.stringify({ revision: revision(source) }), 'application/json');
  } catch (error) {
    if (error.code === 'EEXIST') return send(409, '同名 Arctave 文件已存在，请换一个名称');
    send(error.code ? 500 : 400, error.message);
  }
});
try {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('PORT 必须是 0 到 65535 之间的整数');
  if (port === 0 || (process.send && process.argv[3] === '--arctave-worker')) await serve(server, port);
  else await supervise(root);
} catch (error) {
  console.error('无法启动 Arctave 编辑器：' + error.message);
  process.exitCode = 2;
  if (process.connected) process.disconnect();
}
