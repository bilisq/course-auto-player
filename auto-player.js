// 课件自动连播 —— CDP 驱动版
// 通过 Chrome 调试协议在页面里执行 JS，不依赖注入、不受页面刷新影响。
//
// 用法：
//   node auto-player.js detect            只看当前课件识别结果
//   node auto-player.js run               开始连播
//   node auto-player.js pager             只测翻页（把当前 PPT 翻到底）
//
// 前置：Chrome 需以 --remote-debugging-port=9222 启动（见 启动Chrome.bat）
const http = require('http');
const PORT = Number(process.env.CAP_PORT) || 9222;

const CFG = {
  pageWaitMs: 900,
  lessonWaitMs: 2500,
  maxLessons: 200,
  maxPages: 200,
  switchTries: 3,
  minVideoArea: 30000,   // 视频元素至少这么大才算"正片"，过滤广告小窗
  minVideoDuration: 60,  // 至少这么长才算课程视频（秒）
  settleMs: 3000,        // 播放结束后停留多久再切页，留给平台同步进度
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 本轮最多处理多少节（可用 CAP_MAX 环境变量或命令行参数覆盖）
if (Number(process.env.CAP_MAX) > 0) CFG.maxLessons = Number(process.env.CAP_MAX);

// 播完后停留多久（毫秒），可用 CAP_SETTLE 覆盖；设 0 关闭
if (process.env.CAP_SETTLE !== undefined && !Number.isNaN(Number(process.env.CAP_SETTLE))) {
  CFG.settleMs = Math.max(0, Number(process.env.CAP_SETTLE));
}

const TYPE_NAMES = { video: '视频', ppt: '翻页课件', single: '单图课件', unsupported: '不支持预览', unknown: '未识别' };

// ---------------- CDP 基础 ----------------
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

async function pageTarget() {
  const list = JSON.parse(await httpGet('/json/list'));
  const pages = list.filter((t) => t.type === 'page' && !t.url.startsWith('devtools://') && t.url !== 'about:blank');
  if (!pages.length) throw new Error('浏览器里没有可用页面');

  // 只认课件页；其他页面直接报错，避免把课程大纲页当成课件
  const courseware = pages.find((t) => /courseware\?id=/.test(t.url));
  if (courseware) return courseware;

  throw new Error(
    '没有找到正在打开的课件页。\n' +
    '  请先在浏览器里点开一个具体课件（地址要包含 courseware?id=），再运行。\n' +
    '  当前打开的页面：\n    ' + pages.map((t) => t.url.slice(0, 70)).join('\n    ')
  );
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
          setTimeout(() => {
            if (pending.has(mid)) { pending.delete(mid); rej(new Error('timeout ' + method)); }
          }, 30000);
        });
      },
      close() { try { ws.close(); } catch (e) {} },
    });
    ws.onerror = () => reject(new Error('WS 连接失败'));
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
      }
    };
  });
}

/** 在页面里执行表达式并返回结果（每次重连，抗刷新） */
async function evalPage(expression, { awaitPromise = false } = {}) {
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const t = await pageTarget();
      const c = await connect(t.webSocketDebuggerUrl);
      try {
        const r = await c.send('Runtime.evaluate', {
          expression,
          returnByValue: true,
          awaitPromise,
          userGesture: true,
        });
        if (r.exceptionDetails) {
          throw new Error('页面异常: ' + JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails));
        }
        return r.result.value;
      } finally {
        c.close();
      }
    } catch (e) {
      lastErr = e;
      await sleep(600);
    }
  }
  throw lastErr;
}

// ---------------- 页面内脚本 ----------------
const PRELUDE = `
  const __norm = (s) => String(s).replace(/\\s+/g, ' ').trim();
  const __findBtn = (txt) => [...document.querySelectorAll('button')].find((b) => __norm(b.textContent) === txt);
  const __pager = () => {
    // 第 1 页没有「上一页」，最后一页没有「下一页」，
    // 所以不能要求两者都在：只要容器里出现 N / M 就算，并优先靠近翻页按钮的那个。
    const cands = [];
    for (const e of document.querySelectorAll('*')) {
      const t = __norm(e.textContent);
      if (t.length > 40) continue;
      const m = t.match(/(\\d{1,3})\\s*\\/\\s*(\\d{1,3})/);
      if (!m) continue;
      const cur = +m[1];
      const total = +m[2];
      if (!(total > 0 && cur >= 0 && cur <= total)) continue;
      const hasNav = t.includes('上一页') || t.includes('下一页');
      cands.push({ cur, total, hasNav, size: e.querySelectorAll('*').length });
    }
    if (!cands.length) return null;
    cands.sort((a, b) => (b.hasNav - a.hasNav) || (a.size - b.size));
    return { cur: cands[0].cur, total: cands[0].total };
  };
  const __mainVideo = () => {
    const vs = [...document.querySelectorAll('video')];
    for (const v of vs) {
      const r = v.getBoundingClientRect();
      const area = r.width * r.height;
      if (area < ${CFG.minVideoArea}) continue;
      // duration 未就绪时是 NaN/null，不能因此判定"没有视频"
      const d = isFinite(v.duration) && v.duration > 0 ? v.duration : null;
      return {
        duration: d === null ? null : Math.round(d * 10) / 10,
        currentTime: Math.round(v.currentTime * 10) / 10,
        ended: v.ended,
        paused: v.paused,
        readyState: v.readyState,
        area: Math.round(area),
      };
    }
    return null;
  };
  const __bigImage = () => {
    // 单图课件：没有 video、没有翻页按钮，但正文区有一张够大的图。
    // 门槛按"面积"判断更稳：课件图常见 600~1000 宽，高度可能只有 200 多。
    const imgs = [...document.querySelectorAll('img')];
    let best = null;
    for (const img of imgs) {
      const r = img.getBoundingClientRect();
      if (r.width < 300 || r.height < 120) continue;
      const area = r.width * r.height;
      if (area < 60000) continue;
      if (r.bottom < 0 || r.top > innerHeight) continue;
      if (!best || area > best.area) {
        best = { area: Math.round(area), size: Math.round(r.width) + 'x' + Math.round(r.height) };
      }
    }
    return best;
  };
  const __unsupported = () => {
    // 平台自己放不出来的格式（典型是 swf/Flash），正文会写明
    const t = __norm((document.body && document.body.innerText) || '');
    if (/swf\\s*类型文件不支持预览|不支持预览|无法预览/.test(t)) return '不支持预览';
    return null;
  };
  const __lessonId = () => {
    try { return new URL(location.href).searchParams.get('id') || location.pathname; }
    catch (e) { return location.href; }
  };
  const __nextLesson = () => {
    const cands = [...document.querySelectorAll('a,button,div,span')];
    return cands.find((e) => __norm(e.textContent).startsWith('下一个课件')) || null;
  };
`;

async function detect() {
  const expr = `(() => {
    ${PRELUDE}
    const pager = __pager();
    const btn = __findBtn('下一页');
    const video = __mainVideo();
    const image = __bigImage();
    const unsupported = __unsupported();
    let kind = 'unknown';
    if (pager) kind = 'ppt';
    else if (video) kind = 'video';
    else if (unsupported) kind = 'unsupported';
    else if (image) kind = 'single';
    const nl = __nextLesson();
    return JSON.stringify({
      kind, pager,
      hasNextPageBtn: !!btn,
      video,
      image,
      unsupported,
      id: __lessonId(),
      hasNextLesson: !!nl,
      nextLessonText: nl ? __norm(nl.textContent).slice(0, 30) : null,
    });
  })()`;
  const raw = await evalPage(expr);
  return JSON.parse(raw);
}

// ---------------- 翻到末页 ----------------
async function pptToLast() {
  let stuck = 0;
  let clicks = 0;
  for (let i = 0; i < CFG.maxPages; i++) {
    const st = await detect();
    if (!st.pager) { log('⚠ 页码读取失败'); return 'no-pager'; }
    if (st.pager.cur >= st.pager.total) {
      log(`  到末页 ${st.pager.cur}/${st.pager.total}（共翻 ${clicks} 次）`);
      return 'last';
    }
    if (!st.hasNextPageBtn) {
      log('  「下一页」按钮不存在，视为末页');
      return 'last';
    }
    const before = st.pager.cur;
    await evalPage(`(() => { ${PRELUDE} const b = __findBtn('下一页'); if (b) b.click(); return 1; })()`);
    clicks++;
    await sleep(CFG.pageWaitMs);
    const after = await detect();
    if (after.pager && after.pager.cur === before) {
      stuck++;
      log(`  页码没动（仍 ${after.pager.cur}）第 ${stuck} 次`);
      if (stuck >= 3) return 'stuck';
    } else {
      stuck = 0;
      if (after.pager) log(`  翻页 → ${after.pager.cur}/${after.pager.total}`);
    }
  }
  return 'max';
}

// ---------------- 等待视频播完 ----------------
const PLAY_JS = `(() => {
  const v = document.querySelector('video');
  if (v && v.paused) { try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
  return 1;
})()`;

async function waitVideoEnd() {
  const start = Date.now();
  let lastLog = 0;
  let tries = 0;
  for (;;) {
    const st = await detect();
    const v = st.video;
    if (!v) {
      log('  视频元素消失');
      return 'gone';
    }

    // 元数据还没就绪：等它，不要调 load()
    if (v.duration === null) {
      tries++;
      if (tries === 1) log('  ⏳ 等待视频加载（时长未就绪）…');
      if (tries > 120) { log('  ⚠ 等了 2 分钟仍未就绪，放弃'); return 'timeout'; }
      await sleep(1000);
      continue;
    }

    if (v.ended || v.currentTime >= v.duration - 1) {
      log(`  视频播完（${v.currentTime}/${v.duration}s）`);
      return 'ended';
    }

    if (v.paused) {
      await evalPage(PLAY_JS);
      await sleep(800);
      continue;
    }

    if (Date.now() - lastLog > 30000) {
      lastLog = Date.now();
      const el = Math.round((Date.now() - start) / 1000);
      log(`  ⏳ ${Math.floor(v.currentTime)}/${Math.floor(v.duration)}s（已等 ${el}s）`);
    }
    await sleep(1000);
  }
}

// ---------------- 切换课件 ----------------
async function switchLesson() {
  const before = await evalPage(`(() => { ${PRELUDE} return __lessonId(); })()`);
  for (let attempt = 1; attempt <= CFG.switchTries; attempt++) {
    await evalPage(`(() => {
      ${PRELUDE}
      const nl = __nextLesson();
      if (!nl) return 'no-link';
      nl.scrollIntoView({ block: 'center' });
      const target = nl.tagName === 'A' ? nl : (nl.closest('a') || nl);
      target.click();
      return 'clicked';
    })()`);
    for (let w = 0; w < 12; w++) {
      await sleep(500);
      const now = await evalPage(`(() => { ${PRELUDE} return __lessonId(); })()`);
      if (now !== before) {
        log(`  ✓ 已切换（第 ${attempt} 次）→ ${String(now).slice(0, 8)}`);
        await sleep(CFG.lessonWaitMs);
        return true;
      }
    }
    log(`  第 ${attempt} 次点击后 URL 未变`);
  }
  return false;
}

// ---------------- 主流程 ----------------
function log(msg) {
  const t = new Date().toLocaleTimeString();
  console.log(`[${t}] ${msg}`);
}

async function run() {
  log(`=== 开始 ===（本轮上限 ${CFG.maxLessons} 节）`);
  const seen = new Set();
  let n = 0;
  let skipStreak = 0;
  for (;;) {
    n++;
    if (n > CFG.maxLessons) { log(`已达上限 ${CFG.maxLessons} 节`); break; }

    const st = await detect();
    if (seen.has(st.id)) { log('⚠ 课件 ID 重复，停止'); break; }
    seen.add(st.id);

    log(`第 ${n} 节 [${String(st.id).slice(0, 8)}]：${TYPE_NAMES[st.kind] || st.kind}`);

    if (st.kind === 'ppt') {
      const why = await pptToLast();
      if (why !== 'last') log(`  翻页结束状态: ${why}`);
      const after = await detect();
      if (after.video && !after.video.ended) {
        log('  本页还有视频，等待播放…');
        await waitVideoEnd();
      }
    } else if (st.kind === 'video') {
      await waitVideoEnd();
    } else if (st.kind === 'single') {
      // 防误判：等 2 秒再确认一次，避免封面图被当成"单图课件"而提前切走
      await sleep(2000);
      const re = await detect();
      if (re.kind !== 'single') {
        log(`  类型变为「${TYPE_NAMES[re.kind] || re.kind}」，重新判断`);
        continue;
      }
      log(`  单图课件（${re.image ? re.image.size : '?'}），无需翻页，直接切下一节`);
    } else if (st.kind === 'unsupported') {
      log(`  ${st.unsupported || '平台不支持预览'}，跳过这一节`);
      skipStreak++;
      if (skipStreak >= 5) { log('连续 5 节都无法处理，停止'); break; }
    } else {
      // 可能是刚切过来还没渲染完，多给几次机会
      let ok = false;
      for (let i = 0; i < 5; i++) {
        log(`  页面尚未就绪，等 2.5 秒（${i + 1}/5）`);
        await sleep(2500);
        const again = await detect();
        if (again.kind !== 'unknown') { ok = true; break; }
      }
      if (!ok) {
        // 认不出来也不硬停：跳过继续，但连续太多次就说明出问题了
        log('  ⚠ 仍无法识别，跳过这一节');
        skipStreak++;
        if (skipStreak >= 5) { log('连续 5 节认不出来，停止'); break; }
      } else {
        continue; // 重新识别，走对应分支
      }
    }

    if (st.kind !== 'unsupported' && st.kind !== 'unknown') skipStreak = 0;

    // 播完/翻完不要立刻跳走：平台是异步上报进度的，页面一卸载最后一次上报可能发不出去，
    // 结果就是进度卡在 99%。停留几秒让请求走完。
    if ((st.kind === 'video' || st.kind === 'ppt') && CFG.settleMs > 0) {
      log(`  停留 ${(CFG.settleMs / 1000).toFixed(1)} 秒，等平台同步进度…`);
      await sleep(CFG.settleMs);
    }

    if (!st.hasNextLesson) { log('没有「下一个课件」，视为最后一节，结束'); break; }
    log('  切换下一节…');
    const ok = await switchLesson();
    if (!ok) { log('⚠ 切换失败，停止'); break; }
  }
  log('=== 结束 ===');
}

// ---------------- 入口 ----------------
(async () => {
  const cmd = process.argv[2] || 'detect';
  try {
    if (cmd === 'run' && Number(process.argv[3]) > 0) CFG.maxLessons = Number(process.argv[3]);
    if (cmd === 'detect') {
      console.log(JSON.stringify(await detect(), null, 1));
    } else if (cmd === 'status') {
      const st = await detect();
      const line = (k, v) => console.log(String(k).padEnd(8) + '  ' + v);
      console.log('--- 当前课件状态 ---');
      line('课件ID', String(st.id).slice(0, 12));
      line('类型', TYPE_NAMES[st.kind] || st.kind);
      line('页码', st.pager ? `${st.pager.cur}/${st.pager.total}` : '（非翻页课件）');
      line('视频', st.video
        ? `${st.video.duration === null ? '加载中' : st.video.currentTime + '/' + st.video.duration + 's'} ${st.video.paused ? '已暂停' : '播放中'}`
        : '无');
      line('图片', st.image ? `${st.image.size}（单图课件）` : '无');
      line('下一节', st.hasNextLesson ? st.nextLessonText : '无（已是最后一节）');
    } else if (cmd === 'pager') {
      log('翻页测试开始');
      log('结果: ' + (await pptToLast()));
    } else if (cmd === 'switch') {
      log('切换课件测试');
      const ok = await switchLesson();
      log('结果: ' + (ok ? '切换成功' : '切换失败'));
    } else if (cmd === 'run') {
      await run();
    } else {
      console.log('用法: node auto-player.js detect|pager|run');
    }
  } catch (e) {
    console.error('错误:', e.message);
    process.exit(1);
  }
})();
