(() => {
  'use strict';
  if (window.top !== window || document.getElementById('dd-similar-floating')) return;
  if (!globalThis.IKDock) return;

  const EXTRA_CSS = `
  .dd-meta { font-size: 11px; color: #64748b; line-height: 1.45; }
  .dd-meta strong { color: #1e293b; font-weight: 600; }
  .dd-more-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .dd-more-btn {
    font: 500 11.5px/1.3 system-ui, -apple-system, "Microsoft YaHei", sans-serif;
    border: 1px solid #e2e8f0;
    border-radius: 7px;
    padding: 6px 8px;
    background: #fff;
    color: #334155;
    cursor: pointer;
    text-align: center;
  }
  .dd-more-btn:hover:not(:disabled) { background: #f1f5f9; border-color: #cbd5e1; }
  .dd-more-btn:disabled { opacity: 0.42; cursor: not-allowed; }
  .dd-more-btn.is-accent {
    background: #fff1f2;
    border-color: #fecdd3;
    color: #be123c;
  }
  .dd-switch-row {
    display: flex;
    gap: 4px;
    background: #f1f5f9;
    padding: 3px;
    border-radius: 8px;
  }
  .dd-switch-btn {
    flex: 1;
    border: 0;
    border-radius: 6px;
    padding: 4px 6px;
    background: transparent;
    color: #475569;
    font: 600 11px/1.3 system-ui, -apple-system, "Microsoft YaHei", sans-serif;
    cursor: pointer;
  }
  .dd-switch-btn.is-active {
    background: #fff;
    color: #0f172a;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.1);
  }
  `;

  const host = document.createElement('div');
  host.id = 'dd-similar-floating';
  document.documentElement.append(host);
  const shadow = host.attachShadow({ mode: 'open' });

  const moreWrap = document.createElement('div');
  moreWrap.style.cssText = 'display:flex;flex-direction:column;gap:7px';
  moreWrap.innerHTML = `
    <div class="dd-switch-row" role="tablist" aria-label="切换抖店助手模块">
      <button type="button" class="dd-switch-btn" data-tool="doudian">抖店相似品</button>
      <button type="button" class="dd-switch-btn" data-tool="coupon">抖店优惠券</button>
    </div>
    <div class="dd-meta dd-shop"></div>
    <div class="dd-meta dd-current"></div>
    <div class="dd-more-grid">
      <button type="button" class="dd-more-btn is-accent dd-start-btn" disabled>填写并发布</button>
      <button type="button" class="dd-more-btn dd-open-btn">打开工作台</button>
      <button type="button" class="dd-more-btn dd-open-dd">相似品工作台</button>
      <button type="button" class="dd-more-btn dd-open-cp">优惠券工作台</button>
    </div>
  `;

  let states = { doudian: null, coupon: null };
  let activeTool = detectUrlTool() || 'doudian';
  let manualTool = null;
  let inFlight = false;
  let commandBusy = false;
  let invalid = false;
  let timer = null;

  function detectUrlTool() {
    const p = location.pathname || '';
    if (p.startsWith('/ffa/marketing/coupon')) return 'coupon';
    if (p.startsWith('/ffa/g/create') || p.startsWith('/ffa/g/list')) return 'doudian';
    return null;
  }

  function isUrgent(st) {
    return st && (st.mode === 'running' || st.mode === 'error' || st.mode === 'paused' || st.busy);
  }

  function pickTool() {
    if (manualTool) return manualTool;
    const urlTool = detectUrlTool();
    const dd = states.doudian;
    const cp = states.coupon;
    if (urlTool === 'coupon') {
      if (isUrgent(cp)) return 'coupon';
      if (isUrgent(dd) && !cp?.connected) return 'doudian';
      return 'coupon';
    }
    if (urlTool === 'doudian') {
      if (isUrgent(dd)) return 'doudian';
      if (isUrgent(cp) && !dd?.connected) return 'coupon';
      return 'doudian';
    }
    if (isUrgent(cp) && !isUrgent(dd)) return 'coupon';
    if (isUrgent(dd)) return 'doudian';
    if (cp?.connected && !dd?.connected) return 'coupon';
    return 'doudian';
  }

  const dock = globalThis.IKDock.mount({
    host,
    shadow,
    moduleName: '抖店相似品',
    moduleVersion: '0.3.32',
    extraCss: EXTRA_CSS,
    moreEl: moreWrap,
    onWorkspace: e => { if (e.isTrusted) command(activeTool, 'open'); },
    onContinue: e => { if (e.isTrusted) command(activeTool, 'resume'); },
    onStop: e => { if (e.isTrusted) command(activeTool, 'stop'); },
    onCopyDiag: () => {
      const st = states[activeTool];
      if (st?.diagJson) return st.diagJson;
      return JSON.stringify({ tool: activeTool, url: location.href, state: st || null }, null, 2);
    }
  });

  const q = sel => moreWrap.querySelector(sel);
  const startBtn = q('.dd-start-btn');
  const openBtn = q('.dd-open-btn');
  const openDdBtn = q('.dd-open-dd');
  const openCpBtn = q('.dd-open-cp');
  const shopEl = q('.dd-shop');
  const currentEl = q('.dd-current');

  moreWrap.querySelectorAll('.dd-switch-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      manualTool = btn.dataset.tool;
      render();
    });
  });

  // Page scripts must not start local-file uploads or coupon creation through synthetic clicks.
  startBtn.addEventListener('click', e => { if (e.isTrusted) command(activeTool, 'start'); });
  openBtn.addEventListener('click', e => { if (e.isTrusted) command(activeTool, 'open'); });
  openDdBtn.addEventListener('click', e => { if (e.isTrusted) command('doudian', 'open'); });
  openCpBtn.addEventListener('click', e => { if (e.isTrusted) command('coupon', 'open'); });

  function fmtElapsed(ms) {
    const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    if (!s) return '';
    const m = Math.floor(s / 60), sec = s % 60;
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  function render() {
    activeTool = pickTool();
    const isCoupon = activeTool === 'coupon';
    const st = states[activeTool];
    const modName = isCoupon ? '抖店优惠券' : '抖店相似品';
    const modVer = isCoupon ? '0.1.8' : '0.3.32';

    moreWrap.querySelectorAll('.dd-switch-btn').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.tool === activeTool);
    });

    const connected = Boolean(st?.connected);
    const busy = Boolean(st?.busy);
    const mode = !connected ? 'idle' : (st.mode || (busy ? 'running' : 'idle'));
    const total = Number(st?.total) || 0;
    const done = Number(st?.done) || 0;
    const pct = Number.isFinite(st?.pct) ? st.pct : (mode === 'done' ? 100 : (total ? Math.round((done / total) * 100) : 0));
    const elapsed = fmtElapsed(st?.elapsedMs);
    const countText = total > 0 ? `${done}/${total}${elapsed ? ' · ' + elapsed : ''}` : (elapsed || '');
    const earBadge = mode === 'running' && total > 0 ? `${done}/${total}` : (mode === 'error' || mode === 'paused' ? '!' : (mode === 'done' ? '✓' : ''));
    const stepText = invalid
      ? '扩展已更新，请刷新此抖店页面'
      : !connected
        ? (st?.message || '工作台未连接，点右上角「工作台 ↗」打开')
        : ([st.current, st.step || st.message].filter(Boolean).join(' · ') || st.summary || '就绪');
    const progLabel = mode === 'running' ? '运行中' : mode === 'error' ? '出错暂停' : mode === 'paused' ? '已暂停' : mode === 'done' ? '全部完成 ✓' : (connected ? '已连接' : '未连接');

    const fault = !connected && invalid
      ? '扩展已更新，请刷新此抖店页面。'
      : (connected && (mode === 'error' || mode === 'paused') ? (st.fault || st.message || '需要处理') : '');

    dock.setState({
      moduleName: modName,
      moduleVersion: modVer,
      mode,
      progressLabel: progLabel,
      progressCount: countText,
      progressPct: pct,
      progressText: stepText,
      earBadge,
      fault,
      faultTone: st?.faultTone || (mode === 'paused' ? 'warn' : 'error'),
      continueText: st?.resumeLabel || '继续本页',
      continueDisabled: commandBusy || invalid || !connected || !st?.canResume,
      stopText: st?.stopping ? '正在停止…' : '停止',
      stopDisabled: commandBusy || invalid || !connected || !busy || Boolean(st?.stopping),
      wsDisabled: commandBusy || invalid
    });

    shopEl.textContent = st?.shop ? `店铺：${st.shop}` : '店铺：未锁定';
    currentEl.textContent = st?.current ? `当前：${st.current}` : (st?.summary ? `状态：${st.summary}` : '');
    startBtn.textContent = isCoupon ? '创建并提交' : '填写并发布';
    startBtn.disabled = commandBusy || invalid || !connected || !st?.canStart;
    openBtn.disabled = commandBusy || invalid;
    openDdBtn.disabled = commandBusy || invalid;
    openCpBtn.disabled = commandBusy || invalid;
  }

  async function send(tool, action) {
    const type = tool === 'coupon' ? 'coupon-panel' : 'dd-panel';
    return await chrome.runtime.sendMessage({ type, action });
  }

  async function refresh() {
    if (inFlight || invalid) return;
    inFlight = true;
    try {
      const [ddRes, cpRes] = await Promise.all([
        send('doudian', 'status').catch(() => ({ connected: false })),
        send('coupon', 'status').catch(() => ({ connected: false }))
      ]);
      states.doudian = ddRes || { connected: false };
      states.coupon = cpRes || { connected: false };
      render();
    } catch (e) {
      if (!chrome.runtime?.id || String(e).includes('Extension context invalidated')) {
        invalid = true;
        states.doudian = { connected: false, message: '扩展已更新，请刷新此抖店页面。' };
        states.coupon = { connected: false, message: '扩展已更新，请刷新此抖店页面。' };
        render();
      }
    } finally {
      inFlight = false;
    }
  }

  async function command(tool, action) {
    if (commandBusy || invalid) return;
    commandBusy = true;
    render();
    try {
      const result = await send(tool, action);
      if (action !== 'open' && result) {
        states[tool] = result;
        render();
      } else {
        await refresh();
        if (!invalid) schedulePoll(1500);
      }
    } catch {
      states[tool] = { connected: false, message: '连接已断开，请刷新页面后重新打开工作台。' };
      render();
    } finally {
      commandBusy = false;
      render();
    }
  }

  function nextDelay() {
    const anyBusy = isUrgent(states.doudian) || isUrgent(states.coupon);
    const anyConnected = Boolean(states.doudian?.connected || states.coupon?.connected);
    if (anyBusy) return document.hidden ? 5000 : 1500;
    if (anyConnected) return document.hidden ? 15000 : 5000;
    if (document.hidden) return null;
    return dock.isExpanded() ? 8000 : 20000;
  }

  function schedulePoll(delay) {
    clearTimeout(timer);
    timer = null;
    if (invalid || delay === null || delay === undefined) return;
    timer = setTimeout(poll, delay);
  }

  async function poll() {
    timer = null;
    await refresh();
    if (!invalid) schedulePoll(nextDelay());
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedulePoll(0); });
  window.addEventListener('pagehide', () => { clearTimeout(timer); timer = null; });
  window.addEventListener('pageshow', e => { if (e.persisted && !invalid) schedulePoll(0); });
  // Re-evaluate URL-based routing if Doudian SPA changes pathname via history API.
  let lastPath = location.pathname;
  setInterval(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      manualTool = null;
      render();
    }
  }, 1500);

  render();
  schedulePoll(0);
})();
