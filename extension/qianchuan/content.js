(() => {
 'use strict';
 if(window.top!==window || document.getElementById('qc-plan-helper'))return;
 const fields={planName:{label:'计划名称',aliases:['计划名称','推广计划名称']},roi:{label:'目标ROI',aliases:['目标投产比','支付ROI目标','支付ROI','目标ROI','ROI目标','投产比']},dailyBudget:{label:'日预算',aliases:['每日预算','日预算']},title:{label:'视频标题/创意标题',aliases:['创意标题','视频标题','标题']},productOpen:{label:'添加商品按钮',buttons:['添加商品','选择商品','添加投放商品']},productSearch:{label:'弹窗商品ID搜索框',aliases:['商品ID','商品id','商品名称/ID','商品名称或ID','搜索商品']},productConfirm:{label:'商品弹窗确定按钮',buttons:['确定','确认','完成','确认选择']},videoOpen:{label:'选择已有视频按钮',buttons:['添加视频','选择视频','添加素材','选择素材','素材库']},videoSearch:{label:'弹窗视频搜索框',aliases:['视频ID','素材ID','视频名称','素材名称','搜索视频','搜索素材','视频名称/ID']},videoConfirm:{label:'视频弹窗确定按钮',buttons:['确定','确认','完成','确认选择']}};
 fields.roi.aliases.unshift('综合营销ROI目标','综合营销ROI','净成交ROI目标','净成交ROI');fields.dailyBudget.aliases.unshift('投放日预算');fields.productOpen.buttons.push('继续添加商品');fields.videoConfirm.buttons.push('添加');
 fields.roi.label='综合营销ROI目标';fields.dailyBudget.label='投放日预算';
 fields.productOpen.text=true;fields.productSearch.aliases.push('商品名称/商品ID','请输入商品ID','商品名称或商品ID','搜索商品名称或ID');
 fields.productSearchMode={label:'商品搜索方式下拉框',buttons:['商品名称','商品ID'],text:true};
 fields.productSearchAction={label:'搜索商品按钮或放大镜',buttons:['搜索','查询','查找','搜索商品'],text:true};
 Object.assign(fields,{costControl:{label:'乘方商品 · 控成本投放',buttons:['乘方商品·控成本投放','乘方商品•控成本投放','控成本投放'],text:true},selfMaterial:{label:'自选投放素材',buttons:['自选投放素材'],text:true},materialProduct:{label:'素材区域的选择商品下拉框',buttons:['选择商品','选择商品：'],text:true},videoSource:{label:'视频弹窗来源下拉框',buttons:['来源：抖音号主页素材','来源：本地上传','抖音号主页素材','本地上传'],text:true},localSource:{label:'视频来源本地上传选项',buttons:['本地上传'],text:true},titleOpen:{label:'添加标题按钮',buttons:['添加标题']},titleConfirm:{label:'标题弹窗确定按钮',buttons:['确定','确认','完成','添加']}});
 fields.uploadTab={label:'视频弹窗上传视频页签',buttons:['上传视频'],text:true};
 fields.videoTag={label:'视频标签下拉框',buttons:['标签','标签：请选择'],text:true};
 const wait=ms=>{
   const d=Math.max(0,Number(ms)||0);
   if(!d)return Promise.resolve();
   // Background/minimized Chrome tabs throttle renderer setTimeout to 1000ms+;
   // route delays through the extension service worker when hidden so background runs at full speed.
   if(document.hidden&&typeof lifecycle!=='undefined'&&lifecycle?.check?.()){
     return lifecycle.send({type:'SLEEP',ms:d}).catch(()=>new Promise(r=>setTimeout(r,d)));
   }
   return new Promise(r=>setTimeout(r,d));
 };
 const norm=s=>String(s||'').replace(/[\s：:*＊]/g,'').toLowerCase();
 let activeRow=null,busy=false,calibration=null,profile={},manualProduct=false,stopRequested=false,steps={},stepsRow=null,scopeProof=null,lastFieldDiagnostic=null,lastCheckAt=0,knownRowId=null,lastRowSig='';
 const host=document.createElement('div');host.id='qc-plan-helper';document.documentElement.append(host);const shadow=host.attachShadow({mode:'closed'});
 shadow.innerHTML=`<style>:host{all:initial;position:fixed;right:18px;top:90px;width:296px;z-index:2147483647;font:12.5px/1.5 system-ui,-apple-system,"Microsoft YaHei",sans-serif;color:#0f172a}*{box-sizing:border-box}section{background:rgba(255,255,255,.97);border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 16px 42px rgba(15,23,42,.18),0 2px 6px rgba(15,23,42,.06);overflow:hidden;backdrop-filter:blur(10px)}header{background:#161a24;color:#f8fafc;display:flex;justify-content:space-between;align-items:center;padding:10px 12px;cursor:move;touch-action:none;border-bottom:1px solid rgba(255,255,255,.06)}header b{font-size:13px;font-weight:600;display:flex;align-items:center;gap:6px;white-space:nowrap}header b::before{content:"";width:7px;height:7px;border-radius:99px;background:linear-gradient(135deg,#ec4899,#f43f5e);box-shadow:0 0 8px rgba(244,63,94,.65);flex-shrink:0}header span{display:flex;gap:4px}header button{background:rgba(255,255,255,.08);color:#e2e8f0;border:1px solid rgba(255,255,255,.12);border-radius:6px;padding:2px 7px;margin:0;font-size:12px;line-height:1.4}header button:hover{background:rgba(255,255,255,.18)}button,select,textarea,input{font:inherit}button{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;color:#334155;padding:5px 9px;cursor:pointer;margin:0;font-size:12px;font-weight:500;transition:background .15s,border-color .15s}button:hover:not(:disabled){background:#f1f5f9;border-color:#cbd5e1}button.primary{color:#fff;background:linear-gradient(135deg,#ec4899,#f43f5e);border-color:transparent;box-shadow:0 3px 10px rgba(236,72,153,.26)}button.primary:hover:not(:disabled){filter:brightness(1.06);background:linear-gradient(135deg,#ec4899,#f43f5e)}button.stop{color:#dc2626;border-color:#fecaca;background:#fff}button.stop:hover:not(:disabled){background:#fef2f2;border-color:#fca5a5}button:disabled{opacity:.42;cursor:not-allowed}#body{padding:10px 12px 12px;scrollbar-width:thin}#body::-webkit-scrollbar{width:5px}#body::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:99px}.btn-row{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}.btn-row>button{flex:1 1 auto;text-align:center}#status{white-space:pre-wrap;max-height:140px;overflow:auto;background:#f1f5f9;border-left:3px solid #ec4899;border-radius:7px;padding:7px 9px;margin:6px 0;font-size:12px;color:#1e293b;word-break:break-word}#row{font-size:12.5px;font-weight:600;color:#be123c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}small{display:block;color:#64748b;font-size:11px;margin:4px 0}details{border:1px solid #e2e8f0;background:#f8fafc;border-radius:9px;margin-top:6px;padding:6px 9px}details[open]{background:#fff;border-color:#cbd5e1}summary{cursor:pointer;font-size:12px;font-weight:600;color:#334155;list-style:none;display:flex;align-items:center;justify-content:space-between}summary::-webkit-details-marker{display:none}summary::after{content:"›";color:#94a3b8;font-size:13px;transition:transform .15s}details[open]>summary::after{transform:rotate(90deg)}select,textarea{width:100%;border:1px solid #e2e8f0;border-radius:7px;margin:5px 0;padding:5px 7px;color:#0f172a;background:#fff;font-size:12px}#locate-publish{width:100%;margin-top:6px;background:#f8fafc}#mini{background:#161a24;color:#f8fafc;border:1px solid rgba(255,255,255,.12);display:none;border-radius:99px;padding:7px 14px;font-size:12px;font-weight:600;box-shadow:0 8px 24px rgba(15,23,42,.28)}#mini::before{content:"";display:inline-block;width:6px;height:6px;border-radius:99px;background:linear-gradient(135deg,#ec4899,#f43f5e);margin-right:6px;vertical-align:middle}label{display:block;font-size:11.5px;color:#334155;margin:4px 0}#ack,#scope-ack{width:auto;vertical-align:middle;margin-right:4px}#cal-note{color:#b45309;font-size:11px}#auto-titles{width:100%;margin:4px 0}.ver{font-size:10px;color:#cbd5e1;background:rgba(255,255,255,.1);padding:1px 5px;border-radius:99px;font-weight:500}</style><section id="panel"><header id="drag"><b>千川乘方助手 <span class="ver">1.4.57</span></b><span><button id="min" title="收起">−</button></span></header><div id="body"><div id="row">未关联计划</div><div id="status">就绪，请从工作台开始</div><div class="btn-row"><button id="entry">使用本页账户</button><button id="manager">工作台 ↗</button></div><div class="btn-row"><button id="retry" class="primary">继续本页</button><button id="skip">跳过</button><button id="stop" class="stop">停止</button></div><details id="cal-details"><summary>字段校准</summary><select id="field"></select><div class="btn-row"><button id="pick">点选控件</button><button id="clear">清除校准</button></div><div id="cal-note"></div></details><details><summary>手动确认商品</summary><label><input type="checkbox" id="ack">已核对商品ID一致</label></details><details id="video-details"><summary>补充视频</summary><textarea id="videos" rows="2" placeholder="完整视频ID或文件名，分号分隔"></textarea><div class="btn-row"><button id="video-fill">选择已有视频</button><button id="video-done">继续填标题</button></div></details></div></section><button id="mini">千川助手</button>`;
 const $=id=>shadow.getElementById(id);for(const [k,v] of Object.entries(fields)){const o=document.createElement('option');o.value=k;o.textContent=v.label;$('field').append(o);}
 const scopeLabel=document.createElement('label');scopeLabel.innerHTML='<input type="checkbox" id="scope-ack"> 已核对当前筛选均属本商品';$('video-details').append(scopeLabel);
 const continueVideos=document.createElement('button');continueVideos.textContent='选关联视频';$('video-fill').replaceWith(continueVideos);continueVideos.id='video-fill';
 const locate=document.createElement('button');locate.textContent='定位发布按钮';locate.id='locate-publish';$('video-details').after(locate);
 const progress=document.createElement('div');progress.style.cssText='color:#64748b;font-size:11px;line-height:1.5;margin:2px 0 4px';$('status').after(progress);
 $('video-done').textContent='已加视频，填标题';
 const uploadReady=document.createElement('button');uploadReady.textContent='视频已添加，继续';uploadReady.id='upload-ready';uploadReady.className='primary';$('retry').before(uploadReady);
 let extensionRetired=false;
 const retiredMessage='助手已重新加载，此页旧助手已停用。\n页面已填内容保留，可继续手动处理。请在新打开的工作台停止旧批次。\n要恢复本页助手，先保存或复制未提交内容，再手动刷新本页；刷新可能清空网页草稿。';
 const say=t=>$('status').textContent=extensionRetired?retiredMessage:t;
 const lifecycle=QCContextGuard.create({api:()=>chrome,onInvalidated:retireExtension,onError:e=>say(e.message)}),safeStorage=lifecycle.storage;
 window.addEventListener('message',e=>{
   if(e.source!==window||!e.data||e.data.__qcBgTimer!=='req')return;
   const id=Number(e.data.id),ms=Math.max(0,Math.min(1500,Math.round(Number(e.data.ms)||0)));
   if(!Number.isInteger(id)||!lifecycle.check())return;
   lifecycle.send({type:'SLEEP',ms}).then(()=>window.postMessage({__qcBgTimer:'res',id},'*'),()=>window.postMessage({__qcBgTimer:'res',id},'*'));
 });
 window.postMessage({__qcBgTimer:'ready'},'*');
 function retireExtension(){
   extensionRetired=true;stopRequested=true;activeRow=null;endPick();host.dataset.qcStatus='extension-reloaded';
   window.postMessage({__qcBgTimer:'off'},'*');
   titleCopy.hide();for(const e of shadow.querySelectorAll('button,input,textarea,select'))if(!['min','mini'].includes(e.id)&&e!==dockLeft)e.disabled=true;
   progress.textContent='旧助手已停用 · 页面内容保留';say(retiredMessage);layout.collapsed=false;showWidget();
 }

 async function copyTitle(text){
   try{await navigator.clipboard.writeText(text);return;}catch{}
   const t=document.createElement('textarea');t.value=text;t.style.cssText='position:fixed;left:5px;top:5px;opacity:0';shadow.append(t);t.focus();t.select();let ok=false;try{ok=document.execCommand('copy');}finally{t.remove();}if(!ok)throw Error('复制未成功，请选中标题文字手动复制');
 }
 const titleCopy=QCTitleCopy.mount($('body'),{storage:safeStorage,copy:copyTitle,onDone:finishManualTitles});
 progress.after(titleCopy.panel);$('body').style.maxHeight='calc(100vh - 175px)';$('body').style.overflowY='auto';
 const autoTitles=document.createElement('button');autoTitles.id='auto-titles';autoTitles.className='primary';autoTitles.textContent='继续自动补齐标题';autoTitles.hidden=true;progress.after(autoTitles);
 const tagDetails=document.createElement('details');tagDetails.id='tag-diagnostics';tagDetails.innerHTML='<summary>视频标签</summary><small id="tag-wanted"></small><label><input list="current-video-tags" id="current-video-tag" style="width:100%;font:inherit;padding:5px 7px;border:1px solid #e2e8f0;border-radius:7px;margin-top:4px" placeholder="完整标签名"><datalist id="current-video-tags"></datalist></label><div class="btn-row"><button id="apply-video-tag">应用标签并继续</button><button id="copy-tag-diagnostics">复制诊断</button></div><small id="tag-diag-note"></small>';$('cal-details').before(tagDetails);
 $('copy-tag-diagnostics').onclick=async()=>{try{const r=await send('ROW');const d=QCTagVideos.diagnostic(document,visible,r?.videoTag||'');const previous=lastFieldDiagnostic?.field==='videoTag'?lastFieldDiagnostic:r?.diagnostic?.field?.field==='videoTag'?r.diagnostic.field:null;await copyTitle(JSON.stringify({version:'1.4.57',...d,lastFailure:previous},null,2));$('tag-diag-note').textContent='已复制诊断 JSON';}catch(e){$('tag-diag-note').textContent=e.message;}};
 $('apply-video-tag').onclick=action(async()=>{if(busy)throw Error('当前步骤仍在执行，请等本页停下后修改标签');await send('SET_VIDEO_TAG',{tag:$('current-video-tag').value});delete steps.videos;delete steps.videoProof;activeRow=null;await send('RETRY');await fill();});
 async function send(type,data={}){const r=await lifecycle.send({type,...data});if(!r?.ok)throw Error(r?.error||'扩展未响应');return r.value;}
 function visible(e){if(!e||!e.isConnected||e===host||host.contains(e))return false;const s=getComputedStyle(e);return s.display!=='none'&&s.visibility!=='hidden'&&e.getClientRects().length>0&&e.getAttribute('aria-hidden')!=='true';}
 function inputs(scope=document){return [...scope.querySelectorAll('input:not([type=hidden]):not([type=password]):not([type=checkbox]):not([type=radio]):not([type=file]),textarea,[contenteditable=true]')].filter(e=>visible(e)&&!e.disabled&&!e.readOnly);}
 function hint(e){
   const parts=[e.getAttribute('aria-label'),e.getAttribute('placeholder')];
   const labelled=e.getAttribute('aria-labelledby');if(labelled)for(const id of labelled.split(/\s+/))parts.push(document.getElementById(id)?.textContent);
   if(e.labels)for(const label of e.labels)parts.push(label.textContent);
   for(let p=e.parentElement,depth=0;p&&depth<4;p=p.parentElement,depth++){
     if(p.querySelectorAll('input,textarea,[contenteditable=true]').length>1)break;
     const label=p.querySelector('label,[class*="form-item-label"],[class*="FormItem-label"],[class*="formItemLabel"]');if(label)parts.push(label.textContent);
   }
   return parts.filter(Boolean).join('|').slice(0,350);
 }
 function dangerous(e){return /(立即投放|开始投放|确认投放|提交|发布|充值|保存|创建计划|开启计划|启动|删除|移除)/.test(e.textContent||e.getAttribute('aria-label')||'');}
 function currentKey(){return 'qc_mapping:'+location.origin+location.pathname;}
 async function loadProfile(){profile=(await safeStorage.get(currentKey()))[currentKey()]||{};}
 function mapped(k,scope=document){
   const p=profile[k];if(!p)return null;let a;try{a=[...scope.querySelectorAll(p.selector)].filter(visible);}catch{return null;}
   if(a.length!==1)return null;const e=a[0];if(e.tagName!==p.tag || (e.getAttribute('type')||'')!==p.type)return null;
   if(p.text&&norm(e.textContent)!==p.text)return null;
   if(p.hint&&norm(hint(e))!==p.hint)return null;
   if(e.disabled||e.readOnly||dangerous(e))return null;
   return e;
 }
 function findField(k,scope=document){
   const known=mapped(k,scope);if(known)return known;
   const result=QCPageFields.resolve(k,fields[k].aliases,{scope,visible});if(!result.element)lastFieldDiagnostic={field:k,label:fields[k].label,reason:result.reason,candidates:result.candidates};return result.element;
 }
 function findButton(k,scope=document){const known=mapped(k,scope);if(known)return known;if(k==='titleOpen')return QCTitleFill.openButton(scope,visible);if(k==='videoOpen'){const b=QCMaterialProducts.videoButton(scope,visible);if(b)return QCMaterialProducts.enabled(b)&&!dangerous(b)?b:null;}const labels=fields[k].buttons.map(norm);const found=[...scope.querySelectorAll('button,[role=button],a')].filter(e=>visible(e)&&!e.disabled&&!dangerous(e)&&labels.includes(norm(e.textContent)));return found.length===1?found[0]:null;}
 function textMatches(labels,scope=document){const set=labels.map(norm);const all=[...scope.querySelectorAll('button,a,label,span,div,h1,h2,h3,h4,p,strong,[role=tab],[role=option],[role=combobox],[role=radio],[role=checkbox]')].filter(e=>visible(e)&&set.includes(norm(e.textContent)));return all.filter(e=>!all.some(x=>x!==e&&e.contains(x)));}
 function control(k,scope=document){const known=mapped(k,scope);if(known)return known;const b=findButton(k,scope);if(b)return b;const a=textMatches(fields[k].buttons,scope);return a.length===1?a[0]:null;}
 function on(e){if(!e)return false;for(let p=e,n=0;p&&n<4;p=p.parentElement,n++){const controls=p.querySelectorAll('input[type=checkbox],input[type=radio],[role=checkbox],[role=radio]');if(controls.length>1)break;if(p.getAttribute('aria-checked')==='true'||p.getAttribute('aria-selected')==='true'||p.checked===true)return true;if(/(?:^|[-_\s])(selected|checked|active)(?:$|[-_\s])/i.test(p.className||''))return true;if(controls.length===1&&p.querySelector('input:checked,[aria-checked=true]'))return true;}return false;}
 function reportStep(label,stepIndex,stepTotal=8){
   if(!activeRow||!lifecycle.check())return;
   let idx=stepIndex,tot=stepTotal;
   if(!Number.isInteger(idx)){const m=String(label||'').match(/^(\d+)\s*\/\s*(\d+)/);if(m){idx=Number(m[1]);tot=Number(m[2]);}}
   lifecycle.send({type:'STEP',id:activeRow.id,label:String(label||''),...(Number.isInteger(idx)?{stepIndex:idx,stepTotal:tot}:{})}).catch(()=>{});
 }
 async function step(k,label,fn){if(steps[k])return;await guard({force:true});say(label);progress.textContent=label;reportStep(label);await fn();steps[k]=true;}
 function popup(){const a=[...document.querySelectorAll('[role=listbox],[role=menu],[class*="select-popup"],[class*="select-dropdown"],[class*="selectDropdown"]')].filter(visible);const small=a.filter(e=>!a.some(x=>x!==e&&e.contains(x)));return small.length===1?small[0]:null;}
 function findConfirmModal(pattern){
   const raw=[...document.querySelectorAll('[role=dialog],[aria-modal=true],dialog[open],[class*="modal" i],[class*="dialog" i]')].filter(e=>visible(e)&&pattern.test(e.textContent||'')&&QCProductPicker.confirm(e,visible));
   const leaf=raw.filter(e=>!raw.some(x=>x!==e&&e.contains(x)));
   return leaf.length===1?leaf[0]:null;
 }
 function affiliateLabels(title){
   const wanted=norm(title),out=[];
   const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
   let node;
   while((node=walker.nextNode())){
     if(norm(node.textContent)!==wanted)continue;
     const el=node.parentElement;
     if(!el||!visible(el)||el.closest('[role=dialog],[aria-modal=true],dialog,[role=alert],[role=status],[class*="toast" i],[class*="message" i],[id="qc-plan-helper"]'))continue;
     out.push(el);
   }
   return [...new Set(out)];
 }
 function affiliateCard(title,otherTitle){
   // Direct semantic match on Chengfang (#alliance-cost / #aweme-auto-pull + aria-label checkbox).
   const direct=[...document.querySelectorAll(`input[type="checkbox"][aria-label="${title}"]`)].filter(el=>el.isConnected&&!el.closest('[role=dialog],[aria-modal=true],dialog'));
   if(direct.length===1){
     const input=direct[0];
     const wrap=input.closest('label')||input;
     const card=input.closest('#alliance-cost,#aweme-auto-pull,[data-aweme-cooperator-setting-value]')||wrap;
     if(visible(wrap)||visible(card))return {card,choice:{control:input,target:visible(wrap)?wrap:input,checked:()=>input.checked===true}};
   }
   const labels=affiliateLabels(title);
   if(!labels.length)return null;
   const cards=[];
   for(const el of labels){
     let bestWithChoice=null,bestBox=null;
     for(let p=el.parentElement,n=0;p&&p!==document.body&&n<16;p=p.parentElement,n++){
       const txt=p.textContent||'';
       if(txt.includes(otherTitle))break;
       const r=p.getBoundingClientRect();
       if(r.height>420)break;
       const c=QCProductPicker.choices(p,visible);
       if(c.length===1){bestWithChoice={card:p,choice:c[0]};break;}
       if(c.length>1)break;
       if(r.width>=160&&r.height>=55&&r.height<=260)bestBox={card:p,choice:null};
     }
     if(bestWithChoice)cards.push(bestWithChoice);
     else if(bestBox)cards.push(bestBox);
   }
   if(!cards.length)return null;
   const unique=cards.filter((item,i)=>cards.findIndex(x=>x.card===item.card)===i);
   return unique[0];
 }
 function clsStr(e){return typeof e?.className==='string'?e.className:String(e?.getAttribute?.('class')||'');}
 function isAffiliateChecked(info){
   if(!info)return false;
   if(info.choice?.checked())return true;
   const card=info.card;
   const onRx=/(?:^|[-_\s])(?:is-?)?(?:checked|selected|active)(?:$|[-_\s])/i;
   if(onRx.test(clsStr(card))||card.getAttribute('aria-checked')==='true'||card.getAttribute('data-checked')==='true')return true;
   if(card.querySelector('input[type=checkbox]:checked,[role=checkbox][aria-checked="true"],[class*="checkbox-checked" i],[class*="checkbox--checked" i],[class*="checkbox-wrapper-checked" i],[data-checked="true"]'))return true;
   // Aurora QC puts wrapper-checked on an ancestor or inner border element; never match "unchecked".
   if([...card.querySelectorAll('[class*="checked" i]')].some(el=>!/(?:^|[-_\s])unchecked(?:$|[-_\s])/i.test(clsStr(el))&&onRx.test(clsStr(el))))return true;
   return false;
 }
 function affiliateClickTargets(info){
   const list=[];
   if(info.choice?.target)list.push(info.choice.target);
   if(info.choice?.control&&info.choice.control!==info.choice.target){
     const wrap=info.choice.control.closest('label,[role=checkbox],[class*="checkbox" i]');
     if(wrap&&info.card.contains(wrap)&&visible(wrap))list.push(wrap);
   }
   const boxEls=[...info.card.querySelectorAll('label,[role=checkbox],[class*="checkbox" i]')].filter(e=>visible(e)&&!e.closest('a'));
   for(const el of boxEls.slice(0,2))list.push(el);
   list.push(info.card);
   return [...new Set(list)].filter(e=>visible(e)&&!dangerous(e));
 }
 async function disableAffiliateCard(title,otherTitle,modalPattern){
   const present=affiliateLabels(title);
   if(!present.length)return false;
   const info=affiliateCard(title,otherTitle);
   if(!info)throw Error(`看到「${title}」但未定位到它的勾选框（未静默跳过），请把本页截图发给我`);
   if(!isAffiliateChecked(info))return false;
   say(`正在关闭「${title}」…`);
   info.card.scrollIntoView({block:'center',behavior:'instant'});
   const targets=affiliateClickTargets(info);
   for(let attempt=0;attempt<targets.length;attempt++){
     await guard();
     const target=targets[attempt];
     await click(target);
     const until=Date.now()+2200;
     let handledModal=false;
     while(Date.now()<until){
       await guard();
       const modal=findConfirmModal(modalPattern);
       if(modal){
         handledModal=true;
         const btn=QCProductPicker.confirm(modal,visible);
         if(btn){await click(btn);await poll(()=>!findConfirmModal(modalPattern),`点击确认后「${title}」确认弹窗未关闭`,8000);}
         await poll(()=>{const fresh=affiliateCard(title,otherTitle);return !fresh||!isAffiliateChecked(fresh);},`点击确认后「${title}」仍为勾选状态`,4000).catch(()=>null);
         break;
       }
       const fresh=affiliateCard(title,otherTitle);
       if(fresh&&!isAffiliateChecked(fresh))break;
       await wait(80);
     }
     const after=affiliateCard(title,otherTitle);
     if(!after||!isAffiliateChecked(after)){await wait(120);return true;}
     if(handledModal)break;
   }
   const finalInfo=affiliateCard(title,otherTitle);
   const dbg=finalInfo?`card=${finalInfo.card.tagName}.${clsStr(finalInfo.card).slice(0,60)} hasChoice=${Boolean(finalInfo.choice)} target=${finalInfo.choice?.target?.tagName||''}.${clsStr(finalInfo.choice?.target).slice(0,40)}`:'card=null';
   throw Error(`尝试关闭「${title}」后仍为勾选状态，已暂停（${dbg}）。请截图发给我`);
 }
 async function disableAffiliateOptions({settle=true}={}){
   await poll(()=>affiliateCard('联盟达人自动投','含达人佣金出价')||affiliateCard('含达人佣金出价','联盟达人自动投'),'未找到达人营销',2500).catch(()=>null);
   if(settle){
     // Platform auto-enables both affiliate options slightly after product/Douyin confirmation.
     const waitAutoOn=Date.now()+600;
     while(Date.now()<waitAutoOn){
       await guard();
       const a=affiliateCard('联盟达人自动投','含达人佣金出价'),b=affiliateCard('含达人佣金出价','联盟达人自动投');
       if(isAffiliateChecked(a)&&isAffiliateChecked(b))break;
       await wait(120);
     }
   }
   // Close 联盟达人自动投 first so 含达人佣金出价 won't conflict, then close 含达人佣金出价.
   await disableAffiliateCard('联盟达人自动投','含达人佣金出价',/确定要关闭.*联盟(?:合作)?达人自动投/);
   await disableAffiliateCard('含达人佣金出价','联盟达人自动投',/确定要取消.*含达人佣金出价/);
 }
 function benefitSwitch(title,otherTitle){
   const labels=affiliateLabels(title);
   if(!labels.length)return {present:false};
   const found=[];
   for(const el of labels){
     if(el.closest('nav'))continue;
     for(let p=el.parentElement,n=0;p&&p!==document.body&&n<10;p=p.parentElement,n++){
       const txt=p.textContent||'';
       if(txt.includes(otherTitle)||txt.includes('AIGC动态创意')||txt.includes('发布计划'))break;
       const r=p.getBoundingClientRect();
       if(r.height>260)break;
       const sws=[...p.querySelectorAll('button[role="switch"],[role="switch"],[class*="aurora-qc-switch"]:not([class*="inner"]):not([class*="thumb"]),[class*="ovui-switch"]:not([class*="inner"])')].filter(s=>visible(s)&&!/help|manualExclusion/i.test(clsStr(s)));
       const outer=sws.filter(s=>!sws.some(o=>o!==s&&o.contains(s)));
       if(outer.length===1){found.push({card:p,sw:outer[0]});break;}
       if(outer.length>1)break;
     }
   }
   const unique=found.filter((item,i)=>found.findIndex(x=>x.sw===item.sw)===i);
   if(unique.length===1)return {present:true,card:unique[0].card,sw:unique[0].sw};
   return {present:true,card:null,sw:null};
 }
 function isBenefitSwitchOn(sw){
   if(!sw)return false;
   if(sw.getAttribute('aria-checked')==='true'||sw.checked===true)return true;
   if(sw.getAttribute('aria-checked')==='false')return false;
   const c=clsStr(sw);
   if(/(?:^|[-_\s])unchecked(?:$|[-_\s])/i.test(c))return false;
   return /(?:aurora-qc-switch-checked|ovui-switch--checked|(?:^|[-_\s])(?:is-)?checked(?:$|[-_\s]))/i.test(c);
 }
 function findBenefitModal(pattern){
   const btnRx=/^(?:仍要关闭|确认关闭|确定关闭)$/;
   const raw=[...document.querySelectorAll('[role=dialog],[aria-modal=true],dialog[open],[class*="aurora-qc-modal" i],[class*="ovui-modal" i],[class*="modal" i]')].filter(e=>{
     if(!visible(e))return false;
     const t=e.textContent||'';
     if(!pattern.test(t))return false;
     return [...e.querySelectorAll('button,[role=button]')].some(b=>visible(b)&&!b.disabled&&btnRx.test((b.textContent||'').trim()));
   });
   const leaf=raw.filter(e=>!raw.some(x=>x!==e&&e.contains(x)));
   return leaf.length===1?leaf[0]:raw[raw.length-1]||null;
 }
 async function disableSingleBenefit(title,otherTitle,modalPattern){
   const info=benefitSwitch(title,otherTitle);
   if(!info.present)return false;
   if(!info.sw)throw Error(`看到「${title}」但未唯一定位到它的开关，已暂停（未跳过）。请截图发给我`);
   if(!isBenefitSwitchOn(info.sw))return false;
   if(info.sw.disabled||info.sw.getAttribute('aria-disabled')==='true'||/(?:^|[-_\s])disabled(?:$|[-_\s])/i.test(clsStr(info.sw)))throw Error(`增值权益「${title}」当前处于开启且不可操作状态，请在本页核对`);
   say(`正在关闭增值权益「${title}」…`);
   info.card.scrollIntoView({block:'center',behavior:'instant'});
   for(let attempt=0;attempt<2;attempt++){
     await guard();
     const cur=benefitSwitch(title,otherTitle);
     if(!cur.present||!cur.sw||!isBenefitSwitchOn(cur.sw))return true;
     await click(cur.sw);
     const until=Date.now()+2400;
     while(Date.now()<until){
       await guard();
       const modal=findBenefitModal(modalPattern);
       if(modal){
         const labels=[...modal.querySelectorAll('label,[class*="checkbox-wrapper" i]')].filter(l=>visible(l)&&/^不再提[醒示]$/.test((l.textContent||'').trim()));
         if(labels.length===1){
           const cb=labels[0].querySelector('input[type="checkbox"]');
           if(!cb||!cb.checked){try{await click(labels[0]);await wait(80);}catch{}}
         }
         const closeBtn=[...modal.querySelectorAll('button,[role=button]')].find(b=>visible(b)&&!b.disabled&&/^(?:仍要关闭|确认关闭|确定关闭)$/.test((b.textContent||'').trim()));
         if(closeBtn){
           await click(closeBtn);
           await poll(()=>!findBenefitModal(modalPattern),`点击「仍要关闭」后「${title}」弹窗未关闭`,8000);
           await poll(()=>{const f=benefitSwitch(title,otherTitle);return !f.present||!isBenefitSwitchOn(f.sw);},`点击「仍要关闭」后「${title}」仍为开启状态`,4000).catch(()=>null);
         }
         break;
       }
       const fresh=benefitSwitch(title,otherTitle);
       if(fresh.present&&fresh.sw&&!isBenefitSwitchOn(fresh.sw)){
         await wait(120);
         if(!findBenefitModal(modalPattern)){
           const check2=benefitSwitch(title,otherTitle);
           if(!check2.present||!isBenefitSwitchOn(check2.sw))return true;
         }
       }
       await wait(70);
     }
     const after=benefitSwitch(title,otherTitle);
     if(!after.present||!isBenefitSwitchOn(after.sw)){await wait(100);return true;}
   }
   const endState=benefitSwitch(title,otherTitle);
   throw Error(`尝试关闭「${title}」后仍处于开启状态（aria-checked=${endState.sw?.getAttribute('aria-checked')}），已暂停。请检查页面提示`);
 }
 async function disableBenefitSwitches({settle=false}={}){
   if(settle){
     const waitEnd=Date.now()+450;
     while(Date.now()<waitEnd){
       await guard();
       const c=benefitSwitch('智能优惠券','智能运费险'),f=benefitSwitch('智能运费险','智能优惠券');
       if((c.present&&isBenefitSwitchOn(c.sw))||(f.present&&isBenefitSwitchOn(f.sw)))break;
       await wait(110);
     }
   }
   await disableSingleBenefit('智能优惠券','智能运费险',/智能优惠券/);
   await disableSingleBenefit('智能运费险','智能优惠券',/智能运费险/);
 }
 async function chooseCost(){
   if(findField('roi'))return;
   let e=control('costControl');
   if(!e){const fallback=textMatches(['乘方商品·控成本投放','乘方商品•控成本投放','控成本投放']);e=fallback.length===1?fallback[0]:null;}
   if(!e){const all=[...document.querySelectorAll('button,[role=tab],[role=button],div,span')].filter(el=>visible(el)&&norm(el.textContent).length<=20&&/控成本投放$/.test(norm(el.textContent)));const leaf=all.filter(el=>!all.some(x=>x!==el&&el.contains(x)));if(leaf.length===1)e=leaf[0];}
   if(!e)e=await poll(()=>control('costControl'),'找不到“乘方商品 · 控成本投放”，请点选校准');
   if(!on(e))await click(e);
   await poll(()=>findField('roi'),'没有匹配到综合营销ROI目标输入框，请在校准中选择“综合营销ROI目标”，点击上方输入框或其边框');
 }
 async function ensureProductDouyin(){
   const id=activeRow?.productId;if(!id)return;
   let douyinBox=QCProductPicker.douyinPanel(document,visible);
   if(douyinBox){
     await selectDouyinAccount(douyinBox);
     await poll(()=>!QCProductPicker.openDouyinButton(document,id,visible)&&!QCProductPicker.needsDouyinWarning(document,id,visible),'抖音号确定后商品行仍提示“添加抖音号”，请检查',6000);
     return;
   }
   const addDouyin=QCProductPicker.openDouyinButton(document,id,visible);
   if(addDouyin){
     say(`商品 ${id} 尚未绑定抖音号，先执行“手动添加抖音号”…`);
     await click(addDouyin);
     douyinBox=await poll(()=>QCProductPicker.douyinPanel(document,visible),'点击“手动添加抖音号”后未识别到“为商品添加抖音号”抽屉，请手动添加后继续',12000);
     await selectDouyinAccount(douyinBox);
     await poll(()=>!QCProductPicker.openDouyinButton(document,id,visible)&&!QCProductPicker.needsDouyinWarning(document,id,visible),'已选择抖音号，但页面仍未完成绑定，请手动核对',6000);
   }
   if(QCProductPicker.hasBoundDouyin(document,id,visible))return;
   if(QCProductPicker.openDouyinButton(document,id,visible)||QCProductPicker.needsDouyinWarning(document,id,visible)){
     throw Error('必须先为商品添加抖音号，才能添加自选素材；请先完成“添加抖音号”后再点继续本页');
   }
 }
 async function chooseSelf(){
   if(QCProductPicker.materialDrawer(document,visible))return;
   await ensureProductDouyin();
   const openMat=QCProductPicker.openMaterialButton(document,activeRow?.productId,visible);
   const openAndWaitDrawer=async(btn)=>{
     await click(btn);
     const fast=await poll(()=>QCProductPicker.materialDrawer(document,visible),'wait-drawer-fast',3500).catch(()=>null);
     if(fast)return;
     const retryBtn=QCProductPicker.openMaterialButton(document,activeRow?.productId,visible);
     if(retryBtn&&!QCProductPicker.materialDrawer(document,visible))await click(retryBtn);
     try{
       await poll(()=>QCProductPicker.materialDrawer(document,visible),'点击“添加自选素材”后未识别到素材抽屉，请手动打开后继续',15000);
     }catch(e){
       lastFieldDiagnostic={field:'materialDrawer',label:'添加自选素材抽屉',reason:e.message,...QCProductPicker.diagnostic(document,visible)};
       throw e;
     }
   };
   if(openMat){await openAndWaitDrawer(openMat);return;}
   const ready=()=>QCMaterialProducts.trigger(document,visible,mapped('materialProduct'))||findButton('videoOpen')||findButton('titleOpen')||textMatches(['选择要添加素材的商品']).length;
   if(ready())return;
   const e=await poll(()=>QCProductPicker.materialDrawer(document,visible)||QCProductPicker.openMaterialButton(document,activeRow?.productId,visible)||ready()&&true||control('selfMaterial'),'找不到“添加自选素材”或“自选投放素材”，请手动打开后继续');
   if(e===true)return;
   if(e===QCProductPicker.materialDrawer(document,visible))return;
   if(e===QCProductPicker.openMaterialButton(document,activeRow?.productId,visible)){await openAndWaitDrawer(e);return;}
   if(!on(e))await click(e);
   await poll(ready,'未出现自选素材区域，请手动确认自选素材已选中');
 }
 async function materialProducts(){
   if(QCProductPicker.materialDrawer(document,visible))return;
   const id=activeRow.productId;let phase='打开素材商品下拉框';
   const getTrigger=()=>QCMaterialProducts.trigger(document,visible,mapped('materialProduct'));
   const getBox=()=>QCMaterialProducts.panel(document,id,visible);
   try{
     if(!getBox()){const trigger=getTrigger();if(!trigger)throw Error('找不到素材区域的“选择商品”下拉框，请校准该控件');await click(trigger,{selectTrigger:true});}
     await poll(getBox,'未识别到素材商品列表，请手动打开“选择商品”下拉框');
     phase='核对素材商品ID';let s=await poll(()=>{const state=QCMaterialProducts.state(getBox(),id,visible);if(state.others.length)throw Error('素材列表已有其他商品被勾选，请仅保留本条商品后继续');return state.found?state:null;},'素材列表中没有唯一匹配本条完整商品ID的可选行，请核对上方已添加的商品',12000);
     phase='勾选素材商品';if(!s.selected)await click(s.target);
     if(!getBox()){const trigger=getTrigger();if(!trigger)throw Error('选择后下拉框已收起，无法重新打开核对');await click(trigger,{selectTrigger:true});await poll(getBox,'选择后未能重新打开素材商品列表核对');}
     // Re-read after framework rendering; hidden native checkboxes and their
     // visible custom wrappers are a single choice, not separate requirements.
     await poll(()=>{const s=QCMaterialProducts.state(getBox(),id,visible);return s.found&&s.selected&&!s.others.length;},'素材商品勾选未生效，请核对对应商品左侧的勾选框');
     phase='关闭素材商品下拉框';if(getBox()){const trigger=getTrigger();if(!trigger)throw Error('素材商品已勾选，但无法定位下拉框开关');await click(trigger,{selectTrigger:true});await poll(()=>!getBox(),'商品下拉框未关闭，请手动收起后继续');}
     phase='核对添加视频按钮';await poll(()=>{const b=QCMaterialProducts.videoButton(document,visible);return b&&QCMaterialProducts.enabled(b);},'商品已勾选，但“添加视频”仍不可用，请核对自选素材和商品选择');
     lastFieldDiagnostic=null;
   }catch(e){lastFieldDiagnostic={field:'materialProducts',label:'素材区域商品选择',phase,reason:e.message,...QCMaterialProducts.diagnostic(document,id,visible)};throw Error(`${phase}：${e.message}`);}
 }
 async function localSource(modal){
   let trigger=mapped('videoSource',modal);
   if(!trigger){const a=[...modal.querySelectorAll('[role=combobox],select')].filter(e=>visible(e)&&/来源|抖音号主页素材|本地上传/.test(e.textContent||e.getAttribute('aria-label')||''));if(a.length===1)trigger=a[0];}
   if(!trigger){const a=textMatches(fields.videoSource.buttons,modal);if(a.length===1)trigger=a[0];}
   if(!trigger)throw Error('找不到视频“来源”下拉框，请校准“视频弹窗来源下拉框”');
   if(/本地上传/.test(trigger.textContent))return;
   await click(trigger);const choice=await poll(()=>control('localSource',popup()||document),'找不到来源选项“本地上传”，请校准');await click(choice);
   await poll(()=>/本地上传/.test(trigger.textContent),'视频来源未能切换为本地上传，请手动检查');
 }
 function videoRows(modal){const a=[...modal.querySelectorAll('tr,[role=row],li,[class*="list-item"],[class*="ListItem"],[class*="material-card"],[class*="MaterialCard"],[class*="video-card"],[class*="VideoCard"]')].filter(e=>visible(e)&&e.querySelector('input[type=checkbox],[role=checkbox]'));return a.filter(e=>!a.some(x=>x!==e&&e.contains(x)));}
 function filterSignature(modal){return [...modal.querySelectorAll('input:not([type=checkbox]):not([type=radio]),[role=combobox],select')].filter(visible).map(e=>e.value??e.textContent).join('|');}
 function provedScope(modal,row){return scopeProof?.modal===modal&&scopeProof.productId===row.productId&&scopeProof.filter===filterSignature(modal);}
 function associated(e,id){if(exactId(e.textContent,id))return true;return [e,...e.querySelectorAll('[data-product-id],[title]')].some(x=>visible(x)&&(x.getAttribute('data-product-id')===id||exactId(x.getAttribute('title'),id)));}
 function enabled(e){return !e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!/disabled/i.test(e.className||'');}
 async function allProductVideos(row){
   let modal=dialog();if(!modal){if(steps.videoSubmitted)throw Error('本页视频曾尝试确认添加，请先核对是否已添加，再点击“视频已核对完成”继续，避免重复');const open=await poll(()=>findButton('videoOpen'),'找不到“添加视频”按钮，请校准');await click(open);modal=await poll(dialog,'未识别到视频选择窗口');}
   if(!/视频|素材/.test(modal.textContent))throw Error('当前弹窗不是视频选择窗口');await localSource(modal);
   if(row.videos?.trim()){await selectAsset('video',row.videos.split(/[;；\n]/).map(s=>s.trim()).filter(Boolean));return;}
   let selected=0,seen=new Set();
   for(let page=0;page<100;page++){
     const rows=await poll(()=>{const a=videoRows(modal);return a.length?a:null;},'本地上传来源下没有可识别的视频列表；若为空，请检查素材授权或筛选条件');
     const allScoped=provedScope(modal,row),matches=rows.filter(e=>associated(e,row.productId)||allScoped);
     if(!matches.length&&!rows.every(e=>/商品\s*ID|关联商品|data-product-id/i.test(e.textContent+' '+e.outerHTML)))throw Error('当前视频没有可核实的本商品关联。请手工筛到本商品的视频，再展开“后续补充视频”勾选已核对当前结果，然后继续本页；不会全选整个素材库');
     const before=rows.map(e=>e.textContent).join('\n');if(seen.has(before))throw Error('检测到重复分页结果，请手动检查，避免漏选');seen.add(before);
     for(const item of matches){await selectItem(item);selected++;if(selected>500)throw Error('超过本页可添加素材数量，请拆分处理');}
     const next=[...modal.querySelectorAll('button,[role=button],a')].filter(e=>visible(e)&&(/^(下一页|next)$/i.test((e.getAttribute('aria-label')||e.getAttribute('title')||e.textContent).trim())));
     if(next.length>1)throw Error('视频分页按钮不明确，请手动检查');if(!next.length||!enabled(next[0]))break;
     await click(next[0]);await poll(()=>{const a=videoRows(modal);return a.length&&a.map(e=>e.textContent).join('\n')!==before;},'视频翻页后结果未更新，请手动检查');
     if(page===99)throw Error('分页超过100页，请拆分处理');
   }
   if(!selected)throw Error('已查看可访问分页，未找到本商品关联视频，请检查商品关联或筛选范围');const confirm=findButton('videoConfirm',modal);if(!confirm)throw Error(`已勾选${selected}条，但找不到唯一的视频确定按钮，请校准`);steps.videoSubmitted=true;await click(confirm);await poll(()=>!visible(modal),'视频选择窗口没有关闭，请检查页面提示');steps.videoCount=selected;
 }
 async function manualVideo(){
   let box=dialog();if(!box){const add=await poll(()=>findButton('videoOpen'),'找不到“添加视频”按钮，请校准');await click(add);box=await poll(dialog,'未识别到视频选择窗口，请手动打开');}
   const tab=control('uploadTab',box);if(tab&&!on(tab))await click(tab);
   steps.awaitingManual=true;const err=Error('请在千川视频窗口选择电脑视频，等待上传完成并确认添加。视频窗口关闭后，点悬浮窗“视频已添加，继续”。');err.code='WAIT_UPLOAD';throw err;
 }
 async function folderVideo(row){
   const checkpoint='qc_upload_attempt:'+row.id;
   if(steps.uploadSent||(await safeStorage.get(checkpoint))[checkpoint]){const e=Error('本条已尝试上传文件夹视频。请先核对千川中的上传结果；已添加成功后点“视频已添加，继续”，工具不会重复上传。');e.code='WAIT_UPLOAD';throw e;}
   const listing=await send('FOLDER_FILES');if(!listing?.files?.length)throw Error('本条视频文件夹为空，请在工作台重新选择');
   let box=dialog();if(!box){const add=await poll(()=>findButton('videoOpen'),'找不到添加视频按钮');await click(add);box=await poll(dialog,'未识别到视频选择窗口');}
   const tab=control('uploadTab',box);if(tab&&!on(tab))await click(tab);
   const upload=await poll(()=>{const a=[...box.querySelectorAll('input[type=file]')].filter(e=>!e.disabled&&(!e.accept||/video|mp4|mov|m4v|webm/i.test(e.accept)));return a.length===1?a[0]:null;},'未识别到唯一视频上传控件，请在千川手动打开“上传视频”后继续；也可手动完成上传');
   if(listing.files.length>1&&!upload.multiple)throw Error('当前上传控件一次只允许一个视频，请手动上传或换用支持批量的上传入口');
   const transfer=new DataTransfer();let index=0;
   for(const file of listing.files){
     index++;const chunks=[];let offset=0;
     do{await guard();say(`读取文件夹 ${listing.label}\n${index}/${listing.files.length}：${file.name}\n${Math.min(100,Math.round(offset/Math.max(file.size,1)*100))}%`);const chunk=await send('FOLDER_CHUNK',{path:file.path,offset,expected:{size:file.size,lastModified:file.lastModified}});const binary=atob(chunk.base64),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);chunks.push(bytes);if(!Number.isSafeInteger(chunk.next)||chunk.next<offset||(!chunk.done&&chunk.next===offset))throw Error('读取视频没有进展，已停止');offset=chunk.next;if(chunk.done)break;}while(offset<file.size);
     transfer.items.add(new File(chunks,file.name,{type:file.type,lastModified:file.lastModified}));
   }
   await guard();await safeStorage.set({[checkpoint]:true});steps.uploadSent=true;
   upload.files=transfer.files;upload.dispatchEvent(new Event('input',{bubbles:true}));upload.dispatchEvent(new Event('change',{bubbles:true}));
   say(`已将${listing.files.length}个视频送入千川上传控件，等待平台上传结果…`);
   function uploadRows(){const all=[...box.querySelectorAll('tr,li,[role=row],[class*="upload-item"],[class*="UploadItem"],[class*="uploadItem"]')].filter(visible);return listing.files.map(file=>all.find(e=>e.textContent.includes(file.name)||[...e.querySelectorAll('[title]')].some(x=>x.getAttribute('title')===file.name)));}
   try{
     await poll(()=>{if(!visible(box))return addedVideoCount()>=listing.files.length;const rows=uploadRows();return rows.every(e=>e&&!/上传失败|上传中|等待上传|重试|排队|处理中/.test(e.textContent)&&(/上传成功|上传完成|已上传|100%/.test(e.textContent)||[...e.querySelectorAll('input[type=checkbox],[role=checkbox]')].some(x=>enabled(x)&&(x.checked||x.getAttribute('aria-checked')==='true'))));},'未能确认所有视频上传成功，请在千川检查；完成并添加后点“视频已添加，继续”',120000);
     if(visible(box)){for(const item of uploadRows()){const controls=item?.querySelectorAll('input[type=checkbox],[role=checkbox]');if(controls?.length===1)await selectItem(item);}const confirm=findButton('videoConfirm',box);if(!confirm)throw Error('视频已上传，未识别到唯一确认添加按钮；请手动确认添加');await click(confirm);await poll(()=>!visible(box),'请手动确认上传的视频已添加到计划');}
     await poll(()=>addedVideoCount()>=listing.files.length,'无法从页面确认视频已全部添加，请核对后点“视频已添加，继续”');steps.videoCount=listing.files.length;
   }catch(e){e.code='WAIT_UPLOAD';throw e;}
 }
 function addedVideoCount(){const scope=QCProductPicker.materialDrawer(document,visible)||document;const a=[...scope.querySelectorAll('span,div,button')].filter(e=>visible(e)&&e.children.length===0);for(const e of a){const m=norm(e.textContent).match(/^视频[（(](\d+)[）)]$/);if(m)return Number(m[1]);}return null;}
 function titleSection(){const scope=QCProductPicker.materialDrawer(document,visible)||document;const add=findButton('titleOpen',scope);if(!add)return null;let first=null;for(let p=add.parentElement,n=0;p&&p!==document.body&&n<7;p=p.parentElement,n++){if(textMatches(['标题'],p).length&&/已添加\d+\/\d+/.test(norm(p.textContent))){if(!first)first=p;if(QCTitleFill.inlineInputs(p,visible).length)return p;}if(p===scope)break;}return first;}
 function titleCount(scope){return QCTitleFill.actualCount(scope,visible);}
 function titleValues(scope){return QCTitleFill.values(scope,visible);}
 function titleProof(scope,titles){return QCTitleFill.proof(scope,titles,visible,steps.titleProof);}
 function titleDialog(){
   const candidates=[];for(const e of inputs())if(/标题/.test(hint(e)))for(let p=e.parentElement,n=0;p&&p!==document.body&&n<10;p=p.parentElement,n++){if(/标题/.test(p.textContent)&&QCTitleFill.confirm(p,visible,true)&&p.getBoundingClientRect().width>=240){candidates.push(p);break;}}
   const standard=dialog();if(standard&&/标题/.test(standard.textContent)&&inputs(standard).length)candidates.push(standard);
   const unique=[...new Set(candidates)],leaf=unique.filter(e=>!unique.some(x=>x!==e&&e.contains(x)));return leaf.length===1?leaf[0]:null;
 }
 async function fillTitles(row,{manualFirst=false}={}){
   const titles=QCCore.validateTitles(row.title);if(titleProof(titleSection(),titles))return;
   try{steps.titleProof=await QCTitleFill.run(row,{area:titleSection,visible,dialog:titleDialog,open:()=>findButton('titleOpen'),inputs,hint,click,poll,setInput,guard,say,confirm:box=>mapped('titleConfirm',box)||QCTitleFill.confirm(box,visible),read:async key=>(await safeStorage.get(key))[key],store:(key,value)=>safeStorage.set({[key]:value})},{manualFirst});lastFieldDiagnostic=null;}
   catch(e){lastFieldDiagnostic={field:'title',reason:e.message,target:titles.length,current:titleCount(titleSection()),matched:titles.filter(t=>QCTitleFill.has(titleSection(),t,visible)).length,dialogFound:Boolean(titleDialog())};throw e;}
 }
 function dialog(){const mat=QCProductPicker.materialDrawer(document,visible);const a=[...document.querySelectorAll('[role=dialog],[aria-modal=true],dialog[open],[class*="modal-content"],[class*="drawer-content"]')].filter(e=>visible(e)&&e!==mat&&(!mat||!e.contains(mat)));const small=a.filter(e=>!a.some(other=>other!==e&&e.contains(other)));if(small.length!==1)return null;return small[0];}
 async function guard({force=false}={}){
   if(!lifecycle.check())throw Object.assign(Error(retiredMessage),{code:'QC_EXTENSION_RELOADED'});
   if(stopRequested)throw Error('已停止');
   if(activeRow&&(force||Date.now()-lastCheckAt>=1000)){
     const r=await send('CHECK',{id:activeRow.id});
     lastCheckAt=Date.now();
     if(!r.ok){stopRequested=true;throw Error('已暂停或停止，请在本页继续');}
   }
 }
 async function poll(fn,message,ms=10000){const limit=document.hidden?Math.max(ms,Math.round(ms*1.5)):ms,until=Date.now()+limit;while(Date.now()<until){await guard();const e=fn();if(e)return e;await wait(document.hidden?110:100);}throw Error(message);}
 async function setInput(e,value,options={}){await guard();if(!e.isConnected)throw Error('输入框在页面更新后已失效，请在原页继续，工具会重新识别');if(e.maxLength>0&&String(value).length>e.maxLength)throw Error(`输入内容超过页面限制：当前${String(value).length}字，最多${e.maxLength}字，请调整清单内容`);e.scrollIntoView({block:'center',behavior:'instant'});e.focus();if(!document.hasFocus()){e.dispatchEvent(new FocusEvent('focus',{bubbles:false}));e.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));}if(e.isContentEditable)e.textContent=value;else{const proto=e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,value);}if(typeof InputEvent==='function')e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:String(value).slice(-1)||null}));else e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keyup',{bubbles:true,key:String(value).slice(-1)||'Unidentified'}));if(options.intermediate)return;e.dispatchEvent(new Event('change',{bubbles:true}));e.blur();if(!document.hasFocus()){e.dispatchEvent(new FocusEvent('blur',{bubbles:false}));e.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));}await wait(180);if(!e.isConnected&&options.resolve)e=options.resolve();if(!e||!e.isConnected)throw Error('输入后页面重建了该字段，请在原页继续并重新核对');const actual=e.isContentEditable?e.textContent:e.value;if(String(actual)!==String(value)&&!(String(actual).trim()!==''&&(e.type==='number'||options.numeric===true)&&/^\d+(?:\.\d+)?$/.test(String(actual).trim())&&Number(actual)===Number(value)))throw Error('字段回填校验失败，请检查单位或页面限制');}
 async function replaceField(k,value){let e=await poll(()=>findField(k),`找不到唯一的${fields[k].label}输入框，请校准`);await guard();e.focus();if(!e.isContentEditable){const proto=e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,'');e.dispatchEvent(new Event('input',{bubbles:true}));}else{e.textContent='';e.dispatchEvent(new Event('input',{bubbles:true}));}await wait(0);e=await poll(()=>findField(k),`清空后页面更新，请重新识别${fields[k].label}`);await setInput(e,value,{numeric:true,resolve:()=>findField(k)});await poll(()=>{const current=findField(k),actual=current?.isContentEditable?current.textContent:current?.value;return current&&String(actual).trim()!==''&&(String(actual)===String(value)||Number(actual)===Number(value));},`${fields[k].label}没有保留填写值，请检查页面提示`,2500);}
 async function click(e,{selectTrigger=false}={}){await guard();if(dangerous(e))throw Error('此按钮可能提交或修改投放，已停止');if(!visible(e)||e.disabled)throw Error('按钮当前不可用');e.scrollIntoView({block:'center',behavior:'instant'});
   if(selectTrigger){
     const candidates=[...e.querySelectorAll('input:not([type=hidden]),[role=combobox],[class*="select-content" i],[class*="selection" i]')].filter(x=>visible(x)&&!x.disabled&&!x.closest('[role=listbox],[role=menu]'));
     const inputs=candidates.filter(x=>x.tagName==='INPUT');if(inputs.length===1)e=inputs[0];else{const leaf=candidates.filter(x=>!candidates.some(y=>x!==y&&x.contains(y)));if(leaf.length===1)e=leaf[0];}
     const r=e.getBoundingClientRect(),position={bubbles:true,cancelable:true,composed:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,button:0};
     if(typeof PointerEvent==='function')e.dispatchEvent(new PointerEvent('pointerdown',{...position,pointerId:1,pointerType:'mouse',isPrimary:true,buttons:1}));
     e.dispatchEvent(new MouseEvent('mousedown',{...position,buttons:1}));
     if(typeof PointerEvent==='function')e.dispatchEvent(new PointerEvent('pointerup',{...position,pointerId:1,pointerType:'mouse',isPrimary:true,buttons:0}));
     e.dispatchEvent(new MouseEvent('mouseup',{...position,buttons:0}));
   }
   e.click();await wait(120);}
 function exactId(text,id){return String(text).split(/[^0-9]+/).includes(id);}
 function selectedProduct(id){
   const openModal=QCProductPicker.panel(document,visible)||QCProductPicker.douyinPanel(document,visible)||QCProductPicker.materialDrawer(document,visible);
   const candidates=[...document.querySelectorAll('[class*="selected"],[class*="Selected"],[class*="product-card"],[class*="ProductCard"],[class*="goods-card"],[class*="GoodsCard"]')];
   if(candidates.some(e=>visible(e)&&!e.closest('[role=dialog],[aria-modal=true]')&&!openModal?.contains(e)&&exactId(e.textContent,id)&&e.textContent.length<3000))return true;
   const modal=dialog(),ids=[...document.querySelectorAll('span,div,p,small')].filter(e=>visible(e)&&e.textContent.length<150&&/(?:商品\s*)?ID\s*[:：]/i.test(e.textContent)&&exactId(e.textContent,id)&&!modal?.contains(e)&&!openModal?.contains(e));
   return ids.some(e=>{for(let p=e,n=0;p&&p!==document.body&&n<5;p=p.parentElement,n++){const r=p.getBoundingClientRect();if(r.width<=1500&&r.height<=500&&p.querySelector('img')&&!p.querySelector('input[type=checkbox],[role=checkbox]'))return true;}return false;});
 }
 function itemRow(scope,key,isProduct){
   const matches=[...scope.querySelectorAll('tr,[role=row],li,[class*="list-item"],[class*="ListItem"],[class*="material-card"],[class*="MaterialCard"],[class*="product-card"],[class*="ProductCard"]')].filter(e=>visible(e)&&(isProduct?exactId(e.textContent,key):[...e.querySelectorAll('*')].some(x=>x.children.length===0&&(x.textContent.trim()===key||x.getAttribute('title')===key))||exactId(e.textContent,key)));
   const leaf=matches.filter(e=>!matches.some(x=>x!==e&&e.contains(x)));return leaf.length===1?leaf[0]:null;
 }
 async function selectItem(row){
   const controls=[...row.querySelectorAll('input[type=checkbox],input[type=radio],[role=checkbox],[role=radio]')].filter(visible);
   // A native input can be visually hidden inside an accessible label.
   if(!controls.length){const hidden=[...row.querySelectorAll('input[type=checkbox],input[type=radio]')].filter(e=>!e.disabled&&e.closest('label')&&visible(e.closest('label')));if(hidden.length===1)controls.push(hidden[0]);}
   if(controls.length!==1)throw Error('结果行选择控件不明确，请手动选择该商品或视频');const e=controls[0];
   if(e.checked||e.getAttribute('aria-checked')==='true')return;
   await guard();(visible(e)?e:e.closest('label')).click();await wait(250);
   if(!e.checked&&e.getAttribute('aria-checked')!=='true')throw Error('未能确认选中状态，请手动检查');
 }
 async function selectDouyinAccount(douyinBox){
   say('正在识别“为商品添加抖音号”列表…');
   const rows=await poll(()=>{const list=QCProductPicker.douyinRows(douyinBox,visible);return list.length?list:null;},'“为商品添加抖音号”中没有找到可勾选的抖音号，请手动勾选后继续',12000);
   let target=null;
   if(rows.length===1){target=rows[0];}
   else{
     const official=rows.filter(r=>r.isOfficial&&r.isActive);
     if(official.length===1)target=official[0];
     else throw Error(`检测到 ${rows.length} 个抖音号（官方且授权生效的有 ${official.length} 个），未猜测勾选；请手动勾选抖音号并点确定后继续`);
   }
   if(!target.choice.checked()){await click(target.choice.target);await poll(()=>target.choice.checked(),'抖音号勾选未生效，请手动核对');}
   const confirmBtn=await poll(()=>{const cur=QCProductPicker.douyinPanel(document,visible)||douyinBox;return QCProductPicker.confirm(cur,visible)||QCProductPicker.drawerConfirm(document,visible);},'抖音号已勾选，但“确定”按钮尚未可用，请检查页面提示');
   await click(confirmBtn);
   await poll(()=>!QCProductPicker.douyinPanel(document,visible),'点击确定后“为商品添加抖音号”抽屉未关闭，请检查页面提示');
 }
 async function selectProduct(id,beforeSelection){
   let phase='识别商品选择窗口',box=null;
   try{
     let douyinBox=QCProductPicker.douyinPanel(document,visible);
     if(douyinBox){phase='为商品添加抖音号';await selectDouyinAccount(douyinBox);await poll(()=>selectedProduct(id),`抖音号已确定，但未能核实页面已添加商品ID ${id}，请核对后继续`);return;}
     box=QCProductPicker.panel(document,visible);
     if(!box){const open=control('productOpen');if(!open)throw Error('找不到唯一的添加商品入口，请校准“添加商品按钮”');await click(open);box=await poll(()=>QCProductPicker.panel(document,visible),'商品选择窗口已打开，但未识别到搜索区域。请导出进度，错误中会保存当前窗口的控件诊断',15000);}
     say(`商品窗口已打开\n目标商品ID：${id}`);phase='确认商品ID搜索方式';
     const mode=mapped('productSearchMode',box)||QCProductPicker.mode(box,visible);
     if(mode){
       if(mode.tagName==='SELECT'){const option=[...mode.options].find(o=>norm(o.textContent)==='商品id');if(!option)throw Error('搜索方式中没有“商品ID”选项，请手动切换商品ID搜索');await guard();mode.value=option.value;mode.dispatchEvent(new Event('input',{bubbles:true}));mode.dispatchEvent(new Event('change',{bubbles:true}));}
       else {const excluded=new Set([...QCProductPicker.modeIdOptions(document,visible),mode,...mode.querySelectorAll('*')]);await click(mode);const option=await poll(()=>QCProductPicker.modeIdOption(document,visible,excluded),'找不到“商品ID”搜索方式，请手动选择商品ID后继续');await click(option);}
     }
     phase='输入商品ID';
     const findSearch=()=>{if(!box.isConnected)box=QCProductPicker.panel(document,visible);return box&&(mapped('productSearch',box)||QCProductPicker.searchInput(box,visible));};
     let search=await poll(findSearch,'未识别到唯一的商品ID搜索框，请校准“弹窗商品ID搜索框”');
     if(/商品名称/.test(search.getAttribute('placeholder')||'')&&!/ID|编号/i.test(search.getAttribute('placeholder')||'')&&!mode)throw Error('当前搜索框仅标示商品名称，请先切换为商品ID搜索，再继续');
     say(`正在输入完整商品ID：${id}`);await setInput(search,id,{resolve:findSearch});search=findSearch();if(!search||String(search.value).trim()!==id)throw Error('商品ID输入后没有保留，请重新校准搜索框');
     phase='触发商品搜索';say(`已输入 ${id}\n正在搜索…`);
     const action=mapped('productSearchAction',box)||QCProductPicker.searchAction(box,search,visible);
     if(action)await click(action);else{await guard();search.focus();for(const type of ['keydown','keypress','keyup'])search.dispatchEvent(new KeyboardEvent(type,{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));}
     phase='匹配完整商品ID';const result=await poll(()=>QCProductPicker.result(box,id,visible),`没有找到可勾选且完整ID为 ${id} 的唯一商品，请核对搜索方式和结果`,15000);
     phase='勾选目标商品';say(`已找到商品ID ${id}\n正在勾选对应商品信息…`);
     let choices=QCProductPicker.choices(result,visible);if(choices.length!==1)throw Error('该商品的勾选控件不唯一，已暂停');if(beforeSelection)await beforeSelection();
     if(!choices[0].checked())await click(choices[0].target);
     await poll(()=>QCProductPicker.checked(box,id,visible),'点击后未确认商品已勾选，请检查结果行或控件状态');
     const nextBtn=QCProductPicker.nextButton(box,visible)||QCProductPicker.nextButton(document,visible);
     if(nextBtn){
       phase='下一步添加抖音号';say(`商品ID ${id} 已勾选\n正在点击“下一步”添加抖音号…`);
       await click(nextBtn);
       douyinBox=await poll(()=>QCProductPicker.douyinPanel(document,visible),'点击“下一步”后未识别到“为商品添加抖音号”抽屉，请检查页面提示',15000);
       phase='为商品添加抖音号';await selectDouyinAccount(douyinBox);
       await poll(()=>selectedProduct(id),`抖音号已确定，但未能核实页面已添加商品ID ${id}，请核对后继续`);
     }else{
       phase='确认添加商品';say(`商品ID ${id} 已勾选\n正在确认添加…`);const confirm=mapped('productConfirm',box)||await poll(()=>QCProductPicker.confirm(box,visible)||QCProductPicker.confirm(document,visible),'商品已勾选，但确定按钮尚未可用，请检查页面提示');await click(confirm);
       await poll(()=>!visible(box),'确定后商品窗口没有关闭，请检查页面提示');await poll(()=>selectedProduct(id),`窗口已关闭，但未能核实页面已添加商品ID ${id}，请核对后继续`);
     }
   }catch(e){lastFieldDiagnostic={field:'product',label:'商品搜索与勾选',phase,reason:e.message,...QCProductPicker.diagnostic(document,visible)};throw Error(`${phase}：${e.message}`);}
 }
 async function selectAsset(kind,keys,beforeSelection=null){
   if(kind==='product'){if(keys.length!==1)throw Error('每条计划仅选择清单指定的一个商品');return selectProduct(String(keys[0]),beforeSelection);}
   const isProduct=kind==='product';let modal=dialog();
   if(!modal){const open=findButton(kind+'Open');if(!open)throw Error(`找不到${isProduct?'添加商品':'选择已有视频'}按钮，请校准或手动打开选择弹窗`);await click(open);modal=await poll(dialog,'没有识别到唯一的选择弹窗，请手动打开后重试');}
   // Do not choose inside an unrelated modal.
   if(!(isProduct?/商品|货品/:/视频|素材/).test(modal.textContent))throw Error('当前弹窗类型不匹配，请关闭其他弹窗后重试');
   for(const key of keys){say(`正在精确匹配${isProduct?'商品':'视频'}：${key}`);
     const search=findField(kind+'Search',modal);if(!search)throw Error('找不到弹窗搜索框，请在校准中点选对应搜索框');
     await setInput(search,key);search.focus();for(const type of ['keydown','keyup'])search.dispatchEvent(new KeyboardEvent(type,{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));
     const searchButtons=[...modal.querySelectorAll('button,[role=button]')].filter(e=>visible(e)&&['搜索','查询'].includes(e.textContent.trim()));if(searchButtons.length===1)await click(searchButtons[0]);
     const result=await poll(()=>itemRow(modal,key,isProduct),`没有找到唯一匹配的${isProduct?'商品ID':'视频ID或完整文件名'} ${key}，请核对或手动选择`,12000);if(beforeSelection)await beforeSelection();await selectItem(result);
   }
   const confirm=findButton(kind+'Confirm',modal);if(!confirm)throw Error('找不到唯一的弹窗确定按钮，请校准或手动完成选择');await click(confirm);
   await poll(()=>!visible(modal),'选择弹窗未关闭，请检查错误提示，勿重复添加');
 }
 async function fill(){
   if(!lifecycle.check()||busy)return;busy=true;stopRequested=false;try{
     const claim=await send('CLAIM');if(!claim){const existing=await send('ROW');say(existing?.message?`本页状态：${QCCore.statusLabels[existing.status]||existing.status}\n${existing.message}\n处理后点击“继续本页”，不需要重新创建整批。`:'本页没有正在执行的计划。请从工作台开始，或处理后点击“继续本页”。');return;}activeRow=claim.row;knownRowId=activeRow.id;lastCheckAt=Date.now();manualProduct=$('ack').checked;await loadProfile();$('row').textContent=activeRow.planName;$('tag-wanted').textContent='本条完整标签：'+(activeRow.videoTag||'未设置');say('等待建计划表单加载…');
     if(location.hostname==='qianchuan.jinritemai.com'&&QCCore.creationEntry(location.href).accountId!==QCCore.creationEntry(claim.entryUrl).accountId)throw Error('当前页面账户与本批所选账户不一致，已停止填写');
     if(stepsRow!==activeRow.id){steps={};stepsRow=activeRow.id;scopeProof=null;$('scope-ack').checked=false;}
     QCCore.validateTitles(activeRow.title);
     await poll(()=>inputs().length>=2,'未识别到建计划表单。请检查入口、登录状态及页面是否加载完成',16000);
     const delaySec=Math.max(0,Math.min(30,Math.round(Number(claim.preFillDelaySec)||0)));
     if(delaySec>0&&!steps.product&&!steps.preWaitDone){
       for(let rem=delaySec;rem>0;rem--){
         await guard();
         const label=`0/8 开填前等待页面稳定（剩余 ${rem}s）`;
         say(label);progress.textContent=label;reportStep(label,0,8);
         await wait(1000);
       }
       steps.preWaitDone=true;
     }
     await step('product','1/8 添加商品 → 搜索商品ID → 下一步添加抖音号',async()=>{if(!manualProduct&&!selectedProduct(activeRow.productId)){
       if(activeRow.productAttempted&&!QCProductPicker.douyinPanel(document,visible))throw Error('本条已尝试选择商品，请先检查本页，手动核对商品ID并勾选“商品已手动选好”后继续');
       // Local checkpoint: a retry never blindly repeats an uncertain product selection.
       const checkpoint='qc_product_attempt:'+activeRow.id;
       if((await safeStorage.get(checkpoint))[checkpoint]&&!QCProductPicker.panel(document,visible)&&!QCProductPicker.douyinPanel(document,visible))throw Error('本条已尝试选择商品，请核对页面商品ID。正确后勾选“商品已手动选好”再继续');
       await selectAsset('product',[activeRow.productId],()=>safeStorage.set({[checkpoint]:true}));
     }});
     await step('douyin','2/8 核对并添加投放抖音号（必须先于自选素材）',ensureProductDouyin);
     await step('affiliate','2/8 关闭联盟达人自动投和含达人佣金出价',disableAffiliateOptions);
     await step('cost','2/8 控成本投放 → 等待系统ROI → 填写你的ROI',async()=>{await chooseCost();say('等待系统ROI更新后填写你的目标…');await wait(450);await guard();await replaceField('roi',activeRow.roi);});
     await step('budget','3/8 填写投放日预算',async()=>{const e=await poll(()=>findField('dailyBudget'),'找不到投放日预算，请校准');await setInput(e,activeRow.dailyBudget,{numeric:true,resolve:()=>findField('dailyBudget')});});
     await step('benefits','3/8 关闭增值权益（智能优惠券/智能运费险）',()=>disableBenefitSwitches({settle:true}));
     await step('self','4/8 打开“添加自选素材”抽屉',chooseSelf);
     if(['skip_video','tag_library'].includes(activeRow.videoMode)){
       const matDrawer=QCProductPicker.materialDrawer(document,visible);
       let videoProof=activeRow.videoProof;
       if(activeRow.videoMode==='tag_library'){
         await step('materialProducts','5/8 确认本条素材商品',materialProducts);
         await step('videos','6/8 本地上传 → 商品标签 → 90条/页 → 逐页全选',async()=>{try{steps.videoProof=await QCTagVideos.run(activeRow,{doc:document,visible,click,poll,setInput,guard,knownTrigger:(label,box)=>mapped(label==='来源'?'videoSource':'videoTag',box),open:()=>findButton('videoOpen',QCProductPicker.materialDrawer(document,visible)||document),planCount:addedVideoCount,say,read:async key=>(await safeStorage.get(key))[key],store:(key,value)=>safeStorage.set({[key]:value})});lastFieldDiagnostic=null;}catch(e){lastFieldDiagnostic={field:'videoTag',reason:e.message,...(e.videoDiagnostic||QCTagVideos.diagnostic(document,visible,activeRow.videoTag))};throw e;}});
         videoProof=steps.videoProof||videoProof;if(!videoProof||addedVideoCount()!==videoProof.count)throw Error('视频最终数量未核实，请在本页检查素材');
       }
       if(matDrawer){
         await step('titles','7/8 在“添加自选素材”抽屉补齐全部标题',()=>fillTitles(activeRow,{manualFirst:false}));
         if(!titleProof(titleSection(),QCCore.getTitles(activeRow.title))){delete steps.titles;throw Error('标题目标数量或新增内容尚未核实，请在原页继续');}
         await step('materialConfirm','7/8 保存“添加自选素材”抽屉',async()=>{
           if(!QCProductPicker.materialDrawer(document,visible))return;
           const findReadyConfirm=()=>{
             const curBox=QCProductPicker.materialDrawer(document,visible);
             if(!curBox)return null;
             return QCProductPicker.confirm(curBox,visible)||QCProductPicker.drawerConfirm(document,visible);
           };
           const setRawVal=(inp,val,inputType='insertText',data=null)=>{
             if(inp.isContentEditable)inp.textContent=val;
             else{
               const proto=inp instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
               Object.getOwnPropertyDescriptor(proto,'value').set.call(inp,val);
             }
             if(typeof InputEvent==='function')inp.dispatchEvent(new InputEvent('input',{bubbles:true,inputType,data}));
             else inp.dispatchEvent(new Event('input',{bubbles:true}));
             inp.dispatchEvent(new KeyboardEvent('keyup',{bubbles:true,key:data||'Backspace'}));
           };
           const hasLengthErr=(inp,scope)=>{
             const box=inp.closest?.('.title-item-box,.oc-creative-title');
             if(box&&(!scope||scope.contains?.(box))&&/请输入\s*5\s*[-~～]\s*55\s*个字/.test(box.textContent||''))return true;
             for(let p=inp.parentElement,n=0;p&&p!==scope&&n<9;p=p.parentElement,n++){
               if(QCTitleFill.inlineInputs(p,visible).length>1)break;
               if(/请输入\s*5\s*[-~～]\s*55\s*个字/.test(p.textContent||''))return true;
             }
             return false;
           };
           const nudgeTitleInput=async(inp)=>{
             if(!inp||!inp.isConnected||inp.disabled||inp.readOnly)return false;
             const orig=String(inp.isContentEditable?inp.textContent:inp.value||'');
             if(!orig||orig.length<5)return false;
             const limit=inp.maxLength>0?Math.min(inp.maxLength,55):55;
             const append=orig.length<limit;
             const temp=append?orig+'1':orig.slice(0,-1);
             await guard();
             inp.focus();
             if(!document.hasFocus()){inp.dispatchEvent(new FocusEvent('focus',{bubbles:false}));inp.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));}
             setRawVal(inp,temp,append?'insertText':'deleteContentBackward',append?'1':null);
             await wait(180);
             if(!inp.isConnected)return false;
             await guard();
             setRawVal(inp,orig,append?'deleteContentBackward':'insertText',append?null:orig.slice(-1));
             inp.dispatchEvent(new Event('change',{bubbles:true}));
             inp.blur();
             if(!document.hasFocus()){inp.dispatchEvent(new FocusEvent('blur',{bubbles:false}));inp.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));}
             await wait(180);
             const actual=String(inp.isContentEditable?inp.textContent:inp.value||'');
             if(actual!==orig)throw Error('标题刷新校验后未恢复原文，已暂停以免改动标题内容');
             return true;
           };
           let btn=await poll(findReadyConfirm,'wait-confirm-fast',1200).catch(()=>null);
           if(!btn&&QCProductPicker.materialDrawer(document,visible)){
             const curBox=QCProductPicker.materialDrawer(document,visible);
             const inline=curBox?QCTitleFill.inlineInputs(curBox,visible):[];
             const flagged=inline.filter(inp=>hasLengthErr(inp,curBox));
             const nudged=new Set();
             if(flagged.length){
               say('检测到千川标题框误报“请输入5-55个字”，正在自动补输1并删除以刷新校验…');
               for(const inp of flagged){
                 nudged.add(inp);
                 await nudgeTitleInput(inp);
                 btn=findReadyConfirm();if(btn)break;
               }
             }
             if(!btn)btn=await poll(findReadyConfirm,'wait-confirm-after-flagged',800).catch(()=>null);
             if(!btn&&inline.length){
               for(const inp of inline){
                 if(nudged.has(inp))continue;
                 if(document.activeElement===inp)inp.blur();
                 inp.dispatchEvent(new FocusEvent('blur',{bubbles:false}));
                 inp.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));
               }
               btn=await poll(findReadyConfirm,'wait-confirm-after-blur',800).catch(()=>null);
             }
             if(!btn&&inline.length){
               say('“确定”按钮仍不可用，正在逐个刷新标题校验（临时加1后立即删回原文）…');
               for(const inp of inline){
                 if(nudged.has(inp))continue;
                 await nudgeTitleInput(inp);
                 btn=findReadyConfirm();if(btn)break;
               }
             }
           }
           try{
             if(!btn)btn=await poll(findReadyConfirm,'“添加自选素材”右下角确定按钮不可用，请检查素材/标题提示',15000);
           }catch(e){
             const curBox=QCProductPicker.materialDrawer(document,visible);
             const allConf=[...(curBox||document).querySelectorAll('button,[role=button]')].filter(b=>visible(b)&&/^(确定|确认)/.test(norm(b.textContent||''))).map(b=>({text:b.textContent.trim().slice(0,30),disabled:b.disabled,ariaDisabled:b.getAttribute('aria-disabled'),cls:clsStr(b).slice(0,80)}));
             const lengthErrCount=curBox?QCTitleFill.inlineInputs(curBox,visible).filter(inp=>hasLengthErr(inp,curBox)).length:0;
             lastFieldDiagnostic={field:'materialConfirm',drawerFound:Boolean(curBox),confirmButtons:allConf,lengthErrCount,reason:e.message};
             throw e;
           }
           await click(btn);
           await poll(()=>!QCProductPicker.materialDrawer(document,visible),'点击确定后“添加自选素材”抽屉未关闭，请检查页面提示',12000);
         });
         await step('name','8/8 填写计划名称',async()=>{const e=await poll(()=>findField('planName'),'找不到计划名称，请校准');await setInput(e,activeRow.planName);});
         await disableAffiliateOptions({settle:false});
         await disableBenefitSwitches({settle:false});
         verifyBasics(activeRow);
       }else{
         await step('name','7/8 填写计划名称',async()=>{const e=await poll(()=>findField('planName'),'找不到计划名称，请校准');await setInput(e,activeRow.planName);});
         verifyBasics(activeRow);
         await step('titles','8/8 自动点击添加标题并补齐标题',()=>fillTitles(activeRow,{manualFirst:false}));
         await disableAffiliateOptions({settle:false});
         await disableBenefitSwitches({settle:false});
         verifyBasics(activeRow);if(!titleProof(titleSection(),QCCore.getTitles(activeRow.title))){delete steps.titles;throw Error('标题目标数量或新增内容尚未核实，请在原页继续');}
       }
       const saved=activeRow,ready=saved.videoMode==='tag_library';
       const batch=await send('REPORT',{id:saved.id,status:ready?'ready':'waiting_video',videoProof,message:ready?'商品、抖音号、投放参数、视频及标题已自动填写，待核对发布':'商品、抖音号、投放参数及标题已自动填写，视频由用户添加，未发布'});activeRow=null;
       const next=batch?.rows?.find(r=>r.id===batch.activeId);titleCopy.hide();say(`标题已自动补齐至${QCCore.getTitles(saved.title).length}条。\n${next?`已自动继续下一条：${next.planName}`:'本批填写结束，原页面保留供你核对并手动发布。'}`);progress.textContent=next?'本条完成 · 已继续下一条':'填写完成 · 待核对发布';return;
     }
     await step('materialProducts','5/8 素材区域选择本条商品 → 核对勾选与添加视频',materialProducts);
     await step('videos',activeRow.videoMode==='associated_library'?'6/8 添加视频 → 本地上传来源 → 关联视频':activeRow.videoMode==='folder_upload'?'6/8 添加视频 → 上传视频 → 上传所选文件夹':'6/8 添加视频 → 上传视频 → 等你选择电脑视频',()=>activeRow.videoMode==='associated_library'?allProductVideos(activeRow):activeRow.videoMode==='folder_upload'?folderVideo(activeRow):manualVideo());
     await step('titles','7/8 添加并核实全部标题',()=>fillTitles(activeRow));
     await step('name','8/8 修改计划名称',async()=>{const e=await poll(()=>findField('planName'),'找不到计划名称，请校准');await setInput(e,activeRow.planName);});
     await disableAffiliateOptions({settle:false});
     await disableBenefitSwitches({settle:false});
     // Verify after all fields, catching page-side cascading changes.
     verifyBasics(activeRow);
     if(!titleProof(titleSection(),QCCore.getTitles(activeRow.title))){delete steps.titles;throw Error('最终核对时全部标题未能全部确认，请检查');}
     const saved=activeRow;
     say(`商品 ${saved.productId}\n控成本、ROI、日预算、视频、全部标题和计划名称已填。\n正在打开下一条计划；本页保留，供你核对并手动发布。`);progress.textContent='填写完成 · 自动继续下一条';
     const batch=await send('REPORT',{id:saved.id,status:'ready',message:'控成本、ROI、预算、视频、全部标题和名称已填写；待核对发布'});activeRow=null;
     const next=batch?.rows?.find(r=>r.id===batch.activeId);
     say(`商品 ${saved.productId}\n本条已填写，待你核对账户、商品、素材、时段并手动发布。\n${next?`已转到下一条：${next.planName}`:'本批填写结束，已打开的计划页全部保留。'}`);progress.textContent=next?'本条完成 · 已自动继续下一条':'本批填写结束 · 待逐页核对发布';
   }catch(e){say(e.message);if(activeRow){try{await send('REPORT',{id:activeRow.id,status:e.code==='WAIT_UPLOAD'?'waiting_upload':'needs_help',videoProof:steps.videoProof||activeRow.videoProof,message:e.message,diagnostic:{step:progress.textContent,field:lastFieldDiagnostic}});}catch{}}}
   finally{busy=false;await refreshRow();}
 }
 function verifyBasics(row){for(const k of ['planName','roi','dailyBudget']){const e=findField(k);const v=e?.isContentEditable?e.textContent:e?.value;if(!e || !(String(v)===row[k]||(['roi','dailyBudget'].includes(k)&&String(v).trim()!==''&&Number(v)===Number(row[k])))){delete steps[k==='planName'?'name':k==='roi'?'cost':'budget'];throw Error(`${fields[k].label}在填写后发生变化，请检查并重试`);}}}
 async function fillOpenedTitles({manualFirst=true}={}){
   if(!lifecycle.check()||busy)return;const r=await send('ROW');if(busy||!r||!['skip_video','tag_library'].includes(r.videoMode)||!(r.status==='waiting_titles'||r.status==='needs_help'&&r.titleHandoff))return;
   busy=true;stopRequested=false;try{
     await send('RETRY');activeRow=r;say('标题窗口打开后，正在按顺序填入全部标题…');progress.textContent='8/8 填写并核实全部标题';
     await fillTitles(r,{manualFirst});await disableBenefitSwitches({settle:false});verifyBasics(r);if(!titleProof(titleSection(),QCCore.getTitles(r.title)))throw Error('全部标题未全部核实，请在原页核对后继续');
     const ready=r.videoMode==='tag_library';if(ready&&(!r.videoProof||addedVideoCount()!==r.videoProof.count))throw Error('标题已填，但视频数量发生变化，请在原页核对');
     const batch=await send('REPORT',{id:r.id,status:ready?'ready':'waiting_video',message:ready?'商品、ROI、预算、名称、全部标签视频和全部标题已填；待核对发布':'商品、ROI、预算、名称和全部标题已填；视频由用户添加，未发布'});activeRow=null;const next=batch?.rows?.find(x=>x.id===batch.activeId);
     say(`全部标题已填写并核实。${ready?'全部视频数量已核实。':'视频由你自己添加。'}\n${next?`已自动继续下一条：${next.planName}`:'本批填写结束，原页面保留供你核对并手动发布。'}`);progress.textContent=next?'本条完成 · 已继续下一条':'本批填写结束 · 待核对发布';
   }catch(e){say(e.message);if(activeRow){try{await send('REPORT',{id:activeRow.id,status:'needs_help',message:e.message,diagnostic:{step:'填写用户打开的标题窗口'}});}catch{}}activeRow=null;
   }finally{busy=false;await refreshRow();}
 }
 async function finishManualTitles(row){
   if(busy)throw Error('当前仍在填写，请稍候');const r=await send('ROW');if(!r||r.id!==row.id||r.status!=='waiting_titles')throw Error('本页当前没有待处理的标题');
   if(dialog())throw Error('请先在千川确认或关闭标题窗口，再继续下一计划');await disableBenefitSwitches({settle:false});verifyBasics(r);
   const ready=r.videoMode==='tag_library';if(ready&&(!r.videoProof||addedVideoCount()!==r.videoProof.count))throw Error('视频数量与本条已核实的数量不同，请在原页检查');
   const batch=await send('REPORT',{id:r.id,status:ready?'ready':'waiting_video',message:ready?'基础信息和视频已填；标题已由用户处理。未发布':'基础信息已填；标题已由用户处理，视频待用户添加。未发布'});const next=batch?.rows?.find(x=>x.id===batch.activeId);
   say(`本页保留，${ready?'请核对后手动发布。':'视频由你自己添加并核对发布。'}\n${next?`已自动转到下一条：${next.planName}`:'本批基础填写结束，所有页面已保留。'}`);progress.textContent=next?'已继续下一条':'本批结束 · 待核对发布';await refreshRow();
 }
 function rowSig(r){return r?[r.id||'',r.status||'',r.videoTag||'',r.videoProof?.count||0,r.titleHandoff?1:0,r.archived?1:0].join('|'):'';}
 async function refreshRow(){if(!lifecycle.check())return;try{const r=await send('ROW');if(!lifecycle.check())return;if(r){knownRowId=r.id||knownRowId;lastRowSig=rowSig(r);const rTags=QCCore.tagList(r.videoTag);$('tag-wanted').textContent=`本条视频标签（${rTags.length||0}个）：`+(rTags.join('、')||'未设置');tagDetails.hidden=r.videoMode!=='tag_library';if(shadow.activeElement!==$('current-video-tag'))$('current-video-tag').value=rTags.join('，');$('current-video-tags').replaceChildren();for(const tag of QCCore.tagList(r.videoTagOptions||r.videoTag)){const option=document.createElement('option');option.value=tag;$('current-video-tags').append(option);}$('apply-video-tag').disabled=busy||Boolean(r.videoProof)||!['opening','filling','needs_help','interrupted','skipped'].includes(r.status);$('row').textContent=r.planName;if(r.archived){$('retry').disabled=true;$('skip').disabled=true;$('upload-ready').hidden=true;autoTitles.hidden=true;$('video-details').hidden=true;titleCopy.hide();say('这是以前批次保留的页面。新批次已另开页面，本页不会自动重复填写；原有表单供你自行核对。');return;}if(document.activeElement!==host)$('videos').value=r.videos||'';$('retry').disabled=busy||!(['needs_help','interrupted','skipped'].includes(r.status)||r.videoMode==='skip_video'&&r.status==='waiting_upload');$('upload-ready').disabled=busy||r.status!=='waiting_upload';$('skip').disabled=busy||!['needs_help','waiting_upload','waiting_titles'].includes(r.status);const manual=['skip_video','tag_library'].includes(r.videoMode);$('video-details').hidden=manual;$('upload-ready').hidden=manual;autoTitles.hidden=!manual||!(r.status==='waiting_titles'||r.status==='needs_help'&&r.titleHandoff);autoTitles.disabled=busy;if(manual&&['waiting_titles','waiting_video'].includes(r.status))await titleCopy.show(r,!busy&&r.status==='waiting_titles');else titleCopy.hide();}else{$('retry').disabled=true;$('skip').disabled=true;$('upload-ready').disabled=true;autoTitles.hidden=true;titleCopy.hide();}}catch{}}
 function action(fn){return async()=>{if(!lifecycle.check())return;try{await fn();}catch(e){say(e.message);}};}
 autoTitles.onclick=action(()=>fillOpenedTitles({manualFirst:false}));
 document.addEventListener('click',e=>{if(extensionRetired||e.composedPath().includes(host)||calibration)return;const add=findButton('titleOpen');if(add&&e.composedPath().includes(add))fillOpenedTitles().catch(err=>say(err.message));},true);
 $('entry').onclick=action(async()=>{if(inputs().length<2)throw Error('请先进入千川乘方的新建计划表单，再设置入口');await send('ENTRY');say('当前页已设为入口。回到工作台填写清单即可。请确认这是乘方新建页，而非已有计划编辑页。');});
 $('manager').onclick=action(()=>send('MANAGER'));
 $('retry').onclick=action(async()=>{if(busy)throw Error('正在执行，请稍候');const row=await send('ROW');if(row?.titleHandoff&&row.status==='needs_help')return fillOpenedTitles({manualFirst:false});await send('RETRY');activeRow=null;await fill();});
 $('skip').onclick=action(async()=>{stopRequested=true;await send('SKIP');activeRow=null;say('本条已跳过。');});
 $('stop').onclick=action(async()=>{stopRequested=true;await send('STOP');say('已停止，页面保留。');});
 $('ack').onchange=()=>{manualProduct=$('ack').checked;};
 $('scope-ack').onchange=action(async()=>{scopeProof=null;if(!$('scope-ack').checked)return;const box=dialog(),r=await send('ROW');if(!box||!r){$('scope-ack').checked=false;throw Error('请先打开本条商品的视频弹窗并筛选到对应视频，再勾选');}scopeProof={modal:box,productId:r.productId,filter:filterSignature(box)};say(`已记录你对商品 ${r.productId} 当前筛选范围的核对；继续本页后仅处理该范围。`);});
 $('video-fill').onclick=action(async()=>{if(busy)throw Error('当前仍在填写，请稍候');const r=await send('ROW');if(!r)throw Error('本页未关联计划');if(['needs_help','interrupted'].includes(r.status)){await send('RETRY');activeRow=null;await fill();return;}await send('VIDEO_DATA',{videos:$('videos').value});busy=true;activeRow=null;stopRequested=false;try{await allProductVideos({...r,videos:$('videos').value});say('本商品视频已选择，请核对素材后继续补齐标题。');}finally{busy=false;}});
 async function continueAfterVideo(){if(busy)throw Error('当前仍在填写，请稍候');const r=await send('ROW');if(!r)throw Error('本页未关联计划');if(dialog())throw Error('请先在千川视频窗口完成上传并确认添加，关闭窗口后再继续');const count=addedVideoCount();if(count===0)throw Error('页面视频数量仍为0，请先添加视频');if(stepsRow!==r.id){steps={};stepsRow=r.id;}if(['needs_help','interrupted','waiting_upload'].includes(r.status)){steps.videos=true;steps.awaitingManual=false;await send('RETRY');activeRow=null;await fill();return;}stopRequested=false;activeRow=null;await fillTitles(r);await send('VIDEO_DONE');say('全部标题已填写，视频核对完成。请在千川页检查后发布计划。');}
 $('video-done').onclick=action(continueAfterVideo);$('upload-ready').onclick=action(continueAfterVideo);
 $('locate-publish').onclick=action(async()=>{const r=await send('ROW');if(r?.status!=='ready')throw Error('请先完成素材、全部标题和基础信息，再核对发布');const a=[...document.querySelectorAll('button,[role=button]')].filter(e=>visible(e)&&norm(e.textContent)==='发布计划');if(a.length!==1)throw Error('找不到唯一的“发布计划”按钮，请在页面底部检查');a[0].scrollIntoView({block:'center'});a[0].style.outline='3px solid #ff9c2b';say('已定位千川“发布计划”按钮。核对账户、商品、预算、时段、全部标题及平台提示后，请手动点击。未替你勾选托管或协议。');});
 function selector(e){if(e.id&&document.querySelectorAll('#'+CSS.escape(e.id)).length===1)return '#'+CSS.escape(e.id);for(const a of ['data-testid','name']){const v=e.getAttribute(a);if(v){const s=e.tagName.toLowerCase()+`[${a}="${CSS.escape(v)}"]`;if(document.querySelectorAll(s).length===1)return s;}}
   const parts=[];for(let p=e;p&&p!==document.body;p=p.parentElement){const siblings=[...p.parentElement.children].filter(x=>x.tagName===p.tagName);parts.unshift(p.tagName.toLowerCase()+':nth-of-type('+(siblings.indexOf(p)+1)+')');const s='body>'+parts.join('>');if(document.querySelectorAll(s).length===1&&document.querySelector(s)===e)return s;}return 'body>'+parts.join('>');}
 function endPick(){calibration=null;document.removeEventListener('click',pick,true);document.removeEventListener('keydown',escape,true);$('cal-note').textContent='';}
 function escape(e){if(e.key==='Escape'){endPick();say('已取消点选');}}
 function pick(e){if(e.composedPath().includes(host))return;e.preventDefault();e.stopImmediatePropagation();const k=calibration;const target=fields[k].buttons?(e.target.closest('button,[role=button],a,[role=combobox],[role=option],label')||(fields[k].text?e.target:null)):QCPageFields.inputAt(e.target,{visible});
   if(!target||target.disabled||target.readOnly||dangerous(target)||target.type==='password'||target.type==='file'){say('请点选对应的可编辑输入框或选择按钮，不能选择提交、保存、只读或登录控件');return;}
   profile[k]={selector:selector(target),tag:target.tagName,type:target.getAttribute('type')||'',text:fields[k].buttons?norm(target.textContent):'',hint:fields[k].aliases?norm(hint(target)):''};
   safeStorage.set({[currentKey()]:profile}).then(()=>{endPick();say(`${fields[k].label}已校准。请完成其余校准后点击“继续本页”。`);}).catch(err=>say(err.message));}
 $('pick').onclick=()=>{if(!lifecycle.check())return;endPick();calibration=$('field').value;$('cal-note').textContent=`请点击网页上的：${fields[calibration].label}（Esc取消）`;document.addEventListener('click',pick,true);document.addEventListener('keydown',escape,true);};
 $('clear').onclick=action(async()=>{profile={};await safeStorage.remove(currentKey());say('本页校准已清除。');});
 // Both the expanded heading and the collapsed bubble can be moved. Keep the
 // whole visible control inside the viewport, including after a resize.
 const layoutKey='qc_widget_layout_v1';
 let layout={collapsed:true,panel:null,mini:null},widgetDrag=null,widgetTouched=false,suppressMiniClickUntil=0;
 const widgetMode=()=>layout.collapsed?'mini':'panel';
 const validPoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
 function placeWidget(point){
   const r=host.getBoundingClientRect(),pad=12;
   const x=Math.max(pad,Math.min(window.innerWidth-r.width-pad,validPoint(point)?point.x:16));
   const y=Math.max(pad,Math.min(window.innerHeight-r.height-pad,validPoint(point)?point.y:window.innerHeight-r.height-24));
   host.style.right='auto';host.style.bottom='auto';host.style.left=x+'px';host.style.top=y+'px';return {x,y};
 }
 function showWidget(){
   $('panel').hidden=layout.collapsed;$('mini').style.display=layout.collapsed?'block':'none';
   host.style.width=layout.collapsed?'max-content':Math.max(80,Math.min(296,window.innerWidth-24))+'px';
   placeWidget(layout[widgetMode()]);
 }
 function rememberWidget(){return safeStorage.set({[layoutKey]:layout}).catch(()=>{});}
 function toggleWidget(collapsed){
   widgetTouched=true;const r=host.getBoundingClientRect();layout[widgetMode()]={x:r.left,y:r.top};layout.collapsed=collapsed;
   if(!validPoint(layout[widgetMode()]))layout[widgetMode()]={x:r.left,y:r.top};
   showWidget();rememberWidget();
 }
 $('mini').title='按住拖动，单击展开';$('mini').style.touchAction='none';$('mini').style.cursor='grab';$('mini').style.userSelect='none';
 $('drag').title='按住标题栏拖动，位置会自动记住';$('drag').style.userSelect='none';
 host.style.pointerEvents='none';$('panel').style.pointerEvents='auto';$('mini').style.pointerEvents='auto';
 $('min').onclick=()=>toggleWidget(true);
 $('mini').onclick=e=>{if(Date.now()<suppressMiniClickUntil){e.preventDefault();e.stopImmediatePropagation();return;}toggleWidget(false);};
 const dockLeft=document.createElement('button');dockLeft.textContent='↙';dockLeft.title='移到左下角';dockLeft.setAttribute('aria-label','移到左下角');$('min').before(dockLeft);
 dockLeft.onclick=()=>{widgetTouched=true;layout.panel=null;layout.mini=null;showWidget();const r=host.getBoundingClientRect();layout[widgetMode()]={x:r.left,y:r.top};rememberWidget();};
 for(const handle of [$('drag'),$('mini')]){
   handle.addEventListener('pointerdown',e=>{
     if(e.button!==0||handle===$('drag')&&e.target.closest('button'))return;
     widgetTouched=true;const r=host.getBoundingClientRect();widgetDrag={id:e.pointerId,startX:e.clientX,startY:e.clientY,x:r.left,y:r.top,moved:false};handle.setPointerCapture(e.pointerId);
   });
   handle.addEventListener('pointermove',e=>{
     const d=widgetDrag;if(!d||d.id!==e.pointerId)return;
     if(Math.hypot(e.clientX-d.startX,e.clientY-d.startY)>4)d.moved=true;
     if(!d.moved)return;e.preventDefault();placeWidget({x:d.x+e.clientX-d.startX,y:d.y+e.clientY-d.startY});
   });
   const endDrag=e=>{
     if(!widgetDrag||widgetDrag.id!==e.pointerId)return;
     const moved=widgetDrag.moved;widgetDrag=null;
     if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);
     if(moved){suppressMiniClickUntil=Date.now()+350;const r=host.getBoundingClientRect();layout[widgetMode()]={x:r.left,y:r.top};rememberWidget();}
   };
   handle.addEventListener('pointerup',endDrag);handle.addEventListener('pointercancel',endDrag);
   handle.addEventListener('lostpointercapture',endDrag);
 }
 window.addEventListener('resize',()=>{if(!widgetDrag)showWidget();});
 if(typeof ResizeObserver==='function')new ResizeObserver(()=>{if(!widgetDrag)placeWidget(layout[widgetMode()]);}).observe(host);
 showWidget();
 safeStorage.get(layoutKey).then(data=>{if(extensionRetired||!lifecycle.check()||widgetTouched)return;const saved=data[layoutKey];if(saved)layout={collapsed:saved.collapsed===true,panel:validPoint(saved.panel)?saved.panel:null,mini:validPoint(saved.mini)?saved.mini:null};showWidget();}).catch(()=>{});
 lifecycle.listenStorage((changes,area)=>{
   if(area!=='local'||!changes.state?.newValue)return;
   const s=changes.state.newValue;
   if(s.paused||!s.running||(activeRow&&s.activeId!==activeRow.id))stopRequested=true;
   // Avoid O(N^2) ROW IPC storm: idle/completed tabs skip unrelated STEP updates.
   if(busy&&activeRow&&s.activeId===activeRow.id)return;
   if(knownRowId){
     const own=(s.rows||[]).find(r=>r.id===knownRowId)||(s.historyRows||[]).find(r=>r.id===knownRowId)||null;
     const sig=rowSig(own);
     if(sig===lastRowSig)return;
     lastRowSig=sig;
   }
   return refreshRow();
 }).catch(e=>say(e.message));
 lifecycle.watch();window.addEventListener('pagehide',()=>lifecycle.close(),{once:true});
 loadProfile().then(refreshRow).then(fill).catch(e=>say(e.message));
})();
