importScripts('qianchuan/core.js','qianchuan/folders.js');
(function(){
const DEFAULT={version:3,rows:[],historyRows:[],entryUrl:'',dailyCap:'',videoMode:'skip_video',followPages:false,preFillDelaySec:3,workerWindowId:null,running:false,paused:false,activeId:null,batchStartedAt:null,batchEndedAt:null,pausedAt:null,log:[]};
const cloneState=s=>typeof structuredClone==='function'?structuredClone(s):JSON.parse(JSON.stringify(s));
let chain=Promise.resolve(),stateCache=null;
const getState=async()=>{if(stateCache)return cloneState(stateCache);const previous=(await chrome.storage.local.get('state')).state;const s={...DEFAULT,...previous};if(previous&&Number(previous.version||0)<3){s.version=3;s.videoMode='skip_video';s.rows=s.rows.map(r=>({...r,videoMode:'skip_video'}));}stateCache=cloneState(s);return s;};
const put=async s=>{const copy=cloneState(s);stateCache=copy;await chrome.storage.local.set({state:copy});return s;};
chrome.storage?.onChanged?.addListener((changes,area)=>{if(area==='local'&&changes.state)stateCache=null;});
function note(s,text){s.log.unshift({at:new Date().toISOString(),text});s.log=s.log.slice(0,150);}
function setBadge(text,color='#fb2b6d'){try{chrome.action.setBadgeText({text:text||''});if(text)chrome.action.setBadgeBackgroundColor({color});}catch{}}
function notifyUser(title,message){try{if(!chrome.notifications?.create)return;chrome.notifications.create('qc-'+Date.now(),{type:'basic',iconUrl:chrome.runtime.getURL('icons/icon-128.png'),title,message:String(message||'').slice(0,220)});}catch{}}
function clampDelaySec(v){const n=Number(v);if(!Number.isFinite(n))return 3;return Math.max(0,Math.min(30,Math.round(n)));}
async function openWorkerTab(s,url){
  const targetUrl=QCCore.allowedUrl(url);
  let tab=null;
  if(s.followPages===true){
    tab=await chrome.tabs.create({url:targetUrl,active:true});
  }else{
    let win=null;
    if(Number.isInteger(s.workerWindowId))win=await chrome.windows.get(s.workerWindowId).catch(()=>null);
    if(win){
      // Never call state:'normal' or active:true on the background worker window —
      // Windows Chrome can raise the worker window over the user's other Chrome window or apps.
      tab=await chrome.tabs.create({windowId:win.id,url:targetUrl,active:false});
    }else{
      // Never call chrome.windows.update(prevWin.id, { focused: true }) — if the user is in
      // WeChat/Jianying/etc., pulling prevWin back to focused drags Chrome over their current app.
      let created=null;
      try{created=await chrome.windows.create({url:targetUrl,state:'minimized',focused:false});}
      catch{
        try{created=await chrome.windows.create({url:targetUrl,state:'minimized'});}
        catch{created=await chrome.windows.create({url:targetUrl,focused:false});}
      }
      s.workerWindowId=created.id;
      tab=created.tabs?.[0]||null;
      if(!tab)throw Error('未能创建独立后台任务窗口');
    }
  }
  chrome.tabs.update(tab.id,{autoDiscardable:false}).catch(()=>{});
  return tab;
}
function manager(sender){if(SuiteCore.isPage(sender.url,chrome.runtime.getURL('qianchuan/manager.html')))return;throw Error('请从计划工作台执行');}
function content(sender){if(!sender.tab || !sender.url?.startsWith('https://qianchuan.jinritemai.com/'))throw Error('仅限千川页面');}
async function advance(s){
  if(!s.running||s.paused||s.activeId)return s;
  const row=s.rows.find(r=>r.status==='queued'&&(!Array.isArray(s.batchIds)||s.batchIds.includes(r.id)));
  if(!row){s.running=false;s.paused=false;s.batchEndedAt=new Date().toISOString();setBadge('✓','#16a34a');note(s,'本批填写结束，所有计划页已保留。请核对后手动发布。');const batchRows=Array.isArray(s.batchIds)&&s.batchIds.length?s.rows.filter(r=>s.batchIds.includes(r.id)):s.rows;const okCount=batchRows.filter(r=>['ready','waiting_video'].includes(r.status)).length;notifyUser('Izumi Konata · 千川批量完成',`本批已结束：完成 ${okCount}/${batchRows.length} 条，原页面已保留供核对发布。`);return put(s);}
  const nowIso=new Date().toISOString();
  row.status='opening';row.startedAt=nowIso;row.finishedAt=null;row.durationMs=null;row.stepIndex=0;row.stepTotal=8;row.stepLabel='正在打开页面';row.lastProgressAt=nowIso;
  s.activeId=row.id;s.pausedAt=null;s.batchEndedAt=null;row.message=s.followPages===true?'正在打开独立标签页':'正在独立后台窗口打开';await put(s);
  try{
    const tab=await openWorkerTab(s,s.entryUrl);
    row.tabId=tab.id;row.message='页面加载后自动识别';note(s,`打开：${row.planName}`);
  }catch(e){row.status='needs_help';row.message=e.message;row.finishedAt=new Date().toISOString();s.paused=true;s.pausedAt=row.finishedAt;setBadge('!','#d97706');notifyUser('Izumi Konata · 千川需要处理',`${row.planName}：${row.message}`);}
  return put(s);
}
async function handle(m,sender){
  let s=await getState();
  if(m.type==='GET') {if(!sender.url?.startsWith(chrome.runtime.getURL(''))&&!sender.url?.startsWith('https://qianchuan.jinritemai.com/'))throw Error('来源无效');return s;}
  if(m.type==='MANAGER'){content(sender);await SuiteOpen('qianchuan');return {};}
  if(m.type==='DISCOVER_ENTRIES'){
    manager(sender);const tabs=await chrome.tabs.query({url:'https://qianchuan.jinritemai.com/create-ad/overall-product*'});const accounts=new Map();
    for(const tab of tabs){try{const entry=QCCore.creationEntry(tab.url);if(!accounts.has(entry.accountId))accounts.set(entry.accountId,{...entry,tabId:tab.id,tabCount:0});accounts.get(entry.accountId).tabCount++;}catch{}}
    return [...accounts.values()];
  }
  if(m.type==='SAVE_START'){
    manager(sender);const saved=await handle({...m,type:'SAVE'},sender);
    const indices=m.selectedIndices??saved.rows.map((_,i)=>i);
    try{return await handle({type:'START',rowIds:indices.map(i=>saved.rows[i].id)},sender);}catch(e){throw Error('清单已保存，但启动失败：'+e.message);}
  }
  if(m.type==='SAVE'){
    manager(sender);if(s.running||s.activeId)throw Error('请先停止本批再修改清单');
    if(!Array.isArray(m.rows)||!m.rows.length||m.rows.length>200)throw Error('清单需要1到200条计划');
    const indices=m.selectedIndices===undefined?m.rows.map((_,i)=>i):m.selectedIndices;
    if(!Array.isArray(indices)||!indices.length||indices.some(i=>!Number.isInteger(i)||i<0||i>=m.rows.length)||new Set(indices).size!==indices.length)throw Error('请至少勾选一条计划');
    if(m.shared){m={...m,rows:QCCore.sharedRows(m.rows,m.shared),videoMode:m.shared.videoMode==='tag_library'?'tag_library':'skip_video',entryUrl:QCCore.creationEntry(m.entryUrl).url};}
    const v=QCCore.validate(indices.map(i=>m.rows[i]),m.dailyCap);
    s.videoMode=['tag_library','associated_library','manual_upload','folder_upload'].includes(m.videoMode)?m.videoMode:'skip_video';
    if(s.videoMode==='tag_library'&&indices.some(i=>{const tl=QCCore.tagList(m.rows[i].videoTag);return !tl.length||tl.length>100||tl.some(t=>t.length>100);}))throw Error('请先为计划选择至少 1 个视频标签');
    if(s.videoMode==='folder_upload')for(const i of indices){if(!/^[a-f0-9-]{36}$/i.test(m.rows[i].folderKey||''))throw Error(`第${i+1}条计划请先选择视频文件夹`);await QCFolders.list(m.rows[i].folderKey);}
    const oldRows=s.rows;
    let prevEntry='';try{prevEntry=QCCore.creationEntry(s.entryUrl).url;}catch{}
    const nextRows=m.rows.map((raw,i)=>{const chosen=indices.indexOf(i);const r=chosen>=0?v.rows[chosen]:Object.fromEntries(QCCore.columns.map(k=>[k,String(raw[k]??'').trim()]));const previous=m.newBatch===true?null:oldRows.find(x=>x.id===raw.id);const videoTag=QCCore.tagList(raw.videoTag).join('\n');const same=previous&&QCCore.columns.every(k=>String(previous[k]??'').trim()===(k==='title'?QCCore.getTitles(r[k]).join(' || '):String(r[k]??'').trim()))&&previous.videoMode===s.videoMode&&QCCore.sameTags(previous.videoTag,videoTag)&&(!m.shared||prevEntry===m.entryUrl);if(previous&&previous.status!=='queued'){if(!same)throw Error(`第${i+1}条关联以前打开的计划。继续旧计划请打开原页；要用当前内容创建新计划，请点“作为新批次填写”`);return previous;}return {...r,id:previous?.id||crypto.randomUUID(),folderKey:String(raw.folderKey||''),folderLabel:String(raw.folderLabel||''),videoTag,videoTagOptions:QCCore.tagList(raw.videoTagOptions||m.shared?.videoTags||m.shared?.videoTag||videoTag),videoMode:s.videoMode,status:'queued',tabId:null,message:''};});
    if(m.newBatch===true){const history=new Map([...(s.historyRows||[]),...oldRows.filter(r=>r.tabId&&r.status!=='queued').map(r=>({...r,archived:true,archivedAt:new Date().toISOString()}))].map(r=>[r.id,r]));s.historyRows=[...history.values()].slice(-200);note(s,'当前清单另存为新批次，以前打开的计划页保留在历史记录中');}
    s.rows=nextRows;
    s.shared=m.shared?{...QCCore.inferShared(nextRows),videoMode:s.videoMode,videoTags:QCCore.tagList(m.shared.videoTags??m.shared.videoTag),videoTag:QCCore.tagList(m.shared.videoTags??m.shared.videoTag).join('\n')}:null;
    s.dailyCap=String(m.dailyCap||'');s.entryUrl=QCCore.allowedUrl(m.entryUrl);if(typeof m.followPages==='boolean')s.followPages=m.followPages;if(m.preFillDelaySec!==undefined)s.preFillDelaySec=clampDelaySec(m.preFillDelaySec);s.paused=false;s.batchIds=null;s.savedSelectedIds=indices.map(i=>nextRows[i].id);note(s,`已保存${s.rows.length}条，所选${indices.length}条；所选日预算${(indices.reduce((sum,i)=>sum+QCCore.moneyCents(m.rows[i].dailyBudget),0)/100).toFixed(2)}元`);return put(s);
  }
  if(m.type==='SET_FOLLOW_PAGES'){
    manager(sender);s.followPages=m.followPages===true;return put(s);
  }
  if(m.type==='SET_DELAY'){
    manager(sender);s.preFillDelaySec=clampDelaySec(m.preFillDelaySec);return put(s);
  }
  if(m.type==='ENTRY'){
    content(sender);if(s.running||s.activeId)throw Error('请停止批次后再换入口');s.entryUrl=QCCore.creationEntry(sender.tab.url).url;note(s,'已记录当前账户；本批每条计划将独立打开新建页');return put(s);
  }
  if(m.type==='START'){
    manager(sender);QCCore.allowedUrl(s.entryUrl);
    if(s.activeId)throw Error('当前计划待处理，请先在对应页面处理或停止本批');
    const ids=m.rowIds===undefined?s.rows.filter(r=>r.status==='queued').map(r=>r.id):m.rowIds;
    if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!s.rows.some(r=>r.id===id&&r.status==='queued')))throw Error('请勾选尚未填写的计划；已打开的计划请从原页面继续');
    QCCore.validate(s.rows.filter(r=>ids.includes(r.id)),s.dailyCap);if(s.rows.some(r=>ids.includes(r.id)&&r.videoMode==='tag_library'&&!QCCore.tagList(r.videoTag).length))throw Error('请先为每条计划选择至少 1 个视频标签');s.batchIds=ids;s.savedSelectedIds=null;
    s.batchStartedAt=new Date().toISOString();s.batchEndedAt=null;s.pausedAt=null;s.running=true;s.paused=false;setBadge('');note(s,`开始填写所选${ids.length}条，每条一个标签页`);return advance(s);
  }
  if(m.type==='STOP'){
    if(sender.url?.startsWith(chrome.runtime.getURL('')))manager(sender);else content(sender);
    s.running=false;s.paused=true;s.pausedAt=new Date().toISOString();setBadge('');
    const r=s.rows.find(r=>r.id===s.activeId);if(r){r.status='interrupted';r.finishedAt=s.pausedAt;if(r.startedAt)r.durationMs=Math.max(0,Date.now()-Date.parse(r.startedAt));r.message='已停止；检查原标签页，避免重复添加商品';}
    s.activeId=null;note(s,'批次已停止，已打开页面保留');return put(s);
  }
  if(m.type==='CLAIM'){
    content(sender);const r=s.rows.find(r=>r.id===s.activeId&&r.tabId===sender.tab.id);
    if(!r||!s.running||s.paused)return null;
    if(!['opening','filling'].includes(r.status))return null;
    const nowIso=new Date().toISOString();
    r.status='filling';if(!r.startedAt)r.startedAt=nowIso;r.lastProgressAt=nowIso;r.message='正在识别和填写';await put(s);return {row:r,entryUrl:s.entryUrl,preFillDelaySec:clampDelaySec(s.preFillDelaySec)};
  }
  if(m.type==='STEP'){
    content(sender);const r=s.rows.find(r=>r.id===m.id&&r.tabId===sender.tab.id);
    if(!r||s.activeId!==r.id||!s.running||s.paused)return {ok:false};
    const nowIso=new Date().toISOString();
    if(Number.isInteger(m.stepIndex))r.stepIndex=Math.max(0,Math.min(8,m.stepIndex));
    if(Number.isInteger(m.stepTotal))r.stepTotal=Math.max(1,Math.min(20,m.stepTotal));
    if(typeof m.label==='string'&&m.label.trim()){r.stepLabel=m.label.trim().slice(0,120);r.message=r.stepLabel;}
    r.lastProgressAt=nowIso;
    await put(s);return {ok:true};
  }
  if(m.type==='CHECK'){
    content(sender);return {ok: s.running&&!s.paused&&s.activeId===m.id&&s.rows.some(r=>r.id===m.id&&r.tabId===sender.tab.id)};
  }
  if(m.type==='REPORT'){
    content(sender);const r=s.rows.find(r=>r.id===m.id&&r.tabId===sender.tab.id);
    if(!r||s.activeId!==r.id)throw Error('此页面已不在当前执行批次');
    if(!['needs_help','waiting_upload','waiting_titles','waiting_video','ready'].includes(m.status))throw Error('状态无效');
    const nowIso=new Date().toISOString();
    r.status=m.status;r.message=String(m.message||'').slice(0,500);r.lastProgressAt=nowIso;r.finishedAt=nowIso;if(r.startedAt)r.durationMs=Math.max(0,Date.now()-Date.parse(r.startedAt));note(s,`${r.planName}：${r.message}`);
    if(m.status==='ready'||m.status==='waiting_video'){r.stepIndex=8;r.stepTotal=8;r.stepLabel='填写完成';}
    if(m.status==='waiting_titles'||m.status==='needs_help'&&m.diagnostic?.field?.field==='title')r.titleHandoff=true;
    if(m.videoProof&&r.videoMode==='tag_library'&&QCCore.sameTags(m.videoProof.tag,r.videoTag)&&Number.isInteger(m.videoProof.count)&&m.videoProof.count>0&&m.videoProof.count<=500)r.videoProof={tag:r.videoTag,count:m.videoProof.count};
    if(m.diagnostic){try{const data=JSON.stringify(m.diagnostic);if(data.length<=20000)r.diagnostic=JSON.parse(data);}catch{}}
    if(['needs_help','waiting_upload','waiting_titles'].includes(m.status)){s.paused=true;s.pausedAt=nowIso;setBadge('!','#d97706');notifyUser('Izumi Konata · 千川已暂停',`${r.planName}：${r.message}`);return put(s);}
    s.activeId=null;s.paused=false;s.pausedAt=null;await put(s);return advance(s);
  }
  if(m.type==='ROW'){
    content(sender);return s.rows.find(r=>r.tabId===sender.tab.id)||(s.historyRows||[]).find(r=>r.tabId===sender.tab.id)||null;
  }
  if(m.type==='FOLDER_FILES'||m.type==='FOLDER_CHUNK'){
    content(sender);const r=s.rows.find(r=>r.tabId===sender.tab.id&&r.id===s.activeId);
    if(!r||!s.running||s.paused||r.videoMode!=='folder_upload'||!r.folderKey)throw Error('当前页面没有正在执行的文件夹上传任务');
    if(m.type==='FOLDER_FILES')return QCFolders.list(r.folderKey);
    return QCFolders.read(r.folderKey,m.path,m.offset,m.expected);
  }
  if(m.type==='SET_VIDEO_TAG'){
    content(sender);const r=s.rows.find(r=>r.tabId===sender.tab.id);
    if(!r||r.videoMode!=='tag_library'||r.videoProof||!['opening','filling','needs_help','interrupted','skipped'].includes(r.status))throw Error('本页不能再修改视频标签，请核对已添加的素材');
    if(s.activeId&&s.activeId!==r.id)throw Error('请先处理当前正在填写的计划');
    const tags=QCCore.tagList(m.tag),tag=tags.join('\n');if(!tags.length||tags.length>100||tags.some(t=>t.length>100))throw Error('请为本条选择至少 1 个完整视频标签（多个可用逗号分隔）');
    const old=r.videoTag;r.videoTag=tag;
    for(const next of s.rows)if(m.applyToQueued===true&&next.status==='queued'&&(!Array.isArray(s.batchIds)||s.batchIds.includes(next.id)))next.videoTag=tag;
    r.videoTagOptions=QCCore.tagList([...(r.videoTagOptions||QCCore.tagList(old)),...tags]);if(s.shared){s.shared.videoTags=QCCore.tagList([...QCCore.tagList(s.shared.videoTags??s.shared.videoTag),...tags]);s.shared.videoTag=s.shared.videoTags.join('\n');}
    r.status='needs_help';r.message='视频标签已调整，继续在原页选择';r.diagnostic=null;s.running=true;s.paused=true;s.activeId=r.id;
    note(s,`本条视频标签由“${QCCore.tagList(old).join('、')||'未设置'}”改为“${tags.join('、')}”，本页继续，不新开计划`);await put(s);return r;
  }
  if(m.type==='RETRY'){
    content(sender);const r=s.rows.find(r=>r.tabId===sender.tab.id);
    if(!r||!['needs_help','interrupted','waiting_upload','waiting_titles','skipped'].includes(r.status))throw Error('本页没有待继续的计划');
    if(s.activeId&&s.activeId!==r.id)throw Error('请先处理当前正在执行的计划');
    s.activeId=r.id;s.running=true;s.paused=false;s.pausedAt=null;r.status='opening';r.startedAt=new Date().toISOString();r.finishedAt=null;r.durationMs=null;r.lastProgressAt=r.startedAt;setBadge('');await put(s);return r;
  }
  if(m.type==='SKIP'){
    content(sender);const r=s.rows.find(r=>r.tabId===sender.tab.id&&r.id===s.activeId);if(!r)throw Error('本页不是当前待处理计划');
    if(!['needs_help','waiting_upload','waiting_titles'].includes(r.status))throw Error('当前正在填写，请先停止或等待暂停，再处理本条');
    r.lastError=r.message;r.status='skipped';r.finishedAt=new Date().toISOString();if(r.startedAt)r.durationMs=Math.max(0,Date.now()-Date.parse(r.startedAt));r.message='用户跳过，未提交';note(s,`${r.planName}：用户跳过；此前状态：${r.lastError||'无'}`);s.activeId=null;s.paused=false;s.pausedAt=null;s.running=true;setBadge('');await put(s);return advance(s);
  }
  if(m.type==='VIDEO_DATA'){
    content(sender);const r=s.rows.find(r=>r.tabId===sender.tab.id);if(!r)throw Error('没有找到本页计划');
    if(s.running||s.activeId)throw Error('请等批量填表结束，或停止本批后再补视频');
    r.videos=String(m.videos||'').trim();return put(s);
  }
  if(m.type==='VIDEO_DONE'){
    content(sender);const r=s.rows.find(r=>r.tabId===sender.tab.id);if(!r)throw Error('没有找到本页计划');
    if(s.running||s.activeId||!['waiting_video','ready'].includes(r.status))throw Error('请先完成基础字段填写，再核对视频');
    r.status='ready';r.message='基础字段已填，视频已由用户核对；待检查提交';note(s,`${r.planName}：视频已核对`);return put(s);
  }
  if(m.type==='FOCUS'){
    manager(sender);const r=[...s.rows,...(s.historyRows||[])].find(r=>r.id===m.id);if(!r?.tabId)throw Error('此行尚未打开页面');
    try{const tab=await chrome.tabs.update(r.tabId,{active:true});if(tab?.windowId){const win=await chrome.windows.get(tab.windowId).catch(()=>null);await chrome.windows.update(tab.windowId,{...(win?.state==='minimized'?{state:'normal'}:{}),focused:true}).catch(()=>{});}setBadge('');}catch{throw Error('原标签页已关闭；请检查是否保存草稿，工具不会自动重建');}return {};
  }
  throw Error('不支持的操作');
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(!SuiteCore.acceptQianchuan(m,sender,chrome.runtime.getURL(''),chrome.runtime.id))return;
  if(m.type==='SLEEP'){
    try{content(sender);}catch(e){reply({ok:false,error:e.message});return true;}
    const ms=Math.max(0,Math.min(5000,Number(m.ms)||0));
    setTimeout(()=>reply({ok:true,value:{ok:true}}),ms);
    return true;
  }
  const p=chain.then(()=>handle(m,sender));chain=p.catch(()=>{});p.then(v=>reply({ok:true,value:v}),e=>reply({ok:false,error:e.message}));return true;
});

chrome.tabs.onRemoved.addListener(id=>{chain=chain.then(async()=>{const s=await getState();const r=s.rows.find(r=>r.tabId===id);if(r&&s.activeId===r.id){const nowIso=new Date().toISOString();r.status='needs_help';r.finishedAt=nowIso;r.message='标签页已关闭；请先查重，勿直接重建';s.paused=true;s.pausedAt=nowIso;setBadge('!','#d97706');note(s,r.message);notifyUser('Izumi Konata · 千川标签页已关闭',`${r.planName}：标签页已关闭，批次已暂停`);await put(s);}}).catch(()=>{});});
chrome.windows.onRemoved.addListener(winId=>{chain=chain.then(async()=>{const s=await getState();if(s.workerWindowId===winId){s.workerWindowId=null;await put(s);}}).catch(()=>{});});

})();
