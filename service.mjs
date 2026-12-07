import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, unlinkSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

function listen(server, address) {
  return new Promise((resolve, reject) => {
    function failed(error) {
      server.off('listening', ready);
      reject(error);
    }
    function ready() {
      server.off('error', failed);
      resolve();
    }
    server.once('error', failed);
    server.once('listening', ready);
    server.listen(address);
  });
}

// The supervisor owns the control socket. The worker owns the HTTP listener.
// A Windows named pipe disappears when its owning process exits.
function controlAddress(root) {
  const identity = [userInfo().username, homedir(), import.meta.url, root].join('\n');
  const key = 'arctave-' + createHash('sha256').update(identity).digest('hex').slice(0, 32);
  if (process.platform === 'win32') return '\\\\.\\pipe\\' + key;
  const directory = join(homedir(), '.arctave');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return join(directory, key + '.sock');
}

function requestStop(address) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(address);
    socket.setTimeout(6000, () => socket.destroy(Error('旧编辑器未能及时释放端口')));
    socket.on('connect', () => socket.write('restart\n'));
    socket.once('error', reject);
    socket.once('close', resolve);
  });
}

export async function supervise(root) {
  const address = controlAddress(root);
  let worker, stopping = false, retry;
  const waiters = new Set();
  function stop() {
    if (stopping) return;
    stopping = true;
    clearTimeout(retry);
    if (worker?.connected) {
      worker.send('stop', () => {});
      const deadline = setTimeout(() => worker?.kill('SIGKILL'), 3000);
      deadline.unref();
    } else if (!worker) finish();
  }
  function finish() {
    control.close();
    for (const socket of waiters) socket.end();
  }
  const control = createServer(socket => {
    socket.on('error', () => {});
    socket.setEncoding('utf8');
    socket.setTimeout(6500, () => socket.destroy());
    let line = '';
    socket.on('data', data => {
      line += data;
      if (line === 'restart\n') {
        waiters.add(socket);
        stop();
      } else if (!'restart\n'.startsWith(line)) socket.destroy();
    });
    socket.once('close', () => waiters.delete(socket));
  });
  for (let attempt = 0; ; attempt++) {
    try {
      await listen(control, address);
      break;
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || attempt >= 8) throw error;
      try { await requestStop(address); }
      catch (e) {
        if (!['ENOENT','ECONNREFUSED','EPIPE','ECONNRESET'].includes(e.code)) throw e;
        if (e.code === 'ECONNREFUSED' && process.platform !== 'win32') {
          try { unlinkSync(address); } catch (ex) { if (ex.code !== 'ENOENT') throw ex; }
        }
      }
      await delay(80);
    }
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let failures = 0;
  function launch() {
    const started = Date.now();
    const child = fork(new URL('./editor.mjs', import.meta.url), [root, '--arctave-worker'], { windowsHide: true });
    worker = child;
    let monitor;
    child.once('message', ({ port }) => {
      let missed = 0;
      monitor = setInterval(async () => {
        try {
          const response = await fetch('http://127.0.0.1:' + port + '/health', { signal: AbortSignal.timeout(2000), redirect: 'error' });
          const health = await response.json();
          if (response.ok && health.service === 'arctave-editor' && health.pid === child.pid) {
            missed = 0;
            return;
          }
        } catch { /* A timeout also counts as a missed health check. */ }
        if (++missed >= 3 && !stopping && worker === child) {
          console.error('Arctave 编辑器连续三次未响应健康检查，正在重启…');
          child.kill('SIGKILL');
        }
      }, 5000);
    });
    worker.on('error', e => console.error('Arctave 服务进程错误：' + e.message));
    worker.once('close', code => {
      clearInterval(monitor);
      worker = undefined;
      if (stopping) return finish();
      if (Date.now() - started > 30000) failures = 0;
      if (code === 2 || ++failures > 4) {
        console.error('Arctave 服务启动失败，已停止重试');
        process.exitCode = 1;
        return stop();
      }
      console.error('Arctave 服务意外退出，正在重新启动…');
      retry = setTimeout(launch, failures * 300);
    });
  }
  launch();
}

export async function serve(server, preferred) {
  let stopping = false;
  function stop() {
    if (stopping) return;
    stopping = true;
    if (process.connected) process.disconnect();
    const deadline = setTimeout(() => process.exit(0), 2500);
    deadline.unref();
    if (server.listening) server.close();
  }
  if (process.send) {
    process.on('disconnect', stop);
    process.on('message', message => { if (message === 'stop') stop(); });
    if (!process.connected) return stop();
  }
  // Bind directly so another process cannot take the port between probe and listen.
  for (let i = 0; !stopping; i++) {
    const port = preferred && i < 10 && preferred + i <= 65535 ? preferred + i : 0;
    try { await listen(server, { host: '127.0.0.1', port }); }
    catch (error) {
      if (port && ['EADDRINUSE', 'EACCES'].includes(error.code)) continue;
      throw error;
    }
    if (stopping) { server.close(); return; }
    const actual = server.address().port;
    if (process.connected) process.send({ port: actual }, () => {});
    if (preferred && actual !== preferred) console.error('端口 ' + preferred + ' 不可用，已切换到 ' + actual);
    console.log('Arctave 编辑器 http://127.0.0.1:' + actual);
    return;
  }
}
