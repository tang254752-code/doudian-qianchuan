(() => {
  'use strict';
  if (globalThis.IKDock && globalThis.IKDock.version === '1.0.0') return;

  const POS_KEY = 'ik_dock_pos_v1';
  const HOVER_OPEN_MS = 200;
  const HOVER_CLOSE_MS = 350;
  const DONE_HOLD_MS = 2500;
  const DRAG_THRESHOLD = 4;

  const CSS = `
  :host {
    all: initial;
    position: fixed;
    right: 0;
    top: 180px;
    z-index: 2147483647;
    font: 12.5px/1.45 system-ui, -apple-system, "Microsoft YaHei", sans-serif;
    color: #0f172a;
    pointer-events: none;
  }
  *, *::before, *::after { box-sizing: border-box; }
  [hidden] { display: none !important; }

  .ik-wrap {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    pointer-events: none;
  }

  /* Collapsed translucent edge ear */
  .ik-ear {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 9px 7px 9px 9px;
    min-width: 24px;
    min-height: 36px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-right: 0;
    border-radius: 12px 0 0 12px;
    background: rgba(22, 26, 36, 0.72);
    color: #f8fafc;
    box-shadow: -3px 6px 18px rgba(15, 23, 42, 0.22);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    cursor: grab;
    touch-action: none;
    user-select: none;
    opacity: 0.72;
    transition: opacity 180ms ease, background 180ms ease, transform 180ms ease, padding 180ms ease;
    font: 600 11px/1 system-ui, -apple-system, "Microsoft YaHei", sans-serif;
  }
  .ik-ear:hover {
    opacity: 1;
    background: rgba(22, 26, 36, 0.94);
    padding-left: 11px;
  }
  .ik-ear:active { cursor: grabbing; }
  .ik-ear-dot {
    width: 8px;
    height: 8px;
    border-radius: 99px;
    background: linear-gradient(135deg, #ec4899, #f43f5e);
    box-shadow: 0 0 8px rgba(244, 63, 94, 0.65);
    flex-shrink: 0;
  }
  .ik-ear-badge {
    display: none;
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.2px;
    color: #f1f5f9;
    white-space: nowrap;
  }
  .ik-wrap[data-mode="running"] .ik-ear,
  .ik-wrap[data-mode="error"] .ik-ear,
  .ik-wrap[data-mode="paused"] .ik-ear,
  .ik-wrap[data-mode="done"] .ik-ear {
    opacity: 0.96;
  }
  .ik-wrap[data-mode="running"] .ik-ear-dot {
    background: linear-gradient(135deg, #ec4899, #f43f5e);
    animation: ik-pulse 1.3s ease-in-out infinite;
  }
  .ik-wrap[data-mode="running"] .ik-ear-badge.has-text,
  .ik-wrap[data-mode="error"] .ik-ear-badge.has-text,
  .ik-wrap[data-mode="paused"] .ik-ear-badge.has-text,
  .ik-wrap[data-mode="done"] .ik-ear-badge.has-text {
    display: inline;
  }
  .ik-wrap[data-mode="error"] .ik-ear-dot {
    background: #ef4444;
    box-shadow: 0 0 10px rgba(239, 68, 68, 0.85);
    animation: ik-pulse 1.1s ease-in-out infinite;
  }
  .ik-wrap[data-mode="paused"] .ik-ear-dot {
    background: #f59e0b;
    box-shadow: 0 0 10px rgba(245, 158, 11, 0.8);
  }
  .ik-wrap[data-mode="done"] .ik-ear-dot {
    background: #10b981;
    box-shadow: 0 0 9px rgba(16, 185, 129, 0.75);
  }
  .ik-wrap.is-expanded .ik-ear { display: none; }

  @keyframes ik-pulse {
    0%, 100% { transform: scale(1); opacity: 1; }
    50% { transform: scale(1.22); opacity: 0.72; }
  }

  /* Expanded unified panel */
  .ik-wrap.is-expanded {
    padding-right: 10px;
    pointer-events: auto;
  }
  .ik-panel {
    pointer-events: auto;
    width: min(296px, calc(100vw - 16px));
    border: 1px solid rgba(226, 232, 240, 0.95);
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.97);
    box-shadow: 0 16px 42px rgba(15, 23, 42, 0.2), 0 2px 8px rgba(15, 23, 42, 0.08);
    overflow: hidden;
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    display: none;
    flex-direction: column;
    max-height: calc(100vh - 24px);
  }
  .ik-wrap.is-expanded .ik-panel { display: flex; }

  .ik-header {
    background: #161a24;
    color: #f8fafc;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 9px 10px 9px 11px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    cursor: grab;
    touch-action: none;
    user-select: none;
    flex-shrink: 0;
  }
  .ik-header:active { cursor: grabbing; }
  .ik-brand {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }
  .ik-hdr-dot {
    width: 7px;
    height: 7px;
    border-radius: 99px;
    background: linear-gradient(135deg, #ec4899, #f43f5e);
    box-shadow: 0 0 8px rgba(244, 63, 94, 0.65);
    flex-shrink: 0;
  }
  .ik-wrap[data-mode="error"] .ik-hdr-dot { background: #ef4444; box-shadow: 0 0 8px rgba(239, 68, 68, 0.75); }
  .ik-wrap[data-mode="paused"] .ik-hdr-dot { background: #f59e0b; box-shadow: 0 0 8px rgba(245, 158, 11, 0.75); }
  .ik-wrap[data-mode="done"] .ik-hdr-dot { background: #10b981; box-shadow: 0 0 8px rgba(16, 185, 129, 0.75); }

  .ik-title-group {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    overflow: hidden;
  }
  .ik-title {
    font-size: 12.5px;
    font-weight: 700;
    color: #f8fafc;
    white-space: nowrap;
    letter-spacing: 0.1px;
  }
  .ik-ver {
    font-size: 9.5px;
    color: #cbd5e1;
    background: rgba(255, 255, 255, 0.1);
    padding: 1px 5px;
    border-radius: 99px;
    font-weight: 500;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .ik-hdr-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }
  .ik-hdr-btn {
    background: rgba(255, 255, 255, 0.08);
    color: #e2e8f0;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 6px;
    padding: 2px 6px;
    font: 500 11px/1.35 system-ui, -apple-system, "Microsoft YaHei", sans-serif;
    cursor: pointer;
    white-space: nowrap;
  }
  .ik-hdr-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.18); }
  .ik-hdr-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .ik-min-btn { min-width: 24px; text-align: center; font-size: 13px; padding: 1px 6px; }

  .ik-body {
    padding: 10px 11px 11px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow-y: auto;
    scrollbar-width: thin;
  }
  .ik-body::-webkit-scrollbar,
  .ik-fault-text::-webkit-scrollbar,
  .ik-more-body::-webkit-scrollbar { width: 5px; height: 5px; }
  .ik-body::-webkit-scrollbar-thumb,
  .ik-fault-text::-webkit-scrollbar-thumb,
  .ik-more-body::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 99px; }

  /* Progress strip */
  .ik-prog {
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 9px;
    padding: 7px 9px;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .ik-prog-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 11.5px;
  }
  .ik-prog-label {
    font-weight: 600;
    color: #1e293b;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ik-prog-count {
    font-size: 11px;
    font-weight: 600;
    color: #475569;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .ik-prog-track {
    height: 5px;
    border-radius: 99px;
    background: #e2e8f0;
    overflow: hidden;
  }
  .ik-prog-fill {
    height: 100%;
    width: 0%;
    border-radius: 99px;
    background: linear-gradient(90deg, #ec4899, #f43f5e);
    transition: width 220ms ease, background 180ms ease;
  }
  .ik-wrap[data-mode="done"] .ik-prog-fill { background: linear-gradient(90deg, #10b981, #059669); }
  .ik-wrap[data-mode="paused"] .ik-prog-fill { background: linear-gradient(90deg, #f59e0b, #d97706); }
  .ik-wrap[data-mode="error"] .ik-prog-fill { background: linear-gradient(90deg, #ef4444, #dc2626); }
  .ik-prog-text {
    font-size: 11px;
    line-height: 1.4;
    color: #64748b;
    word-break: break-word;
    max-height: 36px;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  /* Fault bar */
  .ik-fault {
    border-radius: 9px;
    padding: 7px 9px;
    background: #fef2f2;
    border: 1px solid #fecaca;
    border-left: 3px solid #ef4444;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .ik-fault.is-warn {
    background: #fffbeb;
    border-color: #fde68a;
    border-left-color: #f59e0b;
  }
  .ik-fault-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .ik-fault-title {
    font-size: 11px;
    font-weight: 700;
    color: #b91c1c;
  }
  .ik-fault.is-warn .ik-fault-title { color: #b45309; }
  .ik-copy-diag {
    padding: 2px 7px;
    font: 500 10.5px/1.3 system-ui, -apple-system, "Microsoft YaHei", sans-serif;
    border-radius: 6px;
    border: 1px solid #fca5a5;
    background: #fff;
    color: #b91c1c;
    cursor: pointer;
    white-space: nowrap;
  }
  .ik-fault.is-warn .ik-copy-diag { border-color: #fcd34d; color: #b45309; }
  .ik-copy-diag:hover { background: #fff1f2; }
  .ik-fault.is-warn .ik-copy-diag:hover { background: #fef3c7; }
  .ik-fault-text {
    font-size: 11px;
    line-height: 1.45;
    color: #7f1d1d;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 86px;
    overflow-y: auto;
  }
  .ik-fault.is-warn .ik-fault-text { color: #78350f; }

  /* Active inline notice slot */
  .ik-notice {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .ik-notice:empty { display: none; }

  /* Primary 2-button bar */
  .ik-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 7px;
  }
  .ik-actions.is-single { grid-template-columns: 1fr; }
  button.ik-btn {
    font: 600 12px/1.3 system-ui, -apple-system, "Microsoft YaHei", sans-serif;
    border-radius: 8px;
    padding: 7px 10px;
    border: 1px solid #e2e8f0;
    background: #f8fafc;
    color: #334155;
    cursor: pointer;
    transition: filter 150ms ease, background 150ms ease, border-color 150ms ease, opacity 150ms ease;
    text-align: center;
    white-space: nowrap;
  }
  button.ik-btn:hover:not(:disabled) { background: #f1f5f9; border-color: #cbd5e1; }
  button.ik-btn:disabled { opacity: 0.42; cursor: not-allowed; }
  button.ik-btn-primary {
    color: #fff;
    background: linear-gradient(135deg, #ec4899, #f43f5e);
    border-color: transparent;
    box-shadow: 0 3px 10px rgba(236, 72, 153, 0.28);
  }
  button.ik-btn-primary:hover:not(:disabled) {
    filter: brightness(1.06);
    background: linear-gradient(135deg, #ec4899, #f43f5e);
    border-color: transparent;
  }
  button.ik-btn-stop {
    color: #dc2626;
    background: #fff;
    border-color: #fecaca;
  }
  button.ik-btn-stop:hover:not(:disabled) {
    background: #fef2f2;
    border-color: #fca5a5;
  }

  /* Collapsed More drawer */
  details.ik-more {
    border: 1px solid #e2e8f0;
    border-radius: 9px;
    background: #f8fafc;
    overflow: hidden;
  }
  details.ik-more[open] {
    background: #fff;
    border-color: #cbd5e1;
  }
  details.ik-more > summary {
    list-style: none;
    cursor: pointer;
    padding: 6px 9px;
    font-size: 11.5px;
    font-weight: 600;
    color: #475569;
    display: flex;
    align-items: center;
    justify-content: space-between;
    user-select: none;
  }
  details.ik-more > summary::-webkit-details-marker { display: none; }
  details.ik-more > summary::after {
    content: "▾";
    font-size: 11px;
    color: #94a3b8;
    transition: transform 160ms ease;
  }
  details.ik-more[open] > summary::after { transform: rotate(180deg); }
  .ik-more-body {
    padding: 6px 8px 8px;
    border-top: 1px solid #f1f5f9;
    max-height: min(320px, calc(100vh - 280px));
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  `;

  function clampTop(top, height) {
    const h = Number(window.innerHeight || document.documentElement.clientHeight || 800);
    const elH = Math.max(36, Number(height) || 40);
    return Math.max(12, Math.min(Math.round(Number(top) || 180), Math.max(12, h - elH - 12)));
  }

  function claim(owner, active) {
    const root = document.documentElement;
    if (active) {
      root.dataset.ikDockOwner = owner;
    } else if (root.dataset.ikDockOwner === owner) {
      delete root.dataset.ikDockOwner;
    }
    try {
      window.dispatchEvent(new CustomEvent('ik-dock-claim', { detail: { owner, active: Boolean(active) } }));
    } catch {}
  }

  function currentOwner() {
    return document.documentElement?.dataset?.ikDockOwner || '';
  }

  async function copyText(text, root) {
    const value = String(text || '');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch {}
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.style.cssText = 'position:fixed;left:4px;top:4px;opacity:0;width:1px;height:1px';
    (root || document.body || document.documentElement).append(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } finally { ta.remove(); }
    if (!ok) throw new Error('复制失败，请手动选中复制');
    return true;
  }

  function mount(options = {}) {
    const ownHost = !options.host;
    const host = options.host || document.createElement('div');
    if (ownHost) {
      host.id = options.hostId || 'ik-edge-dock';
      document.documentElement.append(host);
    }
    const shadow = options.shadow || host.attachShadow({ mode: options.mode || 'open' });
    const storage = options.storage || globalThis.chrome?.storage?.local || null;

    const styleEl = document.createElement('style');
    styleEl.textContent = CSS + (options.extraCss ? '\n' + options.extraCss : '');
    shadow.append(styleEl);

    const wrap = document.createElement('div');
    wrap.className = 'ik-wrap';
    wrap.dataset.mode = 'idle';
    wrap.innerHTML = `
      <button type="button" class="ik-ear" part="ear" title="悬停展开 · 按住上下拖动位置" aria-label="展开 Izumi Konata 助手">
        <span class="ik-ear-dot" aria-hidden="true"></span>
        <span class="ik-ear-badge"></span>
      </button>
      <section class="ik-panel" part="panel" aria-label="Izumi Konata 助手">
        <header class="ik-header" title="按住上下拖动位置">
          <div class="ik-brand">
            <span class="ik-hdr-dot" aria-hidden="true"></span>
            <div class="ik-title-group">
              <span class="ik-title"></span>
              <span class="ik-ver"></span>
            </div>
          </div>
          <div class="ik-hdr-actions">
            <button type="button" class="ik-hdr-btn ik-ws-btn" title="打开工作台">工作台 ↗</button>
            <button type="button" class="ik-hdr-btn ik-min-btn" title="收起为边缘圆点" aria-label="收起">−</button>
          </div>
        </header>
        <div class="ik-body">
          <div class="ik-prog" role="status" aria-live="polite">
            <div class="ik-prog-top">
              <span class="ik-prog-label">就绪</span>
              <span class="ik-prog-count"></span>
            </div>
            <div class="ik-prog-track"><div class="ik-prog-fill"></div></div>
            <div class="ik-prog-text"></div>
          </div>
          <div class="ik-fault" hidden>
            <div class="ik-fault-head">
              <span class="ik-fault-title">需要处理</span>
              <button type="button" class="ik-copy-diag">复制诊断</button>
            </div>
            <div class="ik-fault-text"></div>
          </div>
          <div class="ik-notice"></div>
          <div class="ik-actions">
            <button type="button" class="ik-btn ik-btn-primary ik-continue-btn">继续本页</button>
            <button type="button" class="ik-btn ik-btn-stop ik-stop-btn">停止</button>
          </div>
          <details class="ik-more">
            <summary class="ik-more-summary">更多</summary>
            <div class="ik-more-body"></div>
          </details>
        </div>
      </section>
    `;
    shadow.append(wrap);

    const q = sel => wrap.querySelector(sel);
    const els = {
      root: wrap,
      ear: q('.ik-ear'),
      earBadge: q('.ik-ear-badge'),
      panel: q('.ik-panel'),
      header: q('.ik-header'),
      title: q('.ik-title'),
      verTag: q('.ik-ver'),
      wsBtn: q('.ik-ws-btn'),
      minBtn: q('.ik-min-btn'),
      progWrap: q('.ik-prog'),
      progLabel: q('.ik-prog-label'),
      progCount: q('.ik-prog-count'),
      progTrack: q('.ik-prog-track'),
      progFill: q('.ik-prog-fill'),
      progText: q('.ik-prog-text'),
      faultWrap: q('.ik-fault'),
      faultTitle: q('.ik-fault-title'),
      faultText: q('.ik-fault-text'),
      copyDiagBtn: q('.ik-copy-diag'),
      notice: q('.ik-notice'),
      actions: q('.ik-actions'),
      continueBtn: q('.ik-continue-btn'),
      stopBtn: q('.ik-stop-btn'),
      moreDetails: q('.ik-more'),
      moreSummary: q('.ik-more-summary'),
      moreBody: q('.ik-more-body')
    };

    host.style.cssText = 'all:initial;position:fixed;right:0;top:180px;z-index:2147483647;pointer-events:none;display:block;';

    let mode = 'idle';
    let expanded = false;
    let userCollapsed = false;
    let hovered = false;
    let hasSeenState = false;
    let lastFault = '';
    let diagSource = '';
    let topPos = 180;
    let enterTimer = null;
    let leaveTimer = null;
    let doneHoldTimer = null;
    let drag = null;
    let suppressClickUntil = 0;
    let destroyed = false;
    let copyResetTimer = null;

    const isStickyMode = m => m === 'running' || m === 'error' || m === 'paused';

    function isInteracting() {
      if (els.moreDetails.open) return true;
      const ae = shadow.activeElement;
      if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return true;
      if (typeof options.canInteractKeepOpen === 'function') {
        try { if (options.canInteractKeepOpen()) return true; } catch {}
      }
      return false;
    }

    function applyTop(nextTop) {
      const boxH = expanded ? (els.panel.offsetHeight || 160) : (els.ear.offsetHeight || 40);
      topPos = clampTop(nextTop, boxH);
      host.style.top = topPos + 'px';
      host.style.right = '0';
      host.style.left = 'auto';
      host.style.bottom = 'auto';
    }

    function saveTop() {
      try { storage?.set?.({ [POS_KEY]: { top: topPos } })?.catch?.(() => {}); } catch {}
    }

    function clearTimers() {
      if (enterTimer) { clearTimeout(enterTimer); enterTimer = null; }
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
    }

    function clearDoneHold() {
      if (doneHoldTimer) { clearTimeout(doneHoldTimer); doneHoldTimer = null; }
    }

    function renderExpanded(next) {
      expanded = Boolean(next);
      wrap.classList.toggle('is-expanded', expanded);
      applyTop(topPos);
      if (typeof options.onExpandChange === 'function') {
        try { options.onExpandChange(expanded); } catch {}
      }
    }

    function expand() {
      clearTimers();
      if (!expanded) renderExpanded(true);
    }

    function collapse({ manual = false } = {}) {
      clearTimers();
      clearDoneHold();
      if (manual) userCollapsed = true;
      if (expanded) renderExpanded(false);
    }

    function scheduleAutoCollapseIfAllowed() {
      if (leaveTimer) clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => {
        leaveTimer = null;
        if (destroyed || hovered) return;
        if (doneHoldTimer) return;
        if (isInteracting()) return;
        if (isStickyMode(mode) && !userCollapsed) return;
        renderExpanded(false);
      }, HOVER_CLOSE_MS);
    }

    function onEnter() {
      if (destroyed) return;
      hovered = true;
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null; }
      if (!expanded && !enterTimer) {
        enterTimer = setTimeout(() => {
          enterTimer = null;
          if (!destroyed && hovered) renderExpanded(true);
        }, HOVER_OPEN_MS);
      }
    }

    function onLeave() {
      if (destroyed) return;
      hovered = false;
      if (enterTimer) { clearTimeout(enterTimer); enterTimer = null; }
      if (expanded) scheduleAutoCollapseIfAllowed();
    }

    wrap.addEventListener('mouseenter', onEnter);
    wrap.addEventListener('mouseleave', onLeave);

    els.minBtn.addEventListener('click', e => {
      e.stopPropagation();
      collapse({ manual: true });
    });

    els.ear.addEventListener('click', e => {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      expand();
    });

    if (typeof options.onWorkspace === 'function') {
      els.wsBtn.addEventListener('click', e => options.onWorkspace(e));
    }
    if (typeof options.onContinue === 'function') {
      els.continueBtn.addEventListener('click', e => options.onContinue(e));
    }
    if (typeof options.onStop === 'function') {
      els.stopBtn.addEventListener('click', e => options.onStop(e));
    }

    els.copyDiagBtn.addEventListener('click', async e => {
      e.stopPropagation();
      try {
        let payload = '';
        if (typeof options.onCopyDiag === 'function') {
          const out = await options.onCopyDiag();
          payload = typeof out === 'string' ? out : JSON.stringify(out, null, 2);
        } else if (typeof diagSource === 'function') {
          const out = await diagSource();
          payload = typeof out === 'string' ? out : JSON.stringify(out, null, 2);
        } else {
          payload = String(diagSource || els.faultText.textContent || '');
        }
        await copyText(payload, shadow);
        els.copyDiagBtn.textContent = '已复制 ✓';
        clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => { els.copyDiagBtn.textContent = '复制诊断'; }, 1500);
      } catch {
        els.copyDiagBtn.textContent = '复制失败';
        clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => { els.copyDiagBtn.textContent = '复制诊断'; }, 1500);
      }
    });

    els.moreDetails.addEventListener('toggle', () => {
      applyTop(topPos);
      if (!els.moreDetails.open && !hovered && expanded) {
        scheduleAutoCollapseIfAllowed();
      }
    });

    // Vertical dragging on both collapsed ear and expanded header
    for (const handle of [els.ear, els.header]) {
      handle.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        if (handle === els.header && e.target.closest('button')) return;
        drag = { id: e.pointerId, startY: e.clientY, startX: e.clientX, originTop: topPos, moved: false };
        handle.setPointerCapture?.(e.pointerId);
      });
      handle.addEventListener('pointermove', e => {
        if (!drag || drag.id !== e.pointerId) return;
        const dy = e.clientY - drag.startY;
        const dx = e.clientX - drag.startX;
        if (!drag.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) drag.moved = true;
        if (!drag.moved) return;
        e.preventDefault();
        applyTop(drag.originTop + dy);
      });
      const finishDrag = e => {
        if (!drag || drag.id !== e.pointerId) return;
        const moved = drag.moved;
        drag = null;
        try { if (handle.hasPointerCapture?.(e.pointerId)) handle.releasePointerCapture(e.pointerId); } catch {}
        if (moved) {
          suppressClickUntil = Date.now() + 300;
          saveTop();
        }
      };
      handle.addEventListener('pointerup', finishDrag);
      handle.addEventListener('pointercancel', finishDrag);
      handle.addEventListener('lostpointercapture', finishDrag);
    }

    const onResize = () => applyTop(topPos);
    window.addEventListener('resize', onResize);

    // Load shared vertical dock position
    try {
      const p = storage?.get?.(POS_KEY);
      if (p && typeof p.then === 'function') {
        p.then(data => {
          const saved = data?.[POS_KEY];
          if (saved && Number.isFinite(saved.top) && !destroyed) applyTop(saved.top);
        }).catch(() => {});
      }
    } catch {}

    function setState(patch = {}) {
      if (destroyed) return;
      if (patch.moduleName !== undefined) els.title.textContent = patch.moduleName;
      if (patch.moduleVersion !== undefined) {
        els.verTag.textContent = patch.moduleVersion;
        els.verTag.hidden = !patch.moduleVersion;
      }
      if (patch.wsHidden !== undefined) els.wsBtn.hidden = Boolean(patch.wsHidden);
      if (patch.wsText !== undefined) els.wsBtn.textContent = patch.wsText;
      if (patch.wsDisabled !== undefined) els.wsBtn.disabled = Boolean(patch.wsDisabled);
      if (patch.moreLabel !== undefined) els.moreSummary.textContent = patch.moreLabel;
      if (patch.moreHidden !== undefined) els.moreDetails.hidden = Boolean(patch.moreHidden);

      if (patch.continueText !== undefined) els.continueBtn.textContent = patch.continueText;
      if (patch.continueDisabled !== undefined) els.continueBtn.disabled = Boolean(patch.continueDisabled);
      if (patch.continueHidden !== undefined) els.continueBtn.hidden = Boolean(patch.continueHidden);
      if (patch.stopText !== undefined) els.stopBtn.textContent = patch.stopText;
      if (patch.stopDisabled !== undefined) els.stopBtn.disabled = Boolean(patch.stopDisabled);
      if (patch.stopHidden !== undefined) els.stopBtn.hidden = Boolean(patch.stopHidden);
      const visibleBtns = (!els.continueBtn.hidden ? 1 : 0) + (!els.stopBtn.hidden ? 1 : 0);
      els.actions.hidden = visibleBtns === 0;
      els.actions.classList.toggle('is-single', visibleBtns === 1);

      if (patch.diagText !== undefined) diagSource = patch.diagText;

      if (patch.progressLabel !== undefined) els.progLabel.textContent = patch.progressLabel;
      if (patch.progressCount !== undefined) els.progCount.textContent = patch.progressCount;
      if (patch.progressPct !== undefined) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(patch.progressPct) || 0)));
        els.progFill.style.width = clamped + '%';
      }
      if (patch.progressText !== undefined) {
        els.progText.textContent = patch.progressText || '';
        els.progText.hidden = !patch.progressText;
      }

      if (patch.earBadge !== undefined) {
        const txt = String(patch.earBadge || '').trim();
        els.earBadge.textContent = txt;
        els.earBadge.classList.toggle('has-text', Boolean(txt));
      }

      const nextFault = patch.fault !== undefined ? String(patch.fault || '').trim() : lastFault;
      const faultChanged = nextFault !== lastFault && Boolean(nextFault);
      if (patch.fault !== undefined) {
        els.faultWrap.hidden = !nextFault;
        els.faultText.textContent = nextFault;
        els.faultWrap.classList.toggle('is-warn', patch.faultTone === 'warn');
        els.faultTitle.textContent = patch.faultTitle || (patch.faultTone === 'warn' ? '已暂停 · 需确认' : '故障 / 需处理');
      }

      const prevMode = mode;
      const nextMode = patch.mode || prevMode;
      mode = nextMode;
      wrap.dataset.mode = nextMode;

      if (patch.mode !== undefined) {
        if (!hasSeenState) {
          hasSeenState = true;
          if (isStickyMode(nextMode)) {
            userCollapsed = false;
            expand();
          } else {
            renderExpanded(false);
          }
        } else if (nextMode === 'running' && prevMode !== 'running') {
          clearDoneHold();
          userCollapsed = false;
          expand();
        } else if ((nextMode === 'error' || nextMode === 'paused') && (prevMode !== nextMode || faultChanged)) {
          clearDoneHold();
          userCollapsed = false;
          expand();
        } else if (prevMode === 'running' && nextMode === 'done') {
          clearDoneHold();
          userCollapsed = false;
          expand();
          doneHoldTimer = setTimeout(() => {
            doneHoldTimer = null;
            if (!destroyed && !hovered && !isInteracting() && mode === 'done') {
              renderExpanded(false);
            }
          }, DONE_HOLD_MS);
        } else if (nextMode === 'idle' && prevMode !== 'idle') {
          clearDoneHold();
          if (!hovered && !isInteracting()) scheduleAutoCollapseIfAllowed();
        }
      } else if (faultChanged && (nextMode === 'error' || nextMode === 'paused')) {
        clearDoneHold();
        userCollapsed = false;
        expand();
      }
      lastFault = nextFault;
      applyTop(topPos);
    }

    function setHidden(hidden) {
      host.style.display = hidden ? 'none' : 'block';
    }

    function destroy() {
      destroyed = true;
      clearTimers();
      clearDoneHold();
      clearTimeout(copyResetTimer);
      window.removeEventListener('resize', onResize);
      wrap.removeEventListener('mouseenter', onEnter);
      wrap.removeEventListener('mouseleave', onLeave);
      if (ownHost) host.remove();
    }

    // Apply initial options
    setState({
      moduleName: options.moduleName || 'Izumi Konata',
      moduleVersion: options.moduleVersion || '',
      mode: options.initialMode || 'idle',
      wsHidden: options.wsHidden ?? !options.onWorkspace,
      progressLabel: '就绪',
      progressCount: '',
      progressPct: 0,
      progressText: '',
      fault: ''
    });

    if (options.moreEl) els.moreBody.append(options.moreEl);
    if (options.noticeEl) els.notice.append(options.noticeEl);

    return {
      host,
      shadow,
      elements: els,
      setState,
      expand,
      collapse,
      setHidden,
      destroy,
      isExpanded: () => expanded,
      getMode: () => mode
    };
  }

  globalThis.IKDock = {
    version: '1.0.0',
    CSS,
    POS_KEY,
    HOVER_OPEN_MS,
    HOVER_CLOSE_MS,
    DONE_HOLD_MS,
    mount,
    claim,
    currentOwner,
    copyText
  };
})();
