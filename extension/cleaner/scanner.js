/* 千川一键扫描 1.5.9：修复下拉滚动与冗余重筛、异常重试1次、保留单条失败现场、跨计划CSV、重试失败与自动调大每页条数。 */
(function(){
const __qccScope = {};
(function (root) {
  'use strict';
  const norm = value => String(value || '').replace(/\r/g, '').replace(/[\t \u00a0]+/g, ' ').trim();
  const TARGET_LABELS = Object.freeze(['低质素材', '搬运素材', '暗水印搬运', '极端相似', '审核不通过', '生态审核不通过', '未审核', '审核通过可优化']);
  const LABEL_PATTERNS = [
    /(?:^|[^\p{L}\p{N}])低质(?:素材)?(?=$|[^\p{L}\p{N}])/u,
    /(?:^|[^\p{L}\p{N}])(?:相似搬运|疑似搬运(?:的素材片段)?|搬运(?:素材)?)(?=$|[^\p{L}\p{N}])|(?:包含|存在)疑似搬运/u,
    /(?:^|[^\p{L}\p{N}])暗水印搬运(?=$|[^\p{L}\p{N}])/u,
    /(?:^|[^\p{L}\p{N}])极端相似(?=$|[^\p{L}\p{N}])/u,
    /(?:^|[^\p{L}\p{N}])(?:审核不通过|审核未通过|审核拒绝|审核驳回)(?=$|[^\p{L}\p{N}])/u,
    /(?:^|[^\p{L}\p{N}])生态审核不通过(?=$|[^\p{L}\p{N}])/u,
    /(?:^|[^\p{L}\p{N}])未审核(?=$|[^\p{L}\p{N}])/u,
    /(?:^|[^\p{L}\p{N}])审核通过[\s，,、]*可优化(?=$|[^\p{L}\p{N}])/u
  ];
  function targetLabels(value) {
    const text = norm(value);
    return TARGET_LABELS.filter((label, i) => LABEL_PATTERNS[i].test(text));
  }
  function materialIds(value) {
    const ids = [...norm(value).matchAll(/素材\s*ID\s*[:：]?\s*(\d{16,22})(?!\d)/gi)].map(m => m[1]);
    return [...new Set(ids)];
  }
  function classify(value) {
    const text = norm(value);
    const findings = [], labels = targetLabels(text);
    if (labels.includes('低质素材')) findings.push({ type: '素材评价', reason: '页面标签：低质素材' });
    if (labels.includes('搬运素材')) {
      findings.push({ type: '搬运标记', reason: /(?:^|[^\p{L}\p{N}])相似搬运(?=$|[^\p{L}\p{N}])/u.test(text) ? '页面标记：相似搬运' : /疑似搬运/.test(text) ? '页面标记：疑似搬运' : '页面标签：搬运' });
    }
    for(const label of labels.filter(label=>['暗水印搬运','极端相似'].includes(label)))findings.push({type:'素材评价',reason:label});
    for (const label of labels.filter(label => TARGET_LABELS.indexOf(label) >= 4)) findings.push({ type: '用户选定审核状态', reason: label });
    const rejected = text.match(/(?:拒审理由|拒绝理由|拒绝原因)\s*[:：]?\s*([^\n]{1,400})/);
    if (rejected) {
      const reason = rejected[1].split(/违规详情|规则解读|手动修改|可选修改/)[0].trim();
      if (reason && !/^(?:无|暂无|无拒审原因|未发现问题)$/.test(reason)) findings.push({ type: '审核问题', reason });
    }
    return findings;
  }
  function groupRows(rows, label, records = {}) {
    if (TARGET_LABELS.includes(label)) return rows.filter(row => (row.labels || targetLabels(row.evidence)).includes(label));
    if (label === '审核详情/补录') return rows.filter(row => !(row.labels || targetLabels(row.evidence)).length && (row.findings.length || records[row.id]));
    return [];
  }
  function parseManualIds(text) {
    const tokens = String(text).split(/[\s,，;；]+/).filter(Boolean);
    if (!tokens.length) throw new Error('请输入素材 ID。');
    if (tokens.some(id => !/^\d{16,22}$/.test(id))) throw new Error('素材 ID 必须是 16–22 位数字，每行一个；请勿粘贴商品或计划 ID。');
    return [...new Set(tokens)];
  }
  function parseProductId(value) {
    const id = norm(value);
    if (!/^[1-9]\d{0,23}$/.test(id)) throw new Error('请填写完整的纯数字商品 ID，不要填写店铺名、链接、计划 ID 或素材 ID。');
    return id;
  }
  function csv(rows) {
    const cell = value => {
      let str = String(value ?? '');
      if (/^[=+\-@\t\r]/.test(str) || /^\d{16,22}$/.test(str)) str = "'" + str;
      return '"' + str.replace(/"/g, '""') + '"';
    };
    return '\ufeff' + rows.map(row => row.map(cell).join(',')).join('\r\n');
  }
  function scopedRemovalDialog(value) {
    const text = norm(value).replace(/\n/g, ' ');
    if (/(?:永久|不可恢复|无法恢复|所有计划|全部计划|素材库|账户下|账号下|彻底)/.test(text)) return false;
    return /(?:删除|移除)/.test(text) && /(?:从(?:当前|本|该|此)计划(?:中)?(?:删除|移除)|仅(?:在|从|影响)?(?:当前|本|该|此)计划|(?:删除|移除).{0,30}仅.{0,12}(?:当前|本|该|此)计划)/.test(text);
  }
  function pageIdentity(value) {
    const url = new URL(value);
    return { origin:url.origin, path:url.pathname.replace(/\/+$/,'') || '/', accountId:url.searchParams.get('aavid') || url.searchParams.get('cc_id') || url.searchParams.get('advertiser_id') || '' };
  }
  function samePlanContext(expected, actual) {
    if(!expected.planId || !actual.planId || expected.planId!==actual.planId)return false;
    const before=pageIdentity(expected.url),after=pageIdentity(actual.url);
    return before.origin===after.origin && before.path===after.path && expected.accountId===actual.accountId;
  }
  const api = { norm, TARGET_LABELS, targetLabels, groupRows, materialIds, classify, parseManualIds, parseProductId, csv, scopedRemovalDialog, pageIdentity, samePlanContext };
  root.QCCore = api;

})(__qccScope);
(function (root) {
  'use strict';
  const C = root.QCCore;
  const ROW = 'tr,[role="row"],[class*="table-row"],[class*="TableRow"],[class*="tableRow"],[class*="table-tr"],[class*="TableTr"],[class*="tableTr"]';
  const CELL = 'td,[role="cell"],[class*="table-cell"],[class*="tableCell"],[class*="TableCell"],[class*="table-td"]';
  const CONTROL = 'button,a,[role="button"],[role="tab"],span,div,p,label';
  const planHandles=new Map();
  function controlText(el) {
    let raw;
    if (el.querySelector && el.querySelector('svg,img,[aria-hidden="true"]')) {
      const copy = el.cloneNode(true);
      copy.querySelectorAll('svg,img,[aria-hidden="true"]').forEach(node => node.remove());
      raw = text(copy);
    } else {
      raw = text(el);
    }
    return raw.replace(/\s+/g, '').replace(/[›〉»》]/g, '>');
  }
  let visibleCache=null,textCache=null;
  function withVisCache(fn){
    if(visibleCache)return fn();
    visibleCache=new WeakMap();textCache=new WeakMap();
    try{return fn();}finally{visibleCache=null;textCache=null;}
  }
  function visible(el) {
    if (!el || !el.isConnected) return false;
    if (visibleCache && visibleCache.has(el)) return visibleCache.get(el);
    let ok = false;
    if (!el.hidden && !el.closest('[data-qcc-host]')) {
      if (el.getClientRects().length > 0) {
        const style = getComputedStyle(el);
        ok = style.display !== 'none' && style.visibility !== 'hidden';
      }
    }
    if (visibleCache) visibleCache.set(el, ok);
    return ok;
  }
  const BLOCK_TAGS = new Set(['DIV','P','TR','TD','TH','LI','BR','HR','H1','H2','H3','H4','H5','H6','UL','OL','SECTION','ARTICLE','HEADER','FOOTER','TABLE','THEAD','TBODY','TFOOT']);
  const SKIP_TAGS = new Set(['SCRIPT','STYLE','NOSCRIPT']);
  function collectText(node, parts) {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      const t = child.nodeType;
      if (t === 3) {
        parts.push(child.nodeValue);
      } else if (t === 1) {
        const tag = child.tagName;
        if (SKIP_TAGS.has(tag) || child.hidden) continue;
        if (BLOCK_TAGS.has(tag)) {
          parts.push('\n');
          if (tag !== 'BR' && tag !== 'HR') {
            collectText(child, parts);
            parts.push('\n');
          }
        } else {
          collectText(child, parts);
        }
      }
    }
  }
  function rawText(el) { return C.norm(el?.textContent || ''); }
  // Block-aware textContent: preserves line breaks between div/td/tr/p/br so ID:/word-boundary
  // regexes match just like innerText, WITHOUT triggering synchronous layout reflows.
  function text(el) {
    if (!el) return '';
    if (textCache && textCache.has(el)) return textCache.get(el);
    let out;
    if (!el.firstElementChild) {
      out = C.norm(el.textContent || '');
    } else {
      const parts = [];
      collectText(el, parts);
      out = C.norm(parts.join('').replace(/\n+/g, '\n'));
    }
    if (textCache) textCache.set(el, out);
    return out;
  }
  function controls(row, labels) {
    const names=labels.map(label=>label.replace(/\s+/g,'').replace(/[›〉»》]/g,'>'));
    const candidates = [...row.querySelectorAll(CONTROL)].filter(el => {
      // Cheap text filtering before layout reads and cloning; most page elements are not actions.
      const raw=(el.textContent||'').replace(/\s+/g,'');
      return raw.length<300&&names.some(name=>raw.includes(name))&&visible(el)&&text(el).length<100&&names.includes(controlText(el))&&!el.closest('[disabled],[aria-disabled="true"],[class*="btn-disabled"],[class*="button-disabled"]');
    });
    return candidates.filter(el => !candidates.some(other => other !== el && (
      (other.contains(el) && other.matches('button,a,[role="button"]')) ||
      (el.contains(other) && !el.matches('button,a,[role="button"]'))
    )));
  }
  const isPlanText=value=>['数据','商品','素材','调控'].every(word=>value.includes(word))&&/(?:预算|ROI|投放方式)/.test(value);
  function videoScope(){
    const matches=[];
    for(const el of document.querySelectorAll('[role="dialog"],[class*="drawer"],[class*="Drawer"]')){
      if(!visible(el))continue;const raw=rawText(el);if(isPlanText(raw))matches.push({el,len:raw.length});
    }
    matches.sort((a,b)=>a.len-b.len);
    return matches[0]?.el||document.body;
  }
  function materialAnchors(scope){
    const result=new Map(),walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);let node;
    while((node=walker.nextNode())){
      const nodeTxt=node.textContent||'';
      if(!/素材|\d{16,22}/.test(nodeTxt)||!visible(node.parentElement))continue;
      let el=node.parentElement;
      for(let depth=0;el&&scope.contains(el)&&depth<5;depth++,el=el.parentElement){
        const value=text(el),ids=C.materialIds(value);if(ids.length>1||value.length>6500)break;
        if(ids.length===1){
          let shown=nodeTxt.includes(ids[0]);
          if(!shown){const digits=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let part;while((part=digits.nextNode()))if((part.textContent||'').includes(ids[0])&&visible(part.parentElement)){shown=true;break;}}
          if(shown&&!result.has(ids[0]))result.set(ids[0],{id:ids[0],el});break;
        }
        if(el===scope)break;
      }
    }
    return [...result.values()];
  }
  function findRows(scope=videoScope(),anchors=materialAnchors(scope)) {
    let rows = [...scope.querySelectorAll(ROW)].filter(visible);
    // Reconstruct the smallest complete logical row, never a cell, table or multi-material wrapper.
    for(const anchor of anchors){
      let el=anchor.el;
      for(let depth=0;el&&el!==scope&&depth<18;depth++,el=el.parentElement){
        if(el.matches('table,[role="table"],[role="grid"],tbody,thead'))break;
        const value=text(el),ids=C.materialIds(value);
        if(value.length>6500||ids.length>1)break;
        const isRowCandidate = el.matches(ROW) || [...el.children].filter(child=>child.matches(CELL)).length>=2;
        if(isRowCandidate&&ids.length===1&&checkbox(el)&&controls(el,['删除','移除']).length){rows.push(el);break;}
      }
    }
    // Inline editors can exist inside valid rows; their presence is not a reason to drop a video.
    rows=[...new Set(rows)].filter(el=>visible(el)&&C.materialIds(text(el)).length===1&&!el.closest('[role="alertdialog"]')&&!el.matches('thead tr')&&!el.closest('[role="listbox"]'));
    return rows.filter(el=>!rows.some(other=>other!==el&&el.contains(other)&&checkbox(other)&&controls(other,['删除','移除']).length));
  }
  function videoReadState(scope,rows,anchors,loading){
    const counts=[],walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);let node;
    while((node=walker.nextNode())){
      const raw=node.textContent||'';if(!/共|视频/.test(raw)||!visible(node.parentElement))continue;
      const compact=text(node.parentElement),match=(compact.length<100?compact:raw).match(/共\s*(\d+)\s*个视频/);if(match)counts.push(Number(match[1]));
    }
    const declaredVideoCount=counts.length?Math.max(...counts):null;
    const missing=anchors.filter(anchor=>!rows.some(row=>row.id===anchor.id));
    let readError='';
    if(declaredVideoCount>0&&!rows.length)readError=`页面显示 ${declaredVideoCount} 个视频，但只读取到 0 行，素材表格识别失败，请导出诊断。`;
    else if(missing.length)readError=`页面有 ${missing.length} 条素材 ID 未读取为完整视频行，请导出诊断。`;
    let emptyEvidence=declaredVideoCount===0?'视频计数为0':'';
    if(declaredVideoCount===null&&!rows.length&&!anchors.length){
      const walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);let node;
      while((node=walker.nextNode())){
        const value=C.norm(node.textContent||'');if(!/^(?:哎呀[\s，,!！]*)?(?:暂无数据|暂无视频(?:素材)?|暂无素材|暂无符合(?:筛选)?条件的(?:视频|素材)|暂无搜索结果)$/.test(value)||!visible(node.parentElement))continue;
        for(let el=node.parentElement,depth=0;el&&el!==scope&&el!==document.body&&depth<12;el=el.parentElement,depth++){
          // Require the empty state and the video header inside the same table container, never a page-wide message.
          if(!el.matches('table,[role="table"],[role="grid"]')&&!/table/i.test(String(el.className)))continue;
          if([...el.querySelectorAll('thead th,[role="columnheader"]')].some(header=>visible(header)&&/^视频$/.test(text(header)))){emptyEvidence='视频表格：'+value;break;}
        }
        if(emptyEvidence)break;
      }
    }
    const empty=Boolean(emptyEvidence)&&!rows.length&&!anchors.length&&!loading&&!readError;
    return {declaredVideoCount,visibleMaterialIds:anchors.map(anchor=>anchor.id),readError,empty,emptyEvidence};
  }
  function labelsInRow(row) {
    const labels = new Set();
    const table = row.closest('table,[role="table"],[role="grid"]');
    let headers=[];
    for(let scope=table,depth=0;scope&&scope!==document.body&&depth<9;scope=scope.parentElement,depth++){
      const candidate=[...scope.querySelectorAll('thead th,[role="columnheader"]')].filter(visible);
      if(candidate.some(el=>/^视频$/.test(text(el)))){headers=candidate;break;}
      if(scope.matches('[role="dialog"]'))break;
    }
    const cells = [...row.children].filter(el => el.matches(CELL));
    const statusCells = cells.filter((cell, i) => headers[i] && /审核|素材评价|素材评估|素材状态/.test(text(headers[i])));
    // Status columns and small tag elements are separate from titles and filter chips.
    const addCell=cell=>{for(const el of [cell,...cell.querySelectorAll('span,div,p,[role="status"]')])if(visible(el))for(const label of C.targetLabels(text(el)))labels.add(label);};
    for (const cell of statusCells) addCell(cell);
    const exactTags = new Set([...C.TARGET_LABELS,'低质', '搬运', '相似搬运', '疑似搬运', '疑似搬运的素材片段', '审核未通过', '审核拒绝', '审核驳回', '审核通过，可优化']);
    for (const tag of row.querySelectorAll('[class*="tag"],[class*="Tag"],[role="status"],[class*="badge"],[class*="Badge"],[class*="label"],[class*="Label"]')) {
      if (visible(tag) && exactTags.has(text(tag))) for (const label of C.targetLabels(text(tag))) labels.add(label);
    }
    if (!statusCells.length) {
      for (const cell of cells.filter(cell => !C.materialIds(text(cell)).length && !controls(cell, ['删除', '移除']).length)) {
        addCell(cell);
      }
    }
    return [...labels];
  }
  function scan() {return withVisCache(()=>{
    const scope=videoScope(),anchors=materialAnchors(scope);
    const rows = findRows(scope,anchors).map(el => {
      const value = text(el), labels = labelsInRow(el);
      const findings = C.classify(value).filter(f => f.type === '审核问题' || (f.type === '搬运标记' && labels.includes('搬运素材')) || (f.type === '素材评价' && labels.includes('低质素材')) || (f.type === '用户选定审核状态' && labels.includes(f.reason)));
      return { el, id: C.materialIds(value)[0], labels, findings, evidence: value.slice(0, 1800), removable: controls(el, ['删除', '移除']).length === 1 || Boolean(checkbox(el)) };
    });
    const activeDrawer=scope!==document.body;
    const planView = activeDrawer || (isPlanText(rawText(document.body))&&!planRows().length);
    const videoTab = [...scope.querySelectorAll('[aria-selected="true"],[class*="tab-active"],[class*="tabActive"],[class*="activeTab"],[class*="tabs-tab-active"]')].some(el => visible(el) && rawText(el) === '视频');
    // Some skins indicate the selected tab only through color/border styling.
    const videoTable = [...scope.querySelectorAll('thead th,[role="columnheader"]')].some(el=>visible(el)&&text(el)==='视频');
    const filters=new Set(),walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);let node;
    while((node=walker.nextNode())){
      if(!/投放状态|素材状态|素材评价|素材评估|审核状态/.test(node.textContent||'')||!visible(node.parentElement))continue;
      let el=node.parentElement;
      for(let depth=0;el&&scope.contains(el)&&depth<4;depth++,el=el.parentElement){const value=text(el);if(value.length>300)break;const match=value.match(/^(?:投放状态|素材状态|素材评价|素材评估|审核状态)\s*[:：]\s*(\S[\s\S]*)/);if(match){filters.add(value);break;}}
    }
    const loading=[...scope.querySelectorAll('[aria-busy="true"],[role="progressbar"],[class*="spin-spinning"],[class*="spin--spinning"],[class*="loading-icon"],.ovui-spin--spinning')].some(visible);
    return { rows, planView, videoTab,videoTable, url: location.href, title: document.title,filterState:[...filters].sort().join('；'),loading,...videoReadState(scope,rows,anchors,loading) };
  });}
  function locate(id) {
    const matches = scan().rows.filter(row => row.id === id);
    if (matches.length !== 1) throw new Error(matches.length ? '同一 ID 出现多行，请缩小筛选范围后重试。' : '当前页未找到该素材；请搜索素材 ID 或切换到对应页。');
    const el = matches[0].el;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.style.outline = '3px solid #345bff';
    setTimeout(() => { el.style.outline = ''; }, 4500);
    return matches[0];
  }
  function matchesLabels(row,labels){return (Array.isArray(labels)?labels:[labels]).some(label=>row.labels.includes(label));}
  function dialogs() {return withVisCache(()=>{
    const candidates=[...document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog,[class*="modal"],[class*="Modal"],[class*="popconfirm"],[class*="Popconfirm"]')];
    // Some confirmation popups have neither a dialog role nor a conventional modal class.
    if((document.body?.textContent||'').includes('确定要删除')){
      const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let node;
      while((node=walker.nextNode())){
        if(!/^确定要删除视频吗[？?]$/.test((node.textContent||'').replace(/\s+/g,''))||!visible(node.parentElement))continue;
        let scope=node.parentElement,complete=null;
        for(let depth=0;scope&&scope!==document.body&&depth<12;depth++,scope=scope.parentElement){
          const value=text(scope);if(value.length>1800||scope.querySelector('table,[role="table"],[role="grid"]')||C.materialIds(value).length)break;
          if(controls(scope,['确定','确认']).length&&controls(scope,['取消']).length)complete=scope;
        }
        if(complete)candidates.push(complete);
      }
    }
    const hasVisibleText=el=>{const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node;while((node=walker.nextNode()))if((node.textContent||'').trim()&&visible(node.parentElement))return true;return false;};
    const eligible=[...new Set(candidates)].filter(el=>{if(el.hidden)return false;const len=text(el).length;return len>0&&len<1800&&visible(el)&&!el.querySelector('table,[role="table"],[role="grid"]')&&!(/素材/.test(text(el))&&/调控/.test(text(el)))&&hasVisibleText(el);});
    // Keep the complete outer dialog, including its warning text, rather than counting its nested wrappers twice.
    return eligible.filter(el=>!eligible.some(other=>other!==el&&other.contains(el)));
  });}
  function removalDialogAllowed(dialog){
    const value=text(dialog);
    if(/永久|素材库|所有计划|全部计划|不可恢复|无法恢复|账户下|账号下|彻底/.test(value))return false;
    return C.scopedRemovalDialog(value)||/确定要删除视频吗[？?]/.test(value.replace(/\s+/g,''));
  }
  async function confirmBatchRemoval(ids,expected,label,options={}){
    const end=Date.now()+(options.timeout??6000),selected=new Set(ids),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    if(options.alreadyConfirmed?.())return {confirmed:false,reason:'already-attempted'};
    while(Date.now()<end){
      options.guard?.();
      const snapshot=scan(),info=planContext(snapshot);
      if(!snapshot.planView||!C.samePlanContext(expected,{...info,url:snapshot.url}))throw new Error('确认删除前账户或计划已改变，未点击确定。');
      if(snapshot.readError)throw new Error(snapshot.readError);
      const currentDialogs=dialogs(),allowed=currentDialogs.filter(removalDialogAllowed);
      if(allowed.length>1)return {confirmed:false,reason:'出现多个删除弹窗，未点击确定。'};
      if(allowed.length===1){
        const buttons=controls(allowed[0],['确定','确认']);
        if(buttons.length>1)return {confirmed:false,reason:'弹窗中有多个确认入口，未点击确定。'};
        if(buttons.length===1){
          const checked=snapshot.rows.filter(row=>checkbox(row.el)?.checked());
          if(checked.length!==ids.length||new Set(checked.map(row=>row.id)).size!==ids.length||checked.some(row=>!selected.has(row.id)||!matchesLabels(row,label)))throw new Error('确认弹窗出现时，勾选视频与本批核对清单不一致，未点击确定。');
          options.guard?.();if(options.alreadyConfirmed?.())return {confirmed:false,reason:'already-attempted'};
          options.onConfirm?.();buttons[0].click();return {confirmed:true};
        }
      }else if(currentDialogs.length)return {confirmed:false,reason:'弹窗内容与已识别的计划视频删除提示不一致，未点击确定。'};
      else if(options.completed?.()||!snapshot.rows.some(row=>selected.has(row.id)))return {confirmed:false,reason:'inspect-result'};
      await sleep(100);
    }
    return {confirmed:false,reason:'未等到可点击的删除确认弹窗，可点“继续确认并检查结果”重试确认；不会重复点击删除。'};
  }
  function planContext(snapshot) {
    const url = new URL(location.href);
    const accountId = url.searchParams.get('aavid') || url.searchParams.get('cc_id') || url.searchParams.get('advertiser_id') || '';
    const parseHeader = raw => {
      const head = raw.split(/素材\s*ID/i)[0].slice(0, 4000);
      return head.match(/(?:计划\s*ID|计划编号|(?:^|\s)ID)\s*[:：]?\s*(\d{12,22})(?!\d)/i)?.[1] || '';
    };
    const drawers = [];
    for (const el of document.querySelectorAll('[role="dialog"],[class*="drawer"],[class*="Drawer"]')) {
      if (!visible(el)) continue;
      const raw = text(el);
      if (/素材/.test(raw) && /(?:视频|调控)/.test(raw)) drawers.push({ el, raw, len: raw.length });
    }
    drawers.sort((a, b) => a.len - b.len);
    for (const item of drawers) {
      const drawerId = parseHeader(item.raw);
      if (drawerId) return { planId: drawerId, accountId };
    }
    const param = ['adid','adId','plan_id','promotion_id'].map(key=>url.searchParams.get(key)).find(value=>/^\d{12,22}$/.test(value || ''));
    if (param) return { planId: param, accountId };
    if (!snapshot?.planView) return { planId: '', accountId };
    const head = text(document.body).split(/素材\s*ID/i)[0].slice(0,4000);
    const explicit = head.match(/(?:计划\s*ID|计划编号)\s*[:：]?\s*(\d{12,22})(?!\d)/i)?.[1];
    const genericIds = [...new Set([...head.matchAll(/(?:^|\n|\s)ID\s*[:：]\s*(\d{12,22})(?!\d)/gi)].map(match=>match[1]).filter(id=>id!==accountId))];
    return {planId: explicit || (genericIds.length===1 ? genericIds[0] : ''), accountId};
  }
  function checkbox(row) {
    const input = row.querySelector('input[type="checkbox"]');
    if (input && !input.disabled) return {el:input, checked:()=>input.checked, click:()=>input.click()};
    const role = row.querySelector('[role="checkbox"]');
    if (role && role.getAttribute('aria-disabled')!=='true') return {el:role,checked:()=>role.getAttribute('aria-checked')==='true',click:()=>role.click()};
    return null;
  }
  function livePlanContext(){
    const scope=videoScope(),planView=scope!==document.body||(isPlanText(rawText(document.body))&&!planRows().length);
    if(scope!==document.body){
      const url=new URL(location.href),accountId=url.searchParams.get('aavid')||url.searchParams.get('cc_id')||url.searchParams.get('advertiser_id')||'';
      const head=text(scope).split(/素材\s*ID/i)[0].slice(0,4000),drawerId=head.match(/(?:计划\s*ID|计划编号|(?:^|\s)ID)\s*[:：]?\s*(\d{12,22})(?!\d)/i)?.[1]||'';
      if(drawerId)return{url:location.href,planView,planId:drawerId,accountId};
    }
    return{url:location.href,planView,...planContext({planView})};
  }
  function selectedVideoIds(){return scan().rows.filter(row=>checkbox(row.el)?.checked()).map(row=>row.id);}
  async function clearVideoSelection(expected,guard){
    const check=()=>{guard?.();const snapshot=scan();if(!snapshot.planView||!C.samePlanContext(expected,{...planContext(snapshot),url:snapshot.url}))throw new Error('清除视频勾选时账户或计划已改变，已停止。');return snapshot;};
    const snapshot=check(),checked=snapshot.rows.filter(row=>checkbox(row.el)?.checked());if(!checked.length)return;
    for(const row of checked){check();const current=scan().rows.find(item=>item.id===row.id),cb=current&&checkbox(current.el);if(!cb)throw new Error('清除视频勾选时素材行已改变，已停止。');if(cb.checked())cb.click();}
    const deadline=Date.now()+2000;while(Date.now()<deadline){if(!check().rows.some(row=>checkbox(row.el)?.checked()))return;await new Promise(resolve=>setTimeout(resolve,100));}
    throw new Error('视频勾选未清除，未继续查找“更多筛选”。');
  }
  function toolbarCandidates(scope,table,count){
    return controls(scope,['删除']).filter(el=>{
      const row=el.closest(ROW);if(row&&C.materialIds(text(row)).length)return false;
      let parent=el.parentElement;
      for(let depth=0;parent&&scope.contains(parent)&&depth<12;depth++,parent=parent.parentElement){
        if(parent===table||parent.contains(table))break;
        const value=text(parent),match=value.match(/已选(?:择|中)?\s*(\d+)\s*(?:个|条|项)?\s*(?:视频|素材)/);
        if(value.length<1200&&!C.materialIds(value).length&&match&&Number(match[1])===count)return true;
      }
      return false;
    });
  }
  function findBatchDelete(table,count){
    // Toolbars may be siblings of several nested table wrappers, rather than children of the immediate parent.
    const surface=planSurface(planContext(scan()).planId),boundary=surface&&surface.contains(table)?surface:null;
    let scope=table.parentElement;
    for(let depth=0;scope&&depth<14;depth++,scope=scope.parentElement){
      const candidates=toolbarCandidates(scope,table,count);
      if(candidates.length>1)throw new Error('找到多个“已选视频”删除入口，已停止；请导出诊断。');
      if(candidates.length===1)return candidates[0];
      if(scope===boundary||scope===document.body)break;
    }
    const fallbackScope=boundary||videoScope();
    if(fallbackScope){
      const candidates=toolbarCandidates(fallbackScope,table,count);
      if(candidates.length===1)return candidates[0];
    }
    return null;
  }
  function hasVideoHeader(table){
    let scope=table;
    for(let depth=0;scope&&scope!==document.body&&depth<9;depth++,scope=scope.parentElement){
      if([...scope.querySelectorAll('thead th,[role="columnheader"]')].some(el=>visible(el)&&/^视频$/.test(text(el))))return true;
      if(scope.matches('[role="dialog"]'))break;
    }
    return false;
  }
  function videoHeaderCheckbox(table){
    const boundary=videoScope();let scope=table;
    for(let depth=0;scope&&depth<10;depth++,scope=scope.parentElement){
      const candidates=[];
      for(const header of scope.querySelectorAll('thead th,[role="columnheader"]')){
        if(!visible(header)||!/^视频$/.test(text(header)))continue;
        const row=header.closest('tr,[role="row"]')||header.closest('thead,[role="rowgroup"]'),cb=row&&checkbox(row);
        if(cb&&!candidates.some(other=>other.el===cb.el))candidates.push(cb);
      }
      if(candidates.length>1)throw new Error('当前素材区有多个“视频”全选框，未猜测点击。');
      if(candidates.length===1)return candidates[0];
      if(scope===boundary||scope===document.body)break;
    }
    return null;
  }
  function readToolbarCount(scope,table){
    const matches=[];
    for(const el of controls(scope,['删除'])){
      const row=el.closest(ROW);if(row&&C.materialIds(text(row)).length)continue;
      let parent=el.parentElement;
      for(let depth=0;parent&&scope.contains(parent)&&depth<12;depth++,parent=parent.parentElement){
        if(parent===table||parent.contains(table))break;
        const value=text(parent),match=value.match(/已选(?:择|中)?\s*(\d+)\s*(?:个|条|项)?\s*(?:视频|素材)/);
        if(value.length<1200&&!C.materialIds(value).length&&match){matches.push(Number(match[1]));break;}
      }
    }
    return matches.length===1?matches[0]:(matches.length?Math.max(...matches):null);
  }
  async function waitToolbarTarget(scope,table,targetCount,timeoutMs){
    const sleep=ms=>new Promise(r=>setTimeout(r,ms)),end=Date.now()+timeoutMs;
    while(Date.now()<end){
      const cur=readToolbarCount(scope,table);
      if(cur===targetCount)return cur;
      await sleep(70);
    }
    return readToolbarCount(scope,table);
  }
  async function openBatchDelete(ids, scanUrl, label, beforeSubmit) {
    const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
    const beforePage=C.pageIdentity(scanUrl),currentPage=C.pageIdentity(location.href);
    if(beforePage.origin!==currentPage.origin || beforePage.path!==currentPage.path || beforePage.accountId!==currentPage.accountId) throw new Error('账户或页面路径已改变，请重新扫描。');
    const snapshot=scan(), selected=new Set(ids);
    if(snapshot.readError)throw new Error(snapshot.readError);
    if(!snapshot.planView || !planContext(snapshot).planId) throw new Error('未识别当前计划素材抽屉，请先进入“素材 → 视频”。');
    if(dialogs().length) throw new Error('请先处理已有确认弹窗。');
    const matches=snapshot.rows.filter(row=>selected.has(row.id));
    if(matches.length!==ids.length || new Set(matches.map(row=>row.id)).size!==ids.length) throw new Error('素材行缺失或重复，请重新扫描。');
    if(matches.some(row=>!matchesLabels(row,label))) throw new Error('所选行当前不符合正在核对的标签，已停止。');
    const table=matches[0].el.closest('table,[role="table"],[role="grid"]');
    if(!table || matches.some(row=>!table.contains(row.el))) throw new Error('无法确认同一视频表格，请导出诊断供适配。');
    if(!hasVideoHeader(table))throw new Error('未确认当前表格的“视频”列，未点击删除。');
    const tableRows=snapshot.rows.filter(row=>table.contains(row.el));
    const surface=planSurface(planContext(snapshot).planId),toolbarScope=(surface&&surface.contains(table)?surface:null)||videoScope();
    for(const row of tableRows){const cb=checkbox(row.el);if(!cb)throw new Error('未找到视频行勾选框，已停止。');if(cb.checked()){cb.click();await sleep(80);}}
    await waitToolbarTarget(toolbarScope,table,0,1000);
    let usedHeader=false;
    if(tableRows.length===ids.length && tableRows.every(row=>selected.has(row.id))){
      const cb=videoHeaderCheckbox(table);
      if(cb){if(!cb.checked())cb.click();usedHeader=true;}
    }
    const clickRowCb=async(id,expectedCount)=>{
      const row=scan().rows.find(item=>item.id===id);
      const cb=row&&checkbox(row.el);
      if(!cb)throw new Error('勾选过程中页面发生变化。');
      if(!cb.checked()){
        cb.click();
        const after=await waitToolbarTarget(toolbarScope,table,expectedCount,900);
        if(after!==expectedCount&&!cb.checked()){
          const lbl=cb.el.closest('label');
          if(lbl&&lbl.querySelectorAll('input[type="checkbox"],[role="checkbox"]').length===1&&!lbl.querySelector('a,button')){
            lbl.click();
            await waitToolbarTarget(toolbarScope,table,expectedCount,900);
          }
        }
        await sleep(60);
      }
    };
    if(!usedHeader){
      let expectedCount=0;
      for(const id of ids){expectedCount++;await clickRowCb(id,expectedCount);}
      const midCount=readToolbarCount(toolbarScope,table);
      if(midCount!==null&&midCount!==ids.length){
        // Reconcile once if Qianchuan React dropped a rapid tick or stale closure
        await sleep(160);
        let cur=scan().rows.filter(r=>selected.has(r.id));
        let checkedNow=cur.filter(r=>checkbox(r.el)?.checked()).length;
        for(const r of cur){
          const cb=checkbox(r.el);
          if(cb&&!cb.checked()){checkedNow++;await clickRowCb(r.id,checkedNow);}
        }
      }
    }
    await sleep(220);
    const freshSnapshot=scan();if(freshSnapshot.readError)throw new Error(freshSnapshot.readError);
    const fresh=freshSnapshot.rows.filter(row=>table.contains(row.el));
    const checked=fresh.filter(row=>checkbox(row.el)?.checked()).map(row=>row.id);
    if(checked.length!==ids.length || checked.some(id=>!selected.has(id))) throw new Error(`实际勾选内容(${checked.length})与核对清单(${ids.length})不一致，未点击删除。`);
    let toolbarDelete=null;const deadline=Date.now()+6000;
    while(!toolbarDelete&&Date.now()<deadline){toolbarDelete=findBatchDelete(table,ids.length);if(!toolbarDelete)await sleep(180);}
    if(!toolbarDelete){
      const seen=[...new Set((text(videoScope()).match(/已选(?:择|中)?\s*\d+\s*(?:个|条|项)?\s*(?:视频|素材)/g)||[]).slice(0,4))];
      throw new Error(`未找到与本次勾选数量(${ids.length})一致的“已选视频 → 删除”入口${seen.length?'（当前看到：'+seen.join('、')+'）':''}；请导出诊断。`);
    }
    const finalSnapshot=scan();if(finalSnapshot.readError)throw new Error(finalSnapshot.readError);
    const finalRows=finalSnapshot.rows.filter(row=>table.contains(row.el)),finalChecked=finalRows.filter(row=>checkbox(row.el)?.checked()).map(row=>row.id);
    if(finalChecked.length!==ids.length||finalChecked.some(id=>!selected.has(id)))throw new Error('等待删除按钮期间勾选内容已变化，未点击删除。');
    beforeSubmit?.();
    toolbarDelete.click();
    return {ids,usedHeader};
  }
  function openDelete(id, scanUrl) {
    const beforePage=C.pageIdentity(scanUrl),currentPage=C.pageIdentity(location.href);
    if(beforePage.origin!==currentPage.origin || beforePage.path!==currentPage.path || beforePage.accountId!==currentPage.accountId) throw new Error('账户或页面路径已改变，请重新扫描。');
    if (!scan().planView) throw new Error('未识别为商品计划详情页。请打开计划的「素材 → 视频」，重新扫描。');
    if (dialogs().length) throw new Error('请先处理或关闭页面已有弹窗。');
    const row = locate(id);
    const actions = controls(row.el, ['删除', '移除']);
    if (actions.length !== 1) throw new Error('删除入口不唯一或不可见，请在千川页面手动处理。');
    actions[0].click();
    return { id, clickedAt: new Date().toISOString() };
  }
  function planIndicators(row){
    const scopes=[];
    const table=row.closest('table,[role="table"],[role="grid"]');
    const cells=[...row.children].filter(el=>el.matches('td,[role="cell"],[class*="table-cell"],[class*="tableCell"]'));
    if(table&&cells.length){
      let headerScope=table;
      for(let depth=0;headerScope&&depth<5;depth++,headerScope=headerScope.parentElement){
        const headers=[...headerScope.querySelectorAll('thead th,[role="columnheader"]')];
        const index=headers.findIndex(el=>/^(?:计划状态|投放状态)$/.test(text(el)));
        if(index>=0&&cells[index]){scopes.push(cells[index]);break;}
        if(headerScope===document.body)break;
      }
    }
    if(!scopes.length){
      const statusLabels=['投放中','已暂停','暂停中','已结束','待投放','审核中','未投放','未开启','已终止'];
      for(const anchor of controls(row,statusLabels)){
        let scope=anchor,parent=anchor.parentElement;
        for(let depth=0;parent&&parent!==row&&depth<8;depth++,parent=parent.parentElement){
          const value=text(parent);if(value.length>250||/(?:^|\s)ID\s*[:：]\s*\d{12,22}/i.test(value))break;
          scope=parent;
        }
        scopes.push(scope);
      }
      // Some skins wrap the status with a dedicated class but omit the plain status text.
      if(!scopes.length)for(const el of row.querySelectorAll('[class*="status"],[class*="Status"]'))if(visible(el)&&text(el).length<250)scopes.push(el);
    }
    const hasLimitBadge=scopes.some(scope=>controls(scope,['限']).length>0||controlText(scope)==='限');
    const hasEcoAdvice=scopes.some(scope=>controls(scope,['生态建议']).length>0||controlText(scope)==='生态建议');
    const hasReviewBadge=scopes.some(scope=>controls(scope,['审核建议']).length>0||controlText(scope)==='审核建议');
    const hasLimit=hasLimitBadge||hasEcoAdvice;
    const hasReviewAdvice=hasReviewBadge||hasEcoAdvice;
    return {hasLimit,hasLimitBadge,hasEcoAdvice,hasReviewBadge,hasReviewAdvice,needsScan:hasLimit||hasReviewAdvice,statusIdentified:scopes.length>0};
  }
  function planRows(){return withVisCache(()=>{
    const rows=[...document.querySelectorAll(ROW)].filter(visible);
    for(const node of controls(document.body,['素材','素材 >'])){
      let parent=node.parentElement;
      for(let depth=0;parent && parent!==document.body && depth<14;depth++,parent=parent.parentElement){
        const value=text(parent),ids=[...value.matchAll(/(?:^|\s)ID\s*[:：]\s*(\d{12,22})(?!\d)/gi)];
        if(ids.length>1)break;
        if(ids.length===1 && !C.materialIds(value).length){rows.push(parent);break;}
      }
    }
    const result=new Map();
    for(const row of rows){
      if(row.closest('[role="dialog"],[class*="drawer"],[class*="Drawer"]')||C.materialIds(text(row)).length)continue;
      const ids=[...text(row).matchAll(/(?:^|\s)ID\s*[:：]\s*(\d{12,22})(?!\d)/gi)];
      if(ids.length!==1)continue;
      const actions=controls(row,['素材','素材 >','素材>','素材 ›','素材›']);
      if(actions.length!==1)continue;
      const planId=ids[0][1],name=text(row).split(/\n|\s+ID\s*[:：]/i)[0].slice(0,100);
      if(!result.has(planId))result.set(planId,{planId,name,el:row,action:actions[0],...planIndicators(row)});
    }
    for(const [id,row] of result)planHandles.set(id,row);
    return [...result.values()];
  });}
  function canOpenPlanDirectly(planId){
    let row=planHandles.get(planId);
    const currentIds=row?[...text(row.el).matchAll(/(?:^|\s)ID\s*[:：]\s*(\d{12,22})(?!\d)/gi)].map(match=>match[1]):[];
    if(!row||!visible(row.el)||!row.el.contains(row.action)||!row.action.isConnected||currentIds.length!==1||currentIds[0]!==planId)row=planRows().find(item=>item.planId===planId);
    if(!row)return false;
    return controls(row.el,['素材','素材 >','素材>','素材 ›','素材›']).length===1;
  }
  function openPlan(planId){
    let row=planHandles.get(planId);
    const currentIds=row?[...text(row.el).matchAll(/(?:^|\s)ID\s*[:：]\s*(\d{12,22})(?!\d)/gi)].map(match=>match[1]):[];
    if(!row||!visible(row.el)||!row.el.contains(row.action)||!row.action.isConnected||currentIds.length!==1||currentIds[0]!==planId)row=planRows().find(row=>row.planId===planId);
    if(!row)throw new Error('当前列表已找不到计划 '+planId);
    const current=controls(row.el,['素材','素材 >','素材>','素材 ›','素材›']);if(current.length!==1)throw new Error('当前计划的素材入口已变化，请重新查找。');
    const target=current[0].closest('button,a,[role="button"]')||current[0];
    target.click();
  }
  function planSurface(planId){
    const matches=[];
    for(const el of document.querySelectorAll('[role="dialog"],[class*="drawer"],[class*="Drawer"]')){
      if(!visible(el))continue;const raw=rawText(el);
      if(raw.includes(planId)&&['数据','商品','素材','调控'].every(word=>raw.includes(word)))matches.push({el,len:raw.length});
    }
    matches.sort((a,b)=>a.len-b.len);
    return matches[0]?.el||null;
  }
  async function enterVideoView(planId,guard){
    const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const check=()=>{guard?.();if(livePlanContext().planId!==planId)throw new Error('进入素材时当前计划已改变。');};
    const selected=el=>{let node=el;for(let depth=0;node&&depth<4;depth++,node=node.parentElement){if(node.getAttribute('aria-selected')==='true'||node.getAttribute('aria-checked')==='true')return true;const cls=String(node.className||'');if(/(?:active|selected|checked)/i.test(cls)&&!/(?:inactive|unselected|unchecked)/i.test(cls))return true;}return false;};
    check();
    const initial=scan();if(initial.planView&&planContext(initial).planId===planId&&initial.videoTable)return;
    let surface=planSurface(planId);if(!surface)throw new Error('未识别当前计划的素材抽屉，无法自动进入。');
    const tabs=(surface,label)=>controls(surface,[label]).filter(el=>!el.closest('table,[role="table"],[role="grid"]'));
    let video=tabs(surface,'视频');
    if(!video.length){const material=tabs(surface,'素材');if(material.length!==1)throw new Error('未唯一识别计划内的“素材”标签。');material[0].click();}
    const deadline=Date.now()+5000;
    while(Date.now()<deadline){check();if(scan().videoTable)return;surface=planSurface(planId);video=surface?tabs(surface,'视频'):[];if(video.length===1){if(!selected(video[0]))video[0].click();return;}if(video.length>1)throw new Error('素材抽屉中的“视频”入口不唯一。');await sleep(100);}
    throw new Error('已打开素材，未等到“视频”标签；请导出诊断。');
  }
  function closeDrawer(planId){
    const now=livePlanContext();if(!now.planId)return true;
    if(now.planId!==planId)throw new Error('当前抽屉计划与待关闭计划不一致，已停止。');
    const candidates=[];
    for(const el of document.querySelectorAll('[role="dialog"],[class*="drawer"],[class*="Drawer"]')){
      if(!visible(el))continue;const raw=rawText(el);
      if(raw.includes(planId)&&/素材/.test(raw)&&/(?:视频|调控)/.test(raw))candidates.push({el,len:raw.length});
    }
    candidates.sort((a,b)=>a.len-b.len);
    const notFilterOrTable=el=>!el.closest('table,[role="table"],[role="grid"],[class*="select" i],[class*="picker" i],[class*="input" i],[class*="tag" i],[class*="choice" i],[class*="popover" i],[class*="filter" i],[class*="alert" i],[class*="notice" i]');
    for(const {el:drawer} of candidates){
      const explicit=[...drawer.querySelectorAll('[aria-label="关闭"],[aria-label="关闭素材"],[title="关闭"],[class*="drawer-close" i],[class*="drawer__close" i],[class*="drawerClose" i]')].filter(el=>visible(el)&&notFilterOrTable(el)).map(el=>el.closest('button,[role="button"]')||el);
      const uniqueExplicit=[...new Set(explicit)].filter(el=>!explicit.some(other=>other!==el&&other.contains(el)));
      if(uniqueExplicit.length===1){uniqueExplicit[0].click();return true;}
    }
    for(const {el:drawer} of candidates){
      const rect=drawer.getBoundingClientRect();
      const generic=[...drawer.querySelectorAll('[aria-label="Close" i],[title="Close" i],[class*="closeBtn" i],[class*="close-btn" i],[class*="closeIcon" i],[class*="close-icon" i]')].filter(el=>{
        if(!visible(el)||!notFilterOrTable(el))return false;
        if(el.closest('[class*="infoBar" i],[class*="drawer-header" i],[class*="drawerHeader" i]'))return true;
        const r=el.getBoundingClientRect();
        return r.top<=rect.top+96&&(r.right>=rect.right-120||r.left<=rect.left+48);
      }).map(el=>el.closest('button,[role="button"],a')||el);
      const uniqueGeneric=[...new Set(generic)].filter(el=>!generic.some(other=>other!==el&&other.contains(el)));
      if(uniqueGeneric.length===1){uniqueGeneric[0].click();return true;}
    }
    const dialogEl=candidates.find(c=>c.el.getAttribute('role')==='dialog')?.el||candidates[0]?.el;
    if(dialogEl){
      for(const type of ['keydown','keyup'])dialogEl.dispatchEvent(new KeyboardEvent(type,{key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true,cancelable:true}));
      return false;
    }
    throw new Error('未唯一识别素材抽屉关闭按钮，已停止查找，不猜测点击。');
  }
  function diagnosis(){
    const snapshot=scan(),current=planContext(snapshot);
    const candidates=[...document.querySelectorAll('[role="dialog"],[class*="drawer"],[class*="Drawer"]')].filter(visible).map(el=>({tag:el.tagName,role:el.getAttribute('role'),className:String(el.className).slice(0,160),header:text(el).split(/素材\s*ID/i)[0].slice(0,500)})).slice(0,12);
    const describe=el=>({tag:el.tagName,role:el.getAttribute('role'),className:String(el.className).slice(0,160),text:text(el).slice(0,180)});
    const deletionEntries=controls(document.body,['删除']).map(el=>({...describe(el),parents:[el.parentElement,el.parentElement?.parentElement,el.parentElement?.parentElement?.parentElement].filter(Boolean).map(describe)})).slice(0,30);
    const materialCandidates=materialAnchors(videoScope()).map(({id,el})=>{const parents=[];for(let depth=0;el&&depth<18;depth++,el=el.parentElement){parents.push({...describe(el),materialIds:C.materialIds(text(el)),checkbox:Boolean(checkbox(el)),cellCount:[...el.children].filter(child=>child.matches(CELL)).length});if(el.matches('table,[role="table"],[role="grid"]'))break;}return{id,parents};});
    return {page:C.pageIdentity(location.href),current,candidates,dialogs:dialogs().map(describe),planView:snapshot.planView,videoTab:snapshot.videoTab,videoTable:snapshot.videoTable,empty:snapshot.empty,emptyEvidence:snapshot.emptyEvidence,readError:snapshot.readError,declaredVideoCount:snapshot.declaredVideoCount,filterState:snapshot.filterState,loading:snapshot.loading,visibleMaterialIds:snapshot.visibleMaterialIds,materialCandidates,rows:snapshot.rows.map(({id,labels,removable})=>({id,labels,removable})),listedPlans:planRows().map(({planId,name,action,hasLimit,hasReviewAdvice,needsScan,statusIdentified})=>({planId,name,action:describe(action),hasLimit,hasReviewAdvice,needsScan,statusIdentified})),deletionEntries};
  }
  root.QCDom = { visible, text, rawText, controls, scan, locate, dialogs, openDelete, planContext,livePlanContext, openBatchDelete, confirmBatchRemoval, selectedVideoIds,clearVideoSelection, planRows, openPlan, canOpenPlanDirectly, enterVideoView, closeDrawer, diagnosis, findBatchDelete,videoScope,checkbox,matchesLabels };
})(__qccScope);
(function(root){
  'use strict';
  const D=root.QCDom,C=root.QCCore,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const fields=['商品','抖音号','投放状态','素材类型','标签','素材评价','素材评估','审核状态','素材状态'];
  const options=['首发素材','优质素材',...C.TARGET_LABELS,'审核通过','投放中','已暂停','全部'];
  const SELECT='select,[role="combobox"],[aria-haspopup="listbox"],[aria-expanded],[class*="select"],[class*="Select"],[class*="picker"],[class*="Picker"]';
  const MENU='[role="listbox"],[class*="select-dropdown"],[class*="select__dropdown"],[class*="select__popper"],[class*="select-panel"],[class*="dropdown-menu"],[class*="vmok-plugin-select-popup" i]';
  function menuNodes(){return [...document.querySelectorAll(MENU)].filter(el=>D.visible(el)&&!el.matches('button,a,input,select,textarea'));}
  const filterSteps=[];
  let appliedProof=null;
  function trace(step,name,entry,detail=''){filterSteps.push({at:new Date().toISOString(),step,field:name,detail,trigger:entry&&{tag:entry.trigger.tagName,className:String(entry.trigger.className),placeholder:entry.trigger.getAttribute('placeholder'),role:entry.trigger.getAttribute('role')}});if(filterSteps.length>200)filterSteps.shift();}
  function recentSteps(limit=30){return filterSteps.slice(-limit);}
  function check(expected,guard){guard?.();const live=D.livePlanContext();if(!live.planView||!C.samePlanContext(expected,live))throw Error('筛选或翻页时账户、计划已改变，已停止。');}
  function minimal(nodes){return [...new Set(nodes)].filter(el=>!nodes.some(other=>other!==el&&el.contains(other)));}
  function fieldLabels(scope,names){
    const wanted=new Set(names),anchors=[];
    const walker=document.createTreeWalker(scope,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
      acceptNode(node){
        if(node.nodeType===1){
          if(node.matches('table,[role="table"],[role="grid"],svg,[role="listbox"],[role="option"],[data-qcc-host],script,style'))return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node;
    while((node=walker.nextNode())){
      const value=(node.textContent||'').replace(/\s+/g,'').replace(/[:：]$/,'');
      if(!wanted.has(value)||!node.parentElement||!D.visible(node.parentElement))continue;
      anchors.push(node.parentElement);
    }
    if(scope!==document.body)for(const el of D.controls(scope,names))if(!el.closest('table,[role="table"],[role="grid"],svg,[role="listbox"],[role="option"]'))anchors.push(el);
    return minimal(anchors);
  }
  function activate(el){
    const EventType=el.ownerDocument.defaultView?.MouseEvent||el.ownerDocument.defaultView?.Event;
    if(EventType){el.dispatchEvent(new EventType('mousedown',{bubbles:true,cancelable:true,button:0,buttons:1}));el.dispatchEvent(new EventType('mouseup',{bubbles:true,cancelable:true,button:0,buttons:0}));}el.click();
  }
  function mouseDown(el){
    const EventType=el.ownerDocument.defaultView?.MouseEvent||el.ownerDocument.defaultView?.Event;
    if(EventType){el.dispatchEvent(new EventType('mousedown',{bubbles:true,cancelable:true,button:0,buttons:1}));el.dispatchEvent(new EventType('mouseup',{bubbles:true,cancelable:true,button:0,buttons:0}));}
  }
  function isTagOrClose(el,stopAt){
    for(let n=el;n&&n!==stopAt;n=n.parentElement){if(n.matches('[class*="tag" i],[class*="choice" i],[class*="clear" i],[class*="close" i]'))return true;}
    return false;
  }
  function openingTargets(entry){
    // Some readonly inputs stop click propagation; their own selection surface or arrow opens the menu.
    const nodes=[entry.trigger];
    const inner=[...entry.valueRoot.querySelectorAll('.ovui-select,.ovui-select-v2,.ovui-select__input,.ovui-select__selection,.ovui-select-v2__selection,[role="combobox"],[class*="select-selection" i],[class*="select__selection" i],[class*="select-selector" i],[class*="vmok-plugin-select" i],[class*="aurora-qc-select-content" i]')].filter(el=>D.visible(el)&&!el.closest(MENU)&&!isTagOrClose(el,entry.valueRoot));
    const leaves=inner.filter(el=>!inner.some(other=>other!==el&&el.contains(other)));
    const bases=inner.filter(el=>el.matches('.ovui-select,.ovui-select-v2,[role="combobox"]')),separate=bases.filter(el=>!bases.some(other=>other!==el&&other.contains(el)));
    if(separate.length>1)throw Error('同一素材字段内有多个选择框，未猜测点击。');
    nodes.push(...leaves,...inner.reverse());
    for(let el=entry.trigger.parentElement;el&&entry.box.contains(el);el=el.parentElement){
      if(el.matches('[role="combobox"],.ovui-select__input,.ovui-select-v2__selection,.ovui-select,[class*="select-selection" i],[class*="select__selection" i],[class*="select-selector" i],[class*="vmok-plugin-select" i],[class*="aurora-qc-select" i]'))nodes.push(el);
      if(el===entry.valueRoot)break;
    }
    const arrows=[...entry.valueRoot.querySelectorAll('.ovui-select__arrow,[class*="select-arrow" i],[class*="select__arrow" i],[class*="select-suffix" i]')].filter(D.visible);
    if(arrows.length===1)nodes.push(arrows[0]);
    if(!nodes.includes(entry.valueRoot))nodes.push(entry.valueRoot);
    return [...new Set(nodes)].filter(D.visible);
  }
  function filterButton(){
    const scope=D.videoScope();
    const raw=[...scope.querySelectorAll('button,a,[role="button"],span,div')].filter(el=>D.visible(el)&&!el.closest('table,[role="table"],[role="grid"]')&&/^更多筛选\s*\d*$/.test(D.rawText(el)));
    const buttons=[...new Set(raw.map(el=>{const b=el.closest('button,a,[role="button"]');return b&&scope.contains(b)&&/^更多筛选\s*\d*$/.test(D.rawText(b))?b:el;}))];
    return buttons.filter(el=>!buttons.some(other=>other!==el&&((other.contains(el)&&other.matches('button,a,[role="button"]'))||(el.contains(other)&&!el.matches('button,a,[role="button"]')))));
  }
  function filterPanels(){
    const candidates=[];
    for(const label of fieldLabels(document.body,fields)){
      let el=label.parentElement;
      for(let depth=0;el&&el!==document.body&&depth<12;depth++,el=el.parentElement){
        if(el.querySelector('table,[role="table"],[role="grid"]'))break;
        const value=D.rawText(el);if(value.length>6000||C.materialIds(value).length)break;
        if(!value.includes('确定')||!value.includes('取消'))continue;
        if(D.controls(el,['确定']).length===1&&D.controls(el,['取消']).length===1&&fieldLabels(el,fields).length>=2)candidates.push(el);
      }
    }
    return minimal(candidates);
  }
  function filterOpening(){
    // Once the form starts rendering, wait for its buttons instead of toggling it closed.
    return fieldLabels(document.body,fields).some(label=>{
      if(label.closest('table,[role="table"],[role="grid"],[role="row"],[role="columnheader"]'))return false;
      for(let el=label.parentElement,depth=0;el&&el!==document.body&&depth<7;el=el.parentElement,depth++){
        if(el.matches('table,[role="table"],[role="grid"]')||el.querySelector('table,[role="table"],[role="grid"]')||C.materialIds(D.rawText(el)).length)break;
        // Column titles share these names. Require label-associated input controls, not just text.
        if(fields.filter(name=>field(el,name)).length>=2)return true;
      }
      return false;
    });
  }
  async function openFilterPanel(expected,guard){
    let trigger=filterButton();const ready=Date.now()+3000;
    while(!trigger.length&&Date.now()<ready){check(expected,guard);await sleep(60);trigger=filterButton();}
    if(trigger.length!==1)throw Error('未唯一识别“更多筛选”，不能自动查找问题素材。请导出诊断。');
    const actions=button=>{const targets=[button],scope=D.videoScope();for(let el=button.parentElement,depth=0;el&&scope.contains(el)&&depth<4;el=el.parentElement,depth++){if(!/^更多筛选\s*\d*$/.test(D.rawText(el))||el.querySelector('table'))break;targets.push(el);}return targets.flatMap(target=>[{target,kind:'click'},{target,kind:'mousedown'}]);};
    let attempts=actions(trigger[0]);
    let attempt=0,nextAttempt=0;const end=Date.now()+12000;
    while(Date.now()<end){
      check(expected,guard);const candidates=filterPanels();
      if(candidates.length>1)throw Error('多个筛选面板同时打开，已停止。');
      if(candidates.length===1)return candidates[0];
      if((attempt===0||!filterOpening())&&attempt<attempts.length&&Date.now()>=nextAttempt){
        let action=attempts[attempt++];
        if(!action.target.isConnected||!D.visible(action.target)){
          const fresh=filterButton();if(fresh.length>1)throw Error('更多筛选入口不唯一，已停止。');
          if(!fresh.length){attempt--;await sleep(100);continue;}
          attempts=actions(fresh[0]);attempt=1;action=attempts[0];trace('panel-control-refreshed','更多筛选',{trigger:fresh[0]});
        }
        trace('panel-open-'+action.kind,'更多筛选',{trigger:action.target});
        if(action.kind==='mousedown')mouseDown(action.target);else action.target.click();
        // Qianchuan takes ~2.7-2.9s to render the filter panel; retrying earlier toggles it closed.
        nextAttempt=Date.now()+4000;
      }
      await sleep(150);
    }
    throw Error('未等到“更多筛选”面板，请导出诊断。');
  }
  function field(panel,name){
    const labels=fieldLabels(panel,[name]);if(labels.length!==1)return null;
    const label=labels[0];let box=label;
    for(let depth=0;box&&panel.contains(box)&&depth<12;depth++,box=box.parentElement){
      if(fieldLabels(box,fields.filter(other=>other!==name)).length)break;
      const triggers=[...box.querySelectorAll(SELECT)].filter(el=>D.visible(el)&&!el.contains(label)&&!el.closest('[role="listbox"],[role="option"]')&&!el.matches('input[type="checkbox"],input[type="radio"]'));
      const outer=triggers.filter(el=>!triggers.some(other=>other!==el&&other.contains(el)));
      if(outer.length===1){
        const root=outer[0];
        const inputs=[...root.querySelectorAll('input:not([type="checkbox"]):not([type="radio"])')].filter(el=>D.visible(el)&&(/请选择|选择/.test(el.getAttribute('placeholder')||'')||el.getAttribute('role')==='combobox'));
        const markers=D.controls(root,['请选择','全部','不限']).filter(el=>!isTagOrClose(el,root));
        const trigger=root.matches('select,input')?root:inputs.length===1?inputs[0]:markers.length===1?markers[0]:root;
        return{box,trigger,valueRoot:root,method:inputs.length===1?'label-placeholder-input':'associated-control'};
      }
      // A label-associated plain div may carry only a placeholder, an arrow and a mouse handler.
      if(!outer.length){const markers=D.controls(box,['请选择','全部','不限',...options]).filter(el=>!el.contains(label)&&el!==label&&!isTagOrClose(el,box));if(markers.length===1){let root=markers[0];while(root.parentElement&&box.contains(root.parentElement)&&!root.parentElement.contains(label))root=root.parentElement;return{box,trigger:markers[0],valueRoot:root,method:'associated-value'};}}
      if(box===panel)break;
    }
    return null;
  }
  function optionEntry(el,menu){
    let fallback=null;
    for(let depth=0;el&&menu.contains(el)&&depth<7;depth++,el=el.parentElement){
      if(el.matches('[role="option"],[role="checkbox"],option')||el.hasAttribute('aria-selected')||el.hasAttribute('aria-checked')||D.checkbox(el))return el;
      if(el.matches('label,[class*="select-option"],[class*="select__option"],[class*="dropdown-menu-item"]'))fallback=el;
      if(el===menu)break;
    }
    return fallback;
  }
  function menus(trigger){
    let ids='';for(let el=trigger,depth=0;el&&depth<5;el=el.parentElement,depth++){if(fieldLabels(el,fields).length>1)break;const children=el.querySelectorAll('[aria-controls]');ids=el.getAttribute('aria-controls')||(children.length===1?children[0].getAttribute('aria-controls'):'')||'';if(ids)break;}
    const controlled=ids.split(/\s+/).map(id=>document.getElementById(id)).filter(el=>el&&D.visible(el));
    if(ids&&controlled.length)return controlled;
    let result=menuNodes();
    // Older skins render a checkbox list without listbox/option roles.
    for(const anchor of D.controls(document.body,options)){
      if(anchor.closest('table,[data-qcc-host]'))continue;
      let scope=anchor.parentElement;
      for(let depth=0;scope&&scope!==document.body&&depth<5;depth++,scope=scope.parentElement){if(D.text(scope).length>1800||fields.some(name=>D.controls(scope,[name]).length))break;const entries=D.controls(scope,options);if(entries.length>=2&&entries.every(el=>optionEntry(el,scope))){result.push(scope);break;}}
    }
    return minimal(result);
  }
  function selected(entry){
    const cb=D.checkbox(entry);if(cb)return cb.checked();
    for(const attr of ['aria-selected','aria-checked'])if(entry.hasAttribute(attr))return entry.getAttribute(attr)==='true';
    const child=entry.querySelector('[aria-checked],[aria-selected]');if(child)return child.getAttribute('aria-checked')==='true'||child.getAttribute('aria-selected')==='true';
    if(entry.matches('option'))return entry.selected;
    return /(?:^|[-_\s])(?:selected|checked)(?:$|[-_\s])/i.test(String(entry.className))||Boolean(entry.querySelector('[class*="--checked"],[class*="is-checked"]'));
  }
  async function choose(panel,name,value,expected,guard,{allowMissing=false}={}){
    const wanted=value===null?[]:Array.isArray(value)?value:[value];
    check(expected,guard);const entry=field(panel,name);if(!entry)throw Error('未识别筛选项“'+name+'”，未继续扫描。请导出诊断。');
    trace(value===null?'clear-open':'choose-open',name,entry,value||'');
    if(entry.trigger.matches('select')){
      const native=[...entry.trigger.options].filter(option=>value===null?!option.value:!option.disabled&&wanted.includes(D.text(option))),chosen=value===null?[]:native.map(option=>D.text(option)),missing=wanted.filter(label=>!chosen.includes(label));
      if(chosen.length>1&&!entry.trigger.multiple)throw Error('“'+name+'”不是多选框，未提交不完整筛选。');
      if(value!==null&&missing.length&&!allowMissing)throw Error(name+'中未找到全部指定选项。');
      for(const option of entry.trigger.options)option.selected=native.includes(option);if(native[0]&&!entry.trigger.multiple)entry.trigger.value=native[0].value;entry.trigger.dispatchEvent(new Event('change',{bubbles:true}));return{selected:chosen,missing};
    }
    // Close a previous selector by clicking the filter panel background, then click the actual trigger directly.
    if(menuNodes().length){activate(panel);await sleep(60);}
    const baselineMenus=new Set(menus(entry.trigger));
    const targets=openingTargets(entry),attempts=targets.flatMap(target=>[{target,kind:'click'},{target,kind:'mousedown'}]);
    if(entry.trigger.matches('input')&&typeof entry.trigger.focus==='function')attempts.splice(1,0,{target:entry.trigger,kind:'focus'});
    let menu=null,attempt=0,nextAttempt=0,openedSince=0,tracedOpened=false;const deadline=Date.now()+Math.max(5200,attempts.length*550+800);
    while(Date.now()<deadline){
      check(expected,guard);if(!D.visible(panel)){trace('panel-closed',name,entry);throw Error('点击“'+name+'”下方的请选择后筛选面板已关闭，请导出诊断。');}
      const available=menus(entry.trigger),opened=available.filter(scope=>!baselineMenus.has(scope));
      const candidates=available.filter(scope=>value===null?D.controls(scope,options).length>0:wanted.some(label=>D.controls(scope,[label]).length===1)||(allowMissing&&D.controls(scope,['首发素材','优质素材','审核通过']).length>0));
      if(candidates.length>1)throw Error('出现多个“'+(value||name)+'”选项列表，已停止。');if(candidates.length===1){menu=candidates[0];break;}
      if(opened.length){
        if(!openedSince)openedSince=Date.now();
        if(!tracedOpened){tracedOpened=true;trace('opened-empty',name,entry,opened.slice(0,2).map(el=>el.tagName+'.'+String(el.className||'').slice(0,60)+':'+D.text(el).slice(0,80)).join(' | '));}
      }else{openedSince=0;tracedOpened=false;}
      // Retry fallback actions if nothing opened OR if an empty/loading placeholder stayed stuck >1500ms.
      const stuckOpened=openedSince>0&&Date.now()-openedSince>=1500;
      if(attempt<attempts.length&&Date.now()>=nextAttempt&&(!opened.length||stuckOpened)){
        const action=attempts[attempt++];
        trace('open-'+action.kind,name,entry,action.target.tagName+'.'+String(action.target.className)+(stuckOpened?' [retry-after-empty]':''));
        if(action.kind==='mousedown')mouseDown(action.target);else if(action.kind==='focus')action.target.focus({preventScroll:true});else action.target.click();
        nextAttempt=Date.now()+480;
        if(stuckOpened)openedSince=Date.now();
      }
      await sleep(60);
    }
    if(!menu)throw Error('“'+name+'”下拉未展开或未识别到选项，已停止，未提交删除。请导出诊断。');
    trace('menu-open',name,entry);
    // Scroll only inside genuinely scrollable containers of this verified menu.
    function scrollableRoots(){
      return [...new Set([menu,...menu.querySelectorAll('[class*="scroll"],[class*="Scroll"],[class*="list"],[class*="List"],ul,[role="listbox"],div')])].filter(el=>{
        if(!D.visible(el)||el.clientHeight<=0||el.scrollHeight<=el.clientHeight+3)return false;
        const oy=getComputedStyle(el).overflowY;
        return oy==='auto'||oy==='scroll'||oy==='overlay';
      });
    }
    const scrollRoots=scrollableRoots();
    const isInMenuView=el=>{
      if(!el||typeof el.getBoundingClientRect!=='function'||typeof menu.getBoundingClientRect!=='function')return false;
      const r=el.getBoundingClientRect(),m=menu.getBoundingClientRect();
      return r.height>0&&r.top>=m.top-2&&r.bottom<=m.bottom+2;
    };
    const findOption=async label=>{
      for(let pass=0;pass<=12;pass++){
        check(expected,guard);
        const nodes=D.controls(menu,[label]);
        if(nodes.length>1)throw Error('筛选选项不唯一，已停止。');
        if(nodes.length===1){if(!isInMenuView(nodes[0]))nodes[0].scrollIntoView?.({block:'nearest'});return optionEntry(nodes[0],menu);}
        if(pass===12||!scrollRoots.length)break;
        let moved=false;
        for(const root of scrollRoots){
          const prev=root.scrollTop;
          root.scrollTop=pass===0?0:Math.min(root.scrollHeight-root.clientHeight,root.scrollTop+Math.max(40,root.clientHeight*.75));
          if(Math.abs(root.scrollTop-prev)>=1){moved=true;const EventType=root.ownerDocument.defaultView.Event;root.dispatchEvent(new EventType('scroll',{bubbles:true}));}
        }
        if(pass>0&&!moved)break;
        await sleep(60);
      }
      return null;
    };
    let selectedLabels=wanted,missing=[],availableNames=null;
    if(allowMissing){
      const names=new Set(),stuckScroll=new WeakSet();let completed=false,signature='',stable=0,lastBusyInfo='',lastNames='';const end=Date.now()+6000;
      for(const root of scrollRoots){const prev=root.scrollTop;root.scrollTop=0;if(Math.abs(root.scrollTop-prev)>=1)root.dispatchEvent(new root.ownerDocument.defaultView.Event('scroll',{bubbles:true}));}
      while(Date.now()<end){
        check(expected,guard);if(!D.visible(menu))throw Error('读取可用标签时下拉提前关闭，未把未读到的标签当作缺失。');
        const busyNodes=[...(menu.matches('[aria-busy="true"]')?[menu]:[]),...menu.querySelectorAll('[aria-busy="true"],[role="progressbar"],[class*="spin-spinning"],[class*="spin--spinning"],.ovui-spin--spinning,[class*="loading-icon"]')].filter(D.visible);
        if(busyNodes.length){lastBusyInfo=busyNodes.slice(0,2).map(n=>n.tagName+'.'+String(n.className||'').slice(0,50)).join('|');stable=0;await sleep(100);continue;}
        lastBusyInfo='';
        const nodes=D.controls(menu,options);for(const node of nodes){if(!optionEntry(node,menu))throw Error('筛选项的勾选状态未识别，未把它当作缺失。');names.add(D.text(node));}
        const current=nodes.map(node=>D.text(node)).sort().join('|');lastNames=current;if(!current){stable=0;await sleep(80);continue;}
        if(current===signature)stable++;else{signature=current;stable=0;}
        const moving=scrollRoots.filter(root=>!stuckScroll.has(root)&&root.scrollTop+root.clientHeight<root.scrollHeight-3);
        if(moving.length&&stable>=1){
          let movedAny=false;
          for(const root of moving){
            const prev=root.scrollTop;
            root.scrollTop=Math.min(root.scrollHeight-root.clientHeight,root.scrollTop+Math.max(40,root.clientHeight*.75));
            if(Math.abs(root.scrollTop-prev)>=1){movedAny=true;root.dispatchEvent(new root.ownerDocument.defaultView.Event('scroll',{bubbles:true}));}
            else stuckScroll.add(root);
          }
          if(movedAny){stable=0;signature='';}
          else if(stable>=2){completed=true;break;}
        }else if(!moving.length&&stable>=2){completed=true;break;}
        await sleep(80);
      }
      if(!completed){
        const scrollInfo=scrollRoots.map(r=>`${Math.round(r.scrollTop)}/${Math.round(r.clientHeight)}/${Math.round(r.scrollHeight)}${stuckScroll.has(r)?'(stuck)':''}`).join(',');
        trace('allow-missing-timeout',name,entry,`busy=${lastBusyInfo||'none'} names=${lastNames.slice(0,100)||'empty'} scroll=${scrollInfo||'none'}`);
        throw Error('下拉列表尚未完整加载，未把剩余标签当作缺失。');
      }
      availableNames=[...names];selectedLabels=wanted.filter(label=>names.has(label));missing=wanted.filter(label=>!names.has(label));trace('available-labels',name,entry,JSON.stringify({selected:selectedLabels,missing}));
      if(!selectedLabels.length)return{selected:[],missing};
    }
    const records=D.controls(menu,options).map(el=>({el,entry:optionEntry(el,menu),name:D.text(el)}));
    if(availableNames){for(const label of availableNames.filter(label=>!selectedLabels.includes(label))){const current=await findOption(label);if(!current)throw Error('选择标签时菜单发生变化，未继续筛选。');if(selected(current))current.click();}}
    else for(const item of records)if(item.entry&&!selectedLabels.includes(item.name)&&selected(item.entry)){check(expected,guard);item.entry.click();}
    for(const label of selectedLabels){const current=await findOption(label);if(!current)throw Error('“'+name+'”未找到已读取选项“'+label+'”，未提交筛选。');if(!selected(current))current.click();await sleep(30);}
    await sleep(50);
    // Some single-select menus close immediately; multi-select menus must show the requested checkbox as checked.
    if(value===null){if(records.some(item=>item.entry&&selected(item.entry)))throw Error('“'+name+'”的筛选标签未清空，未叠加另一组条件。');trace('cleared',name,entry);}
    else{if(selectedLabels.length>1&&!D.visible(menu))throw Error('多选框提前关闭，未确认现有问题项全部选中。');if(D.visible(menu))for(const label of selectedLabels){const current=await findOption(label);if(!current||!selected(current))throw Error('未确认全部现有问题项已选中，未提交筛选。');}trace('chosen',name,entry,selectedLabels.join('、'));}
    return{selected:selectedLabels,missing};
  }
  function hasFilter(label,snapshot=D.scan()){
    const labels=Array.isArray(label)?label:[label],shown=C.targetLabels(snapshot.filterState.replace(/([^\d])\s*\d+$/,'$1'));if(labels.every(item=>shown.includes(item)))return true;
    const context=D.planContext(snapshot);return Boolean(labels.length>1&&appliedProof&&appliedProof.planId===context.planId&&appliedProof.accountId===context.accountId&&appliedProof.signature===snapshot.filterState&&labels.length===appliedProof.labels.length&&labels.every(item=>appliedProof.labels.includes(item)));
  }
  function blockingDialogs(){const panels=filterPanels();return D.dialogs().filter(dialog=>!panels.some(panel=>dialog.contains(panel)||panel.contains(dialog)));}
  function displayedValue(el){
    if(el.matches('select'))return [...el.options].filter(option=>option.selected&&option.value).map(option=>D.text(option)).join(' ');
    const parts=[],walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node;
    while((node=walker.nextNode()))if((node.textContent||'').trim()&&D.visible(node.parentElement)&&!node.parentElement.closest('svg,[aria-hidden="true"],[role="listbox"],[role="option"]'))parts.push(node.textContent);
    for(const input of el.querySelectorAll('input[readonly],input[role="combobox"]'))if(D.visible(input)&&input.value?.trim())parts.push(input.value);
    return C.norm(parts.join(' '));
  }
  async function waitField(panel,name,expected,guard,timeoutMs=1200){
    const end=Date.now()+timeoutMs;
    while(Date.now()<end){
      check(expected,guard);
      const match=field(panel,name);
      if(match)return match;
      await sleep(80);
    }
    return field(panel,name);
  }
  async function clearMaterialGroup(panel,name,expected,guard){
    const isEmpty=value=>!value||/^(?:请选择.*|全部|不限|选择.*)$/.test(value);
    let entry=field(panel,name);if(!entry||isEmpty(displayedValue(entry.valueRoot||entry.trigger)))return;
    const hover=el=>{const EventType=el.ownerDocument.defaultView?.MouseEvent;if(EventType){el.dispatchEvent(new EventType('mouseenter',{bubbles:true}));el.dispatchEvent(new EventType('mouseover',{bubbles:true}));}};
    // Filled selects may replace the placeholder input with collapsed tags. Remove only this field's tags.
    for(let pass=0;pass<30;pass++){
      check(expected,guard);entry=await waitField(panel,name,expected,guard,1200);if(!entry)throw Error('清除“'+name+'”标签后控件消失，请导出诊断。');
      const root=entry.valueRoot||entry.trigger,before=displayedValue(root);if(isEmpty(before)){trace('chips-cleared',name,entry);return;}
      hover(root);
      const allClear=[...root.querySelectorAll('[class*="select__clear" i],[class*="select-clear" i],[class*="selectClear" i],[class*="clear-icon" i],[class*="clearIcon" i]')].filter(el=>D.visible(el)&&!el.closest('[class*="tag" i],[class*="choice" i]'));
      const tagCloses=[...root.querySelectorAll('[class*="close" i],[class*="choice-remove" i],[class*="choice__remove" i],[aria-label="移除标签"],[aria-label="删除标签"]')].filter(el=>D.visible(el)&&!el.closest(MENU)&&Boolean(el.closest('[class*="tag" i],[class*="choice" i]')));
      const nodes=allClear.length?allClear:tagCloses,targets=[...new Set(nodes)].filter(el=>!nodes.some(other=>other!==el&&other.contains(el)));
      if(!targets.length)break;if(allClear.length&&targets.length!==1)throw Error('素材字段清除入口不唯一，已停止。');
      trace('clear-tag',name,entry);targets[0].click();await sleep(80);
      // React briefly unmounts the collapsed chip box while restoring the empty input; wait up to 1200ms.
      const fresh=await waitField(panel,name,expected,guard,1200);if(!fresh)throw Error('清除素材标签后控件消失，已停止。');
      if(displayedValue(fresh.valueRoot||fresh.trigger)===before)break;
    }
    entry=await waitField(panel,name,expected,guard,1200);if(entry&&isEmpty(displayedValue(entry.valueRoot||entry.trigger))){trace('chips-cleared',name,entry);return;}
    await choose(panel,name,null,expected,guard);check(expected,guard);
    const after=await waitField(panel,name,expected,guard,1200);if(!after)throw Error('清除“'+name+'”标签后控件消失，请导出诊断。');if(!isEmpty(displayedValue(after.valueRoot||after.trigger)))throw Error('“'+name+'”旧标签仍在，已停止切换组别。');
  }
  async function applyProblemFilter(label,expected,{guard}={}){
    const labels=[...new Set(Array.isArray(label)?label:[label])];
    if(!labels.length||labels.some(item=>!C.TARGET_LABELS.includes(item)))throw Error('不支持的素材标签。');
    if(new Set(labels.map(item=>C.TARGET_LABELS.indexOf(item)<4?'evaluation':'audit')).size!==1)throw Error('素材评价和素材状态必须分开筛选，未同时勾选两组。');check(expected,guard);appliedProof=null;
    const existing=filterPanels();if(existing.length>1)throw Error('多个筛选面板同时打开，已停止。');
    if(D.dialogs().some(dialog=>!existing.some(panel=>dialog.contains(panel)||panel.contains(dialog))))throw Error('存在未处理弹窗，未切换筛选。');
    await D.clearVideoSelection(expected,guard);
    const panel=existing[0]||await openFilterPanel(expected,guard);
    const group=C.TARGET_LABELS.indexOf(labels[0])<4?(field(panel,'素材评价')?'素材评价':field(panel,'素材评估')?'素材评估':'素材状态'):(field(panel,'审核状态')?'审核状态':'素材状态');
    // Preserve delivery/product filters. Clear only the non-target material fields so they never form an AND condition; choose() reconciles the target field directly.
    for(const name of ['素材评价','素材评估','审核状态','素材状态'])if(name!==group)await clearMaterialGroup(panel,name,expected,guard);
    const choice=await choose(panel,group,labels.length===1?labels[0]:labels,expected,guard,{allowMissing:labels.length>1}),selectedLabels=choice.selected;
    if(!selectedLabels.length){const cancel=D.controls(panel,['取消']);if(cancel.length!==1)throw Error('本组没有可选问题项，但取消按钮不唯一，已停止。');cancel[0].click();const end=Date.now()+3000;while(D.visible(panel)&&Date.now()<end){check(expected,guard);await sleep(80);}if(D.visible(panel))throw Error('未能关闭无目标标签的筛选面板，已停止。');return{group,selectedLabels:[],missingLabels:choice.missing,skipped:true};}
    check(expected,guard);const confirm=D.controls(panel,['确定']);if(confirm.length!==1)throw Error('筛选确定按钮不唯一，已停止。');confirm[0].click();
    const accepted=Date.now()+5000;
    while(Date.now()<accepted){check(expected,guard);if(!D.visible(panel)){const snapshot=D.scan(),shown=C.targetLabels(snapshot.filterState.replace(/([^\d])\s*\d+$/,'$1'));if(selectedLabels.every(item=>shown.includes(item))||(selectedLabels.length>1&&shown.some(item=>selectedLabels.includes(item)))){appliedProof={...D.planContext(snapshot),labels:selectedLabels,signature:snapshot.filterState};return{label:selectedLabels,group,selectedLabels,missingLabels:choice.missing,skipped:false};}}await sleep(100);}
    throw Error('未确认“'+label+'”筛选已生效，未将当前页当成筛选结果。');
  }
  const PAGER='[class*="pagination"],[class*="Pagination"],[class*="pager"],[class*="Pager"],[role="navigation"][aria-label*="分页"]';
  const NEXT='[aria-label="下一页"],[title="下一页"],[aria-label="Next page"],[class*="pagination-next"],[class*="pagination__next"],[class*="pagination-item-next"],[class*="pager-next"]';
  const SIZE='select,[role="combobox"],[class*="select__"],[class*="select-"],[class~="oc-select"],[class*="page-size"],[class*="pageSize"]';
  function pageDisabled(el){return Boolean(el?.closest('[disabled],[aria-disabled="true"],[class*="--disabled"],[class*="-disabled"],[class*="is-disabled"],[class*="_disabled"],[class~="disabled"]'));}
  function pageAction(el,block){
    const action=el.closest('button,a,[role="button"],li,[tabindex]');if(action&&action!==block&&block.contains(action))return action;
    if(el.closest('svg'))el=el.closest('svg').parentElement;
    while(el&&el!==block&&typeof el.click!=='function')el=el.parentElement;
    return el===block?null:el;
  }
  function pageNumbers(block){
    return minimal([...block.querySelectorAll('button,a,span,div,li,[role="button"]')].filter(el=>{
      if(!D.visible(el)||!/^\d+$/.test(D.text(el))||el.closest(SIZE))return false;
      for(let parent=el.parentElement;parent&&parent!==block;parent=parent.parentElement)if(/共\s*\d+\s*条|\d+\s*条\s*\/\s*页/.test(D.text(parent)))return false;
      return true;
    }));
  }
  function readPager(block){
    const numbers=pageNumbers(block),explicit=[...new Set([...block.querySelectorAll(NEXT)].filter(D.visible).map(el=>pageAction(el,block)).filter(Boolean))];
    if(!numbers.length)return null;
    let next=explicit,previous=[];
    if(!next.length&&numbers.length){
      // Older skins expose only two icon buttons, on opposite sides of the numbered pages.
      const icons=[...new Set([...block.querySelectorAll('button,a,li,[role="button"],[tabindex],svg,span,div')].filter(el=>{
        if(!D.visible(el)||el.closest(SIZE))return false;const copy=el.cloneNode(true);copy.querySelectorAll('svg').forEach(node=>node.remove());
        return el.tagName.toLowerCase()==='svg'||/^[‹›<>❮❯«»]$/.test(D.text(copy))||(!D.text(copy)&&el.matches('button,a,li,[role="button"],[tabindex]'));
      }).map(el=>pageAction(el,block)).filter(Boolean))];
      const actions=icons.filter(el=>!icons.some(other=>other!==el&&other.contains(el)));
      const order=[...block.querySelectorAll('*')],firstIndex=order.indexOf(numbers[0]),lastIndex=order.indexOf(numbers[numbers.length-1]);
      previous=actions.filter(el=>order.indexOf(el)<firstIndex);
      next=actions.filter(el=>order.indexOf(el)>lastIndex);
      if(previous.length!==1||next.length!==1)return null;
    }
    if(next.length!==1)return null;
    const active=numbers.filter(el=>{for(let node=el;node&&node!==block;node=node.parentElement)if(['page','true'].includes(node.getAttribute('aria-current'))||node.getAttribute('aria-selected')==='true'||/(?:^|[-_\s])(?:active|selected|current)(?:$|[-_\s])/i.test(String(node.className)))return true;return false;});
    const values=[...new Set(active.map(el=>Number(D.text(el))))];let page=values.length===1?values[0]:null;
    if(page===null&&values.length===0&&previous.length===1&&pageDisabled(previous[0])&&numbers.some(el=>D.text(el)==='1'))page=1;
    return{root:block,page,next:pageDisabled(next[0])?null:next[0]};
  }
  function pagination(){
    const scope=D.videoScope(),roots=[...scope.querySelectorAll(PAGER)].filter(D.visible);
    // A compact footer with a record total and page-size selector also identifies this layout.
    for(const anchor of [...scope.querySelectorAll('span,div,p')].filter(el=>D.visible(el)&&/^共\s*\d+\s*条(?:记录)?$/.test(D.text(el)))){
      for(let el=anchor.parentElement,depth=0;el&&el!==scope&&depth<5;el=el.parentElement,depth++){
        if(el.querySelector('table,[role="table"],[role="grid"]')||D.text(el).length>300)break;
        if(/\d+\s*条\s*\/\s*页/.test(D.text(el))&&pageNumbers(el).length){roots.push(el);break;}
      }
    }
    const usable=roots.map(readPager).filter(Boolean),blocks=minimal(usable.map(item=>item.root));
    if(blocks.length>1)throw Error('当前素材区有多个分页控件，已停止。');
    if(blocks.length===1)return usable.find(item=>item.root===blocks[0]);
    const snapshot=D.scan();if(snapshot.declaredVideoCount>snapshot.rows.length||roots.some(root=>pageNumbers(root).some(el=>Number(D.text(el))>1)))throw Error('素材不止当前页，但未唯一识别分页箭头，请导出诊断。');
    return{root:null,page:1,next:null};
  }
  function nextVideoPage(expected,guard){check(expected,guard);const state=pagination();if(!state.next)return false;state.next.click();return true;}
  function firstVideoPage(expected,guard){check(expected,guard);const state=pagination();if(!state.root||state.page===1)return false;if(state.page===null)throw Error('未确认筛选后的素材页码，未跳过前面的分页。');const first=D.controls(state.root,['1']);if(first.length!==1)throw Error('筛选后未返回第一页，且未识别第一页入口。');first[0].click();return true;}
  async function clearVideoSearch(expected,guard){
    check(expected,guard);const inputs=[...D.videoScope().querySelectorAll('input[placeholder]')].filter(input=>D.visible(input)&&/视频.*(?:名称|ID)|(?:名称|ID).*视频/.test(input.getAttribute('placeholder')));
    const filled=inputs.filter(input=>input.value?.trim());if(!filled.length)return;if(filled.length!==1)throw Error('视频搜索框不唯一，未清除搜索。');
    const input=filled[0],setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;if(!setter)throw Error('未能清空视频搜索条件。');setter.call(input,'');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true}));input.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',code:'Enter',bubbles:true}));
    await sleep(100);check(expected,guard);if(input.isConnected&&input.value.trim())throw Error('视频搜索条件未清空，已停止。');
  }
  function filterDiagnosis(){
    const describe=el=>({tag:el.tagName,role:el.getAttribute('role'),className:String(el.className).slice(0,160),text:D.text(el).slice(0,200),ariaControls:el.getAttribute('aria-controls'),ariaExpanded:el.getAttribute('aria-expanded')});
    return{steps:filterSteps,buttons:filterButton().map(describe),panels:filterPanels().map(panel=>({description:describe(panel),fields:fields.map(name=>{const match=field(panel,name);return{name,entry:match&&describe(match.trigger),method:match?.method,valueRoot:match&&describe(match.valueRoot||match.trigger),labelParents:fieldLabels(panel,[name]).map(anchor=>{const parents=[];for(let el=anchor,depth=0;el&&panel.contains(el)&&depth<6;el=el.parentElement,depth++){parents.push({...describe(el),children:[...el.children].slice(0,8).map(describe)});if(el===panel)break;}return parents;})};})})),visibleSelectors:[...document.querySelectorAll(SELECT)].filter(D.visible).slice(0,50).map(describe),menus:menuNodes().map(el=>({description:describe(el),options:D.controls(el,options).map(node=>({description:describe(node),entry:optionEntry(node,el)&&describe(optionEntry(node,el))}))})),pagination:[...D.videoScope().querySelectorAll('[class*="pagination"],[class*="Pagination"]')].filter(D.visible).map(describe).slice(0,12)};
  }
  async function ensureMaxPageSize(expected,guard){
    try{
      check(expected,guard);
      const pager=pagination();
      if(!pager.root)return{changed:false,size:0};
      const triggers=[...pager.root.querySelectorAll(SIZE)].filter(el=>D.visible(el)&&/\d+\s*条\s*\/\s*页/.test(D.text(el)));
      const outer=triggers.filter(el=>!triggers.some(other=>other!==el&&other.contains(el)));
      if(outer.length!==1)return{changed:false,size:0};
      const curMatch=D.text(outer[0]).match(/(\d+)\s*条\s*\/\s*页/);
      const curSize=curMatch?Number(curMatch[1]):0;
      if(!curSize||curSize>=50)return{changed:false,size:curSize};
      const baseline=new Set(menuNodes());
      outer[0].click();
      let chosen=null,chosenSize=curSize;
      const end=Date.now()+1200;
      while(Date.now()<end){
        check(expected,guard);
        const popups=[...menuNodes(),...document.querySelectorAll('[role="listbox"],[class*="select-dropdown"],[class*="dropdown-menu"]')].filter(el=>D.visible(el)&&!baseline.has(el));
        const opts=[];
        for(const pop of new Set(popups)){
          for(const node of pop.querySelectorAll('li,div,span,button,option,[role="option"]')){
            if(!D.visible(node)||node.children.length>2)continue;
            const m=D.text(node).match(/^(\d+)\s*条\s*\/\s*页$/);
            if(m){const n=Number(m[1]);if(n>curSize&&n<=100)opts.push({node,n});}
          }
        }
        if(opts.length){opts.sort((a,b)=>b.n-a.n);chosen=opts[0].node;chosenSize=opts[0].n;break;}
        await sleep(80);
      }
      if(!chosen){
        document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));
        return{changed:false,size:curSize};
      }
      chosen.click();
      const waitEnd=Date.now()+2500;
      while(Date.now()<waitEnd){
        check(expected,guard);
        const p2=pagination();
        const m2=p2.root&&D.text(p2.root).match(/(\d+)\s*条\s*\/\s*页/);
        if(m2&&Number(m2[1])===chosenSize){trace('page-size-upgraded','每页条数',null,`${curSize}->${chosenSize}`);return{changed:true,size:chosenSize};}
        await sleep(100);
      }
      return{changed:false,size:curSize};
    }catch{return{changed:false,size:0};}
  }
  Object.assign(D,{applyProblemFilter,pagination,nextVideoPage,firstVideoPage,clearVideoSearch,filterDiagnosis,hasFilter,blockingDialogs,recentSteps,ensureMaxPageSize});
})(__qccScope);
(function () {
  'use strict';
  const C = __qccScope.QCCore, D = __qccScope.QCDom;
  const allowedHost = /(^|\.)(jinritemai|oceanengine)\.com$/i.test(location.hostname);
  const localTest = location.hostname === '127.0.0.1' && document.querySelector('[data-qcc-test]');
  if (!allowedHost && !localTest) { alert('请先打开千川商品计划的“素材 → 视频”页，再点这个扩展图标。'); return; }
  const singleton = '__qccOneClickScannerV1';
  if (window[singleton]) { if(window[singleton].version!=='1.5.9'){alert('扩展已更新为 1.5.9（修复下拉滚动与冗余重筛、异常重试、跨计划CSV与重试失败），请先刷新当前千川网页，再重新打开清理面板。');return;}window[singleton].start(); return; }
  // Physically remove any previous [data-qcc-host] left by an earlier reloaded extension world
  // and bump shared DOM generation token so any zombie observer/loop stops immediately.
  const myGen = String((Number(document.documentElement.dataset.qccActiveGen || 0) || 0) + 1);
  document.documentElement.dataset.qccActiveGen = myGen;
  document.querySelectorAll('[data-qcc-host]').forEach(el => { try { el.remove(); } catch {} });
  const host = document.createElement('div'); host.dataset.qccHost = 'oneclick'; host.dataset.qccGen = myGen;
  host.style.cssText = 'position:fixed;right:16px;top:16px;z-index:2147483646;display:block;';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
  *{box-sizing:border-box}
  .panel{width:316px;max-width:calc(100vw - 24px);max-height:calc(100vh - 96px);overflow:auto;background:rgba(255,255,255,.97);color:#0f172a;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 16px 42px rgba(15,23,42,.18),0 2px 6px rgba(15,23,42,.06);font:12px/1.45 system-ui,-apple-system,"Microsoft YaHei",sans-serif;backdrop-filter:blur(10px)}
  .panel::-webkit-scrollbar,.plans-list::-webkit-scrollbar,#groups::-webkit-scrollbar,.logs::-webkit-scrollbar{width:5px;height:5px}
  .panel::-webkit-scrollbar-thumb,.plans-list::-webkit-scrollbar-thumb,#groups::-webkit-scrollbar-thumb,.logs::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:99px}
  .panel::-webkit-scrollbar-track,.plans-list::-webkit-scrollbar-track,#groups::-webkit-scrollbar-track,.logs::-webkit-scrollbar-track{background:transparent}
  header{position:sticky;top:0;z-index:2;background:#161a24;color:#f8fafc;padding:9px 11px;border-radius:13px 13px 0 0;display:flex;justify-content:space-between;align-items:center;cursor:move;touch-action:none;user-select:none;border-bottom:1px solid rgba(255,255,255,.06)}
  .hdr-title{display:flex;align-items:center;gap:6px;min-width:0}
  .hdr-dot{width:7px;height:7px;border-radius:99px;background:linear-gradient(135deg,#ec4899,#f43f5e);box-shadow:0 0 8px rgba(244,63,94,.65);flex-shrink:0}
  header strong{font-size:13px;font-weight:600;letter-spacing:.2px;white-space:nowrap}
  .ver-badge{font-size:10px;color:#cbd5e1;background:rgba(255,255,255,.1);padding:1px 5px;border-radius:99px;font-weight:500}
  .window-actions{display:flex;gap:4px;flex-shrink:0}
  .window-actions button{background:rgba(255,255,255,.08);color:#e2e8f0;border:1px solid rgba(255,255,255,.12);padding:2px 7px;border-radius:6px;font-size:11px}
  .window-actions button:hover{background:rgba(255,255,255,.18)}
  .body{padding:9px 10px 10px}
  button{font:inherit;font-size:11.5px;font-weight:500;padding:5px 7px;border:1px solid #e2e8f0;background:#fff;color:#334155;border-radius:7px;cursor:pointer;transition:background .15s,border-color .15s,transform .08s,opacity .15s}
  button:hover:not(:disabled){background:#f8fafc;border-color:#cbd5e1}
  button:active:not(:disabled){transform:scale(.98)}
  button:disabled{opacity:.42;cursor:default}
  .primary{background:linear-gradient(135deg,#ec4899,#f43f5e);color:#fff;border-color:transparent;box-shadow:0 3px 10px rgba(236,72,153,.28)}
  .primary:hover:not(:disabled){filter:brightness(1.06);background:linear-gradient(135deg,#ec4899,#f43f5e);border-color:transparent}
  .danger{background:#ef4444;color:#fff;border-color:transparent}
  .danger:hover:not(:disabled){background:#dc2626;border-color:transparent}
  .ghost{background:#f8fafc;border-color:#e2e8f0;color:#475569;padding:4px 6px;font-size:11px}
  .bar{display:flex;gap:5px;flex-wrap:wrap;margin:6px 0}
  .bar-main{display:grid;grid-template-columns:1.25fr 1fr 1fr;gap:5px;margin:0 0 5px}
  .bar-sub{display:grid;grid-template-columns:1.1fr 1fr 1fr;gap:5px;margin:0 0 7px}
  .muted{font-size:11px;color:#64748b;margin:3px 0}
  #scope{font-size:11px;color:#64748b;padding:4px 7px;background:#f8fafc;border:1px solid #eef2f7;border-radius:7px;margin:0 0 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .status{white-space:pre-wrap;margin:0 0 6px;padding:6px 8px;background:#f1f5f9;border-radius:7px;font-size:11.5px;color:#1e293b;border-left:3px solid #94a3b8;word-break:break-word;max-height:76px;overflow-y:auto}
  .status.error{background:#fef2f2;color:#b91c1c;border-left-color:#ef4444}
  #plans>p{font-size:11px;font-weight:600;color:#475569;margin:6px 0 4px}
  .plans-hdr{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:6px 0 4px}
  .plans-hdr>span{font-size:11px;font-weight:600;color:#475569}
  .plans-hdr>button{padding:2px 7px;font-size:10.5px;border-radius:6px}
  .plans-list{max-height:152px;overflow-y:auto;padding:4px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px;display:flex;flex-direction:column;gap:4px}
  .plans-list>details{margin:0;padding:5px 8px;border-radius:8px;flex-shrink:0}
  .plans-list>details>summary{font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .plans-list>details>summary::after{margin-left:auto}
  #groups{max-height:176px;overflow-y:auto;padding-right:2px;margin-top:4px}
  #groups>p{font-size:10.5px;font-weight:600;color:#64748b;margin:6px 0 3px}
  #groups>details{margin:4px 0;padding:5px 7px;border-radius:7px}
  details{margin:4px 0;border:1px solid #e2e8f0;border-radius:8px;background:#fff;padding:6px 8px}
  details[open]{border-color:#cbd5e1}
  summary{font-size:11.5px;font-weight:600;color:#1e293b;cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:5px}
  summary::-webkit-details-marker{display:none}
  summary::after{content:"›";font-size:13px;color:#94a3b8;transition:transform .15s;flex-shrink:0}
  details[open]>summary::after{transform:rotate(90deg)}
  .item{border-top:1px solid #f1f5f9;margin-top:6px;padding-top:6px}
  .id{font:11px ui-monospace,Consolas,monospace;overflow-wrap:anywhere;color:#334155}
  label{cursor:pointer}
  .pill{display:inline-block;background:#fff1f2;color:#be123c;border:1px solid #fecdd3;border-radius:99px;padding:1px 6px;font-size:10px;margin:3px 3px 0 0}
  .done{color:#059669}
  .logs{font:10.5px/1.45 ui-monospace,Consolas,monospace;color:#475569;white-space:pre-wrap;max-height:116px;overflow:auto;margin-top:4px}
  .review{background:#fffbeb;padding:7px 9px;border:1px solid #fcd34d;border-radius:8px;white-space:pre-wrap;font-size:11.5px;margin:5px 0}
  .panel.compact{width:296px;max-height:220px}
  .panel.compact header{display:flex}
  .panel.compact .body>:not(#status):not(#pendingControls){display:none}
  .panel.collapsed{width:236px}
  .panel.collapsed header{padding:8px 10px}
  .panel.collapsed .ver-badge,.panel.collapsed .body{display:none}
  #miniStatus{display:none}
  .panel.collapsed #miniStatus{display:block;padding:5px 10px;max-height:42px;overflow:hidden;font-size:11px;color:#334155;background:#f8fafc}
  #miniStatus.error{color:#b91c1c;background:#fef2f2}
  .sec-fold{margin-top:5px;background:#f8fafc}
  [hidden]{display:none!important}
  `;
  shadow.append(style);
  const panel = document.createElement('section'); panel.className = 'panel';
  panel.innerHTML = `<header title="拖动移动"><div class="hdr-title"><span class="hdr-dot"></span><strong>千川自动清理</strong><span class="ver-badge">v1.5.9</span></div><div class="window-actions"><button id="collapse" aria-expanded="true">收起</button><button id="close">关闭</button></div></header><div id="miniStatus" role="status"></div><div class="body">
  <div class="bar-main"><button id="runQueue" class="primary">按队列清理</button><button id="scanQueue">扫描队列</button><button id="rescan">当前计划</button></div>
  <div class="bar-sub"><button id="discover" class="ghost">扫并清理</button><button id="export" class="ghost" title="导出扫描结果 CSV">导出CSV</button><button id="diagnose" class="ghost" title="导出识别诊断 JSON">导出诊断</button></div>
  <div id="scope" class="muted"></div><div id="status" class="status" role="status"></div><div id="plans"></div>
  <div class="bar"><button id="prepare" class="danger">删除并下一条</button><button id="resumeConfirmation" class="primary" hidden>继续确认弹窗</button><button id="stop" hidden>停止</button></div>
  <div id="pendingControls" hidden><div class="bar"><button id="checkPending" class="primary">继续检查</button><button id="skipPending">保留并结束</button><button id="stopPending">停止</button></div></div>
  <div id="review" class="review" hidden></div>
  <details class="sec-fold"><summary>标签分组明细</summary><div id="groups"></div></details>
  <details class="sec-fold"><summary>操作记录</summary><div id="logs" class="logs"></div></details></div>`;
  shadow.append(panel); document.documentElement.append(host);
  const $ = id => shadow.getElementById(id);
  const state = { hidden: false, snapshot: null, planId: '', accountId: '', key: '', receipts: {}, allReceipts: {}, selected: new Set(), label: C.TARGET_LABELS[0], busy: false, stopped: false, queue: [], pending: '', messages: [], storageOk: true, baseline: new Map(), successMessage: '', plans: [], mode: '', mismatch: null, confirmationSent:false, confirmationIssue:'', checkingPending:false,autoRunning:false,autoRemoved:0,autoSkipped:0,readHistory:[] };
  const messageSelector = '[role="alert"],[role="status"],[class*="toast"],[class*="Toast"],[class*="message"],[class*="Message"]';
  function status(value, error = false) { $('status').textContent = value; $('status').className = 'status' + (error ? ' error' : ''); $('miniStatus').textContent=value; $('miniStatus').className=error?'error':''; }
  function displayLog() { $('logs').textContent = state.messages.slice(-70).join('\n'); }
  function log(text) { state.messages.push(new Date().toLocaleTimeString() + ' ' + text); displayLog(); }
  function persist() {
    if (!state.key) return;
    try { sessionStorage.setItem(state.key, JSON.stringify(state.receipts)); }
    catch { state.storageOk = false; log('浏览器不允许保存会话记录；本次运行仍会跳过已处理 ID，刷新后需人工核对。'); }
  }
  function receipt(id, result, detail, flush=true) {
    const rec = { id, planId: state.planId, accountId: state.accountId, label: state.label, labels:state.batchLabels||[state.label], result, detail, at: new Date().toISOString() };
    state.receipts[id] = rec;
    if (state.planId) {
      const planName = state.plans.find(p => p.planId === state.planId)?.name || '';
      state.allReceipts[state.planId + ':' + id] = { ...rec, planName };
    }
    state.messages.push(new Date().toLocaleTimeString()+' '+id+' · '+result+' · '+detail);
    if(flush){persist();displayLog();}
  }
  function context(snapshot) {
    return D.planContext(snapshot);
  }
  const panelPosition={left:null,top:16,drag:null};
  function fitPanel(){
    const width=window.innerWidth||document.documentElement.clientWidth||1280,height=window.innerHeight||document.documentElement.clientHeight||800;
    const bottomSpace=Math.min(120,Math.floor(height/4)),maxHeight=Math.max(80,height-bottomSpace-16);
    panel.style.maxHeight=Math.min(maxHeight,panel.classList.contains('compact')?250:maxHeight)+'px';
    const rect=panel.getBoundingClientRect?.(),panelWidth=rect?.width||Math.min(panel.classList.contains('collapsed')?236:316,width-24),panelHeight=rect?.height||Math.min(100,maxHeight);
    const left=Math.max(12,Math.min(panelPosition.left??width-panelWidth-16,width-panelWidth-12)),top=Math.max(8,Math.min(panelPosition.top,height-bottomSpace-panelHeight));
    panel.style.maxHeight=Math.min(height-bottomSpace-top,panel.classList.contains('compact')?250:maxHeight)+'px';
    host.style.left=left+'px';host.style.right='auto';host.style.top=top+'px';host.style.bottom='auto';
  }
  function collapsePanel(value){panel.classList.toggle('collapsed',value);$('collapse').textContent=value?'展开':'收起';$('collapse').setAttribute('aria-expanded',String(!value));fitPanel();}
  function compact(value) { panel.classList.toggle('compact', value);if(value)collapsePanel(false);fitPanel(); }
  $('collapse').addEventListener('click',()=>collapsePanel(!panel.classList.contains('collapsed')));
  const panelHeader=panel.querySelector('header');
  panelHeader.addEventListener('pointerdown',event=>{if(event.button!==0||event.target.closest('button'))return;panelPosition.drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:parseFloat(host.style.left),top:parseFloat(host.style.top)};panelHeader.setPointerCapture?.(event.pointerId);event.preventDefault();});
  panelHeader.addEventListener('pointermove',event=>{const drag=panelPosition.drag;if(!drag||drag.id!==event.pointerId)return;panelPosition.left=drag.left+event.clientX-drag.x;panelPosition.top=drag.top+event.clientY-drag.y;fitPanel();});
  const endPanelDrag=()=>{panelPosition.drag=null;};panelHeader.addEventListener('pointerup',endPanelDrag);panelHeader.addEventListener('pointercancel',endPanelDrag);panelHeader.addEventListener('lostpointercapture',endPanelDrag);
  window.addEventListener?.('resize',fitPanel);fitPanel();
  function snapshotSignature(snapshot){return JSON.stringify([snapshot===state.snapshot?{planId:state.planId,accountId:state.accountId}:context(snapshot),snapshot.planView,snapshot.declaredVideoCount,snapshot.filterState,snapshot.loading,snapshot.empty,snapshot.readError,snapshot.rows.map(row=>[row.id,row.labels])]);}
  function scopeText(){const snapshot=state.snapshot,matches=snapshot.rows.filter(row=>row.labels.length);$('scope').textContent=snapshot.planView?`当前筛选：已加载 ${snapshot.rows.length} 行视频；命中八类标签的不同视频 ${new Set(matches.map(row=>row.id)).size} 条。计划 ID：${state.planId}`:'当前是计划列表；下方保留本次已扫描计划的结果。';}
  function usable(row) { return row.removable && state.snapshot.planView && Boolean(state.planId) && !state.receipts[row.id]; }
  function render() {
    scopeText();
    $('groups').replaceChildren();
    for (const label of C.TARGET_LABELS) {
      if([0,4].includes(C.TARGET_LABELS.indexOf(label))){const heading=document.createElement('p');heading.textContent=C.TARGET_LABELS.indexOf(label)===0?'素材评价（现有问题项一起选）':'素材状态（清空评价后，选现有项）';$('groups').append(heading);}
      const rows = C.groupRows(state.snapshot.rows, label), pending = rows.filter(row => state.receipts[row.id]).length;
      const details = document.createElement('details'); details.name = 'qcc-oneclick-group'; details.open = label === state.label;
      const summary = document.createElement('summary'); summary.textContent = `${C.TARGET_LABELS.indexOf(label) + 1}. ${label}：${rows.length} 条${pending ? '（已提交/待确认 ' + pending + ' 条）' : ''}`; details.append(summary);
      details.addEventListener('toggle', () => {
        if (details.isConnected && details.open && state.label !== label && !state.busy) {
          state.label = label; state.selected.clear(); $('review').hidden = true;
          shadow.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = false; });
        }
      });
      if (!rows.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = '当前已加载行中未识别到此标签。'; details.append(p); }
      for (const row of rows) {
        const item = document.createElement('div'); item.className = 'item';
        const input = document.createElement('input'); input.type = 'checkbox'; input.checked = state.selected.has(row.id) && (state.batchLabels||[state.label]).includes(label); input.disabled = true;
        const line = document.createElement('label'); const id = document.createElement('span'); id.className = 'id'; id.textContent = row.id; line.append(input, id); item.append(line);
        input.addEventListener('change', () => { if (state.label !== label) { state.selected.clear(); state.label = label; } if (input.checked) state.selected.add(row.id); else state.selected.delete(row.id); $('review').hidden = true; });
        for (const tag of row.labels) { const span = document.createElement('span'); span.className = 'pill'; span.textContent = tag; item.append(span); }
        const record = state.receipts[row.id];
        if (record) {
          const result = document.createElement('p'); result.className = 'muted'; result.textContent = `${record.result} · ${new Date(record.at).toLocaleString()}。本次复扫跳过，计划黄色“限”不影响此记录。`; item.append(result);
          const reset = document.createElement('button'); reset.textContent = '人工核对后重新允许处理'; reset.disabled = state.busy;
          reset.addEventListener('click', event => { if (!event.isTrusted) return; if (!confirm('重新允许处理可能再次提交删除。请先核实该视频仍在当前计划内，并且之前的操作确实没有成功。继续？')) return; delete state.receipts[row.id]; persist(); render(); }); item.append(reset);
        }
        const locate = document.createElement('button'); locate.textContent = '定位视频行'; locate.disabled = state.busy;
        locate.addEventListener('click', () => { try { D.locate(row.id); } catch (e) { status(e.message, true); } }); item.append(locate); details.append(item);
      }
      $('groups').append(details);
    }
    $('prepare').disabled = state.busy || !state.planId || !state.snapshot.planView || !state.snapshot.rows.some(row=>row.labels.length);
    $('rescan').disabled = state.busy; $('discover').disabled = state.busy; $('scanQueue').disabled=state.busy;
    $('runQueue').disabled=state.busy||!state.planQueuePage||!state.plans.some(plan=>['queued','stopped'].includes(plan.stage));$('stop').hidden = !state.busy;
    $('resumeConfirmation').hidden=state.busy||!Object.values(state.receipts).some(record=>record.result==='待确认')||!D.dialogs().length;
  }
  function capture(snapshot=D.scan()){
    const info=context(snapshot),key=info.planId?`qcc-oneclick-v1:${location.origin}:${info.accountId}:${info.planId}`:'';
    if (key !== state.key) {
      state.receipts = {}; state.key = key;
      if (key) try { state.receipts = JSON.parse(sessionStorage.getItem(key) || '{}'); } catch { state.storageOk = false; }
    }
    Object.assign(state,info,{snapshot});state.selected.clear();return snapshot;
  }
  const isStale=()=>document.documentElement.dataset.qccActiveGen!==myGen||!host.isConnected;
  function retireIfStale(){
    if(!isStale())return false;
    state.stopped=true;state.hidden=true;state.busy=false;
    try{observer.disconnect();}catch{}
    if(refreshTimer){clearTimeout(refreshTimer);refreshTimer=null;}
    try{host.remove();}catch{}
    return true;
  }
  function scan(current) {
    if (retireIfStale()) return;
    if (!state.hidden) host.style.display = 'block';
    if (state.busy) { status('当前任务尚未结束，请先检查平台弹窗或停止后续处理。', true); return; }
    const snapshot=capture(current);$('review').hidden = true; compact(false); render();
    const matches = snapshot.rows.filter(row => row.labels.length);
    if(snapshot.readError){status(snapshot.readError,true);return;}
    if (!snapshot.rows.length) {
      if(snapshot.planView && state.planId){status(snapshot.empty?'当前筛选结果为空，跳过本轮。不会勾选或删除其他视频。':'尚未读到视频行，请等待加载后重扫；零识别不代表没有问题。',!snapshot.empty);return;}
      const list = /计划状态|投放状态|请输入计划名称|共\s*\d+\s*条计划/.test(D.text(document.body));
      status(list ? '当前是计划列表。将只打开有“限”、“生态建议”或“审核建议”的计划，扫到问题视频后立即自动多选删除。' : '当前未识别到视频表格。请打开计划的“素材 → 视频”，等待加载后重扫。零识别不代表全部正常。', true);
    } else if (!snapshot.planView || !state.planId) status('扫描已完成。当前未识别完整的计划详情和计划 ID，仅提供扫描与定位；请进入计划的“素材 → 视频”页后再移除。', true);
    else if(!matches.length)status('当前已加载视频没有命中八类问题标签，跳过本轮。');
    else status(`当前页已识别 ${matches.length} 条问题视频。点击“连续清理计划（自动下一条）”即可删除并继续后续计划。${Object.keys(state.receipts).length ? '已提交/待确认的视频继续跳过。' : ''}`);
  }
  function liveContextMatches(snapshot = D.scan()) {
    const info = context(snapshot);
    const expected = {url:state.snapshot.url,planId:state.planId,accountId:state.accountId}, actual = {...info,url:snapshot.url};
    const matches=snapshot.planView && C.samePlanContext(expected,actual);
    if(!matches)state.mismatch={expected:{...C.pageIdentity(expected.url),planId:expected.planId},actual:{...C.pageIdentity(actual.url),planId:actual.planId}};
    return matches;
  }
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  function messages() {
    return [...document.querySelectorAll(messageSelector)].filter(D.visible).map(el => ({ el, text: D.text(el) })).filter(item => item.text.length < 220);
  }
  function successToast() {
    for (const item of messages()) if (state.baseline.get(item.el) !== item.text && !/部分|失败/.test(item.text) && /(?:删除|移除|移出).{0,8}成功|成功(?:删除|移除|移出)/.test(item.text)) { state.successMessage = item.text; return true; }
    return Boolean(state.successMessage);
  }
  async function result(id, timeout = 2500) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (!liveContextMatches()) throw new Error('当前计划或页面已切换，任务停止。');
      if (successToast()) return { result: '平台提示成功', detail: state.successMessage + '；黄色“限”可能仍未更新。' };
      const snapshot=D.scan();
      if (!snapshot.readError&&(snapshot.rows.length||snapshot.empty)&&!snapshot.rows.some(row => row.id === id) && !D.dialogs().length) {
        await delay(450);
        const fresh=D.scan();if(!fresh.readError&&(fresh.rows.length||fresh.empty)&&!fresh.rows.some(row => row.id === id)) return { result: '页面行已移除', detail: '稍后刷新复核；不等待计划黄色“限”消失。' };
      }
      await delay(200);
    }
    return null;
  }
  function finish(message) { state.busy = state.autoRunning; state.pending = ''; compact(false); $('pendingControls').hidden = true; state.snapshot = D.scan(); render(); status(message); }
  async function removeLoadedProblems(labels=C.TARGET_LABELS){
    const expected={url:state.snapshot.url,planId:state.planId,accountId:state.accountId};
    state.autoSkipped+=new Set(state.snapshot.rows.filter(row=>state.receipts[row.id]).map(row=>row.id)).size;
      if(state.stopped)return false;
      const snapshot=D.scan(),info=context(snapshot);
      if(!snapshot.planView||!C.samePlanContext(expected,{...info,url:snapshot.url}))throw new Error('自动清理时账户或计划已改变，已停止。');
      if(snapshot.readError)throw new Error(snapshot.readError);
      if(!snapshot.rows.length&&!snapshot.empty)throw new Error('尚未读取到视频行或明确的空结果，未将本页视为无问题。');
      state.snapshot=snapshot;state.label=labels[0];state.batchLabels=labels;
      const ids=snapshot.rows.filter(row=>D.matchesLabels(row,labels)&&usable(row)).map(row=>row.id);
      if(!ids.length)return true;
      state.selected=new Set(ids);state.mode='delete';state.confirmationSent=false;state.confirmationIssue='';state.queue=ids;render();
      log(`自动处理 ${labels.join('、')}：${ids.length} 条；计划 ${state.planId}。`);
      await advance();
      state.autoRemoved+=ids.filter(id=>state.receipts[id]&&state.receipts[id].result!=='待确认').length;
      if(state.pending||state.stopped)return false;
    return true;
  }
  function runGuard(expected){if(retireIfStale())throw Error('旧清理面板已停用，请使用新版面板。');if(state.stopped)throw Error('已停止后续处理。');const live=D.livePlanContext();if(!live.planView||!C.samePlanContext(expected,live))throw Error('自动筛选期间账户或计划改变，已停止。');}
  async function cleanPlan(record){
    const expected={url:state.snapshot.url,planId:state.planId,accountId:state.accountId},page=C.pageIdentity(location.href),found=new Map((record?.rows||[]).map(row=>[row.id,row]));
    if(state.snapshot.readError)throw Error(state.snapshot.readError);
    const hasRecordFlags=typeof record?.hasLimit==='boolean'&&typeof record?.hasReviewAdvice==='boolean';
    const listed=hasRecordFlags?null:D.planRows().find(plan=>plan.planId===expected.planId),indicators=hasRecordFlags?record:(listed?.statusIdentified?listed:record);
    if(typeof indicators?.hasLimit!=='boolean'||typeof indicators?.hasReviewAdvice!=='boolean')throw Error('未识别当前计划状态区的“限”、“生态建议”或“审核建议”，请返回商品计划列表启动，未猜测筛选组别。');
    if(record){record.hasLimit=indicators.hasLimit;record.hasLimitBadge=indicators.hasLimitBadge;record.hasEcoAdvice=indicators.hasEcoAdvice;record.hasReviewBadge=indicators.hasReviewBadge;record.hasReviewAdvice=indicators.hasReviewAdvice;}
    const groups=[];if(indicators.hasLimit)groups.push(C.TARGET_LABELS.slice(0,4));if(indicators.hasReviewAdvice)groups.push(C.TARGET_LABELS.slice(4));
    if(!groups.length){if(record){record.rows=[];record.complete=true;record.skipped=true;}log('当前计划无“限”、“生态建议”或“审核建议”，已跳过筛选和删除。');return true;}
    const evalTag=[indicators.hasLimitBadge?'限':'',indicators.hasEcoAdvice?'生态建议':''].filter(Boolean).join('/')||'限';
    const revTag=[indicators.hasReviewBadge?'审核建议':'',indicators.hasEcoAdvice?'生态建议':''].filter(Boolean).join('/')||'审核建议';
    log('按计划标记处理：'+(indicators.hasEcoAdvice&&!indicators.hasLimitBadge&&!indicators.hasReviewBadge?'生态建议 → 分两轮（先素材评估四项，清空后再素材状态四项）':groups.map(labels=>labels[0]===C.TARGET_LABELS[0]?evalTag+' → 素材评估四项':revTag+' → 素材状态四项').join('；'))+'。');
    // A selection toolbar hides the filter controls. Finish the verified visible problems before opening filters.
    if(D.selectedVideoIds().length){
      const labels=groups.flat(),snapshot=D.scan();capture(snapshot);
      for(const row of snapshot.rows.filter(row=>D.matchesLabels(row,labels)))found.set(row.id,{id:row.id,labels:[...row.labels]});
      if(record){record.rows=[...found.values()];renderPlans();}
      if(snapshot.rows.some(row=>D.matchesLabels(row,labels)&&usable(row))){log('当前页已有视频勾选，先处理已识别的问题视频，再继续筛选。');await removeLoadedProblems(labels);if(state.pending||state.stopped)return false;}
      await D.clearVideoSelection(expected,()=>runGuard(expected));
    }
    await D.clearVideoSearch(expected,()=>runGuard(expected));
    const isTransientFilterError=msg=>/筛选面板已关闭|下拉未展开|尚未完整加载|多选框提前关闭|读取可用标签时下拉提前关闭/.test(String(msg||''));
    let pageSizeTried=false;
    for(const requested of groups){
      let labels=requested,lastFilter=null;const label=requested[0],groupName=label===C.TARGET_LABELS[0]?'素材评价问题项':'素材状态问题项';
      let processedInPass=0,pass=0,groupEmpty=false,pendingFresh=null;
      do{
        if(++pass>50)throw Error('同类素材持续变化，已停止，请检查操作记录。');processedInPass=0;
        runGuard(expected);state.mode='filter';state.label=label;
        const canReuse=pass>1&&lastFilter&&lastFilter.selectedLabels.length&&!lastFilter.skipped&&D.hasFilter(lastFilter.selectedLabels,pendingFresh||D.scan());
        let filter;
        if(canReuse){
          filter=lastFilter;
          log(`复查“${groupName}”（沿用已生效筛选，未重开面板）。`);
        }else{
          status(`计划 ${expected.planId}：一起勾选“${groupName}”${pass>1?'，复查删除后重新排列的素材':''}。`);
          try{filter=await D.applyProblemFilter(requested,expected,{guard:()=>runGuard(expected)});}
          catch(err){
            if(!isTransientFilterError(err?.message))throw err;
            runGuard(expected);
            log(`“${groupName}”筛选异常（${err.message}），自动重开面板重试 1 次（未提交删除）。`);
            await delay(300);
            filter=await D.applyProblemFilter(requested,expected,{guard:()=>runGuard(expected)});
          }
          lastFilter=filter;
        }
        labels=filter.selectedLabels;
        if(!canReuse){
          if(record){record.filterGroups=record.filterGroups||[];record.filterGroups=record.filterGroups.filter(item=>item.group!==filter.group);record.filterGroups.push({group:filter.group,selected:labels,missing:filter.missingLabels,skipped:filter.skipped});}
          if(filter.missingLabels.length)log(`${groupName}：菜单未提供 ${filter.missingLabels.join('、')}，已跳过这些项。`);
          if(filter.skipped){log(`${groupName}没有可选问题项，已取消本组筛选，未提交删除。`);break;}
          log(`${groupName}：已勾选 ${labels.length} 项（${labels.join('、')}）。`);
        }
        let snapshot=pendingFresh&&canReuse?pendingFresh:await waitPlan(expected.planId,page,{labels,groupName,enter:false}),seenPages=new Set(),pages=0,onlyFirstPage=true;
        pendingFresh=null;
        if(!pageSizeTried&&(snapshot.declaredVideoCount>10||D.pagination().next)){
          pageSizeTried=true;
          const prevRows=snapshot.rows.map(row=>row.id).join('|');
          const sized=await D.ensureMaxPageSize(expected,()=>runGuard(expected));
          if(sized.changed){log(`已将视频列表切换为 ${sized.size} 条/页，加快批量清理。`);snapshot=await waitPlan(expected.planId,page,{labels,groupName,enter:false,previousRows:prevRows});}
        }
        const firstRows=snapshot.rows.map(row=>row.id).join('|');if(D.firstVideoPage(expected,()=>runGuard(expected)))snapshot=await waitPlan(expected.planId,page,{labels,groupName,enter:false,previousRows:firstRows});
        for(;;){
          runGuard(expected);if(++pages>200)throw Error('本类素材分页超过200页，已停止并保留记录。');
          capture(snapshot);const ids=snapshot.rows.map(row=>row.id).join('|'),pager=D.pagination(),pageKey=String(pager.page)+':'+ids;
          onlyFirstPage=onlyFirstPage&&pager.page===1;
          if(seenPages.has(pageKey))throw Error('素材分页重复，未将未完成的扫描报告为完成。');seenPages.add(pageKey);
          for(const row of snapshot.rows.filter(row=>D.matchesLabels(row,labels))){const old=found.get(row.id);found.set(row.id,{id:row.id,labels:[...new Set([...(old?.labels||[]),...row.labels])]});}
          if(record){record.rows=[...found.values()];record.pages=(record.pages||0)+1;renderPlans();}
          log(`计划 ${expected.planId} · ${groupName} · 第${pager.page||pages}页：读取${snapshot.rows.length}行。`);
          const before=state.autoRemoved;await removeLoadedProblems(labels);processedInPass+=state.autoRemoved-before;
          if(state.pending||state.stopped)return false;
          // Deletion may move previously unseen videos onto the current page.
          const fresh=state.autoRemoved>before?await waitPlan(expected.planId,page,{labels,groupName,enter:false,afterDelete:true}):D.scan();
          if(fresh.rows.some(row=>D.matchesLabels(row,labels)&&!state.receipts[row.id])){snapshot=fresh;continue;}
          state.mode='filter';runGuard(expected);
          // A stable empty first page proves this group is exhausted. Reopening the form adds no coverage.
          const freshPager=D.pagination();
          const freshNoMatch=!fresh.empty&&fresh.rows.length>0&&fresh.rows.every(row=>!D.matchesLabels(row,labels)&&!state.receipts[row.id]);
          if(onlyFirstPage&&(fresh.empty||freshNoMatch)&&!fresh.loading&&!fresh.readError&&D.hasFilter(labels,fresh)&&freshPager.page===1&&!freshPager.next){groupEmpty=true;log(fresh.empty?`${groupName}已确认筛选结果为空，结束本组并继续后续队列。`:`${groupName}：筛选结果稳定显示 ${fresh.rows.length} 行，但均未显示目标问题标签（未误删），结束本组并继续后续队列。`);break;}
          pendingFresh=onlyFirstPage?fresh:null;
          const beforePage=fresh.rows.map(row=>row.id).join('|');if(!D.nextVideoPage(expected,()=>runGuard(expected)))break;
          snapshot=await waitPlan(expected.planId,page,{labels,groupName,enter:false,previousRows:beforePage});pendingFresh=null;
        }
        // Reapply the category only if the active filter disappeared; otherwise reuse it without reopening the slow popover.
      }while(processedInPass>0&&!groupEmpty);
      log(`计划 ${expected.planId} · ${groupName}：已按菜单可用项结束本组处理。`);
    }
    if(record){record.rows=[...found.values()];record.complete=true;}return true;
  }
  async function autoCurrent(){
    if(state.busy)return;
    scan();
    if(!state.snapshot.planView||!state.planId){status('请先打开计划的“素材 → 视频”，或在计划列表点“连续清理计划（自动下一条）”。',true);return;}
    if(D.blockingDialogs().length){status('当前已有平台弹窗。若是上一批留下的删除弹窗，可点“继续当前待确认弹窗”，不会重复点删除。');return;}
    state.continuation=null;state.busy=true;state.autoRunning=true;state.stopped=false;state.autoRemoved=0;state.autoSkipped=0;render();
    const previous=state.plans.find(plan=>plan.planId===state.planId),record={planId:state.planId,name:previous?.name||'当前计划 '+state.planId,hasLimit:previous?.hasLimit,hasLimitBadge:previous?.hasLimitBadge,hasEcoAdvice:previous?.hasEcoAdvice,hasReviewBadge:previous?.hasReviewBadge,hasReviewAdvice:previous?.hasReviewAdvice,stage:'reading',rows:previous?.rows||[],processed:previous?.processed||0};state.plans=state.plans.filter(plan=>plan.planId!==state.planId);state.plans.push(record);renderPlans();
    try{if(state.snapshot.readError)throw Error(state.snapshot.readError);capture(await waitPlan(state.planId,C.pageIdentity(location.href),{readyOnly:true}));record.stage='processing';await cleanPlan(record);record.processed=(previous?.processed||0)+state.autoRemoved;if(state.pending){record.pending=state.queue.length;record.stage='pending';rememberPending('current');return;}record.stage=state.stopped?'stopped':'done';state.autoRunning=false;finish(`${state.stopped?'已停止自动清理':'当前计划自动清理完成'}：已处理 ${state.autoRemoved} 条，状态标记对应的筛选组及可识别素材分页已检查。`);}
    catch(error){record.error=error.message;record.stage='error';record.failureTrace=captureFailureTrace(record.planId,error);record.processed=(previous?.processed||0)+state.autoRemoved;fail(error);}finally{state.autoRunning=false;if(!state.pending)state.busy=false;render();renderPlans();}
  }
  async function confirmCurrentBatch(){
    if(state.confirmationSent)return;
    status('正在等待删除确认弹窗；出现后自动核对本批视频并点击确定。');
    const outcome=await D.confirmBatchRemoval(state.queue,{url:state.snapshot.url,planId:state.planId,accountId:state.accountId},state.batchLabels||state.label,{
      guard:()=>{if(state.stopped)throw new Error('已停止，未继续点击确认。');},
      alreadyConfirmed:()=>state.confirmationSent,
      completed:successToast,
      onConfirm:()=>{state.confirmationSent=true;const at=new Date().toISOString();for(const id of state.queue){const record=state.receipts[id];if(record){record.confirmationAttemptedAt=at;record.detail='正在点击本批确定；等待平台结果，不重复确认。';}}persist();}
    });
    state.confirmationIssue=outcome.confirmed?'':(outcome.reason==='inspect-result'?'':outcome.reason);
    if(outcome.confirmed)log('已核对本批勾选视频，自动点击删除弹窗的确定；本批不重复确认。');
    else if(state.confirmationIssue)log(state.confirmationIssue);
  }
  async function advance() {
    if (!liveContextMatches()) throw new Error('页面或计划已切换，请重新扫描。');
    const ids=state.queue.filter(id=>!state.receipts[id]);
    if(!ids.length){finish('本批没有新的待处理视频；已提交记录继续跳过。');return;}
    if(D.dialogs().length)throw new Error('请先处理已有平台弹窗。');
    state.baseline=new Map(messages().map(item=>[item.el,item.text]));state.successMessage='';
    status(`正在核对并勾选 ${ids.length} 条命中视频。`);
    const batch=await D.openBatchDelete(ids,state.snapshot.url,state.batchLabels||state.label,()=>{if(state.stopped || !liveContextMatches())throw new Error('已停止或计划已变化，未点击删除。');ids.forEach(id=>receipt(id,'待确认','已勾选核对清单，正在提交本批删除；确认结果前不重复点击。',false));persist();displayLog();});
    log(batch.usedHeader?'本页全部行均命中清单，已使用“视频”表头全选。':'本页还有其他视频，已只勾选核对清单中的行。');
    await confirmCurrentBatch();
    await inspectBatch();
  }
  async function inspectBatch(){
    const remaining=new Set(state.queue), goneSince=new Map(), started=Date.now(),end=started+8000;let waitingShown=false;
    while(remaining.size && Date.now()<end && !state.stopped){
      if(retireIfStale())return;
      const snapshot=D.scan();if(!liveContextMatches(snapshot))throw new Error('页面或计划已切换，本批待确认记录保留。');
      const toast=successToast(),present=new Set(snapshot.rows.map(row=>row.id)),hasDialog=D.dialogs().length>0;let updated=false;
      for(const id of [...remaining]){
        if(toast){receipt(id,'平台提示成功',state.successMessage+'；黄色限可能延迟。',false);remaining.delete(id);updated=true;}
        else if(!snapshot.loading&&!snapshot.readError&&(snapshot.rows.length||snapshot.empty)&&!present.has(id) && !hasDialog){if(!goneSince.has(id))goneSince.set(id,Date.now());if(Date.now()-goneSince.get(id)>=450){receipt(id,'页面行已移除','不等待黄色限消失；稍后刷新复核。',false);remaining.delete(id);updated=true;}}
        else goneSince.delete(id);
      }
      if(updated){persist();displayLog();}
      if(remaining.size){if(!waitingShown&&Date.now()-started>=2500){waitingShown=true;status('平台返回较慢，继续等待本批结果；不会重复点击删除或确定。');}await delay(300);}
    }
    const outstanding=[...remaining];state.queue=outstanding;
    if(state.stopped){finish('后续处理已停止，本批待确认记录保留。');return;}
    if(!outstanding.length){const plan=state.plans.find(plan=>plan.planId===state.planId);if(plan?.pending){plan.pending=0;plan.processed=Math.max(plan.processed||0,plan.rows.filter(row=>state.receipts[row.id]&&state.receipts[row.id].result!=='待确认').length);plan.stage='queued';renderPlans();}finish('本批次提交完成。已记录素材 ID，黄色“限”还在也不会重复提交。');return;}
    state.pending=outstanding[0];compact(true);$('pendingControls').hidden=false;render();
    status(`本批 ${outstanding.length} 条待确认。${state.confirmationSent?'已点击确定，平台暂未返回明确结果；不会重复点击。':state.confirmationIssue||'尚未点击确定，可继续确认并检查结果。'}不会根据黄色“限”重复删除。`);
  }
  function fail(error) { state.autoRunning=false;state.stopped=true;log('任务停止：' + error.message); finish('任务已停止：' + error.message + (state.autoRemoved>0||state.queue.some(id=>state.receipts[id]) ? ' 已提交记录保留，不会重复提交。' : ' 本次未提交删除。')); }
  function samePage(page){const now=C.pageIdentity(location.href);return page.origin===now.origin&&page.path===now.path&&page.accountId===now.accountId;}
  function rememberPending(kind){state.continuation={kind,page:C.pageIdentity(location.href),planId:state.planId};}
  async function continueAfterPending(){
    const next=state.continuation;if(!next||state.pending||state.stopped||state.autoRunning)return;
    const live=D.livePlanContext();if(!samePage(next.page)||!live.planView||live.planId!==next.planId)throw Error('待确认结果返回时账户或计划已改变，未继续原队列。');
    state.continuation=null;log('本批结果已确认，自动继续原来的'+(next.kind==='queue'?'计划队列':'当前计划')+'。');
    if(next.kind==='queue')await discover({useQueue:true});else await autoCurrent();
  }
  async function waitPlan(planId,page,options={}){
    const wanted=options.labels||(options.label?[options.label]:[]),description=options.groupName||options.label||'问题素材';
    const end=Date.now()+18000;let signature='',stableSince=0,entered=options.enter===false,lastReadError='';
    while(Date.now()<end){
      if(retireIfStale())throw new Error('旧清理面板已停用。');
      if(state.stopped)throw new Error('已停止查找。');
      if(!samePage(page))throw new Error('账户或页面路径已改变，已停止查找。');
      const snapshot=D.scan(),info=context(snapshot);
      if(info.planId===planId&&snapshot.planView){
        if(!entered){await D.enterVideoView(planId,()=>{if(state.stopped||!samePage(page))throw new Error('已停止，或账户/页面已改变。');});entered=true;await delay(200);continue;}
        if(options.readyOnly){
          capture(snapshot);scopeText();
          if(snapshot.videoTable&&!snapshot.loading&&!snapshot.readError&&(snapshot.rows.length||snapshot.empty)){
            if(snapshot.rows.length)return snapshot;
            if(!stableSince)stableSince=Date.now();
            if(Date.now()-stableSince>=350)return snapshot;
            await delay(220);continue;
          }
          stableSince=0;
          lastReadError=snapshot.readError||(!snapshot.videoTable?'当前计划的视频表头尚未显示，未开始筛选。':'');await delay(220);continue;
        }
        const value=snapshotSignature(snapshot);
        lastReadError=snapshot.readError;
        const empty=snapshot.empty;
        const hasFilter=wanted.length>0&&D.hasFilter(wanted,snapshot);
        const matchesFilter=!wanted.length||(hasFilter&&snapshot.rows.every(row=>D.matchesLabels(row,wanted)));
        // After deleting or applying a filter, Qianchuan can keep/return rows that have no visible target badge
        // (e.g. 素材状态 "-" with 0 matched tags). Wait longer to confirm stability, then accept without deleting them.
        const stableUnlabeled=wanted.length>0&&hasFilter&&!empty&&snapshot.rows.length>0&&snapshot.rows.every(row=>!D.matchesLabels(row,wanted)&&!state.receipts[row.id]);
        const rowsChanged=options.previousRows===undefined||snapshot.rows.map(row=>row.id).join('|')!==options.previousRows;
        if(!snapshot.readError&&(snapshot.rows.length||empty)&&!snapshot.loading&&(matchesFilter||stableUnlabeled)&&rowsChanged){
          if(value!==signature||!stableSince){signature=value;stableSince=Date.now();state.readHistory.push({at:new Date().toISOString(),planId,phase:stableUnlabeled?'changed-unlabeled':'changed',declaredVideoCount:snapshot.declaredVideoCount,filterState:snapshot.filterState,rows:snapshot.rows.map(({id,labels})=>({id,labels}))});state.readHistory=state.readHistory.slice(-60);}
          // A normal first screen may be replaced by the saved filter result after the drawer opens.
          const hasProblems=snapshot.rows.some(row=>row.labels.length);
          const settle=hasProblems?250:stableUnlabeled?(options.afterDelete?1800:3000):options.afterDelete?450:wanted.length?(empty?500:900):1000;
          if(Date.now()-stableSince>=settle){state.readHistory.push({at:new Date().toISOString(),planId,phase:stableUnlabeled?'accepted-unlabeled':'accepted',rowCount:snapshot.rows.length,matched:snapshot.rows.filter(row=>row.labels.length).length,declaredVideoCount:snapshot.declaredVideoCount,filterState:snapshot.filterState});return snapshot;}
          if(!hasProblems)status(stableUnlabeled?`计划 ${planId}：核对“${description}”无标签结果（不误删）……`:`计划 ${planId}：核对“${description}”筛选空结果……`);
        }else stableSince=0;
      }
      await delay(220);
    }
    throw new Error(lastReadError||'计划 '+planId+' 的'+(wanted.length?'“'+description+'”筛选或分页结果':'素材')+'未稳定加载，未将其视为无问题。');
  }
  async function closePlan(planId){
    D.closeDrawer(planId);const end=Date.now()+2800;
    while(Date.now()<end){if(!D.livePlanContext().planView)return true;await delay(100);}
    throw new Error('素材抽屉尚未关闭，已停止查找。');
  }
  async function closePlanSafe(planId){
    try{if(D.livePlanContext().planView)await closePlan(planId);}catch{}
  }
  async function switchOrOpenPlan(planId,page){
    const live=D.livePlanContext();
    if(live.planView&&live.planId===planId)return;
    if(live.planView&&live.planId!==planId){
      if(D.canOpenPlanDirectly(planId)){
        D.openPlan(planId);
        const end=Date.now()+3000;
        while(Date.now()<end){
          if(state.stopped||!samePage(page))throw new Error('已停止，或账户/页面已改变。');
          if(D.livePlanContext().planId===planId){await delay(200);return;}
          await delay(80);
        }
      }
      await closePlan(live.planId);
    }
    if(!D.livePlanContext().planView)D.openPlan(planId);
  }
  function captureFailureTrace(planId,error){
    try{
      const diag=D.filterDiagnosis();
      return {at:new Date().toISOString(),planId,error:String(error?.message||error||''),steps:D.recentSteps(25),readHistory:state.readHistory.filter(item=>item.planId===planId).slice(-8),openPanels:diag.panels.length,openMenus:diag.menus.length,panelFields:diag.panels.slice(0,1).map(p=>p.fields.map(f=>({name:f.name,method:f.method||'',found:Boolean(f.entry)})))};
    }catch{return {at:new Date().toISOString(),planId,error:String(error?.message||error||'')};}
  }
  function renderPlans(){
    $('plans').replaceChildren();if(!state.plans.length)return;
    const failedCount=state.plans.filter(plan=>plan.stage==='error').length;
    const hdr=document.createElement('div');hdr.className='plans-hdr';
    const heading=document.createElement('span');heading.textContent=`清理队列（${state.plans.length} 条${failedCount?' · 失败 '+failedCount:''}）`;hdr.append(heading);
    if(failedCount){
      const retry=document.createElement('button');retry.id='retryFailed';retry.className='danger';retry.textContent=`重试失败 (${failedCount})`;retry.disabled=state.busy;
      retry.onclick=event=>{
        if(!event.isTrusted||state.busy)return;
        for(const p of state.plans)if(p.stage==='error'){delete p.error;delete p.failureTrace;p.stage='queued';}
        renderPlans();
        if(state.planQueuePage)discover({useQueue:true});
        else autoCurrent();
      };
      hdr.append(retry);
    }
    $('plans').append(hdr);
    const list=document.createElement('div');list.className='plans-list';
    for(const plan of state.plans){
      const box=document.createElement('details'),summary=document.createElement('summary');box.open=plan.rows.length>0;
      const phase=plan.error?'读取失败':({queued:'待处理',reading:'读取中',processing:'清理中',done:'已完成',stopped:'已暂停',pending:'待确认'}[plan.stage]||'');
      summary.textContent=`${plan.name||plan.planId} · ${phase}${plan.stage==='queued'?'':' · '+(plan.processed||0)+'/'+plan.rows.length+(plan.pending?' (待确认'+plan.pending+')':'')}`;summary.title=summary.textContent;box.append(summary);
      const modeDesc=plan.hasEcoAdvice&&!plan.hasLimitBadge&&!plan.hasReviewBadge
        ?'生态建议→评估、状态'
        :[plan.hasLimit?([plan.hasLimitBadge?'限':'',plan.hasEcoAdvice?'生态建议':''].filter(Boolean).join('/')||'限')+'→评估':'',plan.hasReviewAdvice?([plan.hasReviewBadge?'审核':'',plan.hasEcoAdvice?'生态建议':''].filter(Boolean).join('/')||'审核')+'→状态':''].filter(Boolean).join('、');
      const p=document.createElement('p');p.className='muted';p.textContent='ID: '+plan.planId+' · '+modeDesc+(plan.error?' · '+plan.error:plan.rows.length?' · '+[...new Set(plan.rows.flatMap(row=>row.labels))].join('、'):'');box.append(p);
      if(plan.filterGroups?.some(group=>group.missing.length)){const coverage=document.createElement('p');coverage.className='muted';coverage.textContent=plan.filterGroups.filter(group=>group.missing.length).map(group=>group.group+'缺少 '+group.missing.join('、')).join('；');box.append(coverage);}
      if(plan.rows.length||plan.error){const open=document.createElement('button');open.textContent='重新清理此计划';open.disabled=state.busy;open.onclick=async event=>{
        if(!event.isTrusted||state.busy)return;state.busy=true;state.autoRunning=true;state.stopped=false;state.autoRemoved=0;state.autoSkipped=0;state.continuation=null;delete plan.error;plan.stage='reading';render();renderPlans();status('正在重新读取并清理计划 '+plan.planId+'。');
        try{if(D.dialogs().length)throw new Error('请先处理已有平台弹窗。');const page=C.pageIdentity(location.href);await switchOrOpenPlan(plan.planId,page);capture(await waitPlan(plan.planId,page,{readyOnly:true}));plan.stage='processing';await cleanPlan(plan);if(state.pending){plan.pending=state.queue.length;plan.stage='pending';rememberPending('current');return;}plan.stage=state.stopped?'stopped':'done';state.autoRunning=false;finish(`该计划自动清理完成：已处理 ${state.autoRemoved} 条，跳过 ${state.autoSkipped} 条已提交/待确认视频。`);}
        catch(error){plan.error=error.message;plan.stage='error';fail(error);}
        finally{plan.processed=(plan.processed||0)+state.autoRemoved;state.autoRunning=false;if(!state.pending)state.busy=false;render();renderPlans();}
      };box.append(open);}
      list.append(box);
    }
    $('plans').append(list);
  }
  async function discover({fromCurrent=false,scanOnly=false,useQueue=false}={}){
    if(state.busy)return;
    if(D.blockingDialogs().length){status('当前已有平台弹窗；上一批待确认弹窗可点“继续当前待确认弹窗”。',true);return;}
    if(useQueue&&(!state.planQueuePage||!samePage(state.planQueuePage))){status('队列所在的账户或页面已改变，请重新扫描队列。',true);return;}
    if(state.plans.some(plan=>plan.pending||plan.stage==='pending')){status('队列中还有结果待确认的计划，请先核实当前批次；未继续删除其他计划。',true);return;}
    state.continuation=null;state.busy=true;state.autoRunning=true;state.autoRemoved=0;state.autoSkipped=0;state.mode='discover';state.stopped=false;state.queue=[];if(!useQueue)state.plans=[];render();renderPlans();
    const page=C.pageIdentity(location.href);
    try{
      if(!useQueue){
        const current=D.scan(),currentId=current.planView?context(current).planId:'';let allPlans=D.planRows();
        if(current.planView&&!allPlans.length){await closePlanSafe(currentId);allPlans=D.planRows();}
        if(current.planView&&((!fromCurrent&&!scanOnly)||!allPlans.some(plan=>plan.planId===currentId)))if(!allPlans.length){await closePlan(currentId);allPlans=D.planRows();}
        if(!allPlans.length)throw new Error('未识别计划列表中的“素材”入口。请返回商品计划列表；若仍无法识别，请导出诊断。');
        const currentIndex=fromCurrent&&currentId?allPlans.findIndex(plan=>plan.planId===currentId):0;if(currentIndex<0)throw new Error('当前计划在列表中的位置未识别，未猜测下一条计划。');
        const candidates=allPlans.slice(currentIndex);state.plans=candidates.filter(plan=>plan.needsScan).map(({planId,name,hasLimit,hasLimitBadge,hasEcoAdvice,hasReviewBadge,hasReviewAdvice})=>({planId,name,hasLimit,hasLimitBadge,hasEcoAdvice,hasReviewBadge,hasReviewAdvice,stage:'queued',rows:[],processed:0}));
        state.planQueuePage=page;state.queueSkipped=candidates.length-state.plans.length;state.queueEarlier=Boolean(fromCurrent&&currentId);render();renderPlans();
        log(`扫描列表 ${allPlans.length} 个计划，已先汇总 ${state.plans.length} 个标记计划到队列；跳过 ${state.queueSkipped} 个无标记计划。`);
        if(!state.plans.length){state.autoRunning=false;state.busy=false;scan();status(`本次范围 ${candidates.length} 个计划均未识别到状态区的“限”、“生态建议”或“审核建议”，已全部跳过，没有打开素材或提交删除。`);return;}
        if(scanOnly){state.autoRunning=false;state.busy=false;render();status(`扫描完成：${state.plans.length} 个带“限”、“生态建议”或“审核建议”的计划已列入待处理队列，素材尚未检查，也未提交删除。点击“按队列逐条清理”开始。`);return;}
        await delay(50);
      }
      const plans=state.plans.filter(plan=>['queued','stopped'].includes(plan.stage)),skipped=state.queueSkipped||0;
      for(let i=0;i<plans.length;i++){
        if(state.stopped)break;if(!samePage(page))throw new Error('账户或页面路径已改变，已停止查找。');
        const plan=plans[i];delete plan.error;plan.stage='reading';state.mode='discover';renderPlans();status(`按队列逐条清理 ${i+1}/${plans.length}：计划 ${plan.planId}（${[plan.hasLimitBadge?'限':'',plan.hasEcoAdvice?'生态建议':'',plan.hasReviewBadge?'审核建议':''].filter(Boolean).join('、')||'限'}）。已跳过 ${skipped} 个无标记计划。`);
        try{await switchOrOpenPlan(plan.planId,page);}
        catch(error){
          if(retireIfStale()||state.stopped||state.pending||!samePage(page)||D.blockingDialogs().length)throw error;
          plan.stage='error';plan.error=error.message;plan.failureTrace=captureFailureTrace(plan.planId,error);log(`跳过失败计划 ${plan.planId}（${plan.name||''}）：${error.message}`);renderPlans();continue;
        }
        let snapshot;
        try{snapshot=await waitPlan(plan.planId,page,{readyOnly:true});}
        catch(error){plan.stage=state.stopped?'stopped':'error';if(retireIfStale()||state.stopped||!samePage(page)||D.blockingDialogs().length)throw error;plan.error=error.message;plan.failureTrace=captureFailureTrace(plan.planId,error);log(`跳过失败计划 ${plan.planId}：${error.message}`);renderPlans();await closePlanSafe(plan.planId);continue;}
        const rows=snapshot.rows.filter(row=>row.labels.length).map(({id,labels})=>({id,labels})),record=plan;record.rows=[...new Map([...record.rows,...rows].map(row=>[row.id,row])).values()];record.stage='processing';
        capture(snapshot);log('计划 '+plan.planId+'：已加载 '+snapshot.rows.length+' 行，命中 '+rows.length+' 条，立即自动处理。');
        const before=state.autoRemoved;
        try{await cleanPlan(record);}
        catch(error){
          record.processed+=state.autoRemoved-before;
          if(retireIfStale()||state.stopped||state.pending||!samePage(page)||D.blockingDialogs().length){record.stage=state.stopped?'stopped':'error';record.error=error.message;record.failureTrace=captureFailureTrace(plan.planId,error);throw error;}
          record.stage='error';record.error=error.message;record.failureTrace=captureFailureTrace(plan.planId,error);
          log(`跳过失败计划 ${plan.planId}（${plan.name||''}）：${error.message}，继续下一条。`);
          renderPlans();
          const nextPlan=plans[i+1];
          if(!nextPlan||!D.canOpenPlanDirectly(nextPlan.planId))await closePlanSafe(plan.planId);
          continue;
        }
        record.processed+=state.autoRemoved-before;
        if(state.pending){record.pending=state.queue.length;record.stage='pending';rememberPending('queue');renderPlans();return;}
        if(state.stopped){record.stage='stopped';break;}record.stage='done';
        renderPlans();
        const nextPlan=plans[i+1];
        if(!nextPlan||!D.canOpenPlanDirectly(nextPlan.planId))await closePlanSafe(plan.planId);
      }
      const hits=state.plans.filter(plan=>plan.rows.length),failed=state.plans.filter(plan=>plan.error);
      const checked=state.plans.filter(plan=>plan.stage!=='queued').length,totalProcessed=state.plans.reduce((sum,plan)=>sum+(plan.processed||0),0);
      state.autoRunning=false;state.busy=false;scan();render();
      const summary=`${state.stopped?'已停止':'自动清理完成'}：跳过无标记 ${skipped}；检查 ${checked}/${state.plans.length}，命中 ${hits.length}，已处理 ${totalProcessed} 条，失败 ${failed.length} 条。`;
      if(failed.length){
        const failLines=failed.map(p=>`· ${p.name||p.planId}（${p.planId}）：${p.error}`).join('\n');
        log('失败计划汇总：\n'+failLines);
        status(`${summary}\n失败清单：\n${failLines}`,true);
      }else{
        status(summary);
      }
    }catch(error){fail(error);}finally{state.autoRunning=false;if(!state.pending)state.busy=false;render();renderPlans();}
  }
  $('prepare').addEventListener('click', event => { if (event.isTrusted) discover({fromCurrent:true}); });
  $('resumeConfirmation').addEventListener('click',async event=>{
    if(!event.isTrusted||state.busy)return;
    const ids=D.selectedVideoIds(),records=ids.map(id=>state.receipts[id]);
    if(!ids.length||records.some(record=>!record||record.result!=='待确认'||record.planId!==state.planId||record.accountId!==state.accountId)||new Set(records.map(record=>JSON.stringify(record.labels||[record.label]))).size!==1){status('当前勾选内容与本计划的待确认记录不一致，未继续确认。请先核对。',true);return;}
    state.mode='delete';state.queue=ids;state.label=records[0].label;state.batchLabels=records[0].labels||[records[0].label];state.busy=true;state.stopped=false;state.confirmationSent=records.some(record=>Boolean(record.confirmationAttemptedAt));state.confirmationIssue='';state.baseline=new Map(messages().map(item=>[item.el,item.text]));state.successMessage='';render();
    try{if(!state.confirmationSent)await confirmCurrentBatch();await inspectBatch();await continueAfterPending();}catch(error){fail(error);}
  });
  $('discover').addEventListener('click',event=>{if(event.isTrusted)discover({fromCurrent:true});});
  $('scanQueue').addEventListener('click',event=>{if(event.isTrusted)discover({scanOnly:true});});
  $('runQueue').addEventListener('click',event=>{if(event.isTrusted)discover({useQueue:true});});
  $('rescan').addEventListener('click',event=>{if(event.isTrusted)autoCurrent();});
  $('close').addEventListener('click', () => { if (state.busy) { status('请先停止后续处理。', true); return; } state.hidden = true; host.style.display = 'none'; });
  function stop() { state.stopped = true;state.continuation=null; if (state.pending) finish('后续处理已停止，请核对当前平台弹窗。待确认记录已保留。'); }
  $('stop').addEventListener('click', stop); $('stopPending').addEventListener('click', stop);
  $('checkPending').addEventListener('click', async event => {
    if (!event.isTrusted || !state.pending||state.checkingPending) return;
    state.checkingPending=true;$('checkPending').disabled=true;
    try {
      if(!state.confirmationSent)await confirmCurrentBatch();
      await inspectBatch();
      await continueAfterPending();
    } catch (error) { fail(error); }finally{state.checkingPending=false;$('checkPending').disabled=false;}
  });
  $('skipPending').addEventListener('click', async event => {
    if (!event.isTrusted || !state.pending) return;
    if (D.dialogs().length) { status('请先处理平台弹窗，再继续下一条。', true); return; }
    state.continuation=null;finish('本批待确认记录已保留。稍后可复扫查看，未重新允许处理前不会重复提交。');
  });
  $('export').addEventListener('click', () => {
    const rows = [['计划ID', '计划名称', '素材ID', '标签', '操作状态', '说明', '记录时间']];
    const seenKeys = new Set();
    const planNameOf = id => state.plans.find(p => p.planId === id)?.name || '';
    for (const rec of Object.values(state.allReceipts)) {
      const k = `${rec.planId}:${rec.id}`; seenKeys.add(k);
      rows.push([rec.planId, rec.planName || planNameOf(rec.planId), rec.id, (rec.labels || [rec.label]).join('；'), rec.result, rec.detail || '', rec.at]);
    }
    if (state.planId && state.snapshot?.rows) {
      for (const row of state.snapshot.rows.filter(r => r.labels.length)) {
        const k = `${state.planId}:${row.id}`; if (seenKeys.has(k)) continue; seenKeys.add(k);
        const rec = state.receipts[row.id];
        rows.push([state.planId, planNameOf(state.planId), row.id, row.labels.join('；'), rec?.result || '未处理', rec?.detail || '', rec?.at || '']);
      }
      for (const rec of Object.values(state.receipts)) {
        const k = `${state.planId}:${rec.id}`; if (seenKeys.has(k)) continue; seenKeys.add(k);
        rows.push([state.planId, planNameOf(state.planId), rec.id, (rec.labels || [rec.label]).join('；'), rec.result, rec.detail || '', rec.at]);
      }
    }
    for (const plan of state.plans.filter(p => p.error)) {
      rows.push([plan.planId, plan.name || '', '', '计划失败', '读取/筛选失败', plan.error, plan.failureTrace?.at || '']);
    }
    if (rows.length === 1) { status('当前没有可导出的扫描、处理或失败记录。', true); return; }
    const url = URL.createObjectURL(new Blob([C.csv(rows)], { type: 'text/csv;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = '千川一键扫描结果.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
    status(`已导出 ${rows.length - 1} 条汇总记录到 CSV。`);
  });
  $('diagnose').addEventListener('click',()=>{const data={version:'1.5.9',at:new Date().toISOString(),expected:{planId:state.planId,accountId:state.accountId},lastMismatch:state.mismatch,page:D.diagnosis(),filterControls:D.filterDiagnosis(),plans:state.plans,receipts:state.receipts,allReceiptsCount:Object.keys(state.allReceipts).length,logs:state.messages,readHistory:state.readHistory,displayedSnapshot:state.snapshot&&{...context(state.snapshot),rowCount:state.snapshot.rows.length,matched:state.snapshot.rows.filter(row=>row.labels.length).length,declaredVideoCount:state.snapshot.declaredVideoCount,empty:state.snapshot.empty,emptyEvidence:state.snapshot.emptyEvidence,filterState:state.snapshot.filterState}};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='千川识别诊断.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);});
  let refreshTimer,refreshScheduled=false;
  const runIdleScan=()=>{
    refreshScheduled=false;
    if(retireIfStale()||state.hidden||state.busy||state.pending||D.dialogs().length)return;
    const current=D.scan();
    if(snapshotSignature(current)!==snapshotSignature(state.snapshot))scan(current);
  };
  const observer = new MutationObserver(records => {
    if(retireIfStale())return;
    const relevant=records.some(r=>{const t=r.target?.nodeType===1?r.target:r.target?.parentElement;return t&&!t.closest?.('[data-qcc-host]');});
    if(!relevant)return;
    if(state.busy){
      if(state.mode==='delete'&&!state.successMessage&&records.some(record=>{const target=record.target.nodeType===1?record.target:record.target.parentElement;return target?.closest(messageSelector)||[...(record.addedNodes||[])].some(node=>node.nodeType===1&&(node.matches(messageSelector)||node.querySelector(messageSelector)));}))successToast();
      return;
    }
    if(state.hidden||state.pending||refreshTimer||refreshScheduled)return;
    refreshTimer=setTimeout(()=>{
      refreshTimer=null;
      if(retireIfStale()||state.hidden||state.busy||state.pending)return;
      if(typeof requestIdleCallback==='function'){refreshScheduled=true;requestIdleCallback(runIdleScan,{timeout:1000});}
      else runIdleScan();
    },2500);
  }); observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes:true, attributeFilter:['hidden','aria-busy','aria-selected'] });
  function start(){if(retireIfStale())return;state.hidden=false;scan();if(state.busy)return;if((state.snapshot.planView&&state.planId)||D.planRows().length)discover({scanOnly:true});}
  window[singleton] = { scan,start,version:'1.5.9' };
  start();
})();

})();