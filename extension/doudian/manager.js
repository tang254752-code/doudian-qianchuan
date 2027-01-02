'use strict';
const $=id=>document.getElementById(id),sleep=ms=>new Promise(r=>setTimeout(r,ms));
let model={template:null,rows:[]},sources=[],busy=false,phase='',pendingFiles=0,stopRequested=false,ownsWorkspace=false,initialized=false,sessionId='',saveChain=Promise.resolve();
const imageJobs=new Set();let activeRow=null,workerWindowId=null,shopProfiles={},snapshots=[],activeFilter='all',bpTimerId=null;
const SHOP_PROFILES_KEY='dd_shop_profiles_v1',SNAPSHOTS_KEY='dd_snapshots_v1';
function sanitizeLogText(text){
 return String(text||'').replace(/([?&](?:token|sign|cookie|auth|ticket|session)=)[^&\s]+/gi,'$1***').replace(/\s+/g,' ').trim().slice(0,300);
}
function currentDdBatchRows(){
 if(!Array.isArray(model.lastBatchIds)||!model.lastBatchIds.length)return model.rows;
 const exportedIds=new Set(exportableRows().map(r=>r.id));
 return model.rows.filter(r=>model.lastBatchIds.includes(r.id)||exportedIds.has(r.id));
}
function formatDdBatchJson(){
 const ver=chrome.runtime?.getManifest?.().version||'1.0.36';
 const rows=currentDdBatchRows();
 const tpl=model.template;
 const payload={
  tool:'doudian',
  version:ver,
  moduleVersion:'0.3.33',
  exportedAt:new Date().toISOString(),
  batchStartedAt:model.batchStartedAt?new Date(model.batchStartedAt).toISOString():null,
  batchEndedAt:model.batchEndedAt?new Date(model.batchEndedAt).toISOString():null,
  pausedAt:model.pausedAt?new Date(model.pausedAt).toISOString():null,
  template:tpl?{shop:tpl.shop||'',productId:tpl.productId||'',categoryId:tpl.categoryId||'',imageCount:tpl.imageCount||0,portraitCount:tpl.portraitCount||0}:null,
  promoConfig:DDCore.promotionConfig(model.promoConfig),
  followPages:model.followPages===true,
  summary:{
   total:rows.length,
   queued:rows.filter(r=>r.status==='queued').length,
   published:rows.filter(r=>r.status==='published').length,
   needsAction:rows.filter(rowNeedsAction).length,
   missingId:rows.filter(r=>['published','publish_unknown'].includes(r.status)&&!DDAuditFlow.productId(r)).length
  },
  rows:rows.map((r,i)=>({
   index:i+1,
   id:r.id,
   title:r.title||'',
   titleUnits:DDCore.titleUnits(String(r.title||'').trim()),
   hasImage:Boolean(r.assetId),
   imageInfo:r.imageInfo?{width:r.imageInfo.width,height:r.imageInfo.height,size:r.imageInfo.size}:null,
   status:r.status,
   selected:Boolean(r.selected),
   productId:DDAuditFlow.productId(r)||null,
   productIdSource:r.productIdSource||null,
   message:sanitizeLogText(r.message||''),
   tabClosed:Boolean(r.tabClosed),
   startedAt:r.startedAt?new Date(r.startedAt).toISOString():null,
   finishedAt:r.finishedAt?new Date(r.finishedAt).toISOString():null,
   durationMs:Number.isFinite(r.durationMs)?r.durationMs:null,
   audit:r.audit?{state:r.audit.state,checkedAt:r.audit.checkedAt}:null,
   promos:r.promos?Object.fromEntries(Object.entries(r.promos).map(([k,v])=>[k,{status:v?.status,step:v?.step,message:sanitizeLogText(v?.message||'')}])):null
  }))
 };
 return JSON.stringify(payload,null,2);
}
function renderLogs(force=false){
 const title=$('logsTitle'),box=$('logs'),drawer=$('logsDrawer'),rows=currentDdBatchRows();
 if(title)title.textContent=`本批运行代码 (${rows.length})`;
 if(!box)return;
 if(!force&&drawer&&!drawer.open)return;
 box.textContent=rows.length?formatDdBatchJson():'暂无本批数据。';
}
function addLog(){}
function notifyUser(title,body){
 try{
  chrome.notifications?.create('dd-'+Date.now()+'-'+Math.random().toString(36).slice(2,6),{
   type:'basic',iconUrl:chrome.runtime.getURL('icons/icon-128.png'),
   title:String(title||'抖店相似品').slice(0,60),message:String(body||'').slice(0,220),priority:2
  });
 }catch{}
}
chrome.notifications?.onClicked?.addListener(async()=>{
 try{
  const tab=await chrome.tabs.getCurrent?.();
  if(tab?.id){await chrome.tabs.update(tab.id,{active:true});if(tab.windowId)await chrome.windows.update(tab.windowId,{focused:true});}
 }catch{}
});
function updateSnapshotMenuLabel(){if($('openSnapshots'))$('openSnapshots').textContent=`最近快照 (${snapshots.length})`;}
async function saveShopProfile(shop,config){
 const key=String(shop||'').trim();if(!key)return;
 shopProfiles[key]=DDCore.promotionConfig(config);
 await chrome.storage?.local?.set({[SHOP_PROFILES_KEY]:shopProfiles}).catch(()=>{});
}
async function pruneUnusedImages(){
 const keep=[...new Set([
  ...model.rows.map(r=>r.assetId),
  ...snapshots.flatMap(sn=>(sn.rows||[]).map(r=>r.assetId))
 ].filter(Boolean))];
 await DDStore.prune(keep);
}
async function recordSnapshot(reason){
 if(!model.rows.length)return;
 const rows=model.rows.filter(r=>r.title||r.assetId).map(r=>({
  title:r.title||'',assetId:r.assetId||null,filename:r.filename||'',
  imageInfo:r.imageInfo?structuredClone(r.imageInfo):null,keepSourceMain:r.keepSourceMain===true
 }));
 if(!rows.length)return;
 const snap={id:crypto.randomUUID(),at:Date.now(),reason,shop:model.template?.shop||'',promoConfig:structuredClone(DDCore.promotionConfig(model.promoConfig)),rows};
 const sig=s=>JSON.stringify({shop:s?.shop||'',rows:(s?.rows||[]).map(x=>[x.title,x.assetId])});
 if(snapshots[0]&&sig(snapshots[0])===sig(snap)){snapshots[0].at=snap.at;snapshots[0].reason=reason;}
 else snapshots=[snap,...snapshots].slice(0,5);
 updateSnapshotMenuLabel();
 await chrome.storage?.local?.set({[SNAPSHOTS_KEY]:snapshots}).catch(()=>{});
 await pruneUnusedImages().catch(()=>{});
}
function renderSnapshotDialog(){
 const box=$('snapshotList');if(!box)return;box.replaceChildren();
 if(!snapshots.length){box.append(node('div','暂无历史快照；开始发布或清空清单前会自动保存最近 5 批记录。','snapshot-empty'));return;}
 for(const snap of snapshots){
  const item=node('div',undefined,'snapshot-item'),info=node('div',undefined,'snapshot-info');
  const timeStr=new Date(snap.at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
  const pc=snap.promoConfig||{};
  info.append(
   node('b',`${timeStr} · ${snap.reason}（${snap.rows.length} 条）`),
   node('span',`${snap.shop||'未绑定店铺'} · ${pc.enabled===false?'不设优惠':`直降¥${pc.discount} / 礼金¥${pc.gift}`}`,'snapshot-meta')
  );
  const btn=node('button','恢复此批','btn-secondary');btn.type='button';
  btn.onclick=run(async()=>{
   if(locked())return;
   if(model.rows.some(r=>r.title||r.assetId))await recordSnapshot('恢复覆盖前');
   const restored=[];
   for(const r of snap.rows.slice(0,50)){
    let hasImg=false;if(r.assetId){try{hasImg=Boolean(await DDStore.image(r.assetId));}catch{}}
    restored.push({
     id:crypto.randomUUID(),title:r.title||'',assetId:hasImg?r.assetId:null,
     filename:hasImg?r.filename:'',imageInfo:hasImg?r.imageInfo:null,
     keepSourceMain:hasImg&&r.keepSourceMain===true,status:'queued',selected:true,message:''
    });
   }
   model.rows=restored;delete model.lastBatchIds;
   if(snap.promoConfig){model.promoConfig=DDCore.promotionConfig(snap.promoConfig);showPromotionSettings();}
   $('snapshotDialog').close();render();changed();
   message(`已恢复「${timeStr}」的 ${restored.length} 条商品快照。`);
  });
  item.append(info,btn);box.append(item);
 }
}
async function openBackgroundTab(url,{active=false}={}){
 let tab=null;
 if(model.followPages===true){
  tab=await chrome.tabs.create({url,active:true});
 }else{
  let win=null;
  if(Number.isInteger(workerWindowId))win=await chrome.windows.get(workerWindowId).catch(()=>null);
  if(win){
   try{
    tab=await chrome.tabs.create({windowId:win.id,url,active});
   }catch{
    // Stale/destroyed worker window (e.g. closed right after last tab removal) -> recreate minimized window.
    workerWindowId=null;
   }
  }
  if(!tab){
   let created=null;
   try{created=await chrome.windows.create({url,state:'minimized',focused:false});}
   catch{try{created=await chrome.windows.create({url,state:'minimized'});}catch{created=await chrome.windows.create({url,focused:false});}}
   workerWindowId=created.id;tab=created.tabs?.[0]||null;
   if(!tab)throw Error('未能创建抖店独立后台窗口');
  }
 }
 chrome.tabs.update(tab.id,{autoDiscardable:false}).catch(()=>{});
 return tab;
}
chrome.windows?.onRemoved?.addListener(winId=>{if(workerWindowId===winId)workerWindowId=null;});
const urls=new Map(),labels={queued:'待填写',opening:'打开页面中',filling:'正在填写',ready:'已填写 · 未发布',publishing:'正在发布',published:'已发布',publish_unknown:'发布结果待确认',error:'需检查',interrupted:'已中断 · 需检查'};
function message(value,error=false){$('message').textContent=value;$('message').className=error?'error':'';addLog(value,error?'error':'info');}
function persist(){mirrorPublished();const data=structuredClone(model);saveChain=saveChain.catch(()=>{}).then(()=>DDStore.save(data));return saveChain;}
function changed(){update();persist().catch(e=>message('保存失败：'+e.message,true));}
function node(tag,text,className){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;}
const locked=()=>busy||pendingFiles>0||!ownsWorkspace;
const queued=()=>model.rows.filter(r=>r.status==='queued'),chosen=()=>queued().filter(r=>r.selected);
const repeatable=r=>['ready','error','interrupted'].includes(r.status);
const promoStarted=r=>Object.values(r.promos||{}).some(p=>['submitting','unknown','done'].includes(p?.status));
const promoDone=r=>['discount','gift'].every(k=>r.promos?.[k]?.status==='done');
const promoEnabledNow=()=>Boolean($('promoEnabled')?.checked);
const canContinue=r=>['published','publish_unknown'].includes(r.status)&&promoEnabledNow()&&!promoDone(r);
const batchRows=()=>model.rows.filter(r=>!Array.isArray(model.lastBatchIds)||model.lastBatchIds.includes(r.id));
const rowsMissingId=()=>model.rows.filter(r=>['published','publish_unknown'].includes(r.status)&&!DDAuditFlow.productId(r));
function auditTargetRows(){const inBatch=batchRows().filter(r=>['published','publish_unknown'].includes(r.status));return inBatch.length?inBatch:model.rows.filter(r=>['published','publish_unknown'].includes(r.status));}
function promoTargetRows(){const inBatch=batchRows().filter(r=>r.status==='published'&&canContinue(r));return inBatch.length?inBatch:model.rows.filter(r=>r.status==='published'&&canContinue(r));}
function exportableRows(){
 const eligible=model.rows.filter(r=>['published','publish_unknown'].includes(r.status));
 if(!Array.isArray(model.lastBatchIds))return eligible;
 const inBatch=eligible.filter(r=>model.lastBatchIds.includes(r.id));
 if(!inBatch.length)return [];
 const batchSources=new Set(inBatch.map(r=>`${r.publishedShop||r.template?.shop||''}::${r.sourceProductId||r.template?.productId||''}`).filter(k=>!k.endsWith('::')));
 if(!batchSources.size)return inBatch;
 return eligible.filter(r=>model.lastBatchIds.includes(r.id)||batchSources.has(`${r.publishedShop||r.template?.shop||''}::${r.sourceProductId||r.template?.productId||''}`));
}
function rowNeedsAction(r){
 return ['error','interrupted','publish_unknown'].includes(r.status)||r.audit?.state==='rejected'||Object.values(r.promos||{}).some(p=>['error','unknown'].includes(p?.status));
}
function matchesFilter(r){
 if(activeFilter==='queued')return r.status==='queued';
 if(activeFilter==='done')return r.status==='published'&&!rowNeedsAction(r);
 if(activeFilter==='action')return rowNeedsAction(r);
 if(activeFilter==='missing_id')return ['published','publish_unknown'].includes(r.status)&&!DDAuditFlow.productId(r);
 return true;
}
function renderFilters(){
 const bar=$('filterBar');if(!bar)return;
 const all=model.rows.length,q=queued().length,done=model.rows.filter(r=>r.status==='published'&&!rowNeedsAction(r)).length;
 const act=model.rows.filter(rowNeedsAction).length,miss=rowsMissingId().length;
 const defs=[
  ['all',`全部 ${all}`,false],
  ['queued',`待填 ${q}`,false],
  ['done',`已完成 ${done}`,false],
  ['action',`需处理 ${act}`,act>0],
  ...(miss>0||activeFilter==='missing_id'?[['missing_id',`缺ID ${miss}`,miss>0]]:[])
 ];
 if(!defs.some(([k])=>k===activeFilter))activeFilter='all';
 bar.replaceChildren();
 for(const [key,label,isWarn] of defs){
  const btn=node('button',label,'filter-pill'+(activeFilter===key?' is-active':'')+(isWarn?' is-warn':''));
  btn.type='button';btn.setAttribute('role','tab');btn.setAttribute('aria-selected',String(activeFilter===key));
  btn.onclick=()=>{activeFilter=key;applyFilterVisibility();renderFilters();};
  bar.append(btn);
 }
}
function applyFilterVisibility(){
 const tbody=$('rows');if(!tbody)return;
 const oldEmpty=tbody.querySelector('.filter-empty');if(oldEmpty)oldEmpty.remove();
 let shown=0;
 for(const tr of tbody.children){
  const row=model.rows.find(r=>r.id===tr.dataset.id);if(!row)continue;
  const visible=matchesFilter(row);tr.hidden=!visible;if(visible)shown++;
 }
 if(model.rows.length>0&&shown===0){
  const er=node('tr',undefined,'filter-empty'),td=node('td','当前筛选下暂无记录');td.colSpan=5;er.append(td);tbody.append(er);
 }
}
function computePreflight(){
 const sel=chosen(),missingImg=[],badLen=[],dupGroups=new Map();
 for(const row of sel){
  const idx=model.rows.indexOf(row)+1,t=String(row.title||'').trim(),units=DDCore.titleUnits(t);
  if(!row.assetId)missingImg.push(idx);
  if(!t||units<15||units>60)badLen.push(idx);
  if(t){if(!dupGroups.has(t))dupGroups.set(t,[]);dupGroups.get(t).push(idx);}
 }
 const dups=[...dupGroups.values()].filter(arr=>arr.length>1),dupRowNums=new Set(dups.flat());
 return {total:sel.length,missingImg,badLen,dups,dupRowNums};
}
function renderPreflight(){
 const bar=$('preflightBar');if(!bar)return;
 const pf=computePreflight();
 if(!pf.total){bar.hidden=true;return;}
 bar.hidden=false;
 const issues=[];
 if(pf.missingImg.length)issues.push(`缺首图：第 ${pf.missingImg.join('、')} 条`);
 if(pf.badLen.length)issues.push(`标题字数不合规：第 ${pf.badLen.join('、')} 条`);
 if(pf.dups.length)issues.push(`标题重复：${pf.dups.map(g=>`第 ${g.join('/')}`).join('，')} 条`);
 bar.className='preflight-bar'+(issues.length?' is-warn':'');
 bar.textContent=issues.length?`⚠ 发布前预检：${issues.join(' · ')}`:`✓ 已选 ${pf.total} 条预检通过（首图齐全、字数合规、无重复标题）`;
 for(const tr of $('rows')?.children||[]){
  const row=model.rows.find(r=>r.id===tr.dataset.id),ta=tr.querySelector('textarea.title');
  if(!row||!ta)continue;
  ta.classList.toggle('is-dup',row.status==='queued'&&row.selected&&pf.dupRowNums.has(model.rows.indexOf(row)+1));
 }
}
async function copyRowDiagnostic(row){
 const idx=model.rows.indexOf(row)+1;
 let pageInfo=null;
 if(Number.isInteger(row.tabId)){
  try{
   const res=await chrome.scripting.executeScript({target:{tabId:row.tabId},func:()=>{
    const vis=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
    const u=new URL(location.href);
    const safeParams={};for(const [k,v] of u.searchParams.entries())safeParams[k]=/token|sign|cookie|auth|ticket/i.test(k)?'***':String(v).slice(0,32);
    const pubBtns=[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()==='发布商品'&&vis(b)).map(b=>({disabled:b.disabled,ariaDisabled:b.getAttribute('aria-disabled'),ariaBusy:b.getAttribute('aria-busy'),cls:String(b.className||'').slice(0,80)}));
    const dialogs=[...document.querySelectorAll('[role="dialog"],.auxo-modal,.byted-modal')].filter(vis).map(d=>String(d.innerText||'').trim().slice(0,120));
    const alerts=[...document.querySelectorAll('[role="alert"],.auxo-message-error,.auxo-message-warning,.byted-message-error,.byted-message-warning,.auxo-form-item-explain-error,[class*="explain-error"]')].filter(vis).map(e=>String(e.innerText||'').trim()).filter(Boolean).slice(0,10);
    const bodyText=document.body?.innerText||'';
    const categoryBusy=/正在[^。\n]{0,30}(?:匹配|校验|识别)[^。\n]{0,20}类目|正在[^。\n]{0,15}类目[^。\n]{0,15}(?:匹配|校验|识别)/.test(bodyText);
    return {path:u.pathname,query:safeParams,docTitle:document.title,titleLen:(document.querySelector('#pg-title-input')?.value||'').length,formCount:document.querySelectorAll('input,textarea,select').length,pubBtns,dialogs,alerts,categoryBusy,hasDdPublish:Boolean(globalThis.__ddPublish),ddPublishClicks:globalThis.__ddPublish?.clickCount||0,ddPublishResult:globalThis.__ddPublish?.result||null};
   }});
   pageInfo=res?.[0]?.result||null;
  }catch(e){pageInfo={error:String(e?.message||e)};}
 }
 const payload={version:chrome.runtime?.getManifest?.().version||'?',rowIndex:idx,status:row.status,message:row.message||'',titleLen:DDCore.titleUnits(row.title||''),hasImage:Boolean(row.assetId),productId:DDAuditFlow.productId(row)||null,audit:row.audit||null,promos:Object.fromEntries(Object.entries(row.promos||{}).map(([k,v])=>[k,{status:v?.status,step:v?.step,message:v?.message}])),tabClosed:Boolean(row.tabClosed),pageInfo};
 const text=JSON.stringify(payload,null,2);
 try{await navigator.clipboard.writeText(text);message(`已复制第 ${idx} 条诊断摘要（已脱敏），可直接粘贴发给助手排查。`);}catch{prompt(`第 ${idx} 条诊断摘要（已脱敏，请 Ctrl+C 复制）：`,text);}
}
function mirrorPublished(){try{const items=exportableRows().map(r=>({productId:DDAuditFlow.productId(r)||'',title:r.title||'',shop:r.publishedShop||r.template?.shop||model.template?.shop||''})).filter(x=>/^\d{5,40}$/.test(x.productId));chrome.storage?.local?.set({suite_dd_published:{at:Date.now(),items}}).catch(()=>{});}catch{}}
function add(title=''){model.rows.push({id:crypto.randomUUID(),title,assetId:null,filename:'',imageInfo:null,status:'queued',selected:true,message:''});}
function update(){
 const rows=queued(),selected=chosen();$('count').textContent=model.rows.length+' 条';$('summary').textContent=`已选 ${selected.length} / ${rows.length}`;
 $('selectAll').checked=rows.length>0&&selected.length===rows.length;$('selectAll').indeterminate=selected.length>0&&selected.length<rows.length;
 for(const e of document.querySelectorAll('[data-edit]'))e.disabled=locked()||e.dataset.processed==='true';
 for(const e of document.querySelectorAll('[data-image-row]'))e.disabled=busy||!ownsWorkspace||pendingFiles>imageJobs.size||imageJobs.has(e.dataset.imageRow)||e.dataset.processed==='true';
 $('start').disabled=locked()||!selected.length||!model.template;$('stop').hidden=!busy;$('stop').disabled=!busy||stopRequested;$('stop').textContent=stopRequested&&busy?'停止中…':'停止';$('stop').title=busy?'尚未提交的不再发布；已提交的等待结果，不开始下一条':'当前没有正在执行的批次';
 const pubCount=model.rows.filter(r=>r.status==='published').length,errCount=model.rows.filter(r=>['error','interrupted','publish_unknown'].includes(r.status)).length;
 $('runSummary').textContent=busy?(phase==='confirming'?'核对发布结果中…':phase==='identifying'?'补录商品ID中…':phase==='auditing'?'自动查询审核中…':phase==='promotions'?'批量设置优惠中…':'逐条填写发布中…'):`待填 ${rows.length} · 已发 ${pubCount}`+(errCount?` · 需查 ${errCount}`:'');
 $('empty').hidden=model.rows.length>0;
 if($('tableWrap'))$('tableWrap').hidden=model.rows.length===0;
 if($('tableControls'))$('tableControls').hidden=model.rows.length===0;
 $('refillBatch').disabled=locked()||!batchRows().some(repeatable);$('start').textContent=promoEnabledNow()?'发布并设优惠':'开始发布';
 const missingCount=rowsMissingId().length,promoTargets=promoTargetRows(),exportCandidates=exportableRows();
 $('fillIds').disabled=locked()||!missingCount;$('fillIds').textContent=missingCount?`补录商品ID (${missingCount})`:'补录商品ID';
 $('resumePromos').disabled=locked()||!promoTargets.length;
 $('resumePromos').title=!promoEnabledNow()?'请先勾选上方「启用自动优惠」':!promoTargets.length?'没有待设置优惠的已发布商品':'为已发布且未完成优惠的商品设置单品直降和新人礼金';
 $('toQianchuan').disabled=locked()||!exportCandidates.length;
 $('toQianchuan').textContent=exportCandidates.length?`导入千川 (${exportCandidates.length})`:'导入千川';
 $('toQianchuan').title=exportCandidates.length?'把已发布商品ID一键带入「千川批量计划」并自动切换过去':'还没有已发布商品可带入千川';
 $('checkAudit').disabled=locked()||!auditTargetRows().length;
 const promoteQc=!rows.length&&exportCandidates.length>0;
 $('start').className=promoteQc?'btn-secondary':'primary';
 $('toQianchuan').className=promoteQc?'primary':'btn-secondary';
 renderFilters();
 renderPreflight();
 renderBatchProgress();
 renderLogs();
}
function formatDuration(ms){
 const total=Math.max(0,Math.floor((Number(ms)||0)/1000));
 const h=Math.floor(total/3600),m=Math.floor((total%3600)/60),s=total%60;
 const pad=n=>String(n).padStart(2,'0');
 return h>0?`${h}:${pad(m)}:${pad(s)}`:`${pad(m)}:${pad(s)}`;
}
function renderBatchProgress(){
 const box=$('batchProgress');if(!box)return;
 const rows=currentDdBatchRows();
 const hasActivity=Boolean(busy||model.batchStartedAt||rows.some(r=>r.status&&r.status!=='queued'));
 if(!hasActivity||!rows.length){box.hidden=true;if(bpTimerId){clearInterval(bpTimerId);bpTimerId=null;}return;}
 box.hidden=false;
 const total=rows.length;
 const doneRows=rows.filter(r=>r.status==='published');
 const doneCount=doneRows.length;
 const active=activeRow&&rows.includes(activeRow)?activeRow:(rows.find(r=>['opening','filling','publishing','error','interrupted','publish_unknown'].includes(r.status))||null);
 const isRunning=Boolean(busy&&!stopRequested);
 const isAllPublished=doneCount===total&&!rows.some(rowNeedsAction);
 const promosPending=promoEnabledNow()&&doneRows.some(r=>!promoDone(r));
 const isDone=!busy&&isAllPublished&&(!promosPending||rows.every(promoDone));
 const isPaused=!busy&&Boolean(rows.some(rowNeedsAction));
 const isStopped=!busy&&!isDone&&!isPaused;
 let partial=0;
 if(active&&active.status!=='published'){
  const stage={opening:0.2,filling:0.5,ready:0.75,publishing:0.9}[active.status]||0;
  partial=stage;
 }
 const pct=total?Math.min(100,Math.round(((doneCount+partial)/total)*100)):0;
 const completedPct=total?Math.round((doneCount/total)*100):0;
 box.className='batch-progress '+(isDone?'is-done':isPaused||isStopped?'is-paused':'is-running');
 const titleEl=$('bpTitle'),pctEl=$('bpPercent'),fillEl=$('bpFill'),elapsedEl=$('bpElapsed'),rowTimerEl=$('bpRowTimer'),etaEl=$('bpEta'),stepEl=$('bpStep'),focusBtn=$('bpFocusBtn');
 if(isDone)titleEl.textContent=`已完成 ${doneCount} / ${total} 条`;
 else if(isRunning&&phase==='auditing')titleEl.textContent=`正在查询审核 · 已发 ${doneCount} / ${total} 条`;
 else if(isRunning&&phase==='promotions')titleEl.textContent=`正在设置优惠 · 已发 ${doneCount} / ${total} 条`;
 else if(isRunning&&phase==='identifying')titleEl.textContent=`正在补录ID · 已发 ${doneCount} / ${total} 条`;
 else if(isPaused){const idx=active?rows.indexOf(active)+1:0;titleEl.textContent=`已暂停 · ${idx?`第 ${idx} / ${total} 条`:''}${active?labels[active.status]||'需处理':'需处理'}`;}
 else if(isStopped)titleEl.textContent=`已停止 · 完成 ${doneCount} / ${total} 条`;
 else titleEl.textContent=`正在发布 · 完成 ${doneCount} / ${total} 条`;
 pctEl.textContent=isRunning&&partial>0&&completedPct!==pct?`完成度 ${completedPct}%（进度 ${pct}%）`:`完成度 ${completedPct}%`;
 fillEl.style.width=`${isDone?100:Math.max(isRunning?3:0,pct)}%`;
 const now=Date.now();
 const batchStart=Number.isFinite(model.batchStartedAt)?model.batchStartedAt:0;
 const batchEnd=isDone&&Number.isFinite(model.batchEndedAt)?model.batchEndedAt:(isPaused&&Number.isFinite(model.pausedAt)?model.pausedAt:now);
 elapsedEl.textContent=`已用 ${formatDuration(batchStart?Math.max(0,batchEnd-batchStart):0)}`;
 if(active&&Number.isFinite(active.startedAt)&&active.status!=='published'){
  const rEnd=Number.isFinite(active.finishedAt)?active.finishedAt:now;
  rowTimerEl.hidden=false;
  rowTimerEl.textContent=`本条 ${formatDuration(Math.max(0,rEnd-active.startedAt))}`;
 }else rowTimerEl.hidden=true;
 const timed=doneRows.map(r=>Number(r.durationMs)).filter(n=>Number.isFinite(n)&&n>0);
 const remaining=Math.max(0,total-doneCount);
 if(isRunning&&phase==='publishing'&&timed.length>0&&remaining>0){
  const avg=timed.reduce((a,b)=>a+b,0)/timed.length;
  etaEl.hidden=false;
  etaEl.textContent=`预计剩余 ~${formatDuration(avg*remaining)}`;
 }else etaEl.hidden=true;
 if(isDone)stepEl.textContent=promoEnabledNow()?'本批商品已全部发布并完成优惠设置。':'本批商品已全部发布完成，后台窗口已自动关闭。';
 else if(isRunning&&(phase==='auditing'||phase==='promotions'||phase==='identifying'))stepEl.textContent=$('message')?.textContent||'正在处理…';
 else if(active){const idx=rows.indexOf(active)+1;const msg=active.message||labels[active.status]||'';stepEl.textContent=`第 ${idx} 条${msg?' · '+msg:''}`;}
 else stepEl.textContent=`已完成 ${doneCount} / ${total} 条，其余待处理。`;
 stepEl.title=stepEl.textContent;
 if(active?.tabId&&!isDone){
  focusBtn.hidden=false;
  focusBtn.onclick=async()=>{try{const tab=await chrome.tabs.get(active.tabId);await chrome.tabs.update(active.tabId,{active:true});const win=await chrome.windows.get(tab.windowId).catch(()=>null);await chrome.windows.update(tab.windowId,{...(win?.state==='minimized'?{state:'normal'}:{}),focused:true});}catch{message('该标签页已关闭',true);}};
 }else{focusBtn.hidden=true;focusBtn.onclick=null;}
 const needTick=isRunning||(isPaused&&Boolean(active&&Number.isFinite(active.startedAt)&&!Number.isFinite(active.finishedAt)));
 if(needTick&&!bpTimerId)bpTimerId=setInterval(()=>renderBatchProgress(),1000);
 else if(!needTick&&bpTimerId){clearInterval(bpTimerId);bpTimerId=null;}
}
async function imageUrl(id){if(!id)return '';if(!urls.has(id)){const file=await DDStore.image(id);if(!file)return '';urls.set(id,URL.createObjectURL(file));}return urls.get(id);}
function shortRowMsg(row){
 const raw=String(row.message||'').trim();
 if(!raw)return '';
 if(['queued','published'].includes(row.status)&&/^(已加入|商品已发布|已记录商品ID|待填写)/.test(raw))return '';
 if(row.status==='published'&&!Object.values(row.promos||{}).some(p=>['error','unknown'].includes(p?.status))&&row.audit?.state==='approved')return '';
 return raw.replace(/\s+/g,' ');
}
let popoverTimer=null,popoverTarget=null,previewTarget=null;
function formatFileSize(bytes){if(!Number.isFinite(bytes)||bytes<=0)return '';return bytes>=1000000?(bytes/1000000).toFixed(2)+' MB':Math.round(bytes/1024)+' KB';}
function hideThumbPopover(immediate=false){
 clearTimeout(popoverTimer);
 const doHide=()=>{const pop=$('thumbPopover');if(pop)pop.hidden=true;popoverTarget=null;};
 if(immediate)doHide();else popoverTimer=setTimeout(doHide,140);
}
function positionThumbPopover(pop,anchor){
 const rect=anchor.getBoundingClientRect(),w=230,h=pop.offsetHeight||295,pad=10;
 let top=rect.top-h-8;
 if(top<pad)top=Math.min(window.innerHeight-h-pad,rect.bottom+8);
 let left=rect.left+(rect.width-w)/2;
 if(left<pad)left=pad;
 if(left+w>window.innerWidth-pad)left=window.innerWidth-w-pad;
 pop.style.top=`${Math.round(top)}px`;
 pop.style.left=`${Math.round(left)}px`;
}
async function showThumbPopover(row,anchor,fileInput){
 if(!row?.assetId)return;
 clearTimeout(popoverTimer);
 const pop=$('thumbPopover');if(!pop)return;
 popoverTarget={row,fileInput};
 const canModify=!locked()&&row.status==='queued'&&!imageJobs.has(row.id);
 $('popoverReplace').disabled=!canModify;
 $('popoverDelete').disabled=!canModify;
 const dims=row.imageInfo?`${row.imageInfo.width}×${row.imageInfo.height}`:'';
 const sizeText=row.imageInfo?formatFileSize(row.imageInfo.size):'';
 $('popoverMeta').textContent=[row.filename,dims,sizeText].filter(Boolean).join(' · ');
 $('popoverMeta').title=$('popoverMeta').textContent;
 const asset=row.assetId;
 const src=await imageUrl(asset).catch(()=>'');
 if(!src||popoverTarget?.row!==row||row.assetId!==asset)return;
 $('popoverImg').src=src;
 pop.hidden=false;
 positionThumbPopover(pop,anchor);
}
async function openImagePreview(row,fileInput){
 if(!row?.assetId)return;
 hideThumbPopover(true);
 const dlg=$('imagePreviewDialog');if(!dlg)return;
 previewTarget={row,fileInput};
 const canModify=!locked()&&row.status==='queued'&&!imageJobs.has(row.id);
 $('previewTitle').textContent=row.filename||'首图预览';
 $('previewReplace').disabled=!canModify;
 $('previewDelete').disabled=!canModify;
 const dims=row.imageInfo?`${row.imageInfo.width}×${row.imageInfo.height}`:'';
 const sizeText=row.imageInfo?formatFileSize(row.imageInfo.size):'';
 $('previewMeta').textContent=[dims,sizeText,row.title?`标题：${row.title.slice(0,26)}${row.title.length>26?'…':''}`:''].filter(Boolean).join(' · ');
 const src=await imageUrl(row.assetId).catch(()=>'');
 if(!src)return;
 $('previewImg').src=src;
 if(!dlg.open)dlg.showModal();
}
async function clearRowImage(row){
 if(!row||locked()||row.status!=='queued'||!row.assetId)return;
 row.assetId=null;row.filename='';row.imageInfo=null;row.keepSourceMain=false;
 hideThumbPopover(true);
 const dlg=$('imagePreviewDialog');if(dlg?.open)dlg.close();
 await persist();render();
 void pruneUnusedImages().catch(()=>{});
 message('已移除该行首图，标题与状态已保留；可随时点击「＋ 首图」重新上传。');
}
function render(){
 hideThumbPopover(true);
 $('rows').replaceChildren();
 for(const [i,row]of model.rows.entries()){
  const tr=node('tr');tr.dataset.id=row.id;const checkCell=node('td'),check=node('input');check.type='checkbox';check.checked=row.selected;check.dataset.edit='';check.dataset.processed=String(row.status!=='queued');check.setAttribute('aria-label',`选择第${i+1}条`);check.onchange=()=>{row.selected=check.checked;changed();};checkCell.append(check);
  const imageCell=node('td'),pair=node('div',undefined,'image-pair'),thumbBox=node('div',undefined,'thumb-box'),img=node('img',undefined,'thumb');img.alt='未选主图';img.hidden=true;const initialAsset=row.assetId;if(initialAsset){thumbBox.classList.add('has-img');imageUrl(initialAsset).then(src=>{if(src&&row.assetId===initialAsset){img.src=src;img.alt=row.filename;img.hidden=false;}}).catch(e=>message(e.message,true));}
  const choose=node('button',row.assetId?'🔍':'＋ 首图','thumb-btn'),file=node('input');choose.type='button';choose.dataset.edit='';choose.dataset.imageRow=row.id;choose.dataset.processed=String(row.status!=='queued');choose.setAttribute('aria-label',row.assetId?`查看第${i+1}条主图`:`选择第${i+1}条主图`);file.type='file';file.accept='image/png,image/jpeg,image/webp';file.hidden=true;
  choose.onclick=e=>{if(row.assetId){e.stopPropagation();void openImagePreview(row,file);}else file.click();};
  file.onchange=()=>{const picked=file.files[0];file.value='';if(picked)savePicture(row,picked);};
  if(row.assetId){
   thumbBox.title='点击放大查看；悬停弹出更换/删除';
   thumbBox.addEventListener('mouseenter',()=>void showThumbPopover(row,thumbBox,file));
   thumbBox.addEventListener('mouseleave',()=>hideThumbPopover(false));
   thumbBox.addEventListener('click',()=>void openImagePreview(row,file));
  }
  thumbBox.append(img,choose,file);
  const imgMeta=node('div',undefined,'img-meta'),fileLine=node('div',undefined,'img-fileline'),fname=node('span',row.assetId?row.filename:'未选图片','img-filename'),dims=node('span',row.assetId&&row.imageInfo?`${row.imageInfo.width}×${row.imageInfo.height}`:'PNG/JPG','img-dims');
  if(row.filename)fname.title=row.filename;fileLine.append(fname,dims);
  imgMeta.append(fileLine);pair.append(thumbBox,imgMeta);imageCell.append(pair);
  const titleCell=node('td'),title=node('textarea',undefined,'title'),count=node('small',undefined,'title-meta');title.value=row.title;title.rows=2;title.placeholder='填写新商品标题（15–60 字符）';title.dataset.edit='';title.dataset.processed=String(row.status!=='queued');title.setAttribute('aria-label',`第${i+1}条商品标题`);
  function titleCount(){const n=DDCore.titleUnits(title.value.trim());count.textContent=`${n} / 60`;count.className='title-meta'+(n>60||n<15?' bad':'');title.classList.toggle('invalid',n>60);}
  title.oninput=()=>{row.title=title.value;titleCount();changed();};titleCount();titleCell.append(title,count);
  const statusCell=node('td'),stack=node('div',undefined,'status-stack'),line1=node('div',undefined,'st-line1');
  line1.append(node('span',labels[row.status]||row.status,'status '+row.status));
  if(Number.isFinite(row.durationMs)&&row.durationMs>0)line1.append(node('span',formatDuration(row.durationMs),'row-duration-pill'));
  if(row.promos){
   const mark={done:'✓',error:'✗',unknown:'?',submitting:'…',filling:'…',opening:'…',ready:'待'};
   const promoText=['discount','gift'].map(k=>(k==='discount'?'直降':'礼金')+(mark[row.promos[k]?.status]||'待')).join(' ');
   const anyErr=Object.values(row.promos).some(p=>['error','unknown'].includes(p?.status));
   const allOk=['discount','gift'].every(k=>row.promos[k]?.status==='done');
   line1.append(node('span',promoText,'promo-mini'+(anyErr?' is-err':allOk?' is-ok':'')));
  }
  stack.append(line1);
  const briefMsg=shortRowMsg(row);
  if(briefMsg){const mNode=node('div',briefMsg,'row-msg'+(['error','interrupted'].includes(row.status)?' is-error':''));mNode.title=row.message;stack.append(mNode);}
  const pid=DDAuditFlow.productId(row);
  if(pid||['published','publish_unknown'].includes(row.status)||row.audit){
   const line2=node('div',undefined,'st-line2');
   if(pid){const copyBtn=node('button',pid,'id-copy-btn');copyBtn.type='button';copyBtn.title='点击复制商品ID';copyBtn.onclick=()=>{navigator.clipboard?.writeText(pid).then(()=>{copyBtn.textContent='已复制 ✓';setTimeout(()=>{copyBtn.textContent=pid;},1200);}).catch(()=>message('商品ID：'+pid));};line2.append(copyBtn);}
   else if(['published','publish_unknown'].includes(row.status)){const bind=node('button','补填商品ID','mini-link warn');bind.type='button';bind.dataset.edit='';bind.onclick=run(async()=>{if(locked())return;const value=prompt('填写这条任务对应的新商品ID（纯数字），用于改标题或图片后继续核对审核');if(value===null)return;DDAuditFlow.bindId(row,value,model.rows);await persist();render();message(row.message);});line2.append(bind);}
   if(row.audit){const aText={approved:'审核通过',pending:'审核中',missing:'待同步审核',left_pending:'已离开审核中',missing_id:'ID待补查',id_recorded:'审核待查',rejected:'审核驳回',ambiguous:'记录需核对'}[row.audit.state]||'审核待查';line2.append(node('span',aText,'audit-chip'+(row.audit.state==='approved'?' is-approved':row.audit.state==='rejected'?' is-rejected':'')));}
   stack.append(line2);
  }
  const line3=node('div',undefined,'st-line3');
  const pageRef=row.tabId?row:row.previousPage;
  if(pageRef?.tabId){const open=node('button',row.tabId?'打开':'原页','mini-link open-page');open.type='button';open.onclick=async()=>{try{if(pageRef.sessionId!==sessionId){message('浏览器会话已改变，请手动查找原页面；不会自动重新创建。',true);return;}const current=await chrome.tabs.get(pageRef.tabId);if(['published','publishing','publish_unknown'].includes(row.status)){if(new URL(current.url).origin!=='https://fxg.jinritemai.com')throw Error('页面已改变');}else if(DDCore.copyEntry(current.url).url!==pageRef.pageUrl)throw Error('页面已改变');const tab=await chrome.tabs.update(pageRef.tabId,{active:true});const win=await chrome.windows.get(tab.windowId).catch(()=>null);await chrome.windows.update(tab.windowId,{...(win?.state==='minimized'?{state:'normal'}:{}),focused:true});}catch{message('原页面已关闭或已跳转；不会自动重新创建。',true);}};line3.append(open);}
  if(canContinue(row)){const resume=node('button','继续优惠','mini-link accent');resume.type='button';resume.dataset.edit='';resume.onclick=run(()=>resumeCampaign(row));line3.append(resume);}
  for(const item of Object.values(row.promos||{}))if(item.tabId&&item.status!=='done'){const open=node('button','优惠页','mini-link');open.type='button';open.dataset.edit='';open.onclick=run(async()=>{if(item.sessionId!==sessionId)throw Error('浏览器会话已改变，请手动查找优惠页');const tab=await chrome.tabs.get(item.tabId);if(new URL(tab.url).origin!=='https://fxg.jinritemai.com')throw Error('优惠页面已改变');await chrome.tabs.update(item.tabId,{active:true});const win=await chrome.windows.get(tab.windowId).catch(()=>null);await chrome.windows.update(tab.windowId,{...(win?.state==='minimized'?{state:'normal'}:{}),focused:true});});line3.append(open);}
  if(repeatable(row)){const refill=node('button','重填','mini-link refill-row');refill.type='button';refill.dataset.edit='';refill.title='恢复为待填写，可修改标题和主图；再次开始另开页面';refill.onclick=run(()=>prepareAgain([row.id]));line3.append(refill);}
  const duplicate=node('button','再做一条','mini-link');duplicate.type='button';duplicate.dataset.edit='';duplicate.title='复制标题和首图为新任务，可再次创建同样内容的商品';duplicate.onclick=run(()=>duplicateTask(row));line3.append(duplicate);
  if(['ready','error','interrupted','publish_unknown'].includes(row.status)&&row.tabId){const resume=node('button',canReopenPage(row)?'重开':'继续','mini-link warn');resume.type='button';resume.dataset.edit='';resume.title='核对原页面；未提交时保留原页，跳过已完成步骤继续填写';resume.onclick=run(()=>resumeCurrent(row));line3.append(resume);}
  if(['error','interrupted','publish_unknown'].includes(row.status)){const diag=node('button','诊断','mini-link');diag.type='button';diag.title='复制当前条脱敏诊断摘要，方便排查';diag.onclick=run(()=>copyRowDiagnostic(row));line3.append(diag);}
  stack.append(line3);statusCell.append(stack);
  const removeCell=node('td'),remove=node('button','×','row-remove-btn');remove.type='button';remove.title='删除';remove.setAttribute('aria-label',`移除第${i+1}条`);remove.dataset.edit='';remove.onclick=()=>{if(locked())return;model.rows=model.rows.filter(r=>r.id!==row.id);if(Array.isArray(model.lastBatchIds)){model.lastBatchIds=model.lastBatchIds.filter(id=>id!==row.id);if(!model.lastBatchIds.length)delete model.lastBatchIds;}render();changed();};removeCell.append(remove);tr.append(checkCell,imageCell,titleCell,statusCell,removeCell);$('rows').append(tr);
 }
 applyFilterVisibility();
 update();
}
async function savePicture(row,picked){
 if(busy||!ownsWorkspace||row.status!=='queued'||imageJobs.has(row.id)||!model.rows.includes(row)){message('当前行正在处理中，请稍后重新选择图片',true);return;}
 imageJobs.add(row.id);pendingFiles++;update();const tr=Array.from($('rows').children).find(e=>e.dataset.id===row.id),choose=tr?.querySelector('[data-image-row]');if(choose)choose.textContent='处理中…';
 try{
  const prepared=await DDImages.forUpload(picked),{file,info}=prepared,assetId=crypto.randomUUID();
  await DDStore.saveImage(assetId,file);row.assetId=assetId;row.keepSourceMain=false;row.filename=file.name;row.imageInfo=info;await persist();
  const tags=[];
  if(prepared.cropped)tags.push(`居中裁剪 ${prepared.originalWidth}×${prepared.originalHeight}→${info.width}×${info.height}`);
  else if(prepared.upscaled)tags.push(`等比放大 ${prepared.originalWidth}×${prepared.originalHeight}→${info.width}×${info.height}`);
  if(prepared.compressed)tags.push(`压缩 ${(picked.size/1000000).toFixed(2)}MB→${(file.size/1000000).toFixed(2)}MB`);
  message(tags.length?`图片已自动规整保存（${tags.join('，')}，原图未修改）。`:'图片已保存，可继续选择其他行的主图。');
 }catch(e){message('第'+(model.rows.indexOf(row)+1)+'条图片未保存：'+e.message,true);}
 finally{imageJobs.delete(row.id);pendingFiles--;render();}
}
const imageNameCollator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
async function importPictures(fileList){
 if(locked())return;
 const files=Array.from(fileList||[]).sort((a,b)=>imageNameCollator.compare(a.name,b.name));
 if(!files.length)return;
 pendingFiles++;update();
 let filled=0,added=0,compressed=0,normalized=0;const skipped=[],overLimit=[];
 try{
  for(let i=0;i<files.length;i++){
   const picked=files[i];
   const emptyQueued=model.rows.find(r=>r.status==='queued'&&!r.assetId);
   if(!emptyQueued&&model.rows.length>=50){overLimit.push(picked.name);continue;}
   message(`正在导入图片 ${i+1}/${files.length}：${picked.name}`);
   try{
    const prepared=await DDImages.forUpload(picked),{file,info}=prepared,assetId=crypto.randomUUID();
    await DDStore.saveImage(assetId,file);
    let target=model.rows.find(r=>r.status==='queued'&&!r.assetId);
    if(target){filled++;}
    else{add('');target=model.rows[model.rows.length-1];added++;}
    target.assetId=assetId;target.keepSourceMain=false;target.filename=file.name;target.imageInfo=info;
    if(prepared.compressed)compressed++;
    if(prepared.normalized)normalized++;
   }catch(e){skipped.push(`${picked.name}（${e.message}）`);}
  }
  await persist();
  const ok=filled+added,parts=[];
  if(ok)parts.push(`已导入 ${ok} 张图片（${[filled?`填入空行 ${filled} 条`:'',added?`新增 ${added} 条`:'',normalized?`自动裁剪/放大规整 ${normalized} 张`:'',compressed?`自动压缩 ${compressed} 张`:''].filter(Boolean).join('，')}）。`);
  if(skipped.length){const shown=skipped.slice(0,5).join('、')+(skipped.length>5?` 等 ${skipped.length} 张`:'');parts.push(`已跳过 ${skipped.length} 张不合格图片：${shown}。`);}
  if(overLimit.length)parts.push(`因清单最多 50 条，已跳过末尾 ${overLimit.length} 张。`);
  message(parts.join(' '),ok===0&&(skipped.length>0||overLimit.length>0));
 }catch(e){message('批量导入图片失败：'+e.message,true);}
 finally{pendingFiles--;render();}
}
function sourceFor(row){if(row.template)return structuredClone(row.template);if(row.pageUrl&&row.publishedShop)return{...DDCore.copyEntry(row.pageUrl),shop:row.publishedShop};return model.template?structuredClone(model.template):null;}
async function duplicateTask(row){
 if(locked())return;if(model.rows.length>=50)throw Error('清单最多50条，请先移除不需要的记录');
 const copy=DDCore.duplicateRow(row,crypto.randomUUID());model.rows.push(copy);await persist();render();message('已新增同样标题和主图的一条任务。可修改后勾选开始，将按上方选中的来源商品另建。');
}
function waitFill(promise,row){return new Promise((resolve,reject)=>{let settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);clearInterval(poll);error?reject(error):resolve(value);},cancel=why=>{execute(row.tabId,'cancelFill').catch(()=>{});finish(Error(why));},timer=setTimeout(()=>cancel('填写等待超时，已保留当前条；可点“继续当前条”在原页继续填写'),150000),poll=setInterval(()=>{if(stopRequested)cancel('已停止填写，原页保留；可点“继续当前条”');},100);Promise.resolve(promise).then(v=>finish(null,v),e=>finish(e));});}
function missingProductPage(row,error=row.message){const id=String(error?.message||error||'').match(/No tab with id:\s*(\d+)/i)?.[1];return !!id&&Number(id)===row.tabId;}
function canReopenPage(row){return ['ready','error','interrupted'].includes(row.status)&&!row.publishStartedAt&&!row.publishToken&&!row.publishedProductId&&(row.pageMissing===true||missingProductPage(row));}
function taskPageError(row,error){if(!missingProductPage(row,error))return error.message;row.pageMissing=true;return row.publishStartedAt||['published','publishing','publish_unknown'].includes(row.status)?'商品页面已不存在；提交结果需核对，不会重新发布':'商品页面已不存在，当前条尚未提交；可点“重新打开当前条”恢复，标题和图片仍保留';}
async function reopenMissingCurrent(row){
 if(locked())return;if(!canReopenPage(row))throw Error('本条不能重新打开填写；已提交或结果不明的商品请先核对');
 let ids=null;busy=true;activeRow=row;stopRequested=false;render();
 try{
  if(row.sessionId!==sessionId)throw Error('浏览器会话已改变，请在清单核对后使用“重新填写”');
  let tab;try{tab=await waitQuery(chrome.tabs.get(row.tabId),10000);}catch(e){if(!missingProductPage(row,e))throw e;}
  if(stopRequested)return;
  if(tab){row.pageMissing=false;row.message='原页面仍存在，已切回；请在原页继续填充';await persist();const shown=await chrome.tabs.update(tab.id,{active:true});const win=await chrome.windows.get(shown.windowId).catch(()=>null);await chrome.windows.update(shown.windowId,{...(win?.state==='minimized'?{state:'normal'}:{}),focused:true});message(row.message);return;}
  const template=model.template;if(!template)throw Error('缺少当前选中的来源商品，请先在上方“01 选择来源商品”重新识别');
  ids=[...new Set([...batchRows().map(r=>r.id),row.id])];
  model.rows=DDCore.prepareRefill(model.rows,[row.id]);const reset=model.rows.find(r=>r.id===row.id);delete reset.template;delete reset.sourceProductId;delete reset.pageMissing;
  await persist();message('正在重新打开当前条，保留原标题和图片；完成后继续本批。');
 }finally{activeRow=null;busy=false;render();}
 if(ids&&!stopRequested)await start(ids);
}
async function resumeCurrent(row){
 if(canReopenPage(row))return reopenMissingCurrent(row);
 if(locked())return;const template=sourceFor(row);if(!template)throw Error('缺少来源商品，请先重新识别来源');
 if(!['published','publish_unknown'].includes(row.status)){DDCore.validateTitle(row.title);if(!row.assetId)throw Error('请先为当前条选择图片');}
 let continueIds=null;busy=true;activeRow=row;phase='publishing';stopRequested=false;render();
 try{
  const samePage=async()=>{if(row.sessionId!==sessionId)throw Error('浏览器会话已改变，无法确认原标签页；可用“再做一条”新建任务');const tab=await waitQuery(chrome.tabs.get(row.tabId),10000);if(DDCore.copyEntry(tab.pendingUrl||tab.url).url!==row.pageUrl)throw Error('原标签页已跳转，无法继续填写；可用“再做一条”新建任务');};
  const confirm=async()=>{await auditRows([row],true);if(row.status==='published')message('已核对这条提交记录，不重复发布。剩余任务可点击开始继续。');else message('提交结果仍待确认。可查询审核；如确实要另外新建一条，请用“再做一条”。',true);};
  await DDRecovery.resume(row,{resumeInPlace:true,stopped:()=>stopRequested,save:async()=>{await persist();render();},confirm,inspect:async()=>{await samePage();return await waitQuery(execute(row.tabId,'recoveryState',{productId:template.productId,categoryId:template.categoryId,shop:template.shop}),12000);},reload:async()=>{await samePage();await waitQuery(chrome.tabs.reload(row.tabId),15000);await readyTab(row.tabId);},fill:async()=>{const file=await DDStore.image(row.assetId);if(!file)throw Error('本地图片不存在，请使用重新填写后选择图片');return waitFill(execute(row.tabId,'fill',{productId:template.productId,categoryId:template.categoryId,shop:template.shop,title:row.title,base64:await base64(file),type:file.type,filename:row.filename,keepSourceMain:row.keepSourceMain===true,resumeCurrent:true}),row);},publish:async()=>{await DDWorkflow.publish(row,{stopped:()=>stopRequested,save:async()=>{await persist();render();},call:(m,a)=>execute(row.tabId,m,a),sleep});}});
  if(row.status==='published'){await closePublishedTab(row,template.tabId);await persist();render();}
  if(row.status==='published'&&!stopRequested){const members=batchRows();if(members.length&&members.every(r=>r.status==='published'))await monitorAuditAndPromote(members);else if(members.some(r=>r.status==='queued'&&r.selected)){continueIds=members.map(r=>r.id);message('当前条已发布并关闭标签页，继续本批下一条。');}else message('当前条已发布并关闭标签页，请处理本批其他未完成任务。');}
 }catch(e){if(row.status==='publishing')row.status='publish_unknown';else if(!['published','publish_unknown','ready'].includes(row.status))row.status=stopRequested?'interrupted':'error';row.message=taskPageError(row,e);row.selected=false;await persist();message(row.message,true);}
 finally{try{if(stopRequested&&['opening','filling'].includes(row.status)){row.status='interrupted';row.message='已停止，可继续当前条';await persist();}}finally{activeRow=null;busy=false;phase='';render();}}
 if(continueIds&&!stopRequested)await start(continueIds);
}
async function execute(tabId,method,args){return DDWorkflow.execute(tabId,method,args,chrome,()=>stopRequested);}
async function discover(){
 if(locked())return;pendingFiles++;update();try{
  const tabs=await chrome.tabs.query({url:'https://fxg.jinritemai.com/ffa/g/create*'}),found=[],errors=[];
  for(const tab of tabs){
   let isCopy=false;
   try{DDCore.copyEntry(tab.pendingUrl||tab.url);isCopy=true;}catch{continue;}
   try{
    const entry=await execute(tab.id,'inspect');
    if(!found.some(s=>s.url===entry.url&&s.shop===entry.shop))found.push({...entry,tabId:tab.id});
   }catch(e){
    if(isCopy)errors.push(e?.message||String(e));
   }
  }
  sources=found;$('source').replaceChildren(new Option('请选择来源商品',''));sources.forEach((s,i)=>$('source').append(new Option(`${s.shop} · ${s.productId} · ${s.title}`,String(i))));
  const prior=model.template;let index=sources.findIndex(s=>prior&&s.url===prior.url&&s.shop===prior.shop);if(index<0&&sources.length===1)index=0;
  changeSource(index<0?null:sources[index]);$('source').value=index<0?'':String(index);showSource();await persist();
  if(!found.length){
   if(errors.length)message(`已检测到相似品编辑页，但识别失败：${errors[0]}。请确认页面已加载完成，或刷新该页面后重试。`,true);
   else message('没有识别到相似品编辑页。可在右侧输入原商品ID点「定位」，或在抖店商品列表点击“发布相似品”后重新识别。');
  }
 }finally{pendingFiles--;update();}
}
function applyFoundSource(entry){
 const idx=sources.findIndex(s=>s.url===entry.url&&s.shop===entry.shop);
 if(idx>=0)sources[idx]=entry;else sources.push(entry);
 const targetIndex=sources.findIndex(s=>s.url===entry.url&&s.shop===entry.shop);
 $('source').replaceChildren(new Option('请选择来源商品',''));
 sources.forEach((s,i)=>$('source').append(new Option(`${s.shop} · ${s.productId} · ${s.title}`,String(i))));
 changeSource(entry);$('source').value=String(targetIndex);showSource();
}
async function locateSourceById(){
 if(locked())return;
 const id=String($('sourceProductId')?.value||'').trim();
 if(!/^\d{5,40}$/.test(id))throw Error('请输入有效的原商品ID（5–40位数字）');
 stopRequested=false;
 pendingFiles++;update();
 let listTab=null;
 try{
  message(`正在定位原商品 ${id}…`);
  // 1) Reuse an already-open copy page for the same productId if ready.
  const openTabs=await chrome.tabs.query({url:'https://fxg.jinritemai.com/ffa/g/create*'});
  for(const tab of openTabs){
   let entryUrl;try{entryUrl=DDCore.copyEntry(tab.pendingUrl||tab.url);}catch{continue;}
   if(entryUrl.productId!==id)continue;
   try{
    const entry={...(await execute(tab.id,'inspect')),tabId:tab.id};
    applyFoundSource(entry);await persist();
    message(`已直接复用已打开的相似品页：${entry.shop} · ${entry.productId} · ${entry.title}`);
    return;
   }catch{}
  }
  // 2) Open 商品管理 in the background worker window, search by productId, verify row & 「发布相似品」 availability, read cid read-only (no popup blocker, never clicks 「编辑」).
  const listUrl=`https://fxg.jinritemai.com/ffa/g/list?product_id=${encodeURIComponent(id)}&sov_goodsType=0&tab=all`;
  listTab=await waitQuery(openBackgroundTab(listUrl,{active:false}),12000);
  await waitQuery(waitSite(listTab.id,'/ffa/g/list'),30000);
  const located=await waitQuery(siteCall(listTab.id,'DDCatalog','locateSimilar',{productId:id}),30000);
  const cidRes=await waitQuery(chrome.scripting.executeScript({
   target:{tabId:listTab.id},world:'MAIN',args:[id],
   func:targetId=>{
    const row=document.querySelector(`tr[data-row-key="${targetId}"]`);
    if(!row)return {ok:false,error:'未找到对应商品行'};
    const fiberKey=Object.keys(row).find(k=>k.startsWith('__reactFiber'));
    if(!fiberKey)return {ok:false,error:'未能读取商品行数据'};
    const pickCid=obj=>{
     const leaf=obj?.category_leaf_id;
     if(leaf!=null&&/^\d{1,40}$/.test(String(leaf))&&Number(leaf)>0)return String(leaf);
     const d=obj?.category_detail||{};
     for(const k of ['fourth_cid','third_cid','second_cid','first_cid']){
      if(d[k]!=null&&/^\d{1,40}$/.test(String(d[k]))&&Number(d[k])>0)return String(d[k]);
     }
     return '';
    };
    let f=row[fiberKey];
    for(let i=0;i<15&&f;i++,f=f.return){
     const mp=f.memoizedProps;
     if(!mp)continue;
     for(const cand of [mp.record,mp.row,mp.product,mp.data,mp]){
      if(!cand||typeof cand!=='object')continue;
      if(String(cand.product_id??'')!==targetId)continue;
      const cid=pickCid(cand);
      if(cid)return {ok:true,categoryId:cid,title:String(cand.name||''),categoryName:String(cand.category_name||'')};
     }
    }
    return {ok:false,error:'未能从商品管理读取该商品的类目编号（cid）'};
   }
  }),12000);
  const meta=cidRes?.[0]?.result;
  if(!meta?.ok||!meta.categoryId)throw Error(`${meta?.error||'未能读取商品类目编号'}，请手动点「发布相似品」后点“重新识别相似品页”`);
  const copyUrl=DDCore.copyEntry(`https://fxg.jinritemai.com/ffa/g/create?copyid=${encodeURIComponent(id)}&cid=${encodeURIComponent(meta.categoryId)}&entrance=copy`).url;
  // 3) Open the canonical copy page FIRST (keeps the worker window alive), listTab is closed in finally.
  const copyTab=await waitQuery(openBackgroundTab(copyUrl,{active:false}),12000);
  await readyTab(copyTab.id);
  // 4) Retry inspect until title/images finish hydrating.
  const inspectEnd=Date.now()+20000;let lastErr=null,entry=null;
  while(Date.now()<inspectEnd){
   try{entry={...(await execute(copyTab.id,'inspect')),tabId:copyTab.id};break;}
   catch(e){lastErr=e;await sleep(400);}
  }
  if(!entry)throw Error(`已打开相似品页（${located.shop} · ${id}），但识别未就绪：${lastErr?.message||'请稍后点“重新识别相似品页”'}`);
  applyFoundSource(entry);await persist();
  message(`已定位并打开相似品页：${entry.shop} · ${entry.productId} · ${entry.title}`);
 }finally{
  if(listTab){try{await chrome.tabs.remove(listTab.id);}catch{}}
  pendingFiles--;update();
 }
}
function changeSource(next,{announceProfile=true}={}){
 const previous=model.template;model.template=next;
 const switched=previous?.url!==next?.url||previous?.shop!==next?.shop;
 const shopChanged=Boolean(next?.shop&&previous?.shop!==next.shop);
 for(const row of model.rows)if(row.status==='queued'){delete row.template;delete row.sourceProductId;if(switched)row.keepSourceMain=false;}
 if(shopChanged){
  const savedProfile=shopProfiles[next.shop];
  if(savedProfile){
   model.promoConfig=DDCore.promotionConfig(savedProfile);
   showPromotionSettings();
   syncPromoConfig(model.promoConfig);
   if(announceProfile)message(`已自动带出「${next.shop}」上次保存的优惠参数。`);
  }else{
   try{const current=promotionSettings();model.promoConfig=current;void saveShopProfile(next.shop,current);}catch{}
  }
 }
 if(switched)render();
}
function showSource(){const s=model.template;$('sourceNote').textContent=s?`${s.shop} · ID ${s.productId} · 普通 ${s.imageCount} 张 / 3:4 ${s.portraitCount} 张`:'尚未选择来源商品';}
async function verifySourceOpen(template){
 const tabs=await chrome.tabs.query({url:'https://fxg.jinritemai.com/ffa/g/create*'});
 const ordered=tabs.slice().sort((a,b)=>Number(b.id===template.tabId)-Number(a.id===template.tabId));
 const errors=[];
 for(const tab of ordered){
  let isCopy=false;
  try{const info=DDCore.copyEntry(tab.pendingUrl||tab.url);isCopy=info.url===template.url;}catch{continue;}
  try{
   const entry=await execute(tab.id,'inspect');
   if(entry.url===template.url&&entry.shop===template.shop){template.tabId=tab.id;return entry;}
  }catch(e){if(isCopy)errors.push(e?.message||String(e));}
 }
 const detail=errors.length?`（识别错误：${errors[0]}）`:'';
 throw Error(`上方所选来源商品（${template.productId} · ${template.shop}）的原编辑页面已关闭、已跳转或识别失败${detail}，已停止！请点“定位”或重新点「发布相似品」后再“重新识别”，不会改用旧模板。`);
}
async function readyTab(id){const end=Date.now()+25000;while(Date.now()<end){if(stopRequested)throw Error('已停止，页面保留');const tab=await chrome.tabs.get(id),url=tab.pendingUrl||tab.url;if(url&&url!=='about:blank'){DDCore.copyEntry(url);if(tab.status==='complete'&&!tab.pendingUrl)return;}await sleep(300);}throw Error('页面加载超时，请打开原页检查');}
async function base64(file){const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(binary);}
async function siteCall(id,namespace,method,args){return DDWorkflow.execute(id,method,args,chrome,()=>stopRequested,namespace);}
async function waitSite(id,path){const end=Date.now()+30000;while(Date.now()<end){if(stopRequested)throw Error('本批已停止');const t=await chrome.tabs.get(id),u=new URL(t.pendingUrl||t.url||'about:blank');if(u.origin==='https://fxg.jinritemai.com'&&u.pathname===path&&t.status==='complete'&&!t.pendingUrl)return;await sleep(250);}throw Error('页面加载超时');}
// Only use this cancellation boundary for read-only catalogue work, never for a publish/commit.
function waitQuery(promise,ms=30000){return new Promise((resolve,reject)=>{
 let settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timeout);clearInterval(poll);error?reject(error):resolve(value);};
 const timeout=setTimeout(()=>finish(Error('商品查询超时，已结束等待；发布记录保留')),ms),poll=setInterval(()=>{if(stopRequested)finish(Error('本批已停止，已取消商品查询；发布记录保留'));},50);
 Promise.resolve(promise).then(value=>finish(stopRequested?Error('本批已停止，已取消商品查询；发布记录保留'):null,value),error=>finish(error));
 if(stopRequested)finish(Error('本批已停止，已取消商品查询；发布记录保留'));
});}
async function catalog(row){
 if(stopRequested)throw Error('本批已停止，未开始商品查询');
 const url='https://fxg.jinritemai.com/ffa/g/list?product_id='+encodeURIComponent(row.title)+'&sov_goodsType=0&tab=all',opening=openBackgroundTab(url,{active:false});let tab;
 const close=t=>{try{Promise.resolve(chrome.tabs.remove(t.id)).catch(()=>{});}catch{}};
 try{
  tab=await waitQuery(opening,10000);
  // Readiness is polled here so cancellation cannot leave another page-reading loop behind.
  const deadline=Date.now()+30000;for(;;){
   const current=await waitQuery(chrome.tabs.get(tab.id),10000),u=new URL(current.pendingUrl||current.url||'about:blank');
   if(u.origin==='https://fxg.jinritemai.com'&&u.pathname==='/ffa/g/list'&&current.status==='complete'&&!current.pendingUrl)break;
   if(Date.now()>=deadline)throw Error('商品查询页面加载超时');await waitQuery(sleep(250),1000);
  }
  return await waitQuery(siteCall(tab.id,'DDCatalog','read',{title:row.title,shop:row.publishedShop}),30000);
 }finally{if(tab)close(tab);else opening.then(close,()=>{});}
}
async function resolveProduct(row){
 if(stopRequested)throw Error('本批已停止，发布记录保留');if(row.publishedProductId)return;let failure;
 for(let i=0;i<4;i++){
  if(stopRequested)throw Error('本批已停止，发布记录保留');
  try{const result=await catalog(row);if(stopRequested)throw Error('本批已停止，发布记录保留');const found=DDCore.resolveCreated(row,result.goods,row.sourceProductId);row.publishedProductId=found.id;row.status='published';row.selected=false;row.message='商品管理已确认新商品：'+found.id;await persist();render();return;}
  catch(e){if(stopRequested)throw Error('本批已停止，发布记录保留');failure=e;}
  if(i<3)await waitQuery(sleep(1500),3000);
 }throw failure;
}
async function campaigns(rows){return DDCampaigns.runBatch(rows,{stopped:()=>stopRequested,sessionId,save:async()=>{await persist();render();},open:async url=>{const tab=await openBackgroundTab(url,{active:true});await waitSite(tab.id,new URL(url).pathname);return tab;},call:(id,method,args)=>siteCall(id,'DDMarketing',method,args),close:id=>chrome.tabs.remove(id),sleep});}
async function auditRows(rows,once=false,idsOnly=false){
 for(const r of rows)if(!r.publishedShop)r.publishedShop=r.template?.shop||model.template?.shop||'';
 phase=idsOnly?'identifying':once?'confirming':'auditing';message(idsOnly?'正在从送审记录补录新商品ID…':once?'正在核对当前条发布结果，仅查询一次…':'本批商品正在查询审核状态（每5秒）；全部通过后自动设置优惠，若有驳回将自动暂停。');render();const tabs=new Map();
 const close=tab=>Promise.resolve(chrome.tabs.remove(tab.id)).catch(()=>{});
 async function page(shop,status){const key=shop+':'+status;if(tabs.has(key))return tabs.get(key);const suffix={pending:'in_progress',rejected:'fail',approved:'success'}[status],opening=openBackgroundTab('https://fxg.jinritemai.com/ffa/g/list?tab=releaseRecord_'+suffix,{active:false});let tab;try{tab=await waitQuery(opening,10000);tabs.set(key,tab);await waitQuery(waitSite(tab.id,'/ffa/g/list'),30000);return tab;}catch(e){if(!tab)opening.then(close,()=>{});throw e;}}
 try{return await (idsOnly?DDAuditFlow.captureIds:DDAuditFlow.wait)(rows,{once,owners:model.rows,stopped:()=>stopRequested,sleep:async ms=>{try{await waitQuery(sleep(ms),ms+1000);}catch(e){if(!stopRequested)throw e;}},save:async()=>{await persist();render();const passed=rows.filter(r=>r.audit?.state==='approved').length;message(idsOnly?'送审记录补录：已记录 '+rows.filter(r=>DDAuditFlow.productId(r)).length+'/'+rows.length+' 个商品ID。':once?'当前条发布结果核对：'+(rows.every(r=>r.status==='published')?'已确认提交；继续处理剩余商品。':'尚未确认提交；保留原页，不开始优惠。'):`审核通过 ${passed}/${rows.length} 件；${stopRequested?'已停止查询':'每5秒自动查询，全通过后自动设置优惠'}`);},read:async()=>{
  const records=[];
  for(const shop of [...new Set(rows.map(r=>r.publishedShop))]){
   if(!shop)throw Error('缺少本批店铺信息，请先选择来源商品或打开相似品页面识别');
   const shopRows=rows.filter(r=>r.publishedShop===shop),productIds=[...new Set(shopRows.map(DDAuditFlow.productId).filter(Boolean))],allTimes=shopRows.map(r=>r.publishStartedAt??r.openedAt).filter(Number.isFinite);
   const needTitleLookup=shopRows.some(r=>!DDAuditFlow.productId(r));
   const since=allTimes.length?Math.max(0,Math.floor(Math.min(...allTimes)/1000)*1000-10*60000):(needTitleLookup?Date.now()-24*3600000:undefined);
   if(since!==undefined){
    for(const status of ['pending','rejected','approved']){
     if(stopRequested)return[];
     const tab=await page(shop,status),result=await waitQuery(siteCall(tab.id,'DDAudit','read',{shop,status,since}),60000);
     for(const record of result.records)records.push({...record,shop});
    }
   }
   const seenIds=new Set(records.filter(x=>x.shop===shop).map(x=>x.id)),remainingIds=productIds.filter(id=>!seenIds.has(id));
   for(const productId of remainingIds){
    for(const status of ['pending','rejected','approved']){
     if(stopRequested)return[];
     const tab=await page(shop,status),result=await waitQuery(siteCall(tab.id,'DDAudit','read',{shop,status,productId}),60000);
     for(const record of result.records)records.push({...record,shop});
    }
   }
  }
  return records;
 }});}catch(e){if(stopRequested)return{complete:false};throw e;}finally{for(const tab of tabs.values())close(tab);}
}
async function ensureProductIds(rows){
 if(stopRequested)return;
 for(const r of rows)if(!r.publishedShop)r.publishedShop=r.template?.shop||model.template?.shop||'';
 let missing=rows.filter(r=>!DDAuditFlow.productId(r));if(!missing.length)return{missing:0};
 const previous=phase;
 try{
  phase='identifying';render();
  const withShop=missing.filter(r=>r.publishedShop);
  if(withShop.length)try{await auditRows(withShop,true,true);}catch(e){if(stopRequested)return{missing:rows.filter(r=>!DDAuditFlow.productId(r)).length};}
  missing=rows.filter(r=>!DDAuditFlow.productId(r));
  for(const row of missing){
   if(stopRequested)break;
   if(!row.publishedShop){row.message='缺少店铺信息，请先在上方“重新识别”来源商品后再补录ID';continue;}
   try{
    message(`正在从商品管理补查ID：${row.title.slice(0,24)}…`);
    const res=await catalog(row);if(stopRequested)break;
    const used=new Set(model.rows.filter(r=>r!==row&&(r.publishedShop||r.template?.shop)===row.publishedShop).map(DDAuditFlow.productId).filter(Boolean));
    const baseStart=row.publishStartedAt??row.openedAt,minCreated=Number.isFinite(baseStart)?Math.floor(baseStart/1000)*1000-5*60000:0;
    const candidates=(res.goods||[]).filter(g=>g.title===row.title&&/^\d{5,40}$/.test(g.id)&&g.id!==row.sourceProductId&&g.id!==row.template?.productId&&!used.has(g.id)&&(!minCreated||(Number.isFinite(g.createdAt)&&g.createdAt>=minCreated)));
    candidates.sort((a,b)=>((Number.isFinite(b.createdAt)?b.createdAt:0)-(Number.isFinite(a.createdAt)?a.createdAt:0))||DDAuditFlow.compareIds(b.id,a.id));
    if(candidates.length){
     const best=candidates[0];row.publishedProductId=best.id;row.productIdSource='catalog-latest';
     if(row.status==='publish_unknown'){row.status='published';row.selected=false;}
     row.audit={state:'id_recorded',productId:best.id,checkedAt:Date.now()};
     row.message='已从商品管理补录最新商品ID：'+best.id;
     await persist();render();
    }else{
     row.audit={state:'missing_id',checkedAt:Date.now()};
     row.message='未找到同名新商品，请核对商品标题或点“补填商品ID”手动输入';
     await persist();render();
    }
   }catch(e){if(stopRequested)break;row.message='补查商品ID失败：'+e.message;await persist();render();}
  }
  return{missing:rows.filter(r=>!DDAuditFlow.productId(r)).length};
 }finally{phase=previous;render();}
}
async function fillMissingIds(){
 if(locked())return;const targets=rowsMissingId();if(!targets.length){message('所有已提交商品均已有商品ID，无需补录。');return;}
 busy=true;phase='identifying';stopRequested=false;render();
 try{
  const total=targets.length;await ensureProductIds(targets);
  const left=targets.filter(r=>!DDAuditFlow.productId(r)).length,filled=total-left;
  if(stopRequested){message(`已停止补录，本次已补录 ${filled}/${total} 个商品ID。`);return;}
  message(left?`一键补录完成：已补录 ${filled}/${total} 个商品ID，仍有 ${left} 条未匹配到同名商品，请查看对应行提示或手动补填。`:`一键补录完成：已全部补齐 ${filled}/${total} 个商品ID！现在可以直接点“查询审核”或“继续本批优惠”。`,left>0);
 }finally{busy=false;phase='';render();}
}
async function monitorAuditAndPromote(rows){
 if(!rows.length||rows.some(r=>!['published','publish_unknown'].includes(r.status)))throw Error('本批还有未提交的商品，不能开始审核查询');
 if(rows.some(r=>!DDAuditFlow.productId(r))){await ensureProductIds(rows);if(stopRequested)return;}
 const stillMissing=rows.filter(r=>!DDAuditFlow.productId(r));
 if(stillMissing.length){message(`仍有 ${stillMissing.length} 条商品未获取到商品ID，已暂停自动审核。请点“一键补录商品ID”或在该行手动补填ID后继续。`,true);return;}
 if(rows.some(r=>r.status!=='published')){message('有商品发布状态仍待确认，请核对后再继续。',true);return;}
 phase='auditing';render();
 const checked=await auditRows(rows,false,false);
 if(stopRequested){message('已停止审核查询，已提交商品保留。');return;}
 if(checked.rejected){notifyUser('抖店审核驳回',`本批检测到商品审核驳回，已自动停下且未设置优惠。`);message('检测到商品审核驳回，已自动停下，未设置优惠。请处理驳回后点“查询审核（每5秒）”全通过自动继续，或直接点“继续本批优惠”。',true);return;}
 if(!checked.complete){notifyUser('抖店审核待核对',`审核未全部通过或记录需核对，已暂停设置优惠。`);message('审核未全部通过或记录需核对，已暂停设置优惠；请查看各行说明。',true);return;}
 if(!promoEnabledNow()){notifyUser('抖店本批审核已全部通过',`共 ${rows.length} 个商品已通过审核（未启用自动优惠）。`);message('本批商品已全部审核通过！当前未勾选“启用两种优惠设置”，如需设置优惠请勾选上方开关后点“继续本批优惠”。');return;}
 const toPromote=rows.filter(r=>r.status==='published'&&!promoDone(r));
 if(!toPromote.length){message('本批商品已全部审核通过，且两种优惠均已设置完成。');return;}
 await processPromotions(toPromote,true);
}
async function resumeAudit(){
 if(locked())return;const rows=auditTargetRows();if(!rows.length)throw Error('还没有已提交的商品');
 busy=true;stopRequested=false;render();
 try{
  const unknown=rows.filter(r=>r.status==='publish_unknown');
  if(unknown.length){await ensureProductIds(unknown);if(stopRequested)return;const left=rows.filter(r=>r.status==='publish_unknown');if(left.length)await auditRows(left,true);}
  if(stopRequested)return;
  if(rows.some(r=>r.status!=='published'))throw Error('仍有发布结果待确认的商品，请先核对原页或补录商品ID');
  await monitorAuditAndPromote(rows);
 }finally{busy=false;phase='';render();}
}
async function resumeCampaign(row){if(locked())return;if(!promoEnabledNow())throw Error('请先勾选上方“启用两种优惠设置”');if(row.status!=='published'){busy=true;stopRequested=false;try{await ensureProductIds([row]);if(!stopRequested&&row.status!=='published')await auditRows([row],true);}finally{busy=false;phase='';render();}if(stopRequested)return;}if(row.status!=='published')throw Error('尚未确认本次发布结果，请先核对原页');const candidates=promoTargetRows(),rows=candidates.includes(row)?candidates:[row];busy=true;phase='promotions';stopRequested=false;try{await processPromotions(rows,true);}finally{busy=false;phase='';render();}}
function syncPromoConfig(config){for(const row of model.rows){if(['published','publish_unknown','queued','ready','error','interrupted'].includes(row.status)&&!['discount','gift'].every(k=>row.promos?.[k]?.status==='done')&&!Object.values(row.promos||{}).some(p=>['submitting','unknown'].includes(p?.status))){row.promoConfig=structuredClone(config);}}}
function promotionSettings(){return DDCore.promotionConfig({enabled:$('promoEnabled').checked,discount:Number($('discountAmount').value),gift:Number($('giftAmount').value),quantity:Number($('promoQuantity').value),perUser:Number($('promoPerUser').value)});}
function showPromotionSettings(){const c=DDCore.promotionConfig(model.promoConfig);$('promoEnabled').checked=c.enabled;$('discountAmount').value=c.discount;$('giftAmount').value=c.gift;$('promoQuantity').value=c.quantity;$('promoPerUser').value=c.perUser;}
async function closePublishedTab(row,sourceTabId){
 const id=row?.tabId;
 if(row?.status!=='published'||!Number.isInteger(id)||id===sourceTabId)return;
 if(sources.some(s=>s.tabId===id)||model.template?.tabId===id)return;
 try{await chrome.tabs.remove(id);row.tabClosed=true;delete row.tabId;addLog(`第${model.rows.indexOf(row)+1}条已发布，已自动关闭标签页`);}catch{}
}
async function confirmSubmission(row){
 try{if(!stopRequested&&row.status==='publish_unknown')await auditRows([row],true);}finally{phase='publishing';render();}
}
async function start(onlyIds=null){
 if(locked())return;const rows=chosen().filter(r=>!Array.isArray(onlyIds)||onlyIds.includes(r.id)),template=model.template;if(!template||!rows.length)throw Error('请先在上方「01 选择来源商品」选择来源和待填写行，不会沿用旧模板');
 const mismatched=rows.find(r=>r.template&&(r.template.url!==template.url||r.template.shop!==template.shop));
 if(mismatched)throw Error(`第${model.rows.indexOf(mismatched)+1}条仍绑定旧模板（${mismatched.template.productId}），与上方当前选择的来源（${template.productId}）不一致，已停止！请重新切换来源或刷新工作台后重试`);
 for(const [i,row]of rows.entries()){row.title=DDCore.validateTitle(row.title);if(!row.assetId)throw Error(`所选第${i+1}条尚未选择主图`);DDCore.validateImage(row.imageInfo);}
 const promotionConfig=promotionSettings();model.promoConfig=promotionConfig;
 if(template.shop)await saveShopProfile(template.shop,promotionConfig);
 if(!Array.isArray(onlyIds))await recordSnapshot('开始发布前');
 const prior=Array.isArray(onlyIds)?model.rows.filter(r=>r.status==='published'&&onlyIds.includes(r.id)):promotionConfig.enabled?model.rows.filter(r=>r.status==='published'&&canContinue(r)&&r.publishedShop===template.shop&&r.sourceProductId===template.productId):[],promotionRows=Array.isArray(onlyIds)?model.rows.filter(r=>onlyIds.includes(r.id)):[...prior,...rows];
 busy=true;phase='publishing';stopRequested=false;render();
 try{
  await verifySourceOpen(template);
  for(const row of rows)if(!await DDStore.image(row.assetId))throw Error('本地图片不存在，请重新选择');
  const sameSourcePrior=Array.isArray(onlyIds)?[]:model.rows.filter(r=>['published','publish_unknown'].includes(r.status)&&r.publishedShop===template.shop&&r.sourceProductId===template.productId).map(r=>r.id);
  if(!Array.isArray(onlyIds)&&!sameSourcePrior.length)model.batchStartedAt=Date.now();
  else if(!Number.isFinite(model.batchStartedAt))model.batchStartedAt=Date.now();
  delete model.batchEndedAt;delete model.pausedAt;
  model.lastBatchIds=[...new Set([...sameSourcePrior,...rows.map(r=>r.id)])];await persist();
  addLog(`开始发布本批 ${rows.length} 条（来源 ${template.productId} · ${template.shop}，合并历史同源 ${sameSourcePrior.length} 条）`);
  let deferredCloseRow=null;
  try{
  for(let rowIdx=0;rowIdx<rows.length;rowIdx++){
   const row=rows[rowIdx],isLastRow=rowIdx===rows.length-1;
   if(stopRequested)break;
   try{
    const rowTemplate=template;activeRow=row;row.template=structuredClone(rowTemplate);
    delete row.pageMissing;delete row.finishedAt;delete row.durationMs;row.startedAt=Date.now();row.status='opening';row.message='正在后台打开相似品页面';row.publishedShop=rowTemplate.shop;row.sourceProductId=rowTemplate.productId;row.promoConfig=structuredClone(promotionConfig);row.lookupMode='after-publish';delete row.baselineIds;delete row.audit;delete row.publishFinishedAt;delete row.publishStartedAt;delete row.publishedAt;delete row.publishedProductId;row.openedAt=Date.now();await persist();render();
    if(stopRequested)throw Error('本批已停止，尚未发布');
    const pageUrl=DDCore.copyEntry(rowTemplate.url).url,tab=await openBackgroundTab(pageUrl,{active:false});row.tabId=tab.id;row.pageUrl=pageUrl;row.sessionId=sessionId;
    // Keep worker window alive during transition: close previous published tab ONLY AFTER the next tab opens.
    if(deferredCloseRow){await closePublishedTab(deferredCloseRow,rowTemplate.tabId);deferredCloseRow=null;}
    await persist();
    await readyTab(tab.id);if(stopRequested)throw Error('已停止，页面保留');
    row.status='filling';row.message='替换标题和普通首图，核对其他字段';await persist();render();
    const file=await DDStore.image(row.assetId);if(!file)throw Error('本地图片读取失败');
    const result=await waitFill(execute(tab.id,'fill',{productId:rowTemplate.productId,categoryId:rowTemplate.categoryId,shop:rowTemplate.shop,title:row.title,base64:await base64(file),type:file.type,filename:row.filename,keepSourceMain:row.keepSourceMain===true}),row);
    row.status='ready';row.message=result.message+'。'+(stopRequested?'已停止，尚未发布。':'准备发布。');row.selected=false;await persist();render();
    try{await DDWorkflow.publish(row,{stopped:()=>stopRequested,save:async()=>{await persist();render();},call:(method,args)=>execute(tab.id,method,args),sleep});}catch(e){if(row.status!=='publish_unknown')throw e;}
    if(row.status==='publish_unknown')await confirmSubmission(row);
    if(row.status==='publish_unknown')throw Error(row.message);
    if(row.status==='published'){
     row.finishedAt=Date.now();row.durationMs=Number.isFinite(row.startedAt)?Math.max(0,row.finishedAt-row.startedAt):null;
     // Defer closing until the next item opens so the minimized worker window never disappears mid-batch; close immediately on last row or stop.
     if(!isLastRow&&!stopRequested)deferredCloseRow=row;
     else await closePublishedTab(row,rowTemplate.tabId);
     await persist();render();
    }
    if(stopRequested)break;
    if(row.status!=='published')throw Error('当前商品尚未确认发布成功，未开始下一条');
    if(promotionConfig.enabled){row.message='已发布；整批完成后自动核对审核并设置优惠';await persist();render();}
   }catch(e){row.finishedAt=Date.now();row.durationMs=Number.isFinite(row.startedAt)?Math.max(0,row.finishedAt-row.startedAt):null;model.pausedAt=Date.now();if(row.status==='publishing')row.status='publish_unknown';else if(!['published','publish_unknown','ready'].includes(row.status))row.status=stopRequested?'interrupted':'error';row.message=taskPageError(row,e);row.selected=false;await persist();render();if(stopRequested)break;const idx=model.rows.indexOf(row)+1;notifyUser(`抖店发布暂停（第 ${idx} 条）`,row.message);message(`第${idx}条未完成：${row.message}。${row.pageMissing?'':'已保留原页，'}未开始下一条。`,true);return;}
  }
  }finally{
   // Always close any remaining already-published tab so no orphan published tab lingers (window auto-closes if empty).
   if(deferredCloseRow){await closePublishedTab(deferredCloseRow,template.tabId);deferredCloseRow=null;await persist();}
  }
  if(!stopRequested&&promotionRows.some(r=>r.status!=='published')){message('本批还有未完成或发布结果待确认的商品，尚未开始整批审核及优惠。',true);return;}
  if(!stopRequested){await monitorAuditAndPromote(promotionRows);if(!stopRequested&&!model.rows.some(rowNeedsAction))model.batchEndedAt=Date.now();return;}
  model.pausedAt=Date.now();
  message(stopRequested?'本批已停止。未发布行可点“重新填写本批”修改重填；已提交的发布不能撤回。':'所选任务已逐条填写并发布完成。');
 }finally{activeRow=null;busy=false;phase='';render();}
}
async function processPromotions(rows,alreadyAudited=false){
 if(rows.some(r=>r.status!=='published')){message('本批还有未完成或发布结果待确认的商品，尚未开始整批审核及优惠。',true);return;}
 const currentConfig=promotionSettings();model.promoConfig=currentConfig;
 if(!currentConfig.enabled){message('未勾选“启用两种优惠设置”，未提交优惠。',true);return;}
 for(const row of rows)if(!promoDone(row)&&!Object.values(row.promos||{}).some(p=>['submitting','unknown'].includes(p?.status)))row.promoConfig=structuredClone(currentConfig);
 const eligible=rows.filter(r=>r.status==='published'&&!promoDone(r)&&r.promoConfig?.enabled);
 if(!eligible.length){message('所选已发布商品均已完成单品直降和新人礼金。');return;}
 for(const r of eligible)if(!r.publishedShop)r.publishedShop=r.template?.shop||model.template?.shop||'';
 if(eligible.some(r=>!DDAuditFlow.productId(r)))await ensureProductIds(eligible);
 if(stopRequested)return;
 if(eligible.some(r=>!DDAuditFlow.productId(r)))throw Error('自动补查后仍有商品缺少ID，请点“一键补录商品ID”或在该行手动补填ID后继续优惠');
 for(const row of eligible)row.publishedProductId=DDAuditFlow.productId(row);
 if(!alreadyAudited){const checked=await auditRows(eligible);if(stopRequested){message('本批已停止审核查询，已提交商品保留。');return;}if(!checked.complete){message(checked.rejected?'检测到商品审核驳回，本批优惠未提交；请处理驳回后重试。':'审核未全部通过，本批优惠未提交；请查看任务说明。',true);return;}}
 phase='promotions';render();
 let result={errors:[]};if(!stopRequested&&eligible.length)result=await campaigns(eligible);
 let synced=0;if(!stopRequested&&!result.errors.length&&eligible.length){try{synced=await syncToQianchuan(eligible,{switchTab:false,reason:'auto-promo'});}catch{}}
 if(!stopRequested){if(result.errors.length)notifyUser('抖店优惠设置已停止',result.errors[0].message);else notifyUser('抖店整批完成',`已完成 ${eligible.length} 个商品优惠设置`+(synced?`，并同步 ${synced} 个商品ID到千川`:''));}
 message(stopRequested?'本批已停止，已发布商品保留；可点“继续本批优惠”处理尚未完成的优惠。':result.errors.length?'优惠已停止。'+result.errors[0].message+'。已发布商品保留；详情见清单。':('整批商品已发布，已统一设置单品直降和新人礼金'+(synced?`；已自动同步 ${synced} 个商品ID到「千川批量计划」（可点“一键导入千川计划”直接切过去）。`:'。')),result.errors.length>0);
}
async function syncToQianchuan(rows,{switchTab=false,reason='manual'}={}){
 const items=[],seen=new Set();
 for(const r of rows){const id=DDAuditFlow.productId(r);if(!id||!/^\d{5,40}$/.test(id)||seen.has(id))continue;seen.add(id);items.push({productId:id,title:r.title||'',shop:r.publishedShop||r.template?.shop||model.template?.shop||''});}
 if(!items.length)throw Error('当前没有已获取到商品ID的商品，请先点“一键补录商品ID”');
 await chrome.storage.local.set({suite_dd_published:{at:Date.now(),items},suite_qc_import:{id:crypto.randomUUID(),at:Date.now(),reason,items}});
 if(switchTab){
  if(window.top&&window.top!==window)window.top.location.hash='qianchuan';
  else await chrome.runtime.sendMessage({type:'suite:open-tool',tool:'qianchuan'});
 }
 return items.length;
}
async function importToQianchuan(){
 if(locked())return;const targets=exportableRows();if(!targets.length)throw Error('当前还没有已发布的商品');
 const missing=targets.filter(r=>!DDAuditFlow.productId(r));
 if(missing.length){busy=true;phase='identifying';stopRequested=false;render();try{await ensureProductIds(missing);}finally{busy=false;phase='';render();}if(stopRequested)return;}
 const count=await syncToQianchuan(targets,{switchTab:true,reason:'manual'}),skipped=targets.length-count;
 message(skipped>0?`已带入 ${count} 个商品ID到「千川批量计划」（另有 ${skipped} 条暂缺商品ID未带入）。`:`已将 ${count} 个商品ID一键带入「千川批量计划」！`);
}
async function resumeBatchPromotions(){
 if(locked())return;
 if(!promoEnabledNow())throw Error('请先勾选上方“启用两种优惠设置”');
 const pending=promoTargetRows();if(!pending.length)throw Error('当前没有待设置优惠的已发布商品');
 busy=true;phase='promotions';stopRequested=false;render();try{await processPromotions(pending,true);}finally{busy=false;phase='';render();}
}
const run=fn=>async()=>{try{await fn();}catch(e){message(e.message,true);}};
async function prepareAgain(ids){
 if(locked())return;
 const next={...model,rows:DDCore.prepareRefill(model.rows,ids)};if(!model.rows.some(r=>ids.includes(r.id)&&repeatable(r)))return;
 pendingFiles++;update();
 try{saveChain=saveChain.catch(()=>{}).then(()=>DDStore.save(structuredClone(next)));await saveChain;model=next;message('已恢复为待填写，标题和图片保留。可修改后勾选开始；会另开相似品页面，上次页面保留。');}
 finally{pendingFiles--;render();}
}
const closeMenus=()=>{
  for(const [btnId,menuId] of [['listMoreBtn','listMoreMenu'],['batchMoreBtn','batchMoreMenu']]){
    const m=$(menuId),b=$(btnId);if(m&&b){m.hidden=true;b.setAttribute('aria-expanded','false');}
  }
};
for(const [btnId,menuId] of [['listMoreBtn','listMoreMenu'],['batchMoreBtn','batchMoreMenu']]){
  $(btnId).onclick=e=>{e.stopPropagation();const m=$(menuId),open=m.hidden;closeMenus();m.hidden=!open;$(btnId).setAttribute('aria-expanded',String(open));};
}
document.addEventListener('click',e=>{if(!e.target.closest('.more-wrap'))closeMenus();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenus();});
$('helpBtn').onclick=()=>$('helpDialog').showModal();
$('helpClose').onclick=()=>$('helpDialog').close();
$('helpDialog').addEventListener('click',e=>{if(e.target===$('helpDialog'))$('helpDialog').close();});
const thumbPop=$('thumbPopover');
if(thumbPop){
 thumbPop.addEventListener('mouseenter',()=>clearTimeout(popoverTimer));
 thumbPop.addEventListener('mouseleave',()=>hideThumbPopover(false));
 $('popoverImg').onclick=()=>{if(popoverTarget)void openImagePreview(popoverTarget.row,popoverTarget.fileInput);};
 $('popoverZoom').onclick=()=>{if(popoverTarget)void openImagePreview(popoverTarget.row,popoverTarget.fileInput);};
 $('popoverReplace').onclick=()=>{const t=popoverTarget;hideThumbPopover(true);if(t&&!locked()&&t.row.status==='queued')t.fileInput.click();};
 $('popoverDelete').onclick=run(()=>{const t=popoverTarget;if(t)return clearRowImage(t.row);});
}
window.addEventListener('scroll',()=>hideThumbPopover(true),true);
window.addEventListener('resize',()=>hideThumbPopover(true));
const previewDlg=$('imagePreviewDialog');
if(previewDlg){
 $('previewClose').onclick=()=>previewDlg.close();
 previewDlg.addEventListener('click',e=>{if(e.target===previewDlg)previewDlg.close();});
 $('previewReplace').onclick=()=>{const t=previewTarget;previewDlg.close();if(t&&!locked()&&t.row.status==='queued')t.fileInput.click();};
 $('previewDelete').onclick=run(()=>{const t=previewTarget;if(t)return clearRowImage(t.row);});
}
$('openSnapshots').onclick=()=>{closeMenus();renderSnapshotDialog();$('snapshotDialog').showModal();};
$('snapshotClose').onclick=()=>$('snapshotDialog').close();
$('snapshotDialog').addEventListener('click',e=>{if(e.target===$('snapshotDialog'))$('snapshotDialog').close();});
$('pasteCloseFooter').onclick=()=>$('pasteDialog').close();
if($('logsDrawer'))$('logsDrawer').addEventListener('toggle',()=>{if($('logsDrawer').open)renderLogs(true);});
if($('copyLogs'))$('copyLogs').onclick=async e=>{
 e.preventDefault();e.stopPropagation();
 const text=formatDdBatchJson(),btn=$('copyLogs');
 try{await navigator.clipboard.writeText(text);btn.textContent='已复制 ✓';setTimeout(()=>{btn.textContent='复制 JSON';},1500);$('message').textContent='已复制本批运行代码（JSON 快照，已脱敏），可直接粘贴发给助手。';$('message').className='';}
 catch{prompt('本批运行代码（JSON 快照，请 Ctrl+C 复制）：',text);}
};
$('refillBatch').onclick=run(()=>{closeMenus();return prepareAgain(batchRows().map(r=>r.id));});
$('fillIds').onclick=run(()=>{closeMenus();return fillMissingIds();});
$('resumePromos').onclick=run(()=>{closeMenus();return resumeBatchPromotions();});
$('toQianchuan').onclick=run(importToQianchuan);
$('checkAudit').onclick=run(()=>{closeMenus();return resumeAudit();});
$('discover').onclick=run(discover);
if($('locateById'))$('locateById').onclick=run(locateSourceById);
if($('sourceProductId'))$('sourceProductId').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();run(locateSourceById)();}});
$('source').onchange=()=>{changeSource($('source').value===''?null:sources[Number($('source').value)]||null);showSource();changed();};
$('importImages').onclick=()=>{if(locked())return;$('importImagesInput').click();};
$('importImagesInput').onchange=()=>{const picked=Array.from($('importImagesInput').files||[]);$('importImagesInput').value='';if(picked.length)importPictures(picked);};
if($('emptyAddBtn'))$('emptyAddBtn').onclick=()=>$('add').click();
$('add').onclick=()=>{if(locked())return;if(model.rows.length>=50){message('每批最多50条，请先处理当前清单。',true);return;}add();render();changed();};
$('clear').onclick=run(async()=>{closeMenus();if(locked()||!model.rows.length)return;if(!confirm('清空本地全部任务记录？（清空前会自动存入“最近快照”，已打开的抖店页面和线上商品不受影响）'))return;await recordSnapshot('清空前');model.rows=[];delete model.lastBatchIds;chrome.storage?.local?.remove(['suite_dd_published','suite_qc_import']).catch(()=>{});for(const url of urls.values())URL.revokeObjectURL(url);urls.clear();render();changed();message('已清空当前清单（可在右上角 ··· → 最近快照 中随时找回）。');});
$('selectAll').onchange=()=>{for(const row of queued())row.selected=$('selectAll').checked;render();changed();};
$('paste').onclick=()=>{closeMenus();if(locked())return;$('pasteError').textContent='';$('pasteDialog').showModal();};$('pasteCancel').onclick=()=>$('pasteDialog').close();
$('pasteApply').onclick=()=>{if(locked())return;try{const titles=$('pasteText').value.split(/\r?\n/).map(t=>t.trim()).filter(Boolean);if(!titles.length)throw Error('请粘贴标题，每行一条');titles.forEach(DDCore.validateTitle);const emptyRows=model.rows.filter(r=>r.status==='queued'&&!String(r.title||'').trim()),extra=Math.max(0,titles.length-emptyRows.length);if(model.rows.length+extra>50)throw Error(`补齐空标题行并追加后超过50条`);let filled=0,added=0;for(const title of titles){if(filled<emptyRows.length){const target=emptyRows[filled++];target.title=title;target.selected=true;}else{add(title);added++;}}$('pasteText').value='';$('pasteDialog').close();render();changed();const parts=[filled?`补齐空行 ${filled} 条`:'',added?`新增 ${added} 条`:''].filter(Boolean);message(`已粘贴 ${titles.length} 条标题（${parts.join('，')}）。`);}catch(e){$('pasteError').textContent=e.message;}};
function requestStop(){if(!busy)return;stopRequested=true;if(activeRow?.status==='filling')execute(activeRow.tabId,'cancelFill').catch(()=>{});update();message('正在停止本批；尚未提交的不再发布。已经提交的等待结果，不再开始下一条。');}
$('save').onclick=run(async()=>{closeMenus();await persist();message('标题、图片和任务记录已保存到当前浏览器。');});$('start').onclick=run(start);$('stop').onclick=requestStop;
for(const id of ['promoEnabled','discountAmount','giftAmount','promoQuantity','promoPerUser'])$(id).onchange=run(async()=>{model.promoConfig=promotionSettings();if(model.template?.shop)await saveShopProfile(model.template.shop,model.promoConfig);syncPromoConfig(model.promoConfig);render();changed();});
$('followPages').onchange=()=>{model.followPages=$('followPages').checked;changed();};
function panelResumeRow(tabId){if(locked()||!Number.isInteger(tabId))return;const current=model.rows.find(r=>r.tabId===tabId&&r.sessionId===sessionId&&["ready","error","interrupted"].includes(r.status)&&!r.publishStartedAt);if(current)return current;const missing=batchRows().filter(r=>r.sessionId===sessionId&&canReopenPage(r));if(missing.length===1)return missing[0];}
function panelState(tabId){const bRows=batchRows(),total=bRows.length||model.rows.length,done=(bRows.length?bRows:model.rows).filter(r=>r.status==='published').length,errRow=(bRows.length?bRows:model.rows).find(rowNeedsAction)||null,row=phase==='confirming'?activeRow:model.rows.find(r=>['opening','filling','publishing'].includes(r.status))||errRow,isDone=!busy&&total>0&&done===total&&!errRow,isError=!busy&&Boolean(errRow),mode=busy&&!stopRequested?'running':isError?(errRow?.status==='publish_unknown'?'paused':'error'):isDone?'done':'idle',partial=row&&['opening','filling','publishing'].includes(row.status)?({opening:0.2,filling:0.55,publishing:0.85}[row.status]||0):0,pct=isDone?100:(total?Math.min(100,Math.round(((done+partial)/total)*100)):0),bStart=Number.isFinite(model.batchStartedAt)?model.batchStartedAt:0,bEnd=isDone&&Number.isFinite(model.batchEndedAt)?model.batchEndedAt:(isError&&Number.isFinite(model.pausedAt)?model.pausedAt:Date.now());return {connected:true,busy,mode,total,done,pct,elapsedMs:bStart?Math.max(0,bEnd-bStart):0,fault:isError?(errRow?.message||'存在待处理商品'):'',faultTone:errRow?.status==='publish_unknown'?'warn':'error',resumeLabel:panelResumeRow(tabId)&&canReopenPage(panelResumeRow(tabId))?'重新打开当前条':'继续填充',canResume:!!panelResumeRow(tabId),stopping:busy&&stopRequested,canStart:!$('start').disabled,summary:$('runSummary').textContent,current:row?`第${model.rows.indexOf(row)+1}条：${row.title}`:'',message:phase==='confirming'?$('message').textContent:row?.message||$('message').textContent,shop:model.template?.shop||'',diagJson:formatDdBatchJson()};}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{if(msg?.type!=='dd-manager'||sender.id!==chrome.runtime.id||sender.tab||!ownsWorkspace||!initialized)return;if(!['status','start','stop','resume'].includes(msg.action))return;if(msg.action==='stop')requestStop();if(msg.action==='start'&&!$('start').disabled)run(start)();if(msg.action==='resume'){const row=panelResumeRow(msg.tabId);if(row)run(()=>resumeCurrent(row))();}reply(panelState(msg.tabId));});
window.addEventListener('beforeunload',e=>{if(busy||pendingFiles){e.preventDefault();e.returnValue='';}});
async function init(){const session=await chrome.storage.session.get('sessionId');sessionId=session.sessionId||crypto.randomUUID();if(!session.sessionId)await chrome.storage.session.set({sessionId});try{const meta=await chrome.storage.local.get([SHOP_PROFILES_KEY,SNAPSHOTS_KEY]);if(meta?.[SHOP_PROFILES_KEY]&&typeof meta[SHOP_PROFILES_KEY]==='object')shopProfiles=meta[SHOP_PROFILES_KEY];if(Array.isArray(meta?.[SNAPSHOTS_KEY]))snapshots=meta[SNAPSHOTS_KEY].slice(0,5);}catch{}updateSnapshotMenuLabel();renderLogs();const saved=await DDStore.get();if(saved){model=saved;for(const r of model.rows){if(r.status==='queued'){delete r.template;delete r.sourceProductId;}if(r.status==='publishing'){r.status='publish_unknown';r.selected=false;r.message='上次在发布时中断，结果待确认，请先到商品管理核对；不会自动重试';}else if(['opening','filling'].includes(r.status)){r.status='interrupted';r.message='上次工作台关闭或浏览器中断，请检查原页；不会自动重做';}}}for(const row of model.rows)for(const item of Object.values(row.promos||{}))if(item.status==='submitting'){item.status='unknown';item.message='上次提交时中断，结果待确认';}else if(['opening','filling'].includes(item.status)){item.status='error';item.message='上次优惠填写中断，尚未确认提交';}showPromotionSettings();model.promoConfig=DDCore.promotionConfig(model.promoConfig);if(model.template?.shop&&!shopProfiles[model.template.shop])await saveShopProfile(model.template.shop,model.promoConfig);for(const row of model.rows)if(['published','publish_unknown'].includes(row.status)&&!promoStarted(row)&&(!row.promoConfig||row.promoConfig.enabled!==model.promoConfig.enabled))row.promoConfig=structuredClone(model.promoConfig);render();await persist();await pruneUnusedImages();await discover();}
update();
navigator.locks.request('doudian-similar-workspace',{ifAvailable:true},async lock=>{if(!lock){message('另一个工作台已打开，请回到原工作台操作。',true);return;}ownsWorkspace=true;try{await init();$('followPages').checked=model.followPages===true;initialized=true;}catch(e){message('初始化失败：'+e.message,true);}await new Promise(()=>{});}).catch(e=>message(e.message,true));
