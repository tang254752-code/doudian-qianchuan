'use strict';
const $=id=>document.getElementById(id),trs=()=>[...$('rows').children];
let state=null,dirty=false,pending=false,draftTimer,entries=[],deletedRows=null,consumedImportId='',uiReady=false,validationExpanded=false;
let accountProfiles={},qcSnapshots=[],savedTagLibrary=[],qcPresets=[],activePresetId='',activeProfileAccountId='',bpTimerId=null;
const draftKey='qc_manager_draft_v140',legacyDraftKey='qc_manager_draft_v130',prefixKey='qc_plan_prefix';
const ACCOUNT_PROFILES_KEY='qc_account_profiles_v1',QC_SNAPSHOTS_KEY='qc_snapshots_v1',SAVED_TAGS_KEY='qc_saved_tags_v1',PRESETS_KEY='qc_presets_v1',ACTIVE_PRESET_KEY='qc_active_preset_v1';
const locked=()=>Boolean(pending||state?.running||state?.activeId);
async function send(type,data={}){const r=await chrome.runtime.sendMessage({type,...data});if(!r?.ok)throw Error(r?.error||'扩展未响应，请重新打开工作台');return r.value;}
function msg(t,error=false){for(const id of ['message','runStatus']){$(id).textContent=t;$(id).className=error?'error':'';}}
const run=fn=>async()=>{try{await fn();}catch(e){msg(e.message,true);}};
function shared(){const tags=QCCore.tagList($('videoTag').value);return {roi:$('sharedRoi').value.trim(),dailyBudget:$('sharedBudget').value.trim(),title:titleEditor.values().join('\n'),videoMode:$('videoMode').value,videoTag:tags.join('\n'),videoTags:tags};}
function setShared(s={}){$('sharedRoi').value=s.roi||'';$('sharedBudget').value=s.dailyBudget||'';titleEditor.set(s.title);$('videoMode').value=s.videoMode||'tag_library';$('videoTag').value=QCCore.tagList(s.videoTags??s.videoTag).join('\n');renderTagPicker();}
function pairs(){return trs().map(tr=>({id:tr.dataset.rowId||'',productId:tr.querySelector('[data-key=productId]').value.trim(),planName:tr.querySelector('[data-key=planName]').value.trim(),videoTag:tr.querySelector('[data-key=videoTag]').value}));}
const selectedIndices=()=>trs().flatMap((tr,i)=>tr.querySelector('[data-select]').checked?[i]:[]);
function signature(s){return JSON.stringify({rows:(s?.rows||[]).map(r=>r.id),entry:s?.entryUrl||'',cap:s?.dailyCap||''});}
function clampDelaySec(v){const n=Number(v);if(!Number.isFinite(n))return 3;return Math.max(0,Math.min(30,Math.round(n)));}
function formatDuration(ms){
 const sec=Math.max(0,Math.floor((Number(ms)||0)/1000));
 const h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60),s=sec%60;
 const pad=n=>String(n).padStart(2,'0');
 return h>0?`${h}:${pad(m)}:${pad(s)}`:`${pad(m)}:${pad(s)}`;
}
function renderBatchProgress(s=state){
 const box=$('batchProgress');if(!box)return;
 const rows=currentBatchRows(s);
 const hasActivity=Boolean(s&&(s.running||s.activeId||s.batchStartedAt||rows.some(r=>r.status&&r.status!=='queued')));
 if(!hasActivity||!rows.length){box.hidden=true;return;}
 box.hidden=false;
 const total=rows.length;
 const doneStatuses=new Set(['ready','waiting_video','skipped']);
 const doneRows=rows.filter(r=>doneStatuses.has(r.status));
 const doneCount=doneRows.length;
 const active=rows.find(r=>r.id===s.activeId)||rows.find(r=>['opening','filling','needs_help','waiting_upload','waiting_titles'].includes(r.status))||null;
 const isPaused=Boolean(s.paused&&active);
 const isDone=!s.running&&!s.activeId&&doneCount===total;
 const isStopped=!s.running&&!s.activeId&&doneCount<total;
 const isRunning=Boolean(s.running&&!s.paused);
 let partial=0;
 if(active&&!doneStatuses.has(active.status)){
  const idx=Number.isFinite(active.stepIndex)?active.stepIndex:0;
  const tot=Number.isFinite(active.stepTotal)&&active.stepTotal>0?active.stepTotal:8;
  partial=Math.max(0,Math.min(0.92,idx/tot));
 }
 const pct=total?Math.min(100,Math.round(((doneCount+partial)/total)*100)):0;
 const completedPct=total?Math.round((doneCount/total)*100):0;
 box.className='batch-progress '+(isDone?'is-done':isPaused||isStopped?'is-paused':'is-running');
 const titleEl=$('bpTitle'),pctEl=$('bpPercent'),fillEl=$('bpFill'),elapsedEl=$('bpElapsed'),rowTimerEl=$('bpRowTimer'),etaEl=$('bpEta'),stepEl=$('bpStep'),focusBtn=$('bpFocusBtn');
 if(isDone)titleEl.textContent=`已完成 ${doneCount} / ${total} 条`;
 else if(isPaused)titleEl.textContent=`已暂停 · 第 ${rows.indexOf(active)+1} / ${total} 条${QCCore.statusLabels[active.status]||'需要处理'}`;
 else if(isStopped)titleEl.textContent=`已停止 · 完成 ${doneCount} / ${total} 条`;
 else titleEl.textContent=`正在填写 · 完成 ${doneCount} / ${total} 条`;
 pctEl.textContent=isRunning&&partial>0&&completedPct!==pct?`完成度 ${completedPct}%（进度 ${pct}%）`:`完成度 ${completedPct}%`;
 fillEl.style.width=`${isDone?100:Math.max(isRunning?3:0,pct)}%`;
 const now=Date.now();
 const batchStart=s.batchStartedAt?Date.parse(s.batchStartedAt):0;
 const batchEnd=isDone&&s.batchEndedAt?Date.parse(s.batchEndedAt):(isPaused&&s.pausedAt?Date.parse(s.pausedAt):now);
 elapsedEl.textContent=`已用 ${formatDuration(batchStart?Math.max(0,batchEnd-batchStart):0)}`;
 if(active&&active.startedAt&&!doneStatuses.has(active.status)){
  const rStart=Date.parse(active.startedAt);
  const rEnd=active.finishedAt?Date.parse(active.finishedAt):now;
  rowTimerEl.hidden=false;
  rowTimerEl.textContent=`本条 ${formatDuration(Math.max(0,rEnd-rStart))}`;
 }else{
  rowTimerEl.hidden=true;
 }
 const timed=doneRows.map(r=>Number(r.durationMs)).filter(n=>Number.isFinite(n)&&n>0);
 const remaining=Math.max(0,total-doneCount);
 if(isRunning&&timed.length>0&&remaining>0){
  const avg=timed.reduce((a,b)=>a+b,0)/timed.length;
  etaEl.hidden=false;
  etaEl.textContent=`预计剩余 ~${formatDuration(avg*remaining)}`;
 }else{
  etaEl.hidden=true;
 }
 if(isDone){
  stepEl.textContent='本批填写已全部完成，原页面已保留供你核对并手动发布。';
 }else if(isPaused&&active){
  const errTxt=active.message||active.stepLabel||QCCore.statusLabels[active.status]||'';
  const stepPrefix=active.stepLabel&&active.message&&!active.message.includes(active.stepLabel)?`${active.stepLabel}：`:'';
  stepEl.textContent=`${active.planName||''}${errTxt?' · '+stepPrefix+errTxt:''}`;
 }else if(active){
  const stepTxt=active.stepLabel||active.message||QCCore.statusLabels[active.status]||'';
  stepEl.textContent=`${active.planName||''}${stepTxt?' · '+stepTxt:''}`;
 }else{
  stepEl.textContent=`已完成 ${doneCount} / ${total} 条，其余待处理。`;
 }
 stepEl.title=stepEl.textContent;
 if(active?.tabId&&!isDone){
  focusBtn.hidden=false;
  focusBtn.onclick=run(()=>send('FOCUS',{id:active.id}));
 }else{
  focusBtn.hidden=true;
  focusBtn.onclick=null;
 }
 // Keep footer status in sync instead of leaving stale "已打开第一条计划"
 if($('runStatus')&&!pending){
  if(isPaused){$('runStatus').textContent=`${titleEl.textContent}：${active.message||''}`;$('runStatus').className='error';}
  else if(isDone){$('runStatus').textContent=`已完成 ${doneCount}/${total} 条（100%），总用时 ${formatDuration(batchStart?Math.max(0,batchEnd-batchStart):0)}。`;$('runStatus').className='';}
  else if(isRunning){$('runStatus').textContent=`进度 ${completedPct}%（${doneCount}/${total}）· ${elapsedEl.textContent} · ${stepEl.textContent}`;$('runStatus').className='';}
 }
 // Update timer interval only when live ticking is needed
 const needTick=isRunning||(isPaused&&Boolean(active?.startedAt&&!active?.finishedAt));
 if(needTick&&!bpTimerId)bpTimerId=setInterval(()=>renderBatchProgress(state),1000);
 else if(!needTick&&bpTimerId){clearInterval(bpTimerId);bpTimerId=null;}
}
async function keepDraft(){
 if(!chrome.storage?.local||locked())return;
 await persistAccountProfile();
 if(!dirty)return;
 await chrome.storage.local.set({[draftKey]:{base:signature(state),rows:pairs(),selected:selectedIndices(),shared:shared(),entryUrl:$('entryUrl').value,dailyCap:$('dailyCap').value,planPrefix:$('planPrefix').value}});
}
function changed(){if(trs().length)deletedRows=null;dirty=true;refresh();clearTimeout(draftTimer);draftTimer=setTimeout(()=>keepDraft().catch(e=>msg('未能保留未保存内容：'+e.message,true)),250);}
function todayDatePrefix(){const d=new Date();return `${d.getMonth()+1}.${d.getDate()}号`;}
function extractPrefixSuffix(raw){const s=String(raw??'').trim(),m=s.match(/^(\d{1,2})\s*[.月/-]\s*(\d{1,2})\s*[号日]\s*/);return m&&Number(m[1])>=1&&Number(m[1])<=12&&Number(m[2])>=1&&Number(m[2])<=31?s.slice(m[0].length).trim():s;}
function buildTodayPrefix(suffix){return todayDatePrefix()+extractPrefixSuffix(suffix);}
function refreshPrefixDate(raw){
 const today=todayDatePrefix(),s=String(raw||'').trim();
 if(!s)return today;
 const m=s.match(/^(\d{1,2})\s*[.月/-]\s*(\d{1,2})\s*[号日]/);
 if(m&&Number(m[1])>=1&&Number(m[1])<=12&&Number(m[2])>=1&&Number(m[2])<=31)return buildTodayPrefix(s);
 return s;
}
function persistSavedTags(){
 savedTagLibrary=QCCore.tagList(savedTagLibrary).slice(0,100);
 return chrome.storage?.local?.set({[SAVED_TAGS_KEY]:savedTagLibrary}).catch(()=>{});
}
function persistPresets(){
 return chrome.storage?.local?.set({[PRESETS_KEY]:qcPresets,[ACTIVE_PRESET_KEY]:activePresetId}).catch(()=>{});
}
function positionTagMenu(){
 const menu=$('tagPickerMenu'),trig=$('tagPickerTrigger');
 if(!menu||!trig||menu.hidden)return;
 const tr=trig.getBoundingClientRect();
 const footer=document.querySelector('.sticky-footer'),fr=footer?.getBoundingClientRect();
 const bottomEdge=fr&&fr.height>0&&fr.top<window.innerHeight?fr.top:window.innerHeight;
 const spaceAbove=Math.max(0,tr.top-14),spaceBelow=Math.max(0,bottomEdge-tr.bottom-14);
 const desired=268;
 const flipUp=spaceBelow<desired&&spaceAbove>spaceBelow;
 menu.classList.toggle('is-up',flipUp);
 const avail=flipUp?spaceAbove:spaceBelow;
 menu.style.maxHeight=Math.max(96,Math.min(desired,Math.floor(avail)))+'px';
}
function openTagMenu(open){
 const menu=$('tagPickerMenu'),trig=$('tagPickerTrigger');
 if(!menu||!trig)return;
 const next=open===undefined?menu.hidden:Boolean(open);
 if(next&&locked())return;
 menu.hidden=!next;
 trig.classList.toggle('is-open',next);
 trig.setAttribute('aria-expanded',String(next));
 if(next)positionTagMenu();
}
function setSelectedVideoTags(tags,{triggerChange=true}={}){
 $('videoTag').value=QCCore.tagList(tags).join('\n');
 renderTagPicker();
 if(triggerChange)changed();
}
function renderTagPicker(){
 const chips=$('tagPickerChips'),menu=$('tagPickerMenu'),trig=$('tagPickerTrigger');
 if(!chips||!menu||!trig)return;
 const busy=locked(),selected=QCCore.tagList($('videoTag').value),selectedSet=new Set(selected);
 trig.classList.toggle('is-disabled',busy);
 chips.replaceChildren();
 if(!selected.length){
  const ph=document.createElement('span');ph.className='tag-picker-placeholder';ph.textContent='请选择视频标签（可单选或多选）';chips.append(ph);
 }else{
  for(const tag of selected){
   const chip=document.createElement('span');chip.className='tag-chip';
   const txt=document.createElement('span');txt.className='tag-chip-text';txt.textContent=tag;txt.title=tag;
   const del=document.createElement('button');del.type='button';del.className='tag-chip-del';del.textContent='×';del.disabled=busy;
   del.title=`取消选中「${tag}」（仍保留在下拉列表中）`;del.setAttribute('aria-label',`取消选中 ${tag}`);
   del.onclick=e=>{e.stopPropagation();if(locked())return;setSelectedVideoTags(selected.filter(x=>x!==tag));};
   chip.append(txt,del);chips.append(chip);
  }
 }
 menu.replaceChildren();
 const allOptions=[...savedTagLibrary,...selected.filter(t=>!savedTagLibrary.includes(t))];
 if(!allOptions.length){
  const empty=document.createElement('div');empty.className='tag-picker-empty';empty.textContent='暂无常用标签，请点右上角「＋ 添加标签」保存';menu.append(empty);
  return;
 }
 for(const tag of allOptions){
  const checked=selectedSet.has(tag);
  const row=document.createElement('div');row.className='tag-opt'+(checked?' is-checked':'');row.setAttribute('role','option');row.setAttribute('aria-selected',String(checked));
  const main=document.createElement('div');main.className='tag-opt-main';
  const box=document.createElement('span');box.className='tag-opt-box';box.textContent='✓';
  const name=document.createElement('span');name.className='tag-opt-name';name.textContent=tag;name.title=tag;
  main.append(box,name);
  row.onclick=()=>{
   if(locked())return;
   const cur=QCCore.tagList($('videoTag').value);
   const next=cur.includes(tag)?cur.filter(x=>x!==tag):[...cur,tag];
   setSelectedVideoTags(next);
  };
  row.append(main);
  if(savedTagLibrary.includes(tag)){
   const rm=document.createElement('button');rm.type='button';rm.className='tag-opt-del';rm.textContent='×';rm.disabled=busy;
   rm.title=`从常用标签库删除「${tag}」`;rm.setAttribute('aria-label',`删除常用标签 ${tag}`);
   rm.onclick=e=>{
    e.stopPropagation();if(locked())return;
    savedTagLibrary=savedTagLibrary.filter(x=>x!==tag);
    void persistSavedTags();
    const cur=QCCore.tagList($('videoTag').value);
    if(cur.includes(tag))setSelectedVideoTags(cur.filter(x=>x!==tag));
    else renderTagPicker();
   };
   row.append(rm);
  }
  menu.append(row);
 }
 if(!menu.hidden)positionTagMenu();
}
function renderPresets(){
 const sel=$('presetSelect'),saveBtn=$('savePreset'),newBtn=$('newPreset'),applyBtn=$('applyPreset'),delBtn=$('deletePreset');
 if(!sel)return;
 const busy=locked();
 if(activePresetId&&!qcPresets.some(p=>p.id===activePresetId))activePresetId='';
 sel.replaceChildren();
 const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=qcPresets.length?`选择预设（共 ${qcPresets.length} 个，自动同步今天日期）…`:'暂无预设，填好参数后点右上角「＋ 存为预设」';
 sel.append(placeholder);
 for(const p of qcPresets){
  const opt=document.createElement('option');opt.value=p.id;
  const parts=[p.name];
  if(p.priceSuffix)parts.push(p.priceSuffix);
  else if(p.videoTags?.length)parts.push(p.videoTags.join('+'));
  opt.textContent=parts.join(' · ');
  sel.append(opt);
 }
 sel.value=activePresetId;
 const hasActive=Boolean(activePresetId);
 if(saveBtn){saveBtn.hidden=!hasActive;saveBtn.disabled=busy;}
 if(applyBtn){applyBtn.hidden=!hasActive;applyBtn.disabled=busy;}
 if(delBtn){delBtn.hidden=!hasActive;delBtn.disabled=busy;}
 if(newBtn)newBtn.disabled=busy;
 sel.disabled=busy||!qcPresets.length;
}
function buildPresetPayload(existingId,name){
 const s=shared(),priceSuffix=extractPrefixSuffix($('planPrefix').value);
 return {id:existingId||crypto.randomUUID(),name:name.trim(),roi:s.roi,dailyBudget:s.dailyBudget,videoMode:s.videoMode,videoTags:s.videoTags,title:s.title,priceSuffix,updatedAt:Date.now()};
}
function applyPresetById(id){
 if(locked())return;
 const p=qcPresets.find(x=>x.id===id);
 if(!p){activePresetId='';void persistPresets();renderPresets();return;}
 activePresetId=p.id;void persistPresets();
 const pTags=QCCore.tagList(p.videoTags);
 if(pTags.some(t=>!savedTagLibrary.includes(t))){savedTagLibrary=QCCore.tagList([...savedTagLibrary,...pTags]);void persistSavedTags();}
 const keepUndo=deletedRows;
 setShared({
  roi:p.roi??$('sharedRoi').value,
  dailyBudget:p.dailyBudget??$('sharedBudget').value,
  title:p.title??shared().title,
  videoMode:p.videoMode||'tag_library',
  videoTags:pTags
 });
 const nextPrefix=buildTodayPrefix(p.priceSuffix||'');
 $('planPrefix').value=nextPrefix;
 chrome.storage?.local?.set({[prefixKey]:nextPrefix}).catch(()=>{});
 if(trs().length&&QCCore.normalizePlanPrefix(nextPrefix))applyPrefixToRows();
 else changed();
 if(keepUndo){deletedRows=keepUndo;refresh();}
 renderPresets();
 msg(`已应用预设「${p.name}」：前缀已同步今日日期（${nextPrefix}），标题/ROI/视频标签已带出，商品清单保持不变。`);
}
function accountIdFromUrl(url){try{return QCCore.creationEntry(url).accountId;}catch{return '';}}
function updateQcSnapshotLabel(){if($('openSnapshots'))$('openSnapshots').textContent=`最近快照 (${qcSnapshots.length})`;}
function persistAccountProfile(){
 const accId=accountIdFromUrl($('entryUrl').value);
 if(!accId||!chrome.storage?.local)return Promise.resolve();
 activeProfileAccountId=accId;
 const s=shared();
 accountProfiles[accId]={roi:s.roi,dailyBudget:s.dailyBudget,dailyCap:$('dailyCap').value.trim(),videoMode:s.videoMode,videoTag:s.videoTag,title:s.title,planPrefix:$('planPrefix').value,preFillDelaySec:clampDelaySec($('preFillDelay')?.value),updatedAt:Date.now()};
 return chrome.storage.local.set({[ACCOUNT_PROFILES_KEY]:accountProfiles}).catch(()=>{});
}
function applyAccountProfileOnSwitch(nextUrl,{announce=true}={}){
 const nextId=accountIdFromUrl(nextUrl);
 if(!nextId||nextId===activeProfileAccountId)return;
 activeProfileAccountId=nextId;
 const prof=accountProfiles[nextId];
 if(prof){
  setShared({
   roi:prof.roi??$('sharedRoi').value,
   dailyBudget:prof.dailyBudget??$('sharedBudget').value,
   title:prof.title||shared().title,
   videoMode:prof.videoMode||$('videoMode').value,
   videoTag:prof.videoTag??$('videoTag').value
  });
  if(prof.dailyCap!==undefined)$('dailyCap').value=prof.dailyCap;
  if(prof.preFillDelaySec!==undefined&&$('preFillDelay'))$('preFillDelay').value=String(clampDelaySec(prof.preFillDelaySec));
  if(typeof prof.planPrefix==='string'&&prof.planPrefix.trim()){
   $('planPrefix').value=refreshPrefixDate(prof.planPrefix);
   if(QCCore.normalizePlanPrefix($('planPrefix').value)&&trs().length)applyPrefixToRows();
  }
  if(announce)msg(`已自动带出账户 ${nextId} 上次保存的参数与前缀。`);
 }else{
  void persistAccountProfile();
 }
}
async function recordQcSnapshot(reason){
 const validRows=pairs().filter(r=>r.productId||r.planName).map(r=>({productId:r.productId,planName:r.planName,videoTag:r.videoTag||''}));
 if(!validRows.length||!chrome.storage?.local)return;
 const s=shared(),entryUrl=canonical($('entryUrl').value),accountId=accountIdFromUrl(entryUrl);
 const snap={id:crypto.randomUUID(),at:Date.now(),reason,accountId,entryUrl,dailyCap:$('dailyCap').value.trim(),planPrefix:$('planPrefix').value,shared:s,rows:validRows};
 const sig=x=>JSON.stringify({acc:x?.accountId||'',roi:x?.shared?.roi||'',b:x?.shared?.dailyBudget||'',rows:(x?.rows||[]).map(r=>[r.productId,r.planName])});
 if(qcSnapshots[0]&&sig(qcSnapshots[0])===sig(snap)){qcSnapshots[0].at=snap.at;qcSnapshots[0].reason=reason;}
 else qcSnapshots=[snap,...qcSnapshots].slice(0,5);
 updateQcSnapshotLabel();
 await chrome.storage.local.set({[QC_SNAPSHOTS_KEY]:qcSnapshots}).catch(()=>{});
}
function renderQcSnapshotDialog(){
 const box=$('snapshotList');if(!box)return;box.replaceChildren();
 if(!qcSnapshots.length){const empty=document.createElement('div');empty.className='snapshot-empty';empty.textContent='暂无历史快照；开始填写、清空或从抖店导入覆盖前会自动保存最近 5 批记录。';box.append(empty);return;}
 for(const snap of qcSnapshots){
  const item=document.createElement('div');item.className='snapshot-item';
  const info=document.createElement('div');info.className='snapshot-info';
  const timeStr=new Date(snap.at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
  const b=document.createElement('b');b.textContent=`${timeStr} · ${snap.reason}（${snap.rows.length} 条）`;
  const meta=document.createElement('span');meta.className='snapshot-meta';
  const sh=snap.shared||{};
  meta.textContent=`账户 ${snap.accountId||'未选'} · ROI ${sh.roi||'-'} · 日预算 ¥${sh.dailyBudget||'-'} · 前缀 ${snap.planPrefix||'-'}`;
  info.append(b,meta);
  const btn=document.createElement('button');btn.type='button';btn.className='btn-secondary';btn.textContent='恢复此批';
  btn.onclick=run(async()=>{
   if(locked())return;
   const prev=hasNonEmptyRows()?trs():null;
   if(prev)await recordQcSnapshot('恢复覆盖前');
   if(snap.shared)setShared(snap.shared);
   if(snap.dailyCap!==undefined)$('dailyCap').value=snap.dailyCap;
   if(snap.entryUrl){$('entryUrl').value=canonical(snap.entryUrl);activeProfileAccountId=accountIdFromUrl($('entryUrl').value);accounts();}
   if(snap.planPrefix)$('planPrefix').value=refreshPrefixDate(snap.planPrefix);
   $('rows').replaceChildren();
   const base=QCCore.normalizePlanPrefix($('planPrefix').value);
   snap.rows.slice(0,200).forEach((r,i)=>addRow({productId:r.productId,planName:base?QCCore.formatPrefixPlanName(base,i):(r.planName||''),videoTag:r.videoTag||''},true));
   $('snapshotDialog').close();
   changed();
   if(prev){deletedRows=prev;$('undoClearRows').textContent='撤销恢复';refresh();}
   msg(`已恢复「${timeStr}」的 ${snap.rows.length} 条千川计划快照。`);
  });
  item.append(info,btn);box.append(item);
 }
}
function addRow(r={},selected=true){
 const tr=document.createElement('tr');tr.dataset.rowId=r.id||'';
 const select=document.createElement('td'),label=document.createElement('label'),check=document.createElement('input'),num=document.createElement('span');check.type='checkbox';check.dataset.select='true';check.checked=selected;num.dataset.rowNumber='true';label.append(check,num);select.append(label);tr.append(select);
 const idCell=document.createElement('td'),idInput=document.createElement('input');idInput.dataset.key='productId';idInput.value=r.productId||'';idInput.setAttribute('aria-label',QCCore.labels.productId);idInput.inputMode='numeric';
 const preview=document.createElement('small');preview.className='plan-preview-tag';preview.dataset.planPreview='true';preview.textContent=r.planName||'';
 idCell.append(idInput,preview);tr.append(idCell);
 const nameCell=document.createElement('td'),nameInput=document.createElement('input');nameCell.hidden=true;nameInput.type='hidden';nameInput.dataset.key='planName';nameInput.value=r.planName||'';nameInput.setAttribute('aria-label',QCCore.labels.planName);nameCell.append(nameInput);tr.append(nameCell);
 const tagCell=document.createElement('td'),tagInput=document.createElement('input');tagCell.hidden=true;tagInput.type='hidden';tagInput.dataset.key='videoTag';tagInput.value=QCCore.tagList(r.videoTag).join('\n');tagInput.setAttribute('aria-label','本条视频标签');tagCell.append(tagInput);tr.append(tagCell);
 const status=document.createElement('td');status.dataset.status='true';status.append(document.createTextNode(QCCore.statusLabels[r.status]||'未保存'));const small=document.createElement('small');small.textContent=r.message||'';status.append(small);if(Number.isFinite(r.durationMs)&&r.durationMs>0){const dur=document.createElement('span');dur.className='row-duration-pill';dur.textContent=formatDuration(r.durationMs);status.append(dur);}if(r.tabId){const b=document.createElement('button');b.textContent='打开本页';b.onclick=run(()=>send('FOCUS',{id:r.id}));status.append(b);}tr.append(status);
 const last=document.createElement('td'),del=document.createElement('button');del.type='button';del.className='row-remove-btn';del.textContent='×';del.title='删除';del.onclick=()=>{if(!locked()){tr.remove();changed();}};last.append(del);tr.append(last);$('rows').append(tr);
}
function syncRowTags(){
 const joined=QCCore.tagList($('videoTag').value).join('\n');
 const heading=$('tagColumn');if(heading)heading.hidden=true;
 for(const tr of trs()){
  const e=tr.querySelector('[data-key=videoTag]');
  e.parentElement.hidden=true;
  e.value=joined;
  const preview=tr.querySelector('[data-plan-preview]'),nameInput=tr.querySelector('[data-key=planName]');
  if(preview&&nameInput)preview.textContent=nameInput.value.trim();
 }
}
function checkList(){
 const rows=pairs(),indices=selectedIndices(),issues=[],s=shared(),names=new Map();let per=0;
 if(!/^\d+(\.\d+)?$/.test(s.roi)||!Number.isFinite(Number(s.roi))||Number(s.roi)<=0)issues.push({id:'sharedRoi',message:'请填写大于0的公共ROI'});
 try{per=QCCore.moneyCents(s.dailyBudget);}catch(e){issues.push({id:'sharedBudget',message:e.message});}
 try{QCCore.validateTitles(s.title);}catch(e){issues.push({id:'sharedTitles',message:e.message});}
 if(s.videoMode==='tag_library'&&(!s.videoTags.length||s.videoTags.length>100||s.videoTags.some(t=>t.length>100)))issues.push({id:'videoTag',message:'请选择至少 1 个视频标签（点“＋ 添加标签”可保存常用标签）'});
 for(const i of indices){const r=rows[i];if(s.videoMode==='tag_library'&&!r.videoTag&&s.videoTags.length)r.videoTag=s.videoTags.join('\n');if(!/^\d{5,40}$/.test(r.productId))issues.push({row:i,key:'productId',message:`第${i+1}条：商品ID需要5到40位数字`});if(!r.planName)issues.push({row:i,key:'planName',message:`第${i+1}条：请填写上方前缀生成计划名称`});else if(r.planName.length>50)issues.push({row:i,key:'planName',message:`第${i+1}条：计划名称不能超过50字`});else if(names.has(r.planName))issues.push({row:i,key:'planName',message:`第${i+1}条：与第${names.get(r.planName)+1}条名称重复，请点“应用前缀”`});else names.set(r.planName,i);}
 if(rows.length>200)issues.push({message:'每批最多200条，请拆分清单'});if(!indices.length)issues.push({message:'请先勾选要填写的计划'});
 const chosenTotal=per*indices.length,total=per*rows.length;
 if($('dailyCap').value.trim()){try{if(chosenTotal>QCCore.moneyCents($('dailyCap').value))issues.push({id:'dailyCap',message:`所选${indices.length}条日预算合计 ¥${(chosenTotal/100).toFixed(2)}，超过本批每日上限。`});}catch{issues.push({id:'dailyCap',message:'本批每日预算上限需要正数，最多两位小数'});}}
 try{QCCore.creationEntry($('entryUrl').value);}catch{issues.unshift({id:'account',message:'请先在Chrome打开千川乘方新建计划页，再点“重新识别”选择账户'});}
 return {rows,indices,issues,chosenTotal,total};
}
function oldRow(r){return state?.rows.find(o=>o.id===r.id);}
function editedOld(r){const old=oldRow(r);if(!old||old.status==='queued')return false;const s=shared();return ['productId','planName'].some(k=>r[k]!==old[k])||['roi','dailyBudget'].some(k=>s[k]!==old[k])||QCCore.getTitles(s.title).join(' || ')!==QCCore.getTitles(old.title).join(' || ')||s.videoMode!==old.videoMode||!QCCore.sameTags(r.videoTag,old.videoTag);}
function needsNewBatch(list){return list.rows.some(editedOld)||list.indices.some(i=>oldRow(list.rows[i])&&oldRow(list.rows[i]).status!=='queued')||Boolean(state?.rows.some(r=>r.status!=='queued')&&state.entryUrl&&$('entryUrl').value!==canonical(state.entryUrl));}
function focusIssue(issue){if(issue.id==='sharedTitles'){titleEditor.focusIssue();return;}if(issue.id==='videoTag'){const t=$('tagPickerTrigger');if(t){t.scrollIntoView({block:'center',behavior:'smooth'});t.focus();openTagMenu(true);}return;}let e=issue.row===undefined?$(issue.id):trs()[issue.row]?.querySelector(`[data-key=${issue.key}]`);if(e&&e.type==='hidden')e=$('planPrefix');if(e){e.scrollIntoView({block:'center',behavior:'smooth'});e.focus();}}
function renderValidationBox({summaryText,issues=[],separate=false}){
 const box=$('validation');box.replaceChildren();
 if(!issues.length&&!separate){box.textContent='✓ 所选计划检查通过，可直接开始填写';box.className='validation-ok';return;}
 box.className='validation-errors';
 const bar=document.createElement('div');bar.className='validation-bar';
 const summary=document.createElement('b');summary.textContent=summaryText;
 const details=document.createElement('div');details.className='validation-details';details.hidden=!validationExpanded;
 const toggle=document.createElement('button');toggle.type='button';toggle.className='validation-toggle';
 toggle.textContent=validationExpanded?'收起 ▲':'查看详情 ▾';
 toggle.onclick=()=>{validationExpanded=!validationExpanded;details.hidden=!validationExpanded;toggle.textContent=validationExpanded?'收起 ▲':'查看详情 ▾';};
 bar.append(summary);if(issues.length)bar.append(toggle);box.append(bar);
 if(issues.length){
  for(const issue of issues.slice(0,7)){const btn=document.createElement('button');btn.type='button';btn.className='issue-link';btn.textContent=issue.message;btn.onclick=()=>focusIssue(issue);details.append(btn);}
  box.append(details);
 }
}
function refresh(){
 syncRowTags();const list=checkList(),n=trs().length,busy=locked();$('count').textContent=n+' 条';$('selectedCount').textContent=`已选 ${list.indices.length} / ${n} 条`;$('selectedTotal').textContent=`所选日预算 ¥${(list.chosenTotal/100).toFixed(2)}`;$('total').textContent=`合计 ¥${(list.total/100).toFixed(2)}`;$('titleCount').textContent=`${QCCore.getTitles(shared().title).length} 条`;titleEditor.setLocked(busy);
 $('selectAll').checked=n>0&&list.indices.length===n;$('selectAll').indeterminate=list.indices.length>0&&list.indices.length<n;
 for(const [i,tr] of trs().entries()){tr.querySelector('[data-row-number]').textContent=i+1;tr.querySelector('[data-select]').setAttribute('aria-label',`选择第${i+1}条计划`);tr.classList.toggle('selected-row',list.indices.includes(i));for(const e of tr.querySelectorAll('input,select,td:last-child button'))e.disabled=busy;for(const e of tr.querySelectorAll('[data-key]')){e.classList.remove('field-error');e.removeAttribute('aria-invalid');}const old=oldRow(list.rows[i]);if(old&&old.status!=='queued')tr.querySelector('[data-status]').firstChild.nodeValue=`原计划：${QCCore.statusLabels[old.status]||old.status}${editedOld(list.rows[i])?' · 内容已修改':''}`;}
 for(const issue of list.issues.slice(0,7)){if(issue.row!==undefined){const e=trs()[issue.row].querySelector(`[data-key=${issue.key}]`);e.classList.add('field-error');e.setAttribute('aria-invalid','true');}}
 const separate=needsNewBatch(list);
 if(list.issues.length)renderValidationBox({summaryText:`⚠ 暂不能开始：还有 ${list.issues.length} 个问题`,issues:list.issues});
 else if(separate&&!busy)renderValidationBox({summaryText:'清单关联已打开的旧计划，请打开原页或点右下角“新建填写”',separate:true});
 else renderValidationBox({summaryText:''});
 for(const id of ['account','discover','entryUrl','dailyCap','sharedRoi','sharedBudget','videoMode','videoTag','preFillDelay','add','paste','import','save','selectAll','invertSelection','numberNames','addTag','tagApply','pullDoudian','planPrefix','applyPrefix','openSnapshots'])$(id).disabled=busy;
 $('clearRows').disabled=busy||!n;$('undoClearRows').hidden=!deletedRows;$('undoClearRows').disabled=busy;
 const showTags=shared().videoMode==='tag_library';
 $('tagActions').hidden=!showTags;$('tagLabel').hidden=!showTags;
 if(!showTags||busy)openTagMenu(false);
 if($('tagPickerTrigger'))$('tagPickerTrigger').classList.toggle('field-error',list.issues.some(iss=>iss.id==='videoTag'));
 renderTagPicker();renderPresets();
 if(busy&&$('tagDialog').open)$('tagDialog').close();
 if(busy&&$('presetDialog')?.open)$('presetDialog').close();
 $('stop').disabled=!Boolean(state?.running||state?.activeId);
 $('start').textContent=`开始填写 (${list.indices.length})`;$('start').disabled=busy||Boolean(list.issues.length)||separate;$('newBatch').hidden=!separate||Boolean(state?.running||state?.activeId);$('newBatch').disabled=busy||Boolean(list.issues.length);$('newBatch').textContent=`新建填写 (${list.indices.length})`;
 return list;
}
function canonical(url){try{return QCCore.creationEntry(url).url;}catch{return '';}}
function accounts(){const value=canonical($('entryUrl').value);$('account').replaceChildren();const empty=document.createElement('option');empty.value='';empty.textContent='请选择投放账户';$('account').append(empty);const choices=[...entries];if(value&&!choices.some(e=>e.url===value))choices.push({...QCCore.creationEntry(value),saved:true});for(const e of choices){const option=document.createElement('option');option.value=e.url;option.textContent=`账户ID：${e.accountId}${e.saved?'（已保存）':`（已打开${e.tabCount}个新建页）`}`;$('account').append(option);}$('account').value=value;}
async function discover(){const found=await send('DISCOVER_ENTRIES');entries=found;const current=canonical($('entryUrl').value);if(!current&&found.length===1){$('entryUrl').value=found[0].url;applyAccountProfileOnSwitch(found[0].url,{announce:false});dirty=true;}accounts();$('entryNote').textContent=found.length>1?'检测到多个账户，请选择本批使用的账户。':found.length===1?'已识别乘方新建页。本批所有计划都使用所选账户，逐条另开页面。':'暂未找到乘方新建页。先在Chrome进入乘方商品的新建计划，再重新识别；也可使用已保存账户。';refresh();}
function sanLog(t){return String(t||'').replace(/([?&](?:token|sign|cookie|auth|ticket|session)=)[^&\s]+/gi,'$1***').trim();}
function currentBatchRows(s){
 const all=Array.isArray(s?.rows)?s.rows:[];
 if(Array.isArray(s?.batchIds)&&s.batchIds.length)return all.filter(r=>s.batchIds.includes(r.id));
 return all;
}
function formatQcBatchJson(s=state){
 const ver=chrome.runtime?.getManifest?.().version||'1.0.36';
 const entryUrl=sanLog(s?.entryUrl||$('entryUrl').value||'');
 const rows=currentBatchRows(s),sh=s?.shared||shared();
 const summary={total:rows.length,queued:0,opening:0,filling:0,ready:0,needs_help:0,waiting_titles:0,waiting_video:0,waiting_upload:0,interrupted:0,skipped:0};
 for(const r of rows){const k=r.status in summary?r.status:'other';summary[k]=(summary[k]||0)+1;}
 const payload={
  tool:'qianchuan',
  version:ver,
  moduleVersion:'1.4.57',
  exportedAt:new Date().toISOString(),
  accountId:accountIdFromUrl(entryUrl)||null,
  entryUrl:entryUrl||null,
  running:Boolean(s?.running),
  paused:Boolean(s?.paused),
  activeId:s?.activeId||null,
  batchStartedAt:s?.batchStartedAt||null,
  batchEndedAt:s?.batchEndedAt||null,
  pausedAt:s?.pausedAt||null,
  config:{
   dailyCap:String(s?.dailyCap??$('dailyCap').value??''),
   roi:String(sh?.roi||''),
   dailyBudget:String(sh?.dailyBudget||''),
   videoMode:sh?.videoMode||s?.videoMode||'skip_video',
   videoTags:QCCore.tagList(sh?.videoTags??sh?.videoTag),
   titleCount:QCCore.getTitles(sh?.title||'').length,
   planPrefix:$('planPrefix')?.value||'',
   preFillDelaySec:clampDelaySec(s?.preFillDelaySec??$('preFillDelay')?.value),
   followPages:Boolean(s?.followPages)
  },
  summary,
  rows:rows.map((r,i)=>({
   index:i+1,
   id:r.id||null,
   productId:r.productId||'',
   planName:r.planName||'',
   videoTag:r.videoTag||'',
   roi:r.roi||'',
   dailyBudget:r.dailyBudget||'',
   status:r.status||'queued',
   statusLabel:QCCore.statusLabels[r.status]||r.status||'queued',
   stepIndex:Number.isFinite(r.stepIndex)?r.stepIndex:null,
   stepTotal:Number.isFinite(r.stepTotal)?r.stepTotal:null,
   stepLabel:r.stepLabel||null,
   startedAt:r.startedAt||null,
   finishedAt:r.finishedAt||null,
   durationMs:Number.isFinite(r.durationMs)?r.durationMs:null,
   message:sanLog(r.message||''),
   lastError:r.lastError?sanLog(r.lastError):null,
   videoProof:r.videoProof||null,
   diagnostic:r.diagnostic||null
  }))
 };
 return JSON.stringify(payload,null,2);
}
function renderQcBatchSnapshot(s,force=false){
 const rows=currentBatchRows(s),drawer=$('logsDrawer');
 if($('logsTitle'))$('logsTitle').textContent=`本批运行代码 (${rows.length})`;
 if(!force&&drawer&&!drawer.open)return;
 const json=formatQcBatchJson(s);
 if($('logs'))$('logs').textContent=rows.length?json:'暂无本批数据。';
}
function keptSelection(nextState){
 const doneIds=new Set((nextState?.rows||[]).filter(r=>r&&r.status!=='queued').map(r=>r.id));
 return trs().map((tr,i)=>({i,id:tr.dataset.rowId,checked:tr.querySelector('[data-select]')?.checked})).filter(x=>x.checked&&!doneIds.has(x.id)).map(x=>x.i);
}
function paint(s,replace=true,selection=null){state=s;$('followPages').checked=s.followPages===true;if($('preFillDelay')&&s.preFillDelaySec!==undefined)$('preFillDelay').value=String(clampDelaySec(s.preFillDelaySec));if(replace){deletedRows=null;$('rows').replaceChildren();const fallbackIds=Array.isArray(s.batchIds)?s.batchIds:Array.isArray(s.savedSelectedIds)?s.savedSelectedIds:null;s.rows.forEach((r,i)=>{const shouldCheck=r.status==='queued'&&(selection?selection.includes(i):fallbackIds?fallbackIds.includes(r.id):true);addRow(r,shouldCheck);});if(!s.rows.length)addRow();setShared(s.shared|| (s.rows.length?QCCore.inferShared(s.rows):{}));$('entryUrl').value=canonical(s.entryUrl);$('dailyCap').value=s.dailyCap||'';dirty=false;accounts();}else{const doneIds=new Set((s.rows||[]).filter(r=>r&&r.status!=='queued').map(r=>r.id));for(const tr of trs())if(doneIds.has(tr.dataset.rowId)){const c=tr.querySelector('[data-select]');if(c)c.checked=false;}}refresh();renderBatchProgress(s);renderQcBatchSnapshot(s);$('history').hidden=!(s.historyRows||[]).length;$('historyRows').replaceChildren();for(const r of (s.historyRows||[]).slice(-50).reverse()){const e=document.createElement('div'),b=document.createElement('button');e.textContent=r.planName+' · '+(QCCore.statusLabels[r.status]||r.status);b.textContent='打开原页';b.onclick=run(()=>send('FOCUS',{id:r.id}));e.append(b);$('historyRows').append(e);}}
function payload(list,newBatch=false){return {rows:list.rows,shared:shared(),selectedIndices:list.indices,dailyCap:$('dailyCap').value,entryUrl:$('entryUrl').value,followPages:$('followPages').checked,preFillDelaySec:clampDelaySec($('preFillDelay')?.value),newBatch};}
async function save(start,newBatch=false){if(locked())throw Error('当前批次正在处理');const list=refresh();if(list.issues.length){focusIssue(list.issues[0]);throw Error(list.issues[0].message);}if(needsNewBatch(list)&&!newBatch)throw Error('清单关联旧计划，请打开原页继续，或点“作为新批次填写”');await persistAccountProfile();if(start)await recordQcSnapshot('开始填写前');pending=true;clearTimeout(draftTimer);msg(start?'正在保存并打开千川页面…':'正在保存…');refresh();try{const batch=await send(start?'SAVE_START':'SAVE',payload(list,newBatch));paint(batch,true,list.indices);if(start&&!batch.rows.find(r=>r.id===batch.activeId)?.tabId)throw Error('尚未打开千川页面，请检查运行记录');await chrome.storage.local.remove(draftKey);msg(start?'已启动本批填写，可在上方进度条查看实时步骤与耗时。':'公共参数和商品清单已保存。');}finally{pending=false;refresh();}}
function download(name,data,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
$('rows').addEventListener('input',changed);$('rows').addEventListener('change',e=>{if(e.target.matches('[data-select],[data-key=videoTag]')){if(e.target.matches('[data-key=videoTag]'))e.target.dataset.savedTag='';changed();}});
$('selectAll').onchange=()=>{for(const tr of trs())tr.querySelector('[data-select]').checked=$('selectAll').checked;changed();};$('invertSelection').onclick=()=>{for(const tr of trs()){const c=tr.querySelector('[data-select]');c.checked=!c.checked;}changed();};
$('add').onclick=()=>{addRow();const base=QCCore.normalizePlanPrefix($('planPrefix').value);if(base)applyPrefixToRows();else changed();};
$('clearRows').onclick=run(async()=>{closePlanMore();if(locked()||!trs().length)return;if(hasNonEmptyRows())await recordQcSnapshot('清空前');deletedRows=trs();$('undoClearRows').textContent='撤销';$('rows').replaceChildren();changed();msg('已清空商品清单（可点“撤销”或在 ··· → 最近快照 找回）。千川原计划和已打开页面不受影响。');});
$('undoClearRows').onclick=()=>{if(locked()||!deletedRows)return;const saved=deletedRows;deletedRows=null;$('rows').replaceChildren(...saved);$('undoClearRows').textContent='撤销';changed();msg('已恢复原商品清单和勾选状态。');};
function applyPrefixToRows({showMessage=false}={}){
 if(locked())return;
 const raw=$('planPrefix').value,base=QCCore.normalizePlanPrefix(raw);
 chrome.storage?.local?.set({[prefixKey]:raw}).catch(()=>{});
 if(!base){if(showMessage)msg('请先在“计划名称统一前缀”填写前缀（例如：12.22号挂脖/39/49/59）',true);return;}
 const rows=trs();if(!rows.length){if(showMessage)msg('请先添加或从抖店带入商品',true);return;}
 const keepUndo=deletedRows;
 rows.forEach((tr,i)=>{tr.querySelector('[data-key=planName]').value=QCCore.formatPrefixPlanName(base,i);});
 changed();if(keepUndo){deletedRows=keepUndo;refresh();}
 if(showMessage)msg(`已按统一前缀生成 ${rows.length} 条计划名称（${QCCore.formatPrefixPlanName(base,0)} ～ ${QCCore.formatPrefixPlanName(base,rows.length-1)}）。`);
}
$('planPrefix').addEventListener('input',()=>{
 if(locked())return;
 chrome.storage?.local?.set({[prefixKey]:$('planPrefix').value}).catch(()=>{});
 if(QCCore.normalizePlanPrefix($('planPrefix').value))applyPrefixToRows();
 else{const keepUndo=deletedRows;changed();if(keepUndo){deletedRows=keepUndo;refresh();}}
});
$('applyPrefix').onclick=()=>applyPrefixToRows({showMessage:true});
function hasNonEmptyRows(){return pairs().some(r=>r.productId||r.planName);}
function applyImportedItems(items,{source='manual'}={}){
 if(locked())throw Error('千川当前批次正在处理，请先停止或等待完成后再带入抖店商品');
 const clean=(Array.isArray(items)?items:[]).map(x=>({productId:String(x?.productId||'').trim(),title:String(x?.title||'').trim()})).filter(x=>/^\d{5,40}$/.test(x.productId)).slice(0,200);
 if(!clean.length)throw Error('暂未找到抖店已发布的商品ID；请先在「抖店相似品」发布商品或补录商品ID');
 const recentCut=Date.now()-12*3600000;
 const doneIds=new Set([
  ...(state?.rows||[]).filter(r=>r&&r.status!=='queued'&&r.tabId).map(r=>String(r.productId||'').trim()),
  ...(state?.historyRows||[]).filter(r=>r&&r.tabId&&(!r.archivedAt||Date.parse(r.archivedAt)>=recentCut)).map(r=>String(r.productId||'').trim())
 ].filter(id=>/^\d{5,40}$/.test(id)));
 const fresh=clean.filter(x=>!doneIds.has(x.productId)),skippedDone=clean.length-fresh.length;
 if(!fresh.length){
  msg(`抖店发来的 ${clean.length} 个商品ID全部已在本批或近12小时千川记录中做过，已自动跳过，未重复导入。`,true);
  return;
 }
 const targetItems=fresh,base=QCCore.normalizePlanPrefix($('planPrefix').value),currentIds=pairs().map(r=>r.productId);
 if(currentIds.length===targetItems.length&&currentIds.every((id,i)=>id===targetItems[i].productId)){
  if(base&&pairs().some(r=>!r.planName))applyPrefixToRows();
  if(source==='manual'&&!base)$('planPrefix').focus();
  msg(base?`当前清单已是抖店这批最新的 ${targetItems.length} 个新商品ID（${QCCore.formatPrefixPlanName(base,0)} 起）${skippedDone?`；已跳过 ${skippedDone} 个千川已做完的旧ID`:''}。`:`当前清单已是抖店这批最新的 ${targetItems.length} 个新商品ID${skippedDone?`（已跳过 ${skippedDone} 个旧ID）`:''}，请在前缀栏补全生成名称。`);
  return;
 }
 const previous=hasNonEmptyRows()?trs():null;
 if(previous)void recordQcSnapshot('导入替换前');
 $('rows').replaceChildren();
 targetItems.forEach((item,i)=>addRow({productId:item.productId,planName:base?QCCore.formatPrefixPlanName(base,i):''},true));
 changed();
 if(previous){deletedRows=previous;$('undoClearRows').textContent='撤销替换';refresh();}
 if(source==='manual'&&!base)$('planPrefix').focus();
 const skipNote=skippedDone?`（已自动过滤 ${skippedDone} 个千川已做完的旧商品ID）`:'';
 msg(base?`已从抖店${source==='auto-promo'?'自动同步':'带入'} ${targetItems.length} 个新商品ID${skipNote}，已生成计划名称（${QCCore.formatPrefixPlanName(base,0)} ～ ${QCCore.formatPrefixPlanName(base,targetItems.length-1)}）${previous?'；可点“撤销替换”恢复上一批清单':''}。`:`已从抖店${source==='auto-promo'?'自动同步':'带入'} ${targetItems.length} 个新商品ID${skipNote}！请在上方「月日+卖价」输入前缀，会自动补 /-01、/-02…`);
}
async function consumeSuiteImport(payload){
 if(!payload?.id||payload.id===consumedImportId||locked())return false;
 consumedImportId=payload.id;
 await chrome.storage.local.remove('suite_qc_import').catch(()=>{});
 applyImportedItems(payload.items,{source:payload.reason==='auto-promo'?'auto-promo':'manual'});
 await keepDraft().catch(()=>{});
 return true;
}
$('pullDoudian').onclick=run(async()=>{const saved=(await chrome.storage.local.get('suite_dd_published')).suite_dd_published;applyImportedItems(saved?.items,{source:'manual'});});
$('addTag').onclick=()=>{if(locked())return;openTagMenu(false);$('newTag').value='';$('tagError').textContent='';$('tagDialog').showModal();$('newTag').focus();};
$('tagCancel').onclick=()=>$('tagDialog').close();
$('tagForm').onsubmit=e=>{
 e.preventDefault();if(locked())return;
 const added=QCCore.tagList($('newTag').value);
 if(!added.length){$('tagError').textContent='请填写至少 1 个标签名称。';return;}
 const mergedLib=QCCore.tagList([...savedTagLibrary,...added]);
 if(mergedLib.length>100||mergedLib.some(t=>t.length>100)){$('tagError').textContent='常用标签最多保存 100 个，每个最多 100 字。';return;}
 const newCount=mergedLib.length-savedTagLibrary.length;
 if(!newCount){$('tagError').textContent='这些标签已在下拉列表中，无需重复保存。';return;}
 savedTagLibrary=mergedLib;void persistSavedTags();
 renderTagPicker();openTagMenu(false);
 $('tagDialog').close();
 msg(`已保存 ${newCount} 个标签到下拉列表（${added.join('、')}），当前已选标签保持不变。`);
};
window.addEventListener('resize',positionTagMenu);
window.addEventListener('scroll',positionTagMenu,{passive:true});
$('tagPickerTrigger').onclick=()=>{if(!locked())openTagMenu();};
$('tagPickerTrigger').onkeydown=e=>{if(locked())return;if(e.key==='Enter'||e.key===' '||e.key==='ArrowDown'){e.preventDefault();openTagMenu(true);}else if(e.key==='Escape')openTagMenu(false);};
$('presetSelect').onchange=()=>$('presetSelect')&&applyPresetById($('presetSelect').value);
if($('applyPreset'))$('applyPreset').onclick=()=>{if(activePresetId)applyPresetById(activePresetId);};
$('newPreset').onclick=()=>{
 if(locked())return;
 const s=shared(),suffix=extractPrefixSuffix($('planPrefix').value),titleCnt=QCCore.getTitles(s.title).length;
 $('presetError').textContent='';
 $('presetSummary').textContent=`将保存：标题 ${titleCnt} 条 · ROI ${s.roi||'未填'} · 日预算 ${s.dailyBudget||'未填'} · 视频标签 ${s.videoTags.join('、')||'未选'} · 卖价后缀 ${suffix||'未填'}（切换时自动同步当天日期）`;
 $('presetName').value=s.videoTags[0]||(suffix?suffix.replace(/\/+$/,''):'');
 $('presetDialog').showModal();$('presetName').focus();$('presetName').select();
};
$('presetCancel').onclick=()=>$('presetDialog').close();
$('presetForm').onsubmit=e=>{
 e.preventDefault();if(locked())return;
 const name=$('presetName').value.trim();
 if(!name||name.length>40){$('presetError').textContent='请填写 1–40 字的预设名称（如：cv8 / 补光灯）。';return;}
 const same=qcPresets.find(p=>p.name===name);
 const next=buildPresetPayload(same?.id,name);
 if(next.videoTags.some(t=>!savedTagLibrary.includes(t))){savedTagLibrary=QCCore.tagList([...savedTagLibrary,...next.videoTags]);void persistSavedTags();}
 if(same)qcPresets=qcPresets.map(p=>p.id===same.id?next:p);
 else qcPresets=[next,...qcPresets].slice(0,50);
 activePresetId=next.id;void persistPresets();
 $('presetDialog').close();renderTagPicker();renderPresets();
 msg(`${same?'已覆盖更新':'已新建'}常用预设「${name}」（下次点选自动同步当天月日，不动商品清单）。`);
};
$('savePreset').onclick=()=>{
 if(locked()||!activePresetId)return;
 const cur=qcPresets.find(p=>p.id===activePresetId);if(!cur)return;
 const updated=buildPresetPayload(cur.id,cur.name);
 if(updated.videoTags.some(t=>!savedTagLibrary.includes(t))){savedTagLibrary=QCCore.tagList([...savedTagLibrary,...updated.videoTags]);void persistSavedTags();}
 qcPresets=qcPresets.map(p=>p.id===cur.id?updated:p);
 void persistPresets();renderTagPicker();renderPresets();
 msg(`已将当前标题（${QCCore.getTitles(updated.title).length} 条）、ROI（${updated.roi||'-'}）、标签（${updated.videoTags.join('、')||'无'}）与卖价（${updated.priceSuffix||'无'}）更新到预设「${cur.name}」。`);
};
$('deletePreset').onclick=()=>{
 if(locked()||!activePresetId)return;
 const cur=qcPresets.find(p=>p.id===activePresetId);if(!cur)return;
 if(!confirm(`确定删除常用预设「${cur.name}」吗？（不会清空当前页面已填参数与商品清单）`))return;
 qcPresets=qcPresets.filter(p=>p.id!==cur.id);activePresetId='';
 void persistPresets();renderPresets();
 msg(`已删除预设「${cur.name}」。`);
};
$('paste').onclick=()=>{closePlanMore();$('pasteError').textContent='';$('pasteDialog').showModal();};$('pasteCancel').onclick=()=>$('pasteDialog').close();
function append(rows){if(!rows.length)throw Error('没有读到商品和计划名称');if(pairs().length===1&&!pairs()[0].productId&&!pairs()[0].planName&&!pairs()[0].id)$('rows').replaceChildren();if(trs().length+rows.length>200)throw Error('每批最多200条');const importedTags=rows.flatMap(r=>QCCore.tagList(r.videoTag));if(!QCCore.tagList($('videoTag').value).length&&importedTags.length)setSelectedVideoTags(importedTags,{triggerChange:false});rows.forEach(r=>addRow(r));changed();msg(`已追加${rows.length}条，共用上方参数。`);}
function importText(text){if(text.trim().startsWith('{')){const data=JSON.parse(text);if(!data.shared||!Array.isArray(data.rows))throw Error('请选择本助手导出的公共参数与商品清单');const rows=data.rows.map(r=>({productId:String(r.productId||''),planName:String(r.planName||''),videoTag:String(r.videoTag||'')}));if(rows.some(r=>!/^\d{5,40}$/.test(r.productId)||!r.planName))throw Error('导入文件的商品ID或计划名称不完整');append(rows);setShared(data.shared);if(data.dailyCap!==undefined)$('dailyCap').value=String(data.dailyCap);changed();msg('已追加商品并恢复本批公共参数，请核对账户后开始。');}else append(QCCore.parsePairs(text));}
function closePlanMore(){const menu=$('planMoreMenu'),btn=$('planMoreBtn');if(menu&&btn){menu.hidden=true;btn.setAttribute('aria-expanded','false');}}
$('planMoreBtn').onclick=e=>{e.stopPropagation();const open=$('planMoreMenu').hidden;$('planMoreMenu').hidden=!open;$('planMoreBtn').setAttribute('aria-expanded',String(open));};
document.addEventListener('click',e=>{
 if(!$('planMoreMenu').hidden&&!$('planMoreBtn').closest('.more-wrap').contains(e.target))closePlanMore();
 if($('tagPickerMenu')&&!$('tagPickerMenu').hidden&&!$('tagLabel').contains(e.target))openTagMenu(false);
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){closePlanMore();openTagMenu(false);}});
$('helpBtn').onclick=()=>$('helpDialog').showModal();
$('helpClose').onclick=()=>$('helpDialog').close();
$('openSnapshots').onclick=()=>{closePlanMore();renderQcSnapshotDialog();$('snapshotDialog').showModal();};
$('snapshotClose').onclick=()=>$('snapshotDialog').close();
$('snapshotDialog').addEventListener('click',e=>{if(e.target===$('snapshotDialog'))$('snapshotDialog').close();});
$('pasteApply').onclick=()=>{try{append(QCCore.parsePairs($('pasteText').value));$('pasteDialog').close();$('pasteText').value='';}catch(e){$('pasteError').textContent=e.message;}};$('import').onclick=()=>{closePlanMore();$('file').click();};$('file').onchange=run(async()=>{const f=$('file').files[0];if(f)importText(await f.text());$('file').value='';});
$('numberNames').onclick=run(async()=>{const indices=selectedIndices();if(!indices.length)throw Error('请先勾选计划');for(const i of indices){if(!trs()[i].querySelector('[data-key=planName]').value.trim())throw Error(`第${i+1}条请先填写名称`);}indices.forEach((i,n)=>{const e=trs()[i].querySelector('[data-key=planName]');e.value=e.value.trim().slice(0,47)+'-'+String(n+1).padStart(2,'0');});changed();});
$('discover').onclick=run(discover);$('account').onchange=()=>{$('entryUrl').value=$('account').value;applyAccountProfileOnSwitch($('entryUrl').value);changed();};$('entryUrl').onchange=()=>{accounts();applyAccountProfileOnSwitch($('entryUrl').value);changed();};for(const id of ['entryUrl','dailyCap','sharedRoi','sharedBudget','videoMode','videoTag'])$(id).addEventListener('input',changed);
if($('preFillDelay'))$('preFillDelay').addEventListener('input',()=>{const sec=clampDelaySec($('preFillDelay').value);if(state)state.preFillDelaySec=sec;void persistAccountProfile();if(!locked())void send('SET_DELAY',{preFillDelaySec:sec}).catch(()=>{});});
$('followPages').onchange=run(async()=>{const res=await send('SET_FOLLOW_PAGES',{followPages:$('followPages').checked});state=res;});
$('save').onclick=run(()=>save(false));$('start').onclick=run(()=>save(true));$('newBatch').onclick=run(()=>save(true,true));$('stop').onclick=run(async()=>{const stopped=await send('STOP');paint(stopped,true,keptSelection(stopped));msg('已停止，原标签页保留。请在原页面继续。');});
$('export').onclick=()=>{closePlanMore();download('千川公共参数与商品清单.json',JSON.stringify({shared:shared(),rows:pairs(),entryUrl:$('entryUrl').value,dailyCap:$('dailyCap').value},null,2),'application/json;charset=utf-8');};
$('results').onclick=()=>{closePlanMore();download('千川填写进度.json',JSON.stringify(state,null,2),'application/json;charset=utf-8');};
if($('logsDrawer'))$('logsDrawer').addEventListener('toggle',()=>{if($('logsDrawer').open)renderQcBatchSnapshot(state,true);});
if($('copyLogs'))$('copyLogs').onclick=async e=>{
 e.preventDefault();e.stopPropagation();
 const text=formatQcBatchJson(state),btn=$('copyLogs');
 try{await navigator.clipboard.writeText(text);btn.textContent='已复制 ✓';setTimeout(()=>{btn.textContent='复制 JSON';},1500);msg('已复制本批运行代码（JSON 快照，已脱敏），可直接粘贴发给助手。');}
 catch{prompt('本批运行代码（JSON 快照，请 Ctrl+C 复制）：',text);}
};
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area!=='local')return;
 if(changes.state){
  const nextState=changes.state.newValue;
  paint(nextState,!dirty||nextState.running||Boolean(nextState.activeId),keptSelection(nextState));
 }
 if(uiReady&&changes.suite_qc_import?.newValue)consumeSuiteImport(changes.suite_qc_import.newValue).catch(e=>msg(e.message,true));
});
window.addEventListener('focus',()=>{if(!uiReady||locked())return;chrome.storage.local.get('suite_qc_import').then(r=>{if(r.suite_qc_import)return consumeSuiteImport(r.suite_qc_import);}).catch(()=>{});});
const titleEditor=QCTitleEditor.mount($('sharedTitles'),{onChange:changed});
(async()=>{
 const storedMeta=await chrome.storage.local.get([prefixKey,ACCOUNT_PROFILES_KEY,QC_SNAPSHOTS_KEY,SAVED_TAGS_KEY,PRESETS_KEY,ACTIVE_PRESET_KEY]);
 if(storedMeta?.[ACCOUNT_PROFILES_KEY]&&typeof storedMeta[ACCOUNT_PROFILES_KEY]==='object')accountProfiles=storedMeta[ACCOUNT_PROFILES_KEY];
 if(Array.isArray(storedMeta?.[QC_SNAPSHOTS_KEY]))qcSnapshots=storedMeta[QC_SNAPSHOTS_KEY].slice(0,5);
 if(Array.isArray(storedMeta?.[PRESETS_KEY]))qcPresets=storedMeta[PRESETS_KEY].slice(0,50);
 if(typeof storedMeta?.[ACTIVE_PRESET_KEY]==='string')activePresetId=storedMeta[ACTIVE_PRESET_KEY];
 const hasSavedTagsKey=Array.isArray(storedMeta?.[SAVED_TAGS_KEY]);
 if(hasSavedTagsKey)savedTagLibrary=QCCore.tagList(storedMeta[SAVED_TAGS_KEY]);
 updateQcSnapshotLabel();
 const savedPrefix=storedMeta?.[prefixKey];
 const todayPrefix=todayDatePrefix();
 if(typeof savedPrefix==='string'&&savedPrefix.trim()&&!/^\d{1,2}\.\d{1,2}号$/.test(savedPrefix.trim()))$('planPrefix').value=refreshPrefixDate(savedPrefix);
 else $('planPrefix').value=todayPrefix;
 const s=await send('GET');paint(s);
 if(!s.running&&!s.activeId){
  const d=(await chrome.storage.local.get(draftKey))[draftKey]||(await chrome.storage.local.get(legacyDraftKey))[legacyDraftKey];
  if(d&&d.base===signature(s)&&Array.isArray(d.rows)){
   $('rows').replaceChildren();d.rows.forEach((r,i)=>{const merged={...s.rows.find(o=>o.id===r.id),...r};addRow(merged,(merged.status==='queued'||!merged.status)&&d.selected?.includes(i));});
   setShared(d.shared||QCCore.inferShared(d.rows));$('entryUrl').value=canonical(d.entryUrl);$('dailyCap').value=d.dailyCap||'';
   if(typeof d.planPrefix==='string'&&!$('planPrefix').value)$('planPrefix').value=refreshPrefixDate(d.planPrefix);
   dirty=true;accounts();refresh();msg('已恢复未保存的清单。旧版不同的公共字段会留空，请填一次后再开始；原数据仍保留。');
  }
 }
 activeProfileAccountId=accountIdFromUrl($('entryUrl').value);
 if(!hasSavedTagsKey){
  // One-time migration on upgrade so previously typed tags aren't lost; thereafter user adds/deletes manually.
  const migrated=QCCore.tagList([
   $('videoTag').value,
   ...Object.values(accountProfiles||{}).map(p=>p?.videoTag),
   ...(s?.shared?.videoTags||[])
  ]);
  savedTagLibrary=migrated;
  await persistSavedTags();
 }
 renderTagPicker();renderPresets();
 if(activeProfileAccountId&&!accountProfiles[activeProfileAccountId])await persistAccountProfile();
 uiReady=true;
 const pendingImport=(await chrome.storage.local.get('suite_qc_import')).suite_qc_import;
 if(pendingImport)await consumeSuiteImport(pendingImport);
 await discover();
})().catch(e=>msg(e.message,true));
