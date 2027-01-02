(function(root){
 'use strict';
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 function checkCancelled(){if(root.__ddFillCancelled)throw Error('已停止当前条填写');}
 function one(selector,parent=document){const a=[...parent.querySelectorAll(selector)];if(a.length!==1)throw Error('页面结构无法唯一识别，请在原页检查');return a[0];}
 function group(label){const a=[...document.querySelectorAll('.goods-publish-highlight-group')].filter(e=>e.innerText.split('\n').find(v=>v.trim())?.replace(/[\s*]/g,'')===label);if(a.length!==1)throw Error(`无法唯一识别${label}区域，已停止`);return a[0];}
 function pictures(g){return [...g.querySelectorAll('[aria-roledescription="sortable"] img')].map(i=>i.getAttribute('src'));}
 function snapshot(){return {main:pictures(group('主图')),portrait:pictures(group('主图3:4'))};}
 function inspect(){
  const entry=DDCore.copyEntry(location.href),title=one('#pg-title-input'),shop=DDCore.shopName(document,{strict:true});
  const images=snapshot();if(!images.main.length||!title.value.trim())throw Error('来源商品信息尚未加载完成');
  return {...entry,shop,title:title.value,imageCount:images.main.length,portraitCount:images.portrait.length};
 }
 function fieldMeta(e){
  const heading=e.closest?.('.goods-publish-highlight-group')?.innerText?.split('\n').find(v=>v.trim())?.replace(/\s+/g,' ').trim().slice(0,24)||'';
  const box=e.closest?.('[class*="form-item"],[class*="FormItem"],[class*="card"],[class*="sku"],[class*="spec"],tr,li')||e.parentElement?.parentElement;
  const parent=String(box?.innerText||'').replace(/\s+/g,' ').trim().slice(0,60);
  const cls=String(e.className||'').replace(/\s+/g,' ').trim().slice(0,48);
  const vis=Boolean(e.getClientRects?.().length>0&&getComputedStyle(e).visibility!=='hidden');
  return{heading,tag:e.tagName||'',type:e.type||'',cls,visible:vis,parent};
 }
 function formatMeta(m){
  if(!m)return '';
  const parts=[m.heading?`区块:${m.heading}`:'',m.tag?`${m.tag}${m.type?`[${m.type}]`:''}`:'',`可见:${m.visible?'是':'否'}`,m.cls?`cls:${m.cls}`:'',m.parent?`父级:${m.parent}`:''].filter(Boolean);
  return parts.length?` [${parts.join(' | ')}]`:'';
 }
 function formValues(){
  const seen=new Map();return [...document.querySelectorAll('input,textarea,select')].filter(e=>{
   if(e.id==='pg-title-input'||['file','hidden'].includes(e.type))return false;
   // Upload controls belong to the image comparison above, not the product-field comparison.
   const heading=e.closest?.('.goods-publish-highlight-group')?.innerText.split('\n').find(v=>v.trim())?.replace(/[\s*]/g,'');
   return !['主图','主图3:4'].includes(heading);
  }).map(e=>{
   const label=e.getAttribute?.('aria-label')||e.name||e.id||e.placeholder||'未命名商品字段',base=label+'|'+e.type,index=seen.get(base)||0;seen.set(base,index+1);
   const item={key:base+'|'+index,label,type:e.type,value:e.value,checked:['radio','checkbox'].includes(e.type)?e.checked:undefined};
   Object.defineProperty(item,'_meta',{value:fieldMeta(e),enumerable:false});
   return item;
  }).sort((a,b)=>a.key.localeCompare(b.key));
 }
 function checkFields(before,after){if(JSON.stringify(before)===JSON.stringify(after))return;const old=new Map(before.map(e=>[e.key,e])),now=new Map(after.map(e=>[e.key,e]));const keys=[...new Set([...old.keys(),...now.keys()])],key=keys.find(k=>JSON.stringify(old.get(k))!==JSON.stringify(now.get(k))),a=old.get(key),b=now.get(key),meta=b?._meta||a?._meta||null;root.__ddLastFieldDiff={at:new Date().toISOString(),key,before:a||null,after:b||null,meta};throw Error('商品字段变化：'+(b?.label||a?.label||'未知字段')+(a&&b?'（'+String(a.checked??a.value).slice(0,40)+' → '+String(b.checked??b.value).slice(0,40)+'）':a?'（控件消失）':'（新增控件）')+formatMeta(meta)+'，未自动发布');}
 function categoryBusy(){return /正在[^。\n]{0,30}(?:匹配|校验|识别)[^。\n]{0,20}类目|正在[^。\n]{0,15}类目[^。\n]{0,15}(?:匹配|校验|识别)/.test(document.body?.innerText||'');}
 async function stableFields(){const deadline=Date.now()+30000;let prior='',stable=0,current,busy=false;for(let i=0;i<100&&Date.now()<deadline;i++){checkCancelled();busy=categoryBusy();current=formValues();const sig=JSON.stringify(current);stable=!busy&&sig===prior?stable+1:0;prior=busy?'':sig;if(stable>=4)return current;await sleep(300);}throw Error(busy?'等待商品类目校验超时，尚未发布；请待校验结束后继续当前条':'商品字段仍在加载，请等待页面稳定后重试');}
 async function fill(data){
  if(root.__ddFilling||root.__ddPublish)throw Error('本页已有填写或发布任务');root.__ddFilling=true;root.__ddFillCancelled=false;root.__ddFillProof=null;
  try{
   const deadline=Date.now()+25000;let current;
   while(Date.now()<deadline){checkCancelled();try{current=inspect();break;}catch{await sleep(250);}}
   if(!current)throw Error('商品编辑页未就绪，请检查登录及页面加载');
   if(current.productId!==data.productId||current.categoryId!==data.categoryId||current.shop!==data.shop)throw Error('店铺或来源商品不一致，未填写');
   const title=DDCore.validateTitle(data.title),fields=await stableFields(),input=one('#pg-title-input');
   const key=JSON.stringify([current.url,current.shop,title,data.type,data.filename,data.base64]);
   let checkpoint=root.__ddFillCheckpoint;
   if(data.resumeCurrent&&checkpoint?.key!==key)throw Error('原页续填记录已丢失或填写内容已变更，请使用“重新填写”');
   if(!data.resumeCurrent)checkpoint=root.__ddFillCheckpoint={key,other:fields,images:snapshot(),imageSrc:null};
   const other=checkpoint.other,before=checkpoint.images,currentMain=snapshot().main[0];checkFields(other,fields);
   const bytes=Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0));
   const file=new File([bytes],data.filename,{type:data.type});
   DDCore.validateImage(await DDImages.prepare(file));checkCancelled();
   let effectiveKeepMain=(!!checkpoint.imageSrc&&checkpoint.imageSrc===currentMain)||(data.keepSourceMain===true&&currentMain===before.main[0])||await DDImages.matchesRemote(file,currentMain);checkCancelled();
   if(input.value!==title){
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,title);
   input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));input.dispatchEvent(new FocusEvent('blur',{bubbles:true}));
   await sleep(150);checkCancelled();if(input.value!==title)throw Error('标题未完整写入，已停止');
   }
   if(effectiveKeepMain)checkpoint.imageSrc=currentMain;
   if(!effectiveKeepMain){
   const triggerUpload=()=>{
    const first=group('主图').querySelector('[aria-roledescription="sortable"]');if(!first)throw Error('无法识别第一张主图');
    const upload=one('input[type="file"]',first),transfer=new DataTransfer();transfer.items.add(file);upload.files=transfer.files;upload.dispatchEvent(new Event('change',{bubbles:true}));
   };
   triggerUpload();
   const startedAt=Date.now(),end=startedAt+35000;let changed=false,skippedSameUpload=false,retriedUpload=false;
   const slotBusy=slot=>Boolean(slot.querySelector('[class*="loading" i],[class*="spin" i],[class*="progress" i],[role="progressbar"]'))||/上传中|处理中|加载中/.test(slot.innerText||'');
   const uploadErrorText=()=>{
    const toasts=[...document.querySelectorAll('[role="alert"],.auxo-message-error,.byted-message-error,.auxo-message-warning,.byted-message-warning')].filter(visible).map(e=>String(e.innerText||'').trim()).filter(Boolean);
    return toasts.find(t=>/上传失败|格式不支持|超过|超出|像素|尺寸|不能小于|不能大于/.test(t))||'';
   };
   const dupToastFound=()=>[...document.querySelectorAll('[role="alert"],.auxo-message,.byted-message,.auxo-notification,.byted-notification')].filter(visible).some(e=>/图片(?:重复|已存在|相同)|无需重复上传|与原图一致/.test(String(e.innerText||'').trim()));
   while(Date.now()<end){checkCancelled();
    const slot=group('主图').querySelector('[aria-roledescription="sortable"]'),img=slot?.querySelector('img'),src=img?.getAttribute('src');
    if(src&&src!==currentMain&&/^(https?:)?\/\//.test(src)&&img.complete&&img.naturalWidth>0){changed=true;checkpoint.imageSrc=src;break;}
    const errText=uploadErrorText();if(errText)throw Error('主图上传失败：'+errText);
    if(dupToastFound()&&img?.complete&&img.naturalWidth>0){
     const reallySame=await DDImages.matchesRemote(file,currentMain);
     if(reallySame){changed=true;effectiveKeepMain=true;skippedSameUpload=true;checkpoint.imageSrc=currentMain;break;}
     throw Error('抖店提示图片重复但像素比对与来源图不一致，已拦截未发布，请检查原页');
    }
    if(!retriedUpload&&Date.now()-startedAt>=12000&&slot&&!slotBusy(slot)&&src===currentMain&&!/上传失败/.test(slot.innerText||'')){
     retriedUpload=true;
     try{triggerUpload();}catch{}
    }
    await sleep(300);
   }
   if(!changed)throw Error('主图未成功替换（仍为原来源图），已拦截未发布，请检查原页上传状态');
   await sleep(skippedSameUpload?200:600);
   }
   checkFields(other,await stableFields());checkCancelled();
   const after=snapshot();
   if(!effectiveKeepMain&&after.main[0]===before.main[0])throw Error('主图仍为原来源图，已拦截未发布，请检查原页');
   if(!DDCore.imagesMatch(before,after,{allowSameFirst:effectiveKeepMain})||after.main[0]!==checkpoint.imageSrc)throw Error('图片数量或其他图片发生变化，请检查原页');
   if(input.value!==title)throw Error('页面标题与清单不一致，请检查原页');
   root.__ddFillProof={token:crypto.randomUUID(),entry:current,title,images:snapshot(),other:formValues()};
   return {title,imageCount:before.main.length,portraitCount:before.portrait.length,message:effectiveKeepMain?'标题已填写，检测到首图与来源一致已自动跳过上传；其他图片及表单值核对通过':'标题和首图已填写，其他图片及表单值核对通过'};
  }finally{root.__ddFilling=false;}
 }
 function visible(e){return e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';}
 function buttonBusy(btn){if(!btn)return true;if(btn.disabled||btn.getAttribute('aria-disabled')==='true'||btn.getAttribute('aria-busy')==='true')return true;if(/loading|spin/i.test(String(btn.className||'')))return true;return Boolean(btn.querySelector('[class*="loading"],[class*="spin"],.auxo-btn-loading-icon'));}
 function blockingAlerts(){return [...document.querySelectorAll('[role="alert"],.auxo-message-error,.auxo-message-warning,.byted-message-error,.byted-message-warning,.auxo-form-item-explain-error,[class*="explain-error"]')].filter(visible).map(e=>String(e.innerText||'').trim()).filter(Boolean);}
 function pageSignature(){
  const btns=[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()==='发布商品'&&visible(b));
  const btn=btns.length===1?btns[0]:null;
  let forms=[],images={main:[],portrait:[]};try{forms=formValues();}catch{}try{images=snapshot();}catch{}
  return JSON.stringify({
   url:location.href,
   title:document.querySelector('#pg-title-input')?.value||'',
   images,
   forms,
   dialogs:[...document.querySelectorAll('[role="dialog"],.auxo-modal,.byted-modal')].filter(visible).length,
   alerts:blockingAlerts().slice(0,10),
   btn:btn?{text:btn.innerText.trim(),busy:buttonBusy(btn),cls:String(btn.className||'')}:null
  });
 }
 function successNodes(){return [...document.querySelectorAll('body *')].filter(e=>e.children.length===0&&(/^(商品)?发布成功[！!。]?$/.test(e.textContent.trim())||/^商品提交成功(?:[，,。！!]|$)/.test(e.textContent.trim()))&&visible(e));}
 function checkProof(title){
  if(categoryBusy())throw Error('商品类目正在校验，尚未发布；请待校验结束后继续当前条');
  const proof=root.__ddFillProof;if(!proof||proof.title!==title)throw Error('没有本次填写凭据，不能自动发布');
  const current=inspect();if(current.url!==proof.entry.url||current.shop!==proof.entry.shop||current.title!==proof.title||JSON.stringify(snapshot())!==JSON.stringify(proof.images))throw Error('填写后页面内容已变化，未自动发布');checkFields(proof.other,formValues());
  const buttons=[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()==='发布商品'&&visible(b));
  if(buttons.length!==1||buttonBusy(buttons[0]))throw Error('发布按钮不可用，请检查原页');
  if([...document.querySelectorAll('[role="dialog"],.auxo-modal,.byted-modal')].some(visible))throw Error('页面有待处理弹窗，未自动发布');
  return {proof,button:buttons[0]};
 }
 async function preparePublish(data){if(root.__ddPublish)throw Error('本页已经提交过发布');await stableFields();const {proof}=checkProof(data.title);return{token:proof.token};}
 function publishedId(state){
  if(state.result!=='published'||!state.baselineLinks||!successNodes().length)return;
  const found=[];const read=href=>{try{const u=new URL(href,location.href);if(u.origin!=='https://fxg.jinritemai.com'||u.pathname!=='/ffa/g/create'||u.searchParams.has('copyid'))return;for(const key of ['id','product_id','goods_id']){const values=u.searchParams.getAll(key);if(values.length===1&&/^\d{5,40}$/.test(values[0])&&values[0]!==state.sourceProductId)found.push(values[0]);}}catch{}};
  read(location.href);for(const a of document.querySelectorAll('a[href]'))if(/^(?:编辑商品|查看商品|继续编辑|去编辑)$/.test(a.textContent.trim())&&visible(a)&&!state.baselineLinks.has(a.href))read(a.href);
  const ids=[...new Set(found)];if(ids.length===1)return ids[0];
 }
 function publishState(data){
  const state=root.__ddPublish;if(!state||state.token!==data.token)return{state:'unknown'};
  state.observe();
  if(state.result!=='published'&&data?.allowRetry===true&&state.clickCount<(state.maxRetries||3)+1&&Date.now()-state.lastClickAt>=(state.retryIntervalMs||2500)){
   if(location.href===state.startUrl&&!categoryBusy()&&!blockingAlerts().length){
    const curSig=pageSignature();
    if(curSig===state.lastSig){
     try{
      const ready=checkProof(root.__ddFillProof?.title);
      if(ready.proof.token===data.token){
       state.clickCount++;state.lastClickAt=Date.now();
       ready.button.click();state.observe();
       state.lastSig=pageSignature();
      }
     }catch{}
    }else{
     state.lastSig=curSig;
    }
   }
  }
  const retryCount=Math.max(0,(state.clickCount||1)-1);
  return{state:state.result,productId:publishedId(state),retryCount,message:state.result==='published'?'页面已确认发布成功':retryCount>0?`页面无变化，已自动补点发布 (${retryCount}/${state.maxRetries||3})…`:'等待发布结果'};
 }
 function submit(data){
  if(root.__ddPublish)return{state:'unknown'};
  let ready;try{ready=checkProof(root.__ddFillProof?.title);if(ready.proof.token!==data.token)throw Error('发布凭据不匹配');}catch(e){return{state:'not-submitted',message:e.message};}
  const baseline=new Set(successNodes()),state={token:data.token,sourceProductId:ready.proof.entry.productId,baselineLinks:new Set([...document.querySelectorAll('a[href]')].map(a=>a.href)),startUrl:location.href,clickCount:1,maxRetries:3,retryIntervalMs:2500,lastClickAt:Date.now(),lastSig:'',result:'pending',observe:()=>{if(successNodes().some(e=>!baseline.has(e))){state.result='published';observer.disconnect();}}};
  let scheduled=false;const observer=new MutationObserver(()=>{if(scheduled)return;scheduled=true;setTimeout(()=>{scheduled=false;if(state.result!=='published')state.observe();},300);});root.__ddPublish=state;
  observer.observe(document.body,{childList:true,subtree:true,characterData:true});
  // Mark the document before the click: reinjection or a second call cannot click twice.
  ready.button.click();state.observe();state.lastSig=pageSignature();setTimeout(()=>observer.disconnect(),60000);
  return publishState(data);
 }
 function recoveryState(data){const entry=DDCore.copyEntry(location.href),shop=DDCore.shopName(document,{strict:true});if(entry.productId!==data.productId||entry.categoryId!==data.categoryId||shop!==data.shop)throw Error('原页来源商品或店铺已变化');if(root.__ddPublish||successNodes().length)return{state:'unknown'};const title=document.querySelector('#pg-title-input');if(!title)throw Error('原页不是可填写的商品页面');const buttons=[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()==='发布商品'&&visible(b));if(buttons.length!==1)throw Error('原页尚未加载完成，请稍后继续当前条');if([...document.querySelectorAll('[role="dialog"]')].some(visible))throw Error('原页有弹窗，请先处理后继续');return{state:'editable'};}
 root.DDSimilar={inspect,fill,preparePublish,submit,publishState,recoveryState,cancelFill:()=>{root.__ddFillCancelled=true;return{ok:true};}};
})(globalThis);
