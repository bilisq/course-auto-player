// 极简 CDP 客户端：用 Node 24 内置 WebSocket，零依赖
// 用法:
//   node cdp.js targets
//   node cdp.js goto <url>
//   node cdp.js eval "<js 表达式>"
//   node cdp.js evalfile <文件路径>
const http = require('http');

const PORT = Number(process.env.CAP_PORT) || 9222;

function httpGet(path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path }, (res) => {
      let d = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (d += c));
      res.on('end', () => resolve(d));
    }).on('error', reject);
  });
}

async function pageTarget(createUrl) {
  const list = JSON.parse(await httpGet('/json/list'));
  const pages = list.filter((t) => t.type === 'page');
  if (pages.length) return pages[0];
  throw new Error('没有可用的页面目标');
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let id = 0;
    ws.onopen = () => resolve({
      send(method, params = {}) {
        const mid = ++id;
        ws.send(JSON.stringify({ id: mid, method, params }));
        return new Promise((res, rej) => {
          pending.set(mid, { res, rej });
          setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); rej(new Error('timeout: ' + method)); } }, 30000);
        });
      },
      close() { try { ws.close(); } catch (e) {} },
    });
    ws.onerror = (e) => reject(new Error('WebSocket 连接失败'));
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(JSON.stringify(msg.error)));
        else res(msg.result);
      }
    };
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const [cmd, ...rest] = process.argv.slice(2);

  if (cmd === 'targets') {
    const list = JSON.parse(await httpGet('/json/list'));
    list.forEach((t) => console.log(`[${t.type}] ${t.title}\n        ${t.url}`));
    return;
  }

  const target = await pageTarget();
  const c = await connect(target.webSocketDebuggerUrl);

  try {
    if (cmd === 'goto') {
      const url = rest[0];
      await c.send('Page.enable');
      await c.send('Page.navigate', { url });
      await sleep(3000);
      const r = await c.send('Runtime.evaluate', { expression: 'location.href', returnByValue: true });
      console.log('已跳转 →', r.result.value);
      return;
    }

    if (cmd === 'eval' || cmd === 'evalfile') {
      let expr;
      if (cmd === 'evalfile') {
        expr = require('fs').readFileSync(rest[0], 'utf8');
      } else {
        expr = rest.join(' ');
      }
      const r = await c.send('Runtime.evaluate', {
        expression: expr,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      });
      if (r.exceptionDetails) {
        console.error('执行异常:', JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails, null, 2));
        process.exitCode = 1;
      } else {
        const v = r.result.value;
        console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
      }
      return;
    }

    console.log('未知命令。可用: targets | goto <url> | eval <js> | evalfile <path>');
  } finally {
    c.close();
  }
})().catch((e) => {
  console.error('错误:', e.message);
  process.exit(1);
});
