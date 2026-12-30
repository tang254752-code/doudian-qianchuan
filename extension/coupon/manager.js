'use strict';
const $=id=>document.getElementById(id),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const STATE_KEY='dd_coupon_state_v3',OLD_KEYS=['dd_coupon_state_v2','dd_coupon_state_v1'],PROFILES_KEY='dd_coupon_profiles_v1';
const STATUS_LABELS={queued:'待创建',opening:'打开页面中',filling:'正在填写',submitting:'正在提交',done:'已创建',needs_confirm:'待确认弹窗',error:'需检查',interrupted:'已停止'};

let model={
 shop:'',
 config:CouponCore.normalizeConfig({}),
 inlineDraft:'',
 rows:[],
 batchStartedAt:null,
 batchEndedAt:null,
 pausedAt:null
};
let shopProfiles={},busy=false,stopRequested=false,activeTask=null,workerWindowId=null,bpTimerId=null,ownsWorkspace=false,saveChain=Promise.resolve();

function node(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function sanitizeLogText(t){return String(t||'').replace(/([?&](?:token|sign|cookie|auth|ticket|session)=)[^&\s]+/gi,'$1***').replace(/\s+/g,' ').trim().slice(0,300);}
function message(text,isError=false){const el=$('message');if(!el)return;el.textContent=text||'';el.className=isError?'error':'';}
function notifyUser(title,body){
 try{
  chrome.notifications?.create('cp-'+Date.now()+'-'+Math.random().toString(36).slice(2,6),{
   type:'basic',iconUrl:chrome.runtime.getURL('icons/icon-128.png'),
   title:String(title||'抖店优惠券').slice(0,60),message:String(body||'').slice(0,220),priority:2
  });
 }catch{}
}
function persist(){
 const snap=structuredClone(model);
 saveChain=saveChain.catch(()=>{}).then(()=>chrome.storage?.local?.set({[STATE_KEY]:snap}));
 return saveChain;
}
async function saveShopProfile(shop,cfg){
 const key=String(shop||'').trim();if(!key)return;
 const {credit,useTimeMode,validDays,autoRenew,quantityMode,totalAmount,perUser}=CouponCore.normalizeConfig(cfg);
 shopProfiles[key]={credit,useTimeMode,validDays,autoRenew,quantityMode,totalAmount,perUser};
 await chrome.storage?.local?.set({[PROFILES_KEY]:shopProfiles}).catch(()=>{});
}

function readConfigFromUI(){
 return CouponCore.normalizeConfig({
  credit:Number($('creditInput').value),
  useTimeMode:$('useTimeMode').value,
  validDays:$('useTimeMode').value==='valid_days'?Number($('validDaysInput').value):model.config.validDays||2,
  autoRenew:$('autoRenewInput').checked,
  quantityMode:$('quantityMode').value,
  totalAmount:$('quantityMode').value==='limited'?Number($('totalAmountInput').value):model.config.totalAmount||999999,
  perUser:$('perUserSelect').value,
  followPages:$('followPages').checked
 });
}
function syncUIFromConfig(){
 const c=CouponCore.normalizeConfig(model.config);
 $('creditInput').value=c.credit;
 $('useTimeMode').value=c.useTimeMode;
 $('validDaysInput').value=c.validDays;
 $('validDaysWrap').hidden=c.useTimeMode!=='valid_days';
 $('autoRenewInput').checked=c.autoRenew;
 $('quantityMode').value=c.quantityMode;
 $('totalAmountInput').value=c.totalAmount;
 $('totalAmountWrap').hidden=c.quantityMode!=='limited';
 $('perUserSelect').value=c.perUser;
 $('followPages').checked=c.followPages===true;
 if($('inlineIdsInput'))$('inlineIdsInput').value=model.inlineDraft||'';
 updateInlineCounter();
}
function peekInlineIds(){
 const raw=String($('inlineIdsInput')?.value??model.inlineDraft??'').trim();
 if(!raw)return {ids:[],invalid:false,error:''};
 try{return {ids:CouponCore.parseProductIds(raw),invalid:false,error:''};}
 catch(e){return {ids:[],invalid:true,error:e.message};}
}
function updateInlineCounter(){
 const el=$('inlineIdsCount');if(!el)return;
 const p=peekInlineIds();
 if(p.invalid){el.textContent='含无效 ID';el.style.color='var(--danger)';}
 else{el.textContent=`${p.ids.length} 个 ID`;el.style.color='';}
}
function flushInlineIdsToRows({announce=true}={}){
 const raw=String($('inlineIdsInput')?.value||'').trim();
 if(!raw)return 0;
 const ids=CouponCore.parseProductIds(raw);
 if(!ids.length)return 0;
 const existingQueued=new Set(model.rows.filter(r=>r.status==='queued').map(r=>r.productId).filter(Boolean));
 const emptyRows=model.rows.filter(r=>r.status==='queued'&&!r.productId);
 let filled=0,added=0,skippedDup=0;
 for(const id of ids){
  if(existingQueued.has(id)){skippedDup++;continue;}
  existingQueued.add(id);
  if(filled<emptyRows.length){emptyRows[filled].productId=id;emptyRows[filled].selected=true;filled++;}
  else{addProductRow(id);added++;}
 }
 $('inlineIdsInput').value='';
 model.inlineDraft='';
 updateInlineCounter();
 const totalAdded=filled+added;
 if(announce){
  message(totalAdded>0?`已加入 ${totalAdded} 条商品优惠券`+(skippedDup?`（跳过重复 ${skippedDup} 条）`:'')+'。':`输入的 ${skippedDup} 个 ID 已在待建清单中。`);
 }
 return totalAdded;
}

function formatDuration(ms){
 const total=Math.max(0,Math.floor((Number(ms)||0)/1000));
 const h=Math.floor(total/3600),m=Math.floor((total%3600)/60),s=total%60;
 const pad=n=>String(n).padStart(2,'0');
 return h>0?`${h}:${pad(m)}:${pad(s)}`:`${pad(m)}:${pad(s)}`;
}
function taskNeedsAction(t){
 return ['error','interrupted','needs_confirm'].includes(t?.status);
}

async function openWorkerTab(url,{active=false}={}){
 let tab=null;
 if(model.config.followPages===true){
  tab=await chrome.tabs.create({url,active:true});
 }else{
  let win=null;
  if(Number.isInteger(workerWindowId))win=await chrome.windows.get(workerWindowId).catch(()=>null);
  if(win){
   try{tab=await chrome.tabs.create({windowId:win.id,url,active});}
   catch{workerWindowId=null;}
  }
  if(!tab){
   let created=null;
   try{created=await chrome.windows.create({url,state:'minimized',focused:false});}
   catch{try{created=await chrome.windows.create({url,state:'minimized'});}catch{created=await chrome.windows.create({url,focused:false});}}
   workerWindowId=created.id;tab=created.tabs?.[0]||null;
   if(!tab)throw Error('未能创建独立后台窗口');
  }
 }
 chrome.tabs.update(tab.id,{autoDiscardable:false}).catch(()=>{});
 return tab;
}
chrome.windows?.onRemoved?.addListener(winId=>{if(workerWindowId===winId)workerWindowId=null;});

async function focusTab(tabId){
 if(!Number.isInteger(tabId))return;
 try{
  const tab=await chrome.tabs.get(tabId);
  await chrome.tabs.update(tabId,{active:true});
  const win=await chrome.windows.get(tab.windowId).catch(()=>null);
  await chrome.windows.update(tab.windowId,{...(win?.state==='minimized'?{state:'normal'}:{}),focused:true});
 }catch{message('原标签页已关闭',true);}
}
async function waitTabReady(tabId){
 const end=Date.now()+25000;
 while(Date.now()<end){
  if(stopRequested)throw Error('已停止，当前页已保留');
  const tab=await chrome.tabs.get(tabId),raw=tab.pendingUrl||tab.url||'';
  if(raw.startsWith('https://fxg.jinritemai.com/')&&tab.status==='complete'&&!tab.pendingUrl)return tab;
  await sleep(150);
 }
 throw Error('抖店优惠券页面加载超时，请打开原页检查登录状态');
}
async function callPage(tabId,method,args){
 await chrome.scripting.executeScript({target:{tabId},files:['doudian/core.js','coupon/core.js','coupon/page.js']});
 if(method==='commit'&&stopRequested)return {state:'not-submitted',message:'本批已停止，尚未提交'};
 const res=await chrome.scripting.executeScript({
  target:{tabId},
  args:[method,args??null],
  func:async(m,a)=>{
   try{return {ok:true,value:await globalThis.DDCouponPage[m](a)};}
   catch(e){return {ok:false,error:e?.message||String(e)};}
  }
 });
 const r=res?.[0]?.result;
 if(r?.ok===false)throw Error(r.error);
 if(r?.ok!==true)throw Error('优惠券页面未返回执行结果，请检查原页');
 return r.value;
}

async function detectShop({silent=false}={}){
 if(busy)return;
 const pill=$('shopPill');
 try{
  const tabs=await chrome.tabs.query({url:'https://fxg.jinritemai.com/*'});
  for(const tab of tabs){
   if((tab.url||'').includes('/login'))continue;
   try{
    const info=await callPage(tab.id,'readShop');
    if(info?.shop){
     const prev=model.shop;
     model.shop=info.shop;
     pill.textContent=`已锁定：${info.shop}`;
     pill.title=info.shop;
     pill.className='source-pill is-ok';
     if(prev!==info.shop&&shopProfiles[info.shop]){
      model.config=CouponCore.normalizeConfig({...shopProfiles[info.shop],followPages:model.config.followPages});
      syncUIFromConfig();
      if(!silent)message(`已识别「${info.shop}」，并带出上次保存的参数。`);
     }else if(!silent){
      message(`已识别当前抖店：${info.shop}`);
     }
     await persist();update();
     return info.shop;
    }
   }catch{}
  }
  pill.textContent=model.shop?`上次：${model.shop}`:'未检测到抖店页（提交时自动识别）';
  pill.title=pill.textContent;
  pill.className='source-pill';
  if(!silent)message('未找到已打开的抖店标签页；只要浏览器已登录抖店，仍可直接点「创建并提交」。');
 }catch(e){
  if(!silent)message(e.message,true);
 }
}

function renderBatchProgress(){
 const box=$('batchProgress');if(!box)return;
 const tasks=model.rows;
 const hasActivity=Boolean(busy||model.batchStartedAt||tasks.some(t=>t.status&&t.status!=='queued'));
 if(!hasActivity||!tasks.length){box.hidden=true;if(bpTimerId){clearInterval(bpTimerId);bpTimerId=null;}return;}
 box.hidden=false;
 const total=tasks.length;
 const doneTasks=tasks.filter(t=>t.status==='done');
 const doneCount=doneTasks.length;
 const active=activeTask&&tasks.includes(activeTask)?activeTask:(tasks.find(t=>['opening','filling','submitting','needs_confirm','error','interrupted'].includes(t.status))||null);
 const isRunning=Boolean(busy&&!stopRequested);
 const isDone=!busy&&doneCount===total&&!tasks.some(taskNeedsAction);
 const isPaused=!busy&&tasks.some(taskNeedsAction);
 const isStopped=!busy&&!isDone&&!isPaused;
 let partial=0;
 if(active&&active.status!=='done'){
  partial={opening:0.2,filling:0.55,submitting:0.88}[active.status]||0;
 }
 const pct=total?Math.min(100,Math.round(((doneCount+partial)/total)*100)):0;
 const completedPct=total?Math.round((doneCount/total)*100):0;
 box.className='batch-progress '+(isDone?'is-done':isPaused||isStopped?'is-paused':'is-running');
 const titleEl=$('bpTitle'),pctEl=$('bpPercent'),fillEl=$('bpFill'),elapsedEl=$('bpElapsed'),rowTimerEl=$('bpRowTimer'),etaEl=$('bpEta'),stepEl=$('bpStep'),focusBtn=$('bpFocusBtn');
 if(isDone)titleEl.textContent=`已完成 ${doneCount} / ${total} 张`;
 else if(isPaused){const idx=active?tasks.indexOf(active)+1:0;titleEl.textContent=`已暂停 · ${idx?`第 ${idx} / ${total} 张`:''}${active?STATUS_LABELS[active.status]||'需处理':'需处理'}`;}
 else if(isStopped)titleEl.textContent=`已停止 · 完成 ${doneCount} / ${total} 张`;
 else titleEl.textContent=`正在创建 · 完成 ${doneCount} / ${total} 张`;
 pctEl.textContent=isRunning&&partial>0&&completedPct!==pct?`完成度 ${completedPct}%（进度 ${pct}%）`:`完成度 ${completedPct}%`;
 fillEl.style.width=`${isDone?100:Math.max(isRunning?4:0,pct)}%`;
 const now=Date.now();
 const bStart=Number.isFinite(model.batchStartedAt)?model.batchStartedAt:0;
 const bEnd=isDone&&Number.isFinite(model.batchEndedAt)?model.batchEndedAt:(isPaused&&Number.isFinite(model.pausedAt)?model.pausedAt:now);
 elapsedEl.textContent=`已用 ${formatDuration(bStart?Math.max(0,bEnd-bStart):0)}`;
 if(active&&Number.isFinite(active.startedAt)&&active.status!=='done'){
  const rEnd=Number.isFinite(active.finishedAt)?active.finishedAt:now;
  rowTimerEl.hidden=false;rowTimerEl.textContent=`本条 ${formatDuration(Math.max(0,rEnd-active.startedAt))}`;
 }else rowTimerEl.hidden=true;
 const timed=doneTasks.map(t=>Number(t.durationMs)).filter(n=>Number.isFinite(n)&&n>0);
 const rem=Math.max(0,total-doneCount);
 if(isRunning&&timed.length>0&&rem>0){
  const avg=timed.reduce((a,b)=>a+b,0)/timed.length;
  etaEl.hidden=false;etaEl.textContent=`预计剩余 ~${formatDuration(avg*rem)}`;
 }else etaEl.hidden=true;
 if(isDone)stepEl.textContent='全部商品优惠券已创建并提交完成，后台窗口已自动关闭。';
 else if(active){
  const idx=tasks.indexOf(active)+1;
  stepEl.textContent=`第 ${idx} 张（${active.productId||'未填ID'}）${active.message?' · '+active.message:''}`;
 }else stepEl.textContent=`已完成 ${doneCount} / ${total} 张。`;
 stepEl.title=stepEl.textContent;
 if(active?.tabId&&!isDone){
  focusBtn.hidden=false;focusBtn.onclick=()=>focusTab(active.tabId);
 }else{focusBtn.hidden=true;focusBtn.onclick=null;}
 const needTick=isRunning||(isPaused&&Boolean(active&&Number.isFinite(active.startedAt)&&!Number.isFinite(active.finishedAt)));
 if(needTick&&!bpTimerId)bpTimerId=setInterval(()=>renderBatchProgress(),1000);
 else if(!needTick&&bpTimerId){clearInterval(bpTimerId);bpTimerId=null;}
}

function formatBatchJson(){
 const ver=chrome.runtime?.getManifest?.().version||'1.0.74';
 const tasks=model.rows;
 return JSON.stringify({
  tool:'doudian_coupon',
  version:ver,
  moduleVersion:'0.1.4',
  exportedAt:new Date().toISOString(),
  shop:model.shop||null,
  batchStartedAt:model.batchStartedAt?new Date(model.batchStartedAt).toISOString():null,
  batchEndedAt:model.batchEndedAt?new Date(model.batchEndedAt).toISOString():null,
  config:model.config,
  summary:{
   total:tasks.length,
   done:tasks.filter(t=>t.status==='done').length,
   queued:tasks.filter(t=>t.status==='queued').length,
   needsAction:tasks.filter(taskNeedsAction).length
  },
  tasks:tasks.map((t,i)=>({
   index:i+1,
   productId:t.productId||null,
   couponName:t.couponName||'',
   credit:t.credit||model.config.credit,
   status:t.status,
   durationMs:Number.isFinite(t.durationMs)?t.durationMs:null,
   message:sanitizeLogText(t.message||'')
  }))
 },null,2);
}
function renderLogs(force=false){
 const drawer=$('logsDrawer'),box=$('logs'),tasks=model.rows;
 if($('logsTitle'))$('logsTitle').textContent=`本批运行代码 (${tasks.length})`;
 if(!box||(!force&&drawer&&!drawer.open))return;
 box.textContent=formatBatchJson();
}

function addProductRow(productId=''){
 const pid=String(productId||'').trim();
 model.rows.push({
  id:crypto.randomUUID(),
  productId:pid,
  customCredit:'',
  status:'queued',
  selected:true,
  couponName:'',
  message:'',
  tabId:null,
  startedAt:null,
  finishedAt:null,
  durationMs:null
 });
}

function render(){
 const tbody=$('rows');if(!tbody)return;
 tbody.replaceChildren();
 for(const [i,row] of model.rows.entries()){
  const tr=node('tr');tr.dataset.id=row.id;
  const editable=!busy&&row.status==='queued';

  const tdCheck=node('td'),cb=node('input');
  cb.type='checkbox';cb.checked=Boolean(row.selected);cb.disabled=busy||row.status==='done';
  cb.onchange=()=>{row.selected=cb.checked;if(cb.checked&&row.status!=='queued'&&row.status!=='done'){row.status='queued';row.message='';row.tabId=null;}persist();update();};
  tdCheck.append(cb);

  const tdIdx=node('td',String(i+1),'col-idx');

  const tdPid=node('td'),inpPid=node('input');
  inpPid.type='text';inpPid.inputMode='numeric';inpPid.value=row.productId||'';inpPid.placeholder='输入商品ID（纯数字）';inpPid.disabled=!editable;
  inpPid.oninput=()=>{row.productId=inpPid.value.trim();persist();update();};
  tdPid.append(inpPid);

  const tdCredit=node('td'),inpCredit=node('input');
  inpCredit.type='number';inpCredit.min='1';inpCredit.max='1000';inpCredit.step='1';inpCredit.value=row.customCredit||'';
  inpCredit.placeholder=String(model.config.credit);inpCredit.disabled=!editable;
  inpCredit.oninput=()=>{row.customCredit=inpCredit.value.trim();persist();update();};
  tdCredit.append(inpCredit);

  const tdStatus=node('td'),stack=node('div',undefined,'status-stack'),line1=node('div',undefined,'st-line1');
  line1.append(node('span',STATUS_LABELS[row.status]||row.status,'status-badge '+row.status));
  if(Number.isFinite(row.durationMs)&&row.durationMs>0)line1.append(node('span',formatDuration(row.durationMs),'row-duration-pill'));
  stack.append(line1);
  if(row.message){
   const msg=node('div',row.message,'row-msg'+(taskNeedsAction(row)?' is-err':''));msg.title=row.message;stack.append(msg);
  }
  const actions=node('div',undefined,'mini-actions');
  if(row.tabId){
   const openBtn=node('button','打开原页','mini-link');openBtn.type='button';openBtn.onclick=()=>focusTab(row.tabId);actions.append(openBtn);
  }
  if(!busy&&row.status!=='queued'){
   const retryBtn=node('button',row.status==='done'?'再建一张':'重置重填','mini-link');retryBtn.type='button';
   retryBtn.onclick=()=>{
    if(row.status==='done'){
     addProductRow(row.productId);
     model.rows[model.rows.length-1].customCredit=row.customCredit;
    }else{
     row.status='queued';row.selected=true;row.message='';row.tabId=null;delete row.startedAt;delete row.finishedAt;delete row.durationMs;
    }
    persist();render();
   };
   actions.append(retryBtn);
  }
  if(actions.children.length)stack.append(actions);
  tdStatus.append(stack);

  const tdRm=node('td'),rmBtn=node('button','×','row-remove-btn');
  rmBtn.type='button';rmBtn.disabled=busy;rmBtn.title='移除此行';
  rmBtn.onclick=()=>{if(busy)return;model.rows=model.rows.filter(r=>r.id!==row.id);persist();render();};
  tdRm.append(rmBtn);

  tr.append(tdCheck,tdIdx,tdPid,tdCredit,tdStatus,tdRm);
  tbody.append(tr);
 }
 update();
}

function update(){
 for(const el of document.querySelectorAll('[data-edit]'))el.disabled=busy||!ownsWorkspace;
 updateInlineCounter();
 const q=model.rows.filter(r=>r.status==='queued'),sel=q.filter(r=>r.selected),done=model.rows.filter(r=>r.status==='done').length,err=model.rows.filter(taskNeedsAction).length;
 const inlinePeek=peekInlineIds();
 const existingSelIds=new Set(sel.map(r=>r.productId).filter(Boolean));
 const extraInlineCount=inlinePeek.ids.filter(id=>!existingSelIds.has(id)).length;
 const effectiveReady=sel.length+extraInlineCount;
 $('countPill').textContent=`${model.rows.length} 条`+(extraInlineCount?` + 待加 ${extraInlineCount}`:'');
 $('tableWrap').hidden=model.rows.length===0;
 $('tableControls').hidden=model.rows.length===0;
 $('selectAll').checked=q.length>0&&sel.length===q.length;
 $('selectAll').indeterminate=sel.length>0&&sel.length<q.length;
 $('summaryStat').textContent=`已选 ${sel.length} / 待建 ${q.length}（已成 ${done}）`;
 $('startBtn').disabled=busy||!ownsWorkspace||inlinePeek.invalid||effectiveReady===0;
 $('startBtn').textContent=effectiveReady>0?`创建并提交 (${effectiveReady})`:'创建并提交';
 $('runSummary').textContent=busy?'正在逐条创建优惠券…':`待建 ${q.length+extraInlineCount} · 已成 ${done}`+(err?` · 需查 ${err}`:'');
 $('stopBtn').hidden=!busy;
 $('stopBtn').disabled=!busy||stopRequested;
 $('stopBtn').textContent=stopRequested?'停止中…':'停止';
 renderBatchProgress();
 renderLogs();
}

async function closeTabSafe(tabId){
 if(!Number.isInteger(tabId))return;
 try{await chrome.tabs.remove(tabId);}catch{}
}

async function closeOtherWorkerTabs(keepTabId,winId){
 if(model.config.followPages===true||!Number.isInteger(winId)||winId!==workerWindowId)return;
 try{
  const tabs=await chrome.tabs.query({windowId:winId});
  const staleIds=tabs.filter(t=>t.id!==keepTabId).map(t=>t.id);
  if(staleIds.length){
   await chrome.tabs.remove(staleIds).catch(()=>{});
   const staleSet=new Set(staleIds);
   for(const r of model.rows)if(r.tabId&&staleSet.has(r.tabId))r.tabId=null;
  }
 }catch{}
}
async function startBatch(){
 if(busy||!ownsWorkspace)return;
 const cfg=readConfigFromUI();
 model.config=cfg;
 if(model.shop)await saveShopProfile(model.shop,cfg);

 if(String($('inlineIdsInput')?.value||'').trim()){
  flushInlineIdsToRows({announce:false});
  render();
 }
 const targets=model.rows.filter(r=>r.status==='queued'&&r.selected);
 if(!targets.length)throw Error('请先填写已创建商品的 ID');
 const seenIds=new Set();
 for(const [idx,row] of targets.entries()){
  const pid=String(row.productId||'').trim();
  if(!/^\d{5,40}$/.test(pid))throw Error(`所选第 ${idx+1} 条商品ID格式无效（需为 5～40 位纯数字）`);
  if(seenIds.has(pid))throw Error(`所选清单中商品ID ${pid} 重复，请去重后再开始`);
  seenIds.add(pid);
  row.productId=pid;
  row.credit=row.customCredit!==''?CouponCore.validateCredit(row.customCredit):cfg.credit;
 }

 busy=true;stopRequested=false;
 model.batchStartedAt=Date.now();delete model.batchEndedAt;delete model.pausedAt;
 await persist();render();

 let deferredCloseTabId=null;
 try{
  for(let i=0;i<targets.length;i++){
   const task=targets[i],isLast=i===targets.length-1;
   if(stopRequested)break;
   activeTask=task;
   task.startedAt=Date.now();delete task.finishedAt;delete task.durationMs;
   task.status='opening';task.message='正在后台打开新建优惠券页面…';
   await persist();render();

   let tab=null;
   try{
    const rowCfg={...cfg,credit:task.credit||cfg.credit};
    tab=await openWorkerTab(CouponCore.CREATE_URL,{active:false});
    task.tabId=tab.id;
    // Always keep only the newest tab inside our dedicated worker window (never touches user's normal windows).
    if(deferredCloseTabId&&deferredCloseTabId!==tab.id){await closeTabSafe(deferredCloseTabId);deferredCloseTabId=null;}
    await closeOtherWorkerTabs(tab.id,tab.windowId);
    await persist();

    await waitTabReady(tab.id);
    if(stopRequested)throw Error('已停止，当前页已保留');

    task.status='filling';
    task.message=`正在填写商品 ${task.productId} 立减 ¥${rowCfg.credit}…`;
    await persist();render();

    const filled=await callPage(tab.id,'fill',{
     config:rowCfg,
     productId:task.productId,
     expectedShop:model.shop||''
    });
    task.couponName=filled?.couponName||'';
    if(!model.shop&&filled?.shop){
     model.shop=filled.shop;
     $('shopPill').textContent=`已锁定：${filled.shop}`;
     $('shopPill').title=filled.shop;
     $('shopPill').className='source-pill is-ok';
     await saveShopProfile(filled.shop,cfg);
    }
    if(stopRequested)throw Error('已填写完成，按你的停止指令未提交（原页已保留）');

    task.status='submitting';task.message='核对通过，正在自动点击「提交」…';
    await persist();render();

    let res=await callPage(tab.id,'commit',{token:filled.token,shop:filled.shop});
    if(res?.state==='not-submitted')throw Error(res.message||'提交前复核未通过，未点击提交');

    for(let poll=0;poll<75&&res?.state!=='committed';poll++){
     await sleep(400);
     try{res=await callPage(tab.id,'commitState',{token:filled.token,shop:filled.shop});}
     catch{
      const cur=await chrome.tabs.get(tab.id).catch(()=>null);
      const u=cur?.url||'';
      if(u.startsWith('https://fxg.jinritemai.com/ffa/marketing/coupon')&&!u.includes('/coupon/detail')){
       res={state:'committed',message:'页面已跳转至优惠券管理，确认创建成功'};break;
      }
     }
     if(res?.state==='checking'&&res.message&&task.message!==res.message){
      task.message=res.message;await persist();render();
     }
     if(res?.state==='needs_confirm'){
      task.status='needs_confirm';task.finishedAt=Date.now();task.durationMs=Math.max(0,task.finishedAt-task.startedAt);
      task.selected=false;task.message=res.message;model.pausedAt=Date.now();
      await persist();render();
      notifyUser('抖店优惠券待确认',task.message);
      message(`${task.message}（可点“打开当前页”处理）`,true);
      return;
     }
     if(res?.state==='failed')throw Error(res.message||'优惠券提交未通过');
    }

    if(res?.state!=='committed'){
     task.status='needs_confirm';task.finishedAt=Date.now();task.durationMs=Math.max(0,task.finishedAt-task.startedAt);
     task.selected=false;task.message='已点击提交但暂未检测到跳转，已保留原页请核对结果';
     model.pausedAt=Date.now();
     await persist();render();
     notifyUser('抖店优惠券结果待核对',task.message);
     message(task.message,true);
     return;
    }

    task.status='done';
    task.selected=false;
    task.finishedAt=Date.now();
    task.durationMs=Math.max(0,task.finishedAt-task.startedAt);
    task.message=res.message||`已创建（立减 ¥${rowCfg.credit}）`;
    if(!isLast&&!stopRequested){
     deferredCloseTabId=tab.id;
     task.tabId=null;
    }else{
     await closeTabSafe(tab.id);
     task.tabId=null;
    }
    await persist();render();
   }catch(e){
    task.finishedAt=Date.now();
    task.durationMs=Number.isFinite(task.startedAt)?Math.max(0,task.finishedAt-task.startedAt):null;
    task.status=stopRequested?'interrupted':'error';
    task.selected=false;
    task.message=e?.message||String(e);
    model.pausedAt=Date.now();
    await persist();render();
    if(!stopRequested){
     notifyUser('抖店优惠券暂停',task.message);
     message(`创建暂停：${task.message}（原页已保留，可点“打开当前页”查看）`,true);
     return;
    }
    break;
   }
  }
 }finally{
  if(deferredCloseTabId){await closeTabSafe(deferredCloseTabId);deferredCloseTabId=null;}
  activeTask=null;busy=false;
  render();
 }

 if(stopRequested){
  model.pausedAt=Date.now();await persist();render();
  message('已按请求停止；未提交项不会继续创建。');
 }else{
  model.batchEndedAt=Date.now();await persist();render();
  const doneCount=targets.filter(t=>t.status==='done').length;
  notifyUser('抖店优惠券创建完成',`已自动创建并提交 ${doneCount} 张商品优惠券`);
  message(`已完成！共创建并提交 ${doneCount} 张商品优惠券（后台窗口已自动关闭）。`);
 }
}

function couponPanelState(tabId){
 const tasks=model.rows;
 const total=tasks.length;
 const done=tasks.filter(t=>t.status==='done').length;
 const errTask=tasks.find(taskNeedsAction)||null;
 const active=activeTask&&tasks.includes(activeTask)?activeTask:(tasks.find(t=>['opening','filling','submitting'].includes(t.status))||errTask||null);
 const isRunning=Boolean(busy&&!stopRequested);
 const isDone=!busy&&total>0&&done===total&&!errTask;
 const isError=!busy&&Boolean(errTask);
 const mode=isRunning?'running':isError?(errTask.status==='needs_confirm'?'paused':'error'):isDone?'done':'idle';
 const partial=active&&active.status!=='done'?({opening:0.2,filling:0.55,submitting:0.88}[active.status]||0):0;
 const pct=isDone?100:(total?Math.min(100,Math.round(((done+partial)/total)*100)):0);
 const now=Date.now();
 const bStart=Number.isFinite(model.batchStartedAt)?model.batchStartedAt:0;
 const bEnd=isDone&&Number.isFinite(model.batchEndedAt)?model.batchEndedAt:(isError&&Number.isFinite(model.pausedAt)?model.pausedAt:now);
 const elapsedMs=bStart?Math.max(0,bEnd-bStart):0;
 const canResume=!busy&&(tasks.some(t=>t.status==='queued'&&t.selected)||Boolean(tabId&&tasks.some(t=>t.tabId===tabId&&taskNeedsAction(t))));
 const activeIdx=active?tasks.indexOf(active)+1:0;
 return {
  connected:true,
  busy,
  stopping:busy&&stopRequested,
  mode,
  total,
  done,
  pct,
  elapsedMs,
  elapsedText:bStart?formatDuration(elapsedMs):'',
  shop:model.shop||'',
  summary:isDone?`已完成 ${done}/${total}`:isRunning?`创建中 ${done}/${total}`:isError?`已暂停 ${done}/${total}`:`待建 ${tasks.filter(t=>t.status==='queued').length} · 已成 ${done}`,
  current:active?`第 ${activeIdx} 张（${active.productId||'未填ID'}）`:'',
  step:active?.message||$('message')?.textContent||'',
  fault:isError?(errTask.message||'存在待处理优惠券'):'',
  faultTone:errTask?.status==='needs_confirm'?'warn':'error',
  canResume,
  canStart:!$('startBtn').disabled,
  resumeLabel:'继续本页',
  diagJson:formatBatchJson()
 };
}
function requestCouponStop(){
 if(!busy)return;
 stopRequested=true;
 if(activeTask?.tabId)callPage(activeTask.tabId,'cancelFill').catch(()=>{});
 update();
 message('正在停止… 尚未点击提交的页面将停下并保留原页。');
}
function resumeCouponFromPanel(tabId){
 if(busy||!ownsWorkspace)return;
 // Only auto-reset pre-submit failures; never blindly recreate a row in needs_confirm (submit may already have succeeded).
 const tabRow=Number.isInteger(tabId)?model.rows.find(t=>t.tabId===tabId&&['error','interrupted'].includes(t.status)):null;
 if(tabRow){tabRow.status='queued';tabRow.selected=true;tabRow.message='';void persist();render();}
 if(!$('startBtn').disabled)run(startBatch)();
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(msg?.type!=='coupon-manager'||sender.id!==chrome.runtime.id||sender.tab||!ownsWorkspace)return;
 if(!['status','start','stop','resume'].includes(msg.action))return;
 if(msg.action==='stop')requestCouponStop();
 if(msg.action==='start'&&!$('startBtn').disabled)run(startBatch)();
 if(msg.action==='resume')resumeCouponFromPanel(msg.tabId);
 reply(couponPanelState(msg.tabId));
});

const run=fn=>async()=>{try{await fn();}catch(e){message(e?.message||String(e),true);}};

function bindEvents(){
 $('detectShop').onclick=run(()=>detectShop({silent:false}));
 const onCfgChange=()=>{
  try{
   const next=readConfigFromUI();
   model.config=next;
   syncUIFromConfig();
   if(model.shop)void saveShopProfile(model.shop,next);
   persist();render();
  }catch(e){message(e.message,true);}
 };
 for(const id of ['creditInput','useTimeMode','validDaysInput','quantityMode','totalAmountInput','perUserSelect','autoRenewInput','followPages']){
  $(id).addEventListener('change',onCfgChange);
 }
 $('inlineIdsInput').addEventListener('input',()=>{
  model.inlineDraft=$('inlineIdsInput').value;
  persist();
  update();
 });
 $('applyInlineIdsBtn').onclick=run(async()=>{
  if(busy)return;
  if(!String($('inlineIdsInput').value||'').trim()){message('上方输入框还是空的，直接粘贴商品 ID 后再点「加入清单 ↓」即可。');return;}
  flushInlineIdsToRows({announce:true});
  await persist();render();
 });
 $('addRowBtn').onclick=()=>{if(busy)return;addProductRow('');persist();render();};
 $('clearRowsBtn').onclick=()=>{
  if(busy||(!model.rows.length&&!String($('inlineIdsInput').value||'').trim()))return;
  if(!confirm('清空当前输入的商品 ID 与清单？（已在线上创建的优惠券不受影响）'))return;
  model.rows=[];model.inlineDraft='';$('inlineIdsInput').value='';
  delete model.batchStartedAt;delete model.batchEndedAt;delete model.pausedAt;
  persist();render();message('已清空商品优惠券清单。');
 };
 $('selectAll').onchange=()=>{
  for(const r of model.rows)if(r.status==='queued')r.selected=$('selectAll').checked;
  persist();render();
 };
 $('helpBtn').onclick=()=>$('helpDialog').showModal();
 $('helpCloseBtn').onclick=()=>$('helpDialog').close();
 $('helpDialog').addEventListener('click',e=>{if(e.target===$('helpDialog'))$('helpDialog').close();});
 $('logsDrawer').addEventListener('toggle',()=>{if($('logsDrawer').open)renderLogs(true);});
 $('copyLogs').onclick=async e=>{
  e.preventDefault();e.stopPropagation();
  const txt=formatBatchJson(),btn=$('copyLogs');
  try{await navigator.clipboard.writeText(txt);btn.textContent='已复制 ✓';setTimeout(()=>{btn.textContent='复制 JSON';},1500);message('已复制本批运行代码（JSON）。');}
  catch{prompt('请 Ctrl+C 复制运行代码：',txt);}
 };
 $('startBtn').onclick=run(startBatch);
 $('stopBtn').onclick=requestCouponStop;
 window.addEventListener('beforeunload',e=>{if(busy){e.preventDefault();e.returnValue='';}});
}

async function init(){
 try{
  const saved=await chrome.storage?.local?.get([STATE_KEY,...OLD_KEYS,PROFILES_KEY]);
  if(saved?.[PROFILES_KEY]&&typeof saved[PROFILES_KEY]==='object')shopProfiles=saved[PROFILES_KEY];
  const rawState=saved?.[STATE_KEY]||saved?.[OLD_KEYS[0]]||saved?.[OLD_KEYS[1]];
  if(rawState&&typeof rawState==='object'){
   model.shop=String(rawState.shop||'');
   model.inlineDraft=String(rawState.inlineDraft||'');
   model.config=CouponCore.normalizeConfig(rawState.config||{});
   if(Array.isArray(rawState.rows)){
    model.rows=rawState.rows.map(r=>{
     const next={id:r.id||crypto.randomUUID(),productId:String(r.productId||''),customCredit:String(r.customCredit||''),status:r.status||'queued',selected:r.selected!==false,couponName:r.couponName||'',message:r.message||'',tabId:r.tabId??null,startedAt:r.startedAt??null,finishedAt:r.finishedAt??null,durationMs:r.durationMs??null};
     if(['opening','filling','submitting'].includes(next.status)){
      next.status='interrupted';next.selected=false;next.message='上次工作台关闭中断，请先核对优惠券管理';
     }
     return next;
    });
   }
  }
 }catch{}
 syncUIFromConfig();
 bindEvents();
 render();
 await detectShop({silent:true});
}

navigator.locks.request('doudian-coupon-workspace',{ifAvailable:true},async lock=>{
 if(!lock){message('另一个抖店优惠券工作台已打开，请回到原页面操作。',true);update();return;}
 ownsWorkspace=true;
 await init();
 await new Promise(()=>{});
}).catch(e=>message(e?.message||String(e),true));
