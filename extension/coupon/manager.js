'use strict';
const $=id=>document.getElementById(id),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const STATE_KEY='dd_coupon_state_v3',OLD_KEYS=['dd_coupon_state_v2','dd_coupon_state_v1'],PROFILES_KEY='dd_coupon_profiles_v1';
const STATUS_LABELS={queued:'待创建',cleaning:'作废旧优惠中',verifying_risk:'价格风控核对',cleaned:'已清直降/礼金',opening:'打开页面中',filling:'正在填写',submitting:'正在提交',done:'已创建',needs_confirm:'待确认弹窗',error:'需检查',interrupted:'已停止'};
const isEligibleStatus=st=>st==='queued'||st==='cleaned';
const isRunningStatus=st=>['cleaning','verifying_risk','opening','filling','submitting'].includes(st);

let model={
 shop:'',
 config:CouponCore.normalizeConfig({}),
 inlineDraft:'',
 rows:[],
 batchStartedAt:null,
 batchEndedAt:null,
 pausedAt:null
};
let shopProfiles={},busy=false,stopRequested=false,activeTask=null,activeWorkTabId=null,currentPhaseTitle='',workerWindowId=null,bpTimerId=null,ownsWorkspace=false,saveChain=Promise.resolve();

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
 const {credit,useTimeMode,validDays,autoRenew,quantityMode,totalAmount,perUser,invalidateFirst}=CouponCore.normalizeConfig(cfg);
 shopProfiles[key]={credit,useTimeMode,validDays,autoRenew,quantityMode,totalAmount,perUser,invalidateFirst};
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
  invalidateFirst:$('invalidateFirstInput')?$('invalidateFirstInput').checked:model.config.invalidateFirst!==false,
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
 if($('invalidateFirstInput'))$('invalidateFirstInput').checked=c.invalidateFirst!==false;
 $('followPages').checked=c.followPages===true;
}
function ensureAtLeastOneRow(){
 if(!model.rows.length)addProductRow('');
}
function insertProductIds(ids,{anchorRowId=null,replaceAnchor=true,announce=true,sourceLabel='粘贴'}={}){
 if(!Array.isArray(ids)||!ids.length)return 0;
 const effectiveAnchor=replaceAnchor?anchorRowId:null;
 const existing=new Set(model.rows.filter(r=>r.id!==effectiveAnchor&&isEligibleStatus(r.status)&&String(r.productId||'').trim()).map(r=>r.productId.trim()));
 const doneRecent=new Set(model.rows.filter(r=>r.status==='done'&&String(r.productId||'').trim()).map(r=>r.productId.trim()));
 const startIdx=anchorRowId?Math.max(0,model.rows.findIndex(r=>r.id===anchorRowId)):0;
 const orderedEmpty=[
  ...model.rows.slice(startIdx).filter(r=>isEligibleStatus(r.status)&&(!String(r.productId||'').trim()||r.id===effectiveAnchor)),
  ...model.rows.slice(0,startIdx).filter(r=>isEligibleStatus(r.status)&&!String(r.productId||'').trim())
 ];
 let filled=0,added=0,skippedDup=0;
 let insertPos=anchorRowId?startIdx+1:model.rows.length;
 for(const rawId of ids){
  const id=String(rawId||'').trim();
  if(!id)continue;
  if(existing.has(id)||(sourceLabel==='抖店导入'&&doneRecent.has(id))){skippedDup++;continue;}
  existing.add(id);
  if(filled<orderedEmpty.length){
   const targetRow=orderedEmpty[filled];
   targetRow.productId=id;
   targetRow.selected=true;
   const tIdx=model.rows.indexOf(targetRow);
   if(tIdx>=0)insertPos=Math.max(insertPos,tIdx+1);
   filled++;
  }else if(anchorRowId&&insertPos<=model.rows.length){
   addProductRow(id,insertPos);
   insertPos++;
   added++;
  }else{
   addProductRow(id);
   added++;
  }
 }
 model.inlineDraft='';
 const totalAdded=filled+added;
 if(announce){
  message(totalAdded>0
   ?`已${sourceLabel==='抖店导入'?'从抖店带入':'加入'} ${totalAdded} 个商品 ID`+(skippedDup?`（跳过重复/已建 ${skippedDup} 个）`:'')+'。'
   :`这 ${skippedDup} 个商品 ID 已在列表中，无需重复添加。`);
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
async function waitTabReady(tabId,expectedPathPrefix=''){
 const end=Date.now()+25000;
 while(Date.now()<end){
  if(stopRequested)throw Error('已停止，当前页已保留');
  const tab=await chrome.tabs.get(tabId),raw=tab.pendingUrl||tab.url||'';
  if(raw.startsWith('https://fxg.jinritemai.com/')&&tab.status==='complete'&&!tab.pendingUrl){
   if(!expectedPathPrefix)return tab;
   try{if(new URL(tab.url||'').pathname.startsWith(expectedPathPrefix))return tab;}catch{}
  }
  await sleep(150);
 }
 throw Error('抖店页面加载超时，请打开原页检查登录状态');
}
async function installLimitsalesFiberBridge(tabId){
 try{
  await chrome.scripting.executeScript({
   target:{tabId},
   world:'MAIN',
   func:()=>{
    if(window.__ddLimitsalesFiberBridgeInstalled)return;
    window.__ddLimitsalesFiberBridgeInstalled=true;
    const stamp=()=>{
     for(const tr of document.querySelectorAll('tr[data-row-key]')){
      delete tr.dataset.ddCampaignId;
      delete tr.dataset.ddMerchantId;
      delete tr.dataset.ddProductIds;
      delete tr.dataset.ddProductsComplete;
      const fk=Object.keys(tr).find(k=>k.startsWith('__reactFiber'));
      let f=fk?tr[fk]:null;
      for(let i=0;i<15&&f;i++,f=f.return){
       const rec=f.memoizedProps?.record||f.memoizedProps?.data||f.memoizedProps?.row;
       if(rec&&typeof rec==='object'&&(rec.campaign_id||rec.merchant_activity_id)){
        if(rec.campaign_id)tr.dataset.ddCampaignId=String(rec.campaign_id);
        if(rec.merchant_activity_id)tr.dataset.ddMerchantId=String(rec.merchant_activity_id);
        if(Array.isArray(rec.products)){
         const pids=rec.products.map(p=>String(p?.product_id||'').trim()).filter(Boolean);
         tr.dataset.ddProductIds=pids.join(',');
         tr.dataset.ddProductsComplete=Number(rec.product_total)===pids.length&&pids.length>0?'1':'0';
        }
        break;
       }
      }
     }
    };
    document.addEventListener('__dd_stamp_limitsales_fiber',stamp);
    stamp();
   }
  });
 }catch{}
}
async function callPromoClean(tabId,method,args){
 if(method==='invalidateDiscountsByProduct')await installLimitsalesFiberBridge(tabId);
 await chrome.scripting.executeScript({target:{tabId},files:['doudian/core.js','coupon/core.js','coupon/promo-clean.js']});
 const res=await chrome.scripting.executeScript({
  target:{tabId},
  args:[method,args??null],
  func:async(m,a)=>{
   try{return {ok:true,value:await globalThis.DDCouponPromoClean[m](a)};}
   catch(e){return {ok:false,error:e?.message||String(e)};}
  }
 });
 const r=res?.[0]?.result;
 if(r?.ok===false)throw Error(r.error);
 if(r?.ok!==true)throw Error('营销活动页面未返回执行结果，请检查原页');
 return r.value;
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
 if(!globalThis.chrome?.tabs?.query){
  pill.textContent=model.shop?`上次：${model.shop}`:'未检测到抖店页（提交时自动识别）';
  pill.title=pill.textContent;
  pill.className='source-pill';
  return;
 }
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
 const tasks=nonBlankTasks();
 const hasActivity=Boolean(busy||model.batchStartedAt||tasks.some(t=>t.status&&t.status!=='queued'));
 if(!hasActivity||!tasks.length){box.hidden=true;if(bpTimerId){clearInterval(bpTimerId);bpTimerId=null;}return;}
 box.hidden=false;
 const total=tasks.length;
 const doneTasks=tasks.filter(t=>t.status==='done');
 const cleanedOnlyDone=!busy&&tasks.length>0&&tasks.every(t=>t.status==='cleaned'||t.status==='done')&&!tasks.some(t=>t.status==='done');
 const doneCount=cleanedOnlyDone?tasks.filter(t=>t.status==='cleaned').length:doneTasks.length;
 const active=activeTask&&tasks.includes(activeTask)?activeTask:(tasks.find(t=>[...['cleaning','verifying_risk','opening','filling','submitting'],'needs_confirm','error','interrupted'].includes(t.status))||null);
 const isRunning=Boolean(busy&&!stopRequested);
 const isDone=!busy&&(doneTasks.length===total||cleanedOnlyDone)&&!tasks.some(taskNeedsAction);
 const isPaused=!busy&&tasks.some(taskNeedsAction);
 const isQueuedAfterDone=!busy&&!isDone&&!isPaused&&Number.isFinite(model.batchEndedAt)&&doneCount>0;
 const isStopped=!busy&&!isDone&&!isPaused&&!isQueuedAfterDone;
 let partial=0;
 if(active&&active.status!=='done'&&active.status!=='cleaned'){
  partial={cleaning:0.15,verifying_risk:0.25,opening:0.35,filling:0.65,submitting:0.9}[active.status]||0;
 }
 const pct=total?Math.min(100,Math.round(((doneCount+partial)/total)*100)):0;
 const completedPct=total?Math.round((doneCount/total)*100):0;
 box.className='batch-progress '+(isDone||isQueuedAfterDone?'is-done':isPaused||isStopped?'is-paused':'is-running');
 const titleEl=$('bpTitle'),pctEl=$('bpPercent'),fillEl=$('bpFill'),elapsedEl=$('bpElapsed'),rowTimerEl=$('bpRowTimer'),etaEl=$('bpEta'),stepEl=$('bpStep'),focusBtn=$('bpFocusBtn');
 if(isDone)titleEl.textContent=cleanedOnlyDone?`已作废直降与礼金 ${doneCount} / ${total} 条`:`已完成 ${doneCount} / ${total} 张`;
 else if(isQueuedAfterDone)titleEl.textContent=`已完成 ${doneCount} 张 · 新增待建 ${total-doneCount} 条`;
 else if(isPaused){const idx=active?tasks.indexOf(active)+1:0;titleEl.textContent=`已暂停 · ${idx?`第 ${idx} / ${total} 条`:''}${active?STATUS_LABELS[active.status]||'需处理':'需处理'}`;}
 else if(isStopped)titleEl.textContent=`已停止 · 完成 ${doneCount} / ${total}`;
 else titleEl.textContent=currentPhaseTitle||`正在创建 · 完成 ${doneCount} / ${total} 张`;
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
 if(isDone)stepEl.textContent=cleanedOnlyDone?'整批单品直降与新人礼金已作废，且价格风控复核无残留（可直接点「创建并提交」建券）。':'全部商品优惠券已创建并完成价格风控复核，后台窗口已自动关闭。';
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

function nonBlankTasks(){
 return model.rows.filter(t=>String(t.productId||'').trim()!==''||t.status!=='queued');
}
function formatBatchJson(){
 const ver=chrome.runtime?.getManifest?.().version||'1.0.84';
 const tasks=nonBlankTasks();
 return JSON.stringify({
  tool:'doudian_coupon',
  version:ver,
  moduleVersion:'0.1.7',
  exportedAt:new Date().toISOString(),
  shop:model.shop||null,
  batchStartedAt:model.batchStartedAt?new Date(model.batchStartedAt).toISOString():null,
  batchEndedAt:model.batchEndedAt?new Date(model.batchEndedAt).toISOString():null,
  config:model.config,
  summary:{
   total:tasks.length,
   done:tasks.filter(t=>t.status==='done').length,
   cleaned:tasks.filter(t=>t.status==='cleaned').length,
   queued:tasks.filter(t=>rIsQueuedOnly(t)).length,
   needsAction:tasks.filter(taskNeedsAction).length
  },
  tasks:tasks.map((t,i)=>({
   index:i+1,
   productId:t.productId||null,
   couponName:t.couponName||'',
   credit:t.credit||model.config.credit,
   status:t.status,
   durationMs:Number.isFinite(t.durationMs)?t.durationMs:null,
   promoClean:t.promoClean||null,
   riskCheck:t.riskCheck||null,
   message:sanitizeLogText(t.message||'')
  }))
 },null,2);
}
function rIsQueuedOnly(t){return t?.status==='queued';}
function renderLogs(force=false){
 const drawer=$('logsDrawer'),box=$('logs'),tasks=nonBlankTasks();
 if($('logsTitle'))$('logsTitle').textContent=`本批运行代码 (${tasks.length})`;
 if(!box||(!force&&drawer&&!drawer.open))return;
 box.textContent=tasks.length?formatBatchJson():'暂无运行数据。';
}

function addProductRow(productId='',insertIndex=null){
 const pid=String(productId||'').trim();
 const item={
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
 };
 if(Number.isInteger(insertIndex)&&insertIndex>=0&&insertIndex<=model.rows.length)model.rows.splice(insertIndex,0,item);
 else model.rows.push(item);
}

function render(focusRowIdx=null){
 ensureAtLeastOneRow();
 const tbody=$('rows');if(!tbody)return;
 tbody.replaceChildren();
 for(const [i,row] of model.rows.entries()){
  const tr=node('tr');tr.dataset.id=row.id;
  const editable=!busy&&isEligibleStatus(row.status);

  const tdCheck=node('td'),cb=node('input');
  cb.type='checkbox';cb.checked=Boolean(row.selected);cb.disabled=busy||row.status==='done';
  cb.onchange=()=>{row.selected=cb.checked;if(cb.checked&&row.status!=='queued'&&row.status!=='cleaned'&&row.status!=='done'){row.status='queued';row.message='';row.tabId=null;}persist();update();};
  tdCheck.append(cb);

  const tdIdx=node('td',String(i+1),'col-idx');

  const tdPid=node('td'),inpPid=node('input');
  inpPid.type='text';inpPid.inputMode='numeric';inpPid.value=row.productId||'';inpPid.placeholder='';inpPid.disabled=!editable;
  inpPid.dataset.pidInput='1';
  const rawTrim=String(row.productId||'').trim();
  if(rawTrim&&!/^\d{5,40}$/.test(rawTrim))inpPid.classList.add('is-invalid');
  inpPid.oninput=()=>{
   const v=inpPid.value.trim();
   row.productId=v;
   inpPid.classList.toggle('is-invalid',Boolean(v&&!/^\d{5,40}$/.test(v)));
   persist();update();
  };
  inpPid.addEventListener('paste',e=>{
   if(!editable)return;
   const text=e.clipboardData?.getData('text')||'';
   const tokens=text.split(/[\r\n,，;；\s]+/).map(s=>s.trim()).filter(Boolean);
   if(tokens.length>1){
    e.preventDefault();
    try{
     const parsed=CouponCore.parseProductIds(text);
     const curVal=inpPid.value;
     const replaceAnchor=!String(curVal||'').trim()||(inpPid.selectionStart===0&&inpPid.selectionEnd===curVal.length);
     insertProductIds(parsed,{anchorRowId:row.id,replaceAnchor,announce:true,sourceLabel:'粘贴'});
     persist();render();
    }catch(err){message(err.message,true);}
   }else if(tokens.length===1&&/[\r\n\s]/.test(text)){
    e.preventDefault();
    const curVal=inpPid.value;
    const s=Number.isInteger(inpPid.selectionStart)?inpPid.selectionStart:curVal.length;
    const ed=Number.isInteger(inpPid.selectionEnd)?inpPid.selectionEnd:curVal.length;
    const nextVal=(curVal.slice(0,s)+tokens[0]+curVal.slice(ed)).trim();
    inpPid.value=nextVal;
    row.productId=nextVal;
    inpPid.classList.toggle('is-invalid',Boolean(nextVal&&!/^\d{5,40}$/.test(nextVal)));
    persist();update();
   }
  });
  inpPid.addEventListener('keydown',e=>{
   if(e.key==='Enter'&&editable){
    e.preventDefault();
    if(i===model.rows.length-1){
     addProductRow('');
     persist();render(i+1);
    }else{
     const nextInp=tbody.querySelectorAll('input[data-pid-input="1"]')[i+1];
     nextInp?.focus();
    }
   }
  });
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
  if(!busy&&!isEligibleStatus(row.status)){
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
  rmBtn.onclick=()=>{
   if(busy)return;
   model.rows=model.rows.filter(r=>r.id!==row.id);
   ensureAtLeastOneRow();
   persist();render();
  };
  tdRm.append(rmBtn);

  tr.append(tdCheck,tdIdx,tdPid,tdCredit,tdStatus,tdRm);
  tbody.append(tr);
 }
 if(Number.isInteger(focusRowIdx)){
  const targetInp=tbody.querySelectorAll('input[data-pid-input="1"]')[focusRowIdx];
  targetInp?.focus();
 }
 update();
}

function update(){
 for(const el of document.querySelectorAll('[data-edit]'))el.disabled=busy||!ownsWorkspace;
 const nonEmpty=model.rows.filter(r=>String(r.productId||'').trim()!=='');
 const q=model.rows.filter(r=>isEligibleStatus(r.status));
 const qFilled=q.filter(r=>String(r.productId||'').trim()!=='');
 const sel=q.filter(r=>r.selected);
 const selFilled=sel.filter(r=>String(r.productId||'').trim()!=='');
 const hasInvalidSel=selFilled.some(r=>!/^\d{5,40}$/.test(String(r.productId||'').trim()));
 const done=model.rows.filter(r=>r.status==='done').length,err=model.rows.filter(taskNeedsAction).length;
 const effectiveReady=selFilled.length;
 $('countPill').textContent=`${nonEmpty.length} 条`;
 $('tableWrap').hidden=false;
 $('tableControls').hidden=false;
 $('selectAll').checked=q.length>0&&sel.length===q.length;
 $('selectAll').indeterminate=sel.length>0&&sel.length<q.length;
 $('summaryStat').textContent=`已选 ${selFilled.length} / 待建 ${qFilled.length}（已成 ${done}）`;
 $('startBtn').disabled=busy||!ownsWorkspace||hasInvalidSel||effectiveReady===0;
 $('startBtn').textContent=effectiveReady>0?`创建并提交 (${effectiveReady})`:'创建并提交';
 if($('invalidateOnlyBtn')){
  $('invalidateOnlyBtn').disabled=busy||!ownsWorkspace||hasInvalidSel||effectiveReady===0;
  $('invalidateOnlyBtn').textContent=effectiveReady>0?`仅作废直降与礼金 (${effectiveReady})`:'仅作废直降与礼金';
 }
 if($('clearRowsBtn'))$('clearRowsBtn').disabled=busy||!ownsWorkspace||(!nonEmpty.length&&model.rows.length<=1);
 $('runSummary').textContent=busy?(currentPhaseTitle||'正在逐条创建优惠券…'):`待建 ${qFilled.length} · 已成 ${done}`+(err?` · 需查 ${err}`:'');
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
async function ensureWorkerPage(curTab,targetUrl){
 const expectedPath=new URL(targetUrl).pathname;
 if(curTab&&Number.isInteger(curTab.id)){
  const existing=await chrome.tabs.get(curTab.id).catch(()=>null);
  if(existing){
   let samePath=false;
   try{samePath=new URL(existing.url||'').pathname.startsWith(expectedPath)&&existing.status==='complete'&&!existing.pendingUrl;}catch{}
   if(!samePath){
    await chrome.tabs.update(existing.id,{url:targetUrl});
    await waitTabReady(existing.id,expectedPath);
   }
   activeWorkTabId=existing.id;
   return existing;
  }
 }
 const opened=await openWorkerTab(targetUrl,{active:false});
 activeWorkTabId=opened.id;
 await closeOtherWorkerTabs(opened.id,opened.windowId);
 await waitTabReady(opened.id,expectedPath);
 return opened;
}

function lockShopIfEmpty(shop,cfg){
 if(!model.shop&&shop){
  model.shop=shop;
  $('shopPill').textContent=`已锁定：${shop}`;
  $('shopPill').title=shop;
  $('shopPill').className='source-pill is-ok';
  void saveShopProfile(shop,cfg);
 }
}

async function runPromoInvalidationPhase(targets,cfg,{onlyInvalidate=false}={}){
 let workTab=null;
 const invalidatedGiftIds=new Set();
 const invalidatedDiscountIds=new Set();
 const overlays=new Map();
 const hadActivePromo=new Set();
 let totalGiftsInvalidated=0,totalDiscountsInvalidated=0;

 try{
  // Step 1: Query 价格风控 -> 叠加详情 for all targets to extract 新人礼金 IDs & 单品直降 IDs
  currentPhaseTitle=`阶段 1 · 正在价格风控查询叠加详情 (0/${targets.length})…`;
  render();
  workTab=await ensureWorkerPage(workTab,CouponCore.PRICE_RISK_URL);

  for(let i=0;i<targets.length;i++){
   if(stopRequested)throw Error('已停止，当前页已保留');
   const task=targets[i];
   activeTask=task;
   if(!Number.isFinite(task.startedAt))task.startedAt=Date.now();
   delete task.finishedAt;delete task.durationMs;
   task.tabId=workTab.id;
   task.status='cleaning';
   currentPhaseTitle=`阶段 1 · 价格风控查活动 (${i+1}/${targets.length})…`;
   task.message='正在价格风控查询「叠加详情」…';
   await persist();render();

   const ov=await callPromoClean(workTab.id,'inspectProductOverlay',{
    productId:task.productId,
    expectedShop:model.shop||''
   });
   lockShopIfEmpty(ov?.shop,cfg);
   overlays.set(task.productId,ov);
   if(ov.giftIds.length||ov.discountIds.length)hadActivePromo.add(task.productId);
   task.promoClean={
    foundInPriceRisk:ov.found,
    discoveredGiftIds:ov.giftIds,
    discoveredDiscountIds:ov.discountIds,
    existingCouponCount:ov.couponCount||0,
    giftInvalidated:0,
    discountInvalidated:0
   };
   task.message=ov.giftIds.length||ov.discountIds.length
    ?`查到礼金 ${ov.giftIds.length} 个、直降 ${ov.discountIds.length} 个，待统一作废`
    :'当前无叠加的新人礼金/单品直降';
   await persist();render();
  }

  // Step 2: Invalidate unique 新人礼金 activity IDs (deduplicated across batch!)
  const uniqueGiftIds=[...new Set([...overlays.values()].flatMap(o=>o.giftIds))];
  if(uniqueGiftIds.length>0){
   if(stopRequested)throw Error('已停止，当前页已保留');
   workTab=await ensureWorkerPage(workTab,CouponCore.GIFT_HOME_URL);
   for(let gIdx=0;gIdx<uniqueGiftIds.length;gIdx++){
    if(stopRequested)throw Error('已停止，当前页已保留');
    const gid=uniqueGiftIds[gIdx];
    if(invalidatedGiftIds.has(gid))continue;
    const ownerTask=targets.find(t=>(overlays.get(t.productId)?.giftIds||[]).includes(gid))||targets[0];
    activeTask=ownerTask;
    ownerTask.tabId=workTab.id;
    ownerTask.status='cleaning';
    currentPhaseTitle=`阶段 1 · 作废新人礼金 (${gIdx+1}/${uniqueGiftIds.length})…`;
    ownerTask.message=`正在作废新人礼金（ID:${gid}）…`;
    await persist();render();

    const gRes=await callPromoClean(workTab.id,'invalidateGiftById',{
     activityId:gid,
     expectedShop:model.shop||''
    });
    lockShopIfEmpty(gRes?.shop,cfg);
    invalidatedGiftIds.add(gid);
    if(gRes.invalidated)totalGiftsInvalidated++;
    for(const t of targets){
     if((overlays.get(t.productId)?.giftIds||[]).includes(gid)){
      if(t.promoClean&&gRes.invalidated)t.promoClean.giftInvalidated=(t.promoClean.giftInvalidated||0)+1;
      t.message=gRes.invalidated?`已作废新人礼金（ID:${gid}）`:`新人礼金（ID:${gid}）此前已失效，自动跳过`;
     }
    }
    await persist();render();
   }
  }

  // Step 3: Invalidate 单品直降 ONLY for products that explicitly had discountIds in 价格风控 -> 叠加详情 (1A strict rule: never open limitsales if no discountIds!)
  const discountTasks=targets.filter(t=>(overlays.get(t.productId)?.discountIds||[]).length>0);
  if(discountTasks.length>0){
   if(stopRequested)throw Error('已停止，当前页已保留');
   workTab=await ensureWorkerPage(workTab,CouponCore.DISCOUNT_HOME_URL);
   for(let i=0;i<discountTasks.length;i++){
    if(stopRequested)throw Error('已停止，当前页已保留');
    const task=discountTasks[i];
    activeTask=task;
    task.tabId=workTab.id;
    task.status='cleaning';
    currentPhaseTitle=`阶段 1 · 作废单品直降 (${i+1}/${discountTasks.length})…`;
    const ov=overlays.get(task.productId);
    const pendingDiscountIds=(ov?.discountIds||[]).filter(id=>!invalidatedDiscountIds.has(id));
    if(!pendingDiscountIds.length){
     task.message='同批单品直降已随前序商品作废，自动跳过';
     await persist();render();
     continue;
    }
    task.message=`正在精确作废单品直降（活动ID:${pendingDiscountIds.join('、')}）…`;
    await persist();render();

    const dRes=await callPromoClean(workTab.id,'invalidateDiscountsByProduct',{
     productId:task.productId,
     expectedActivityIds:pendingDiscountIds,
     expectedShop:model.shop||''
    });
    lockShopIfEmpty(dRes?.shop,cfg);
    for(const id of (dRes?.invalidatedIds||[]))if(id)invalidatedDiscountIds.add(id);
    if(dRes.invalidatedCount>0){
     totalDiscountsInvalidated+=dRes.invalidatedCount;
     hadActivePromo.add(task.productId);
     if(task.promoClean)task.promoClean.discountInvalidated=dRes.invalidatedCount;
     task.message=`已精确作废单品直降 ${dRes.invalidatedCount} 个（ID:${pendingDiscountIds.join('、')}）`;
    }else{
     task.message=`单品直降（ID:${pendingDiscountIds.join('、')}）此前已失效，自动跳过`;
    }
    await persist();render();
   }
  }

  // Step 4: Pre-coupon fail-closed 价格风控 verification (all targets when onlyInvalidate, else any product that had active promos)
  const verifyTargets=onlyInvalidate?targets:targets.filter(t=>hadActivePromo.has(t.productId));
  if(verifyTargets.length>0){
   if(stopRequested)throw Error('已停止，当前页已保留');
   await sleep(1000);
   workTab=await ensureWorkerPage(workTab,CouponCore.PRICE_RISK_URL);
   for(let i=0;i<verifyTargets.length;i++){
    if(stopRequested)throw Error('已停止，当前页已保留');
    const task=verifyTargets[i];
    activeTask=task;
    task.tabId=workTab.id;
    task.status='verifying_risk';
    currentPhaseTitle=`阶段 1 · 价格风控复核 (${i+1}/${verifyTargets.length})…`;
    task.message='正在回价格风控核对直降与礼金已全部失效…';
    await persist();render();

    let checkOv=await callPromoClean(workTab.id,'inspectProductOverlay',{
     productId:task.productId,
     expectedShop:model.shop||''
    });
    if(checkOv.giftIds.length>0||checkOv.discountIds.length>0){
     await sleep(1800);
     checkOv=await callPromoClean(workTab.id,'inspectProductOverlay',{
      productId:task.productId,
      expectedShop:model.shop||''
     });
    }
    if(checkOv.giftIds.length>0||checkOv.discountIds.length>0){
     const rem=[...checkOv.giftIds.map(x=>`礼金:${x}`),...checkOv.discountIds.map(x=>`直降:${x}`)].join('、');
     throw Error(`价格风控复核发现商品 ${task.productId} 仍残留未失效活动（${rem}），已暂停以免叠加亏本`);
    }
    task.riskCheck={stage:'pre_coupon',clean:true,minPriceText:checkOv.minPriceText||'',riskFlags:checkOv.riskFlags||[]};
    if(onlyInvalidate){
     task.status='cleaned';
     task.selected=true;
     task.tabId=null;
     task.finishedAt=Date.now();
     task.durationMs=Number.isFinite(task.startedAt)?Math.max(0,task.finishedAt-task.startedAt):null;
     task.message=`已清净直降与礼金，价格风控复核通过${checkOv.minPriceText?`（最低到手 ${checkOv.minPriceText}）`:''}`;
    }else{
     task.message='直降与礼金已确认失效，准备创建优惠券…';
    }
    await persist();render();
   }
  }

  return {workTab,totalGiftsInvalidated,totalDiscountsInvalidated};
 }catch(e){
  if(activeTask){
   activeTask.finishedAt=Date.now();
   activeTask.durationMs=Number.isFinite(activeTask.startedAt)?Math.max(0,activeTask.finishedAt-activeTask.startedAt):null;
   activeTask.status=stopRequested?'interrupted':'error';
   activeTask.selected=false;
   activeTask.message=e?.message||String(e);
   if(workTab?.id)activeTask.tabId=workTab.id;
  }
  model.pausedAt=Date.now();
  await persist();render();
  throw e;
 }
}

async function runFinalPriceRiskVerify(doneTargets,cfg,initialTab=null){
 if(!doneTargets.length||stopRequested)return {warnings:[]};
 let workTab=initialTab;
 const warnings=[];
 try{
  await sleep(1000);
  workTab=await ensureWorkerPage(workTab,CouponCore.PRICE_RISK_URL);
  for(let i=0;i<doneTargets.length;i++){
   if(stopRequested)break;
   const task=doneTargets[i];
   activeTask=task;
   currentPhaseTitle=`终检 · 回价格风控核对 (${i+1}/${doneTargets.length})…`;
   const prevMsg=task.message||'已创建';
   task.status='verifying_risk';
   task.message=`${prevMsg} · 正在价格风控终检…`;
   render();

   const ov=await callPromoClean(workTab.id,'inspectProductOverlay',{
    productId:task.productId,
    expectedShop:model.shop||''
   });
   lockShopIfEmpty(ov?.shop,cfg);
   const residual=[...ov.giftIds.map(x=>`礼金:${x}`),...ov.discountIds.map(x=>`直降:${x}`)];
   const riskFlags=ov.riskFlags||[];
   task.riskCheck={
    stage:'post_coupon',
    clean:residual.length===0,
    residual,
    minPriceText:ov.minPriceText||'',
    riskFlags,
    couponCount:ov.couponCount||0
   };
   task.status='done';
   task.tabId=null;
   if(residual.length>0||riskFlags.length>0){
    const warnNote=[residual.length?`残留 ${residual.join('/')}`:'',riskFlags.length?`风控:${riskFlags.join('/')}`:''].filter(Boolean).join('，');
    warnings.push(`商品 ${task.productId}（${warnNote}）`);
    task.message=`${prevMsg} · ⚠ 风控终检：${warnNote}${ov.minPriceText?`（到手 ${ov.minPriceText}）`:''}`;
   }else{
    task.message=`${prevMsg} · 风控终检通过${ov.minPriceText?`（到手 ${ov.minPriceText}）`:''}`;
   }
   await persist();render();
  }
 }finally{
  if(workTab?.id){await closeTabSafe(workTab.id);activeWorkTabId=null;}
 }
 return {warnings};
}

async function startBatch({onlyInvalidate=false}={}){
 if(busy||!ownsWorkspace)return;
 const cfg=readConfigFromUI();
 model.config=cfg;
 if(model.shop)await saveShopProfile(model.shop,cfg);

 // Prune empty placeholder rows before validating targets
 const selectedFilled=model.rows.filter(r=>isEligibleStatus(r.status)&&r.selected&&String(r.productId||'').trim()!=='');
 if(!selectedFilled.length)throw Error('请先在列表中填写要处理的商品 ID');
 model.rows=model.rows.filter(r=>String(r.productId||'').trim()!==''||!isEligibleStatus(r.status));
 const targets=model.rows.filter(r=>isEligibleStatus(r.status)&&r.selected);
 const seenIds=new Set();
 for(const [idx,row] of targets.entries()){
  const pid=String(row.productId||'').trim();
  if(!/^\d{5,40}$/.test(pid))throw Error(`所选第 ${idx+1} 条商品ID格式无效（需为 5～40 位纯数字）`);
  if(seenIds.has(pid))throw Error(`所选清单中商品ID ${pid} 重复，请去重后再开始`);
  seenIds.add(pid);
  row.productId=pid;
  row.credit=row.customCredit!==''?CouponCore.validateCredit(row.customCredit):cfg.credit;
 }

 busy=true;stopRequested=false;currentPhaseTitle='';activeWorkTabId=null;
 model.batchStartedAt=Date.now();delete model.batchEndedAt;delete model.pausedAt;
 await persist();render();

 let deferredCloseTabId=null;
 let cleanResult=null;
 let finalVerifyWarnings=[];
 try{
  if(onlyInvalidate||cfg.invalidateFirst){
   try{
    cleanResult=await runPromoInvalidationPhase(targets,cfg,{onlyInvalidate});
    if(cleanResult?.workTab?.id){
     if(onlyInvalidate){
      await closeTabSafe(cleanResult.workTab.id);
      activeWorkTabId=null;
     }else{
      deferredCloseTabId=cleanResult.workTab.id;
      for(const t of targets)if(t.tabId===deferredCloseTabId)t.tabId=null;
     }
    }
   }catch(e){
    if(!stopRequested){
     notifyUser('作废直降/礼金已暂停',e?.message||String(e));
     message(`作废阶段暂停：${e?.message||String(e)}（尚未创建优惠券，原页已保留供核对）`,true);
     return;
    }
   }
  }

  if(onlyInvalidate){
   if(stopRequested){
    model.pausedAt=Date.now();await persist();render();
    message('已按请求停止作废流程。');
   }else{
    model.batchEndedAt=Date.now();await persist();render();
    const gCnt=cleanResult?.totalGiftsInvalidated||0,dCnt=cleanResult?.totalDiscountsInvalidated||0;
    notifyUser('直降与礼金作废完成',`已核对 ${targets.length} 个商品（作废礼金 ${gCnt} 个、直降 ${dCnt} 个），价格风控复核通过`);
    message(`已完成！共核对 ${targets.length} 个商品（作废新人礼金 ${gCnt} 个、单品直降 ${dCnt} 个），并已回价格风控复核无残留；可直接点「创建并提交」建券。`);
   }
   return;
  }

  for(let i=0;i<targets.length;i++){
   const task=targets[i],isLast=i===targets.length-1;
   if(stopRequested)break;
   activeTask=task;
   currentPhaseTitle=`阶段 2 · 正在创建优惠券 (${i+1}/${targets.length})…`;
   if(!Number.isFinite(task.startedAt))task.startedAt=Date.now();
   delete task.finishedAt;delete task.durationMs;
   task.status='opening';task.message='正在后台打开新建优惠券页面…';
   await persist();render();

   let tab=null;
   try{
    const rowCfg={...cfg,credit:task.credit||cfg.credit};
    tab=await openWorkerTab(CouponCore.CREATE_URL,{active:false});
    activeWorkTabId=tab.id;
    task.tabId=tab.id;
    // Always keep only the newest tab inside our dedicated worker window (never touches user's normal windows).
    if(deferredCloseTabId&&deferredCloseTabId!==tab.id){await closeTabSafe(deferredCloseTabId);deferredCloseTabId=null;}
    await closeOtherWorkerTabs(tab.id,tab.windowId);
    await persist();

    await waitTabReady(tab.id,'/ffa/marketing/coupon');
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
    lockShopIfEmpty(filled?.shop,cfg);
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
    }else if(cfg.invalidateFirst&&!stopRequested){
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

  // Phase 3: Final post-coupon 价格风控 verification ("最后再去价格风控核对一次")
  const doneTargets=targets.filter(t=>t.status==='done');
  if(!stopRequested&&cfg.invalidateFirst&&doneTargets.length>0){
   let keepTab=null;
   if(deferredCloseTabId){
    keepTab=await chrome.tabs.get(deferredCloseTabId).catch(()=>null);
    deferredCloseTabId=null;
   }
   try{
    const finalRes=await runFinalPriceRiskVerify(doneTargets,cfg,keepTab);
    finalVerifyWarnings=finalRes.warnings||[];
   }catch(verifyErr){
    finalVerifyWarnings=[`价格风控终检未完成：${verifyErr?.message||String(verifyErr)}`];
   }
  }
 }finally{
  if(deferredCloseTabId){await closeTabSafe(deferredCloseTabId);deferredCloseTabId=null;}
  activeTask=null;activeWorkTabId=null;currentPhaseTitle='';busy=false;
  render();
 }

 if(stopRequested){
  model.pausedAt=Date.now();await persist();render();
  message('已按请求停止；未提交项不会继续创建。');
 }else{
  model.batchEndedAt=Date.now();await persist();render();
  const doneCount=targets.filter(t=>t.status==='done').length;
  const gCnt=cleanResult?.totalGiftsInvalidated||0,dCnt=cleanResult?.totalDiscountsInvalidated||0;
  const cleanNote=cfg.invalidateFirst?`（前置作废礼金 ${gCnt} 个、直降 ${dCnt} 个，并已完成价格风控终检）`:'';
  if(finalVerifyWarnings.length){
   notifyUser('优惠券已建完 · 请留意风控提示',finalVerifyWarnings.slice(0,2).join('；'));
   message(`已创建 ${doneCount} 张优惠券${cleanNote}，但价格风控终检发现提示：${finalVerifyWarnings.join('；')}`,true);
  }else{
   notifyUser('抖店优惠券创建完成',`已创建 ${doneCount} 张商品优惠券${cleanNote}`);
   message(`已完成！共创建并提交 ${doneCount} 张商品优惠券${cleanNote}（后台窗口已自动关闭）。`);
  }
 }
}

function couponPanelState(tabId){
 const tasks=nonBlankTasks();
 const total=tasks.length;
 const done=tasks.filter(t=>t.status==='done').length;
 const cleanedOnly=!busy&&total>0&&tasks.every(t=>t.status==='cleaned')&&done===0;
 const completedCount=cleanedOnly?total:done;
 const errTask=tasks.find(taskNeedsAction)||null;
 const active=activeTask&&tasks.includes(activeTask)?activeTask:(tasks.find(t=>isRunningStatus(t.status))||errTask||null);
 const isRunning=Boolean(busy&&!stopRequested);
 const isDone=!busy&&total>0&&(done===total||cleanedOnly)&&!errTask;
 const isError=!busy&&Boolean(errTask);
 const mode=isRunning?'running':isError?(errTask.status==='needs_confirm'?'paused':'error'):isDone?'done':'idle';
 const partial=active&&active.status!=='done'&&active.status!=='cleaned'?({cleaning:0.15,verifying_risk:0.25,opening:0.35,filling:0.65,submitting:0.9}[active.status]||0):0;
 const pct=isDone?100:(total?Math.min(100,Math.round(((completedCount+partial)/total)*100)):0);
 const now=Date.now();
 const bStart=Number.isFinite(model.batchStartedAt)?model.batchStartedAt:0;
 const bEnd=isDone&&Number.isFinite(model.batchEndedAt)?model.batchEndedAt:(isError&&Number.isFinite(model.pausedAt)?model.pausedAt:now);
 const elapsedMs=bStart?Math.max(0,bEnd-bStart):0;
 const canResume=!busy&&(tasks.some(t=>isEligibleStatus(t.status)&&t.selected&&String(t.productId||'').trim()!=='')||Boolean(tabId&&tasks.some(t=>t.tabId===tabId&&taskNeedsAction(t))));
 const activeIdx=active?tasks.indexOf(active)+1:0;
 return {
  connected:true,
  busy,
  stopping:busy&&stopRequested,
  mode,
  total,
  done:completedCount,
  pct,
  elapsedMs,
  elapsedText:bStart?formatDuration(elapsedMs):'',
  shop:model.shop||'',
  summary:isDone?(cleanedOnly?`已清直降/礼金 ${total}/${total}`:`已完成 ${done}/${total}`):isRunning?(currentPhaseTitle||`执行中 ${done}/${total}`):isError?`已暂停 ${done}/${total}`:`待建 ${tasks.filter(t=>isEligibleStatus(t.status)).length} · 已成 ${done}`,
  current:active?`第 ${activeIdx} 条（${active.productId||'未填ID'}）`:'',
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
 const tid=activeWorkTabId||activeTask?.tabId;
 if(tid){
  callPage(tid,'cancelFill').catch(()=>{});
  callPromoClean(tid,'cancel').catch(()=>{});
 }
 update();
 message('正在停止… 当前步骤将尽快停下并保留原页。');
}
function resumeCouponFromPanel(tabId){
 if(busy||!ownsWorkspace)return;
 // Only auto-reset pre-submit failures; never blindly recreate a row in needs_confirm (submit may already have succeeded).
 const tabRow=Number.isInteger(tabId)?model.rows.find(t=>t.tabId===tabId&&['error','interrupted'].includes(t.status)):null;
 if(tabRow){tabRow.status='queued';tabRow.selected=true;tabRow.message='';void persist();render();}
 if(!$('startBtn').disabled)run(()=>startBatch({onlyInvalidate:false}))();
}
globalThis.chrome?.runtime?.onMessage?.addListener((msg,sender,reply)=>{
 if(msg?.type!=='coupon-manager'||sender.id!==chrome.runtime.id||sender.tab||!ownsWorkspace)return;
 if(!['status','start','stop','resume'].includes(msg.action))return;
 if(msg.action==='stop')requestCouponStop();
 if(msg.action==='start'&&!$('startBtn').disabled)run(()=>startBatch({onlyInvalidate:false}))();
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
 for(const id of ['creditInput','useTimeMode','validDaysInput','quantityMode','totalAmountInput','perUserSelect','autoRenewInput','invalidateFirstInput','followPages']){
  if($(id))$(id).addEventListener('change',onCfgChange);
 }
 if($('pullDoudianBtn')){
  $('pullDoudianBtn').onclick=run(async()=>{
   if(busy)return;
   const saved=(await chrome.storage?.local?.get('suite_dd_published'))?.suite_dd_published;
   const ids=(Array.isArray(saved?.items)?saved.items:[]).map(x=>String(x?.productId||'').trim()).filter(id=>/^\d{5,40}$/.test(id));
   if(!ids.length)throw Error('暂未找到「抖店相似品」已发布的商品 ID；请先发布商品或补录商品 ID');
   insertProductIds(ids,{announce:true,sourceLabel:'抖店导入'});
   await persist();render();
  });
 }
 if($('pasteBtn')){
  $('pasteBtn').onclick=()=>{
   if(busy)return;
   $('pasteIdsInput').value='';
   $('pasteError').textContent='';
   $('pasteDialog').showModal();
   $('pasteIdsInput').focus();
  };
  $('pasteCloseBtn').onclick=()=>$('pasteDialog').close();
  $('pasteCancelBtn').onclick=()=>$('pasteDialog').close();
  $('pasteDialog').addEventListener('click',e=>{if(e.target===$('pasteDialog'))$('pasteDialog').close();});
  $('pasteApplyBtn').onclick=()=>{
   if(busy)return;
   try{
    const raw=String($('pasteIdsInput').value||'').trim();
    if(!raw)throw Error('请粘贴至少 1 个商品 ID');
    const ids=CouponCore.parseProductIds(raw);
    insertProductIds(ids,{announce:true,sourceLabel:'粘贴'});
    $('pasteDialog').close();
    persist();render();
   }catch(e){$('pasteError').textContent=e.message;}
  };
 }
 $('addRowBtn').onclick=()=>{if(busy)return;addProductRow('');persist();render(model.rows.length-1);};
 $('clearRowsBtn').onclick=()=>{
  const hasFilled=model.rows.some(r=>String(r.productId||'').trim()!==''||r.status!=='queued');
  if(busy||!hasFilled)return;
  if(!confirm('清空当前商品 ID 清单？（已在线上创建的优惠券不受影响）'))return;
  model.rows=[];model.inlineDraft='';
  ensureAtLeastOneRow();
  delete model.batchStartedAt;delete model.batchEndedAt;delete model.pausedAt;
  persist();render();message('已清空商品优惠券清单。');
 };
 $('selectAll').onchange=()=>{
  for(const r of model.rows)if(isEligibleStatus(r.status))r.selected=$('selectAll').checked;
  persist();render();
 };
 if($('invertSelectBtn')){
  $('invertSelectBtn').onclick=()=>{
   if(busy)return;
   for(const r of model.rows)if(isEligibleStatus(r.status))r.selected=!r.selected;
   persist();render();
  };
 }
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
 if($('invalidateOnlyBtn'))$('invalidateOnlyBtn').onclick=run(()=>startBatch({onlyInvalidate:true}));
 $('startBtn').onclick=run(()=>startBatch({onlyInvalidate:false}));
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
     const next={id:r.id||crypto.randomUUID(),productId:String(r.productId||''),customCredit:String(r.customCredit||''),status:r.status||'queued',selected:r.selected!==false,couponName:r.couponName||'',message:r.message||'',tabId:r.tabId??null,startedAt:r.startedAt??null,finishedAt:r.finishedAt??null,durationMs:r.durationMs??null,promoClean:r.promoClean||null,riskCheck:r.riskCheck||null};
     if(isRunningStatus(next.status)){
      next.status='interrupted';next.selected=false;next.message='上次工作台关闭中断，请先核对营销活动或优惠券管理';
     }
     return next;
    });
   }
   if(model.inlineDraft.trim()){
    try{
     const migratedIds=CouponCore.parseProductIds(model.inlineDraft);
     insertProductIds(migratedIds,{announce:false});
     model.inlineDraft='';
     void persist();
    }catch{}
   }
  }
 }catch{}
 ensureAtLeastOneRow();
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
