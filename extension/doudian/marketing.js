(function(root){
 'use strict';
 const sleep=ms=>new Promise(r=>setTimeout(r,ms)),visible=e=>e.getClientRects().length>0&&getComputedStyle(e).display!=='none'&&getComputedStyle(e).visibility!=='hidden';
 const all=(s,p=document)=>[...p.querySelectorAll(s)];
 function one(s,p=document){const items=all(s,p).filter(visible);if(items.length!==1)throw Error('优惠页面控件无法唯一识别：'+s);return items[0];}
 function button(text,p=document){const items=all('button',p).filter(e=>visible(e)&&e.textContent.trim()===text);if(items.length!==1||items[0].disabled)throw Error('优惠按钮不可用：'+text);return items[0];}
 async function wait(fn,label,ms=15000){const end=Date.now()+ms;while(Date.now()<end){let value;try{value=fn();}catch{}if(value)return value;await sleep(150);}throw Error(label+'未就绪');}
 async function setInput(e,value){if(e.disabled||e.readOnly)throw Error('优惠输入框不可编辑');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,String(value));e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));await sleep(120);e.blur();await sleep(250);if(e.classList.contains('ecom-mcenter-input-tag-input'))return;if(!e.isConnected||e.value!==String(value))throw Error('优惠数值未完整写入');}
 async function radio(id,value){const e=one('#'+id+' input[value="'+value+'"]');if(!e.checked){e.click();await sleep(250);}if(!one('#'+id+' input[value="'+value+'"]').checked)throw Error('优惠选项未生效：'+id);}
 const optionText=e=>(e?.textContent||'').replace(/上次选择/g,'').replace(/\s+/g,'');
 async function select(widget,value){const expected=String(value),label=()=>optionText(widget.querySelector('.ecom-mcenter-select-selection-item'));if(label()===expected)return;const selector=one('.ecom-mcenter-select-selector',widget);selector.scrollIntoView({block:'center'});selector.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}));selector.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}));const option=await wait(()=>{const matches=all('.ecom-mcenter-select-item-option').filter(e=>visible(e)&&(e.getAttribute('title')===expected||optionText(e)===expected));return matches.length===1?matches[0]:null;},'优惠下拉选项');option.click();await wait(()=>label()===expected,'优惠下拉值');await sleep(300);}
 function identity(data){const u=new URL(location.href),path=data.kind==='discount'?'/ffa/marketing/tools/limitsales/create':'/ffa/marketing/union/allowance/create';if(u.origin!=='https://fxg.jinritemai.com'||u.pathname!==path)throw Error('优惠新建页面不匹配');const shop=DDCore.shopName(document,{strict:true});if(shop!==data.shop)throw Error('优惠页面店铺不匹配');}
 function dates(kind){const start=Date.parse(one('input[placeholder="开始日期"]').value),end=Date.parse(one('input[placeholder="结束日期"]').value),days=kind==='discount'?7:90;if(!Number.isFinite(start)||Math.abs(end-start-days*86400000)>1000||Math.abs(Date.now()-start)>10*60000)throw Error('活动时间不是本次开始的'+days+'天，请检查原页');return{start,end};}
 function fingerprint(){return JSON.stringify(all('form input').map(e=>({id:e.id,type:e.type,value:e.value,checked:['checkbox','radio'].includes(e.type)?e.checked:undefined})));}
 function productIds(data){const ids=data.activeProductIds??data.productIds??[data.productId];if(!Array.isArray(ids)||!ids.length||ids.length>50||ids.some(id=>typeof id!=='string'||!/^\d{10,24}$/.test(id))||new Set(ids).size!==ids.length)throw Error('优惠商品ID清单无效或重复');return ids;}
 const ALREADY_ACTIVE=/已参与|已参加|已在活动中|已报名|不可重复/;
 function assertIds(actual,expected){if(actual.length!==expected.length||new Set(actual).size!==actual.length||actual.some(id=>!expected.includes(id)))throw Error('优惠商品与本批ID不一致，未提交');}
 function selectedCount(){return Number(document.body.innerText.match(/已选数量\s*(\d+)\s*个/)?.[1]||0);}
 function selectedRows(data){return all(data.kind==='discount'?'tr[class*="index-productRow--"]':'tr[data-row-key]').filter(visible);}
 function rowId(row,data){return data.kind==='gift'?row.getAttribute('data-row-key'):row.innerText.match(/ID\s*[：:]\s*(\d+)/)?.[1];}
 function rowError(text){return /部分规格[^\n]*错误|请展开查看|优惠金额填写错误|活动限量填写错误|当前优惠力度需设置更大/.test(text);}
 async function pages(scope,visit){
  const pager=()=>all('.ecom-mcenter-pagination',scope).filter(visible);
  const control=dir=>{const list=pager();if(list.length>1)throw Error('商品分页控件不唯一');return list[0]?.querySelector('li[title="'+(dir==='prev'?'上一页':'下一页')+'"]');};
  const enabled=e=>e&&!e.className.includes('disabled')&&e.getAttribute('aria-disabled')!=='true'&&!e.querySelector('button')?.disabled;
  const turn=async dir=>{const e=control(dir);if(!enabled(e))return false;const before=pager()[0].querySelector('.ecom-mcenter-pagination-item-active')?.textContent;(e.querySelector('button')||e).click();await wait(()=>pager()[0]?.querySelector('.ecom-mcenter-pagination-item-active')?.textContent!==before,'商品翻页');await sleep(350);await wait(()=>!all('.ecom-mcenter-spin-spinning',scope).some(visible),'商品分页加载');return true;};
  for(let n=0;enabled(control('prev'));n++){if(n>=50)throw Error('商品分页超出范围');await turn('prev');}
  for(let n=0;n<50;n++){await visit();if(!await turn('next'))return;}
  throw Error('商品分页超出范围');
 }
 async function scanSelected(data,visit){
  const seen=new Set();await pages(document,async()=>{
   // Discount uses a virtual list. Scroll through the visible page to read every row.
   const grid=all('[role="grid"]',document).find(visible);
   const collect=()=>{for(const row of selectedRows(data)){const id=rowId(row,data);if(!id||seen.has(id))continue;visit(row,id);seen.add(id);}};
   collect();if(grid){const height=grid.getBoundingClientRect().height;for(let offset=0;offset<=height;offset+=Math.max(200,innerHeight/2)){window.scrollBy(0,grid.getBoundingClientRect().top+offset-150);await sleep(80);collect();}grid.scrollIntoView({block:'end'});await sleep(100);collect();}
  });return [...seen];
 }
 function findAllowanceSyncCheckbox(){
  const av=all('#allowance_value').filter(visible);
  if(av.length===1){
   const cb=av[0].closest('form')?.querySelector('input[type="checkbox"]');
   if(cb)return cb;
  }
  const matches=all('input[type="checkbox"]').filter(cb=>{
   const wrap=cb.closest('form,label,.ecom-mcenter-checkbox-wrapper');
   const txt=(wrap?.innerText||wrap?.textContent||'').replace(/\s+/g,'');
   return /同步创建全店商品参与的?新人礼金/.test(txt);
  });
  return matches.length===1?matches[0]:null;
 }
 function checkSettings(data){
  identity(data);const schedule=dates(data.kind),ids=productIds(data),cfg=DDCore.promotionConfig(data.config);
  if(selectedCount()!==ids.length)throw Error('优惠商品数量与本批不一致，已停止');
  const checked=(id,value)=>one('#'+id+' input[value="'+value+'"]').checked;
  if(data.kind==='gift'){
   if(!checked('auto_renewal','true')||!checked('participate_type','1')||!checked('deduction_discount_type','0'))throw Error('新人礼金规则与设定不一致');
   if(one('#activity_name').value!==data.name)throw Error('新人礼金名称不一致');
  }else{
   if(!one('.market-activity-radio-card-item.active').innerText.startsWith('限量抢购')||!checked('user_limit_type','1')||!checked('renew_switch_on','true')||!checked('config_scope','0'))throw Error('单品直降基础规则不一致');
   if(one('#title').value!==data.name||!one('table[class*="index-headerTable--"] .ecom-mcenter-select-selection-item').textContent.includes('直降'))throw Error('优惠类型不是直降');
   const sync=findAllowanceSyncCheckbox();if(!sync||sync.checked)throw Error('全店新人礼金同步选项未关闭');
  }
  return {schedule,ids,cfg};
 }
 function checkRow(row,id,ids,cfg,data){if(!ids.includes(id))throw Error('优惠中出现本批以外商品');if(rowError(row.innerText))throw Error('商品规格有优惠校验错误，请检查原页：'+id);if(data.kind==='gift'){if(Number(one('input[role="spinbutton"]',row).value)!==cfg.gift)throw Error('新人礼金批量金额未完整生效：'+id);}else if(Number(one('td:nth-child(3) input[role="spinbutton"]',row).value)!==cfg.discount||Number(one('td:nth-child(5) input[role="spinbutton"]',row).value)!==cfg.quantity||one('td:nth-child(6) .ecom-mcenter-select-selection-item',row).textContent.trim()!==String(cfg.perUser))throw Error('单品直降批量金额或限购未完整生效：'+id);}
 function checkAlerts(){if(all('[role="alert"],[class*="form-item-explain-error"]').some(e=>visible(e)&&e.textContent.trim()))throw Error('优惠页面有校验提示，请检查');}
 function checkVisible(data){const {schedule,ids,cfg}=checkSettings(data),rows=selectedRows(data),seen=new Set();if(!rows.length)throw Error('优惠列表正在刷新，请继续本批优惠重试');for(const row of rows){const id=rowId(row,data);if(seen.has(id))throw Error('优惠商品ID重复');seen.add(id);checkRow(row,id,ids,cfg,data);}checkAlerts();return schedule;}
 async function check(data){const {schedule,ids,cfg}=checkSettings(data);
  const actual=await scanSelected(data,(row,id)=>checkRow(row,id,ids,cfg,data));assertIds(actual,ids);
  if(all('[role="alert"],[class*="form-item-explain-error"]').some(e=>visible(e)&&e.textContent.trim()))throw Error('优惠页面有校验提示，请检查');
  return {productIds:actual.sort(),dates:schedule};
 }
 function inspectQueryTags(drawer,ids){
  const contentEls=all('.ecom-mcenter-input-tag-tag-content',drawer);
  const tagInput=all('input.ecom-mcenter-input-tag-input',drawer).find(visible)||null;
  const tagWrap=all('.ecom-mcenter-input-tag',drawer).find(visible)||tagInput?.closest?.('[class*="input-tag"],[class*="search"]')||null;
  const visibleIds=[];
  let collapsed=0;
  for(const e of contentEls){
   const title=(e.getAttribute?.('title')||'').trim();
   const txt=(e.textContent||'').trim();
   const t=/^\d{10,24}$/.test(title)?title:txt;
   if(/^\d{10,24}$/.test(t))visibleIds.push(t);
   else{
    const m=t.match(/^\+\s*(\d+)(?:\.\.\.|…)?$/);
    if(m)collapsed+=Number(m[1]);
   }
  }
  const restEl=tagWrap?all('.ecom-mcenter-input-tag-overflow-rest',tagWrap)[0]:null;
  let restPlus=0;
  if(restEl){
   const m=(restEl.textContent||'').trim().match(/^\+\s*(\d+)(?:\.\.\.|…)?$/);
   if(m)restPlus=Number(m[1]);
  }else if(collapsed===0&&tagWrap){
   const leafPlus=all('.ecom-mcenter-input-tag-tag,span,div',tagWrap)
    .filter(e=>!e.children.length&&/^\+\s*\d+(?:\.\.\.|…)?$/.test((e.textContent||'').trim()))
    .map(e=>Number((e.textContent||'').match(/\d+/)[0]));
   if(leafPlus.length===1)restPlus=leafPlus[0];
  }
  const effectiveCollapsed=collapsed||restPlus;
  const limitEl=tagWrap?all('.ecom-mcenter-input-tag-footer-limit',tagWrap)[0]:null;
  const limitText=limitEl?String(limitEl.textContent||'').trim():'';
  const wrapText=tagWrap?String(tagWrap.innerText||tagWrap.textContent||''):'';
  const cntMatch=(limitText||wrapText).match(/(?<!已选\s*)\b(\d+)\s*\/\s*(\d+)\b/);
  const cntCur=cntMatch?Number(cntMatch[1]):null;
  const cntMax=cntMatch?Number(cntMatch[2]):0;
  const countMatches=cntCur===null?null:cntCur===ids.length;
  const uniqueIds=new Set(visibleIds);
  const exactMatch=visibleIds.length===ids.length&&uniqueIds.size===ids.length&&ids.every(id=>uniqueIds.has(id));
  const subsetOk=visibleIds.length>0&&uniqueIds.size===visibleIds.length&&visibleIds.every(id=>ids.includes(id));
  const collapsedMatch=subsetOk&&effectiveCollapsed>0&&visibleIds.length+effectiveCollapsed===ids.length&&countMatches!==false;
  const countOnlyMatch=subsetOk&&countMatches===true&&cntMax>=ids.length;
  const ready=Boolean(exactMatch||collapsedMatch||countOnlyMatch);
  return {
   ready,
   visibleCount:visibleIds.length,
   expectedCount:ids.length,
   collapsed:effectiveCollapsed,
   limitText:cntMatch?`${cntMatch[1]}/${cntMatch[2]}`:'',
   inputVal:tagInput?String(tagInput.value||'').slice(0,40):'',
   hasWrap:Boolean(tagWrap),
   contentCount:contentEls.length,
   firstSample:visibleIds[0]||contentEls[0]?.textContent?.trim()?.slice(0,24)||''
  };
 }
 function queryTagsReady(drawer,ids){
  return inspectQueryTags(drawer,ids).ready;
 }
 async function chooseProduct(data){
  const ids=productIds({...data,activeProductIds:undefined});
  button('添加商品').click();const drawer=await wait(()=>all('.ecom-mcenter-drawer-content').find(visible),'商品选择窗');
  const tags=all('.ecom-mcenter-input-tag-tag',drawer);if(tags.length)throw Error('商品选择窗已有查询条件');
  await setInput(one('input.ecom-mcenter-input-tag-input',drawer),ids.join(' '));
  const input=one('input.ecom-mcenter-input-tag-input',drawer);input.focus();input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));input.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));
  try{
   await wait(()=>queryTagsReady(drawer,ids),'本批全部商品ID查询条件');
  }catch(err){
   let diag='';
   try{
    const st=inspectQueryTags(drawer,ids);
    diag=`（可见=${st.visibleCount}/${st.expectedCount}，折叠=+${st.collapsed}，计数=${st.limitText||'无'}，标签节点=${st.contentCount}，包裹=${st.hasWrap?'有':'无'}，输入框=${st.inputVal?'残留':'空'}，首项=${st.firstSample||'空'}）`;
   }catch(de){diag=`（诊断异常：${de?.message||de}）`;}
   throw Error((err?.message||'本批全部商品ID查询条件未就绪')+diag);
  }
  one('button[class*="index-searchBtn--"]',drawer).click();await sleep(800);
  await wait(()=>!all('.ecom-mcenter-spin-spinning',drawer).some(visible)&&(all('tr[data-row-key]',drawer).some(e=>ids.includes(e.getAttribute('data-row-key').split('_')[0]))||Boolean(drawer.querySelector('.ecom-mcenter-table-placeholder'))),'目标商品（可能尚在审核或已有优惠冲突）',25000);
  const chosen=new Set(),alreadyDone=[],disabledErrors=[],seen=new Set();
  await pages(drawer,async()=>{for(const row of all('tr[data-row-key]',drawer).filter(visible)){const id=row.getAttribute('data-row-key').split('_')[0],checkbox=one('input[type="checkbox"]',row);if(!ids.includes(id)){if(checkbox.checked)throw Error('选中了本批以外的商品');continue;}seen.add(id);if(checkbox.disabled){const reason=row.innerText.replace(/\s+/g,' ').trim().slice(0,180);if(ALREADY_ACTIVE.test(reason))alreadyDone.push({id,reason});else disabledErrors.push({id,reason:'商品暂不能参加此优惠：'+reason});continue;}if(!checkbox.checked){checkbox.click();await sleep(100);}if(!checkbox.checked)throw Error('商品勾选未生效：'+id);chosen.add(id);}});
  for(const id of ids)if(!seen.has(id))disabledErrors.push({id,reason:'优惠页面未搜索到该商品，请核对商品ID或发布状态'});
  const chosenIds=[...chosen];assertIds(chosenIds,chosenIds);
  if(!chosenIds.length){
   const cancel=all('button',drawer).find(e=>visible(e)&&e.textContent.trim()==='取消');
   if(cancel&&!cancel.disabled)cancel.click();
   data.activeProductIds=[];
   return {chosenIds:[],alreadyDone,disabledErrors};
  }
  button('确定',drawer).click();await wait(()=>!visible(drawer),'关闭商品选择窗');await wait(()=>selectedCount()===chosenIds.length,'本批已选商品');
  data.activeProductIds=chosenIds;
  return {chosenIds,alreadyDone,disabledErrors};
 }
 async function fill(data){
  if(root.__ddMarketingBusy||root.__ddMarketingSubmit)throw Error('本优惠页面已有任务');root.__ddMarketingBusy=true;root.__ddMarketingProof=null;
  try{
   await wait(()=>{identity(data);return document.querySelector('#'+(data.kind==='discount'?'title':'activity_name'));},'优惠新建页面',25000);
   const cfg=DDCore.promotionConfig(data.config);
   if(data.kind==='discount'){
    const card=all('.market-activity-radio-card-item').find(e=>e.innerText.startsWith('限量抢购'));if(!card)throw Error('无法识别限量抢购');if(!card.classList.contains('active')){card.click();await sleep(400);}
    await radio('user_limit_type','1');await radio('renew_switch_on','true');await radio('config_scope','0');
    const sync=await wait(findAllowanceSyncCheckbox,'全店新人礼金同步选项',15000);if(sync.checked){sync.click();await sleep(150);}
    await setInput(one('#title'),data.name);
   }else{await radio('auto_renewal','true');await radio('participate_type','1');await radio('deduction_discount_type','0');await setInput(one('#activity_name'),data.name);}
   dates(data.kind);
   if(/已选数量\s*[1-9]/.test(document.body.innerText))throw Error('新建优惠页面已有商品，未覆盖');
   const selection=await chooseProduct(data);
   if(!selection.chosenIds.length){
    return {token:'',empty:true,chosenIds:[],alreadyDone:selection.alreadyDone,disabledErrors:selection.disabledErrors,message:'本批商品均已参加或暂不可参加，无需重复提交'};
   }
   if(data.kind==='gift')await setInput(one('#credit'),cfg.gift);
   else{
    await select(one('table[class*="index-headerTable--"] .ecom-mcenter-select'),'直降');
    const ids=productIds(data),actual=await scanSelected(data,(row,id)=>{if(!ids.includes(id))throw Error('出现本批以外商品，未批量填充');const box=one('input[type="checkbox"]',row);if(!box.checked)box.click();});assertIds(actual,ids);await sleep(250);
    const bulk=button('批量填充').parentElement,inputs=all('input[role="spinbutton"]',bulk);if(inputs.length!==2)throw Error('无法识别直降批量填写框');
    await setInput(inputs[0],cfg.discount);await setInput(inputs[1],cfg.quantity);await select(one('.ecom-mcenter-select',bulk),cfg.perUser);
   }
   button('批量填充').click();await sleep(700);const checked=await check(data);
   if(!root.__ddMarketingInputWatch){root.__ddMarketingInputWatch=true;root.__ddMarketingRevision=0;for(const type of ['input','change'])document.addEventListener(type,()=>{root.__ddMarketingRevision++;},true);}
   const token=crypto.randomUUID();root.__ddMarketingProof={token,data,snapshot:JSON.stringify(checked),revision:root.__ddMarketingRevision};return{token,empty:false,chosenIds:selection.chosenIds,alreadyDone:selection.alreadyDone,disabledErrors:selection.disabledErrors,message:`已为${selection.chosenIds.length}个商品批量填写并核对`};
  }finally{root.__ddMarketingBusy=false;}
 }
 async function prepareCommit(data){
  const p=root.__ddMarketingProof;if(!p||p.token!==data.token||root.__ddMarketingSubmit)throw Error('优惠提交凭据失效');
  // Scanning a virtual list remounts inputs. Compare validated product IDs,
  // rules and dates across scans, not the transient set/order of DOM inputs.
  const checked=await check(p.data);if(JSON.stringify(checked)!==p.snapshot||p.revision!==root.__ddMarketingRevision)throw Error('优惠表单填写后已变化');
  button('提交');p.preparedAt=Date.now();return{token:p.token};
 }
 function successNodes(){return all('body *').filter(e=>!e.children.length&&/^(活动)?(创建|设置|提交)成功[！!。]?$/.test(e.textContent.trim())&&visible(e));}
 function commitState(data){
  const state=root.__ddMarketingSubmit;if(state?.token===data.token){state.observe();if(state.result==='published')return{state:'published'};}
  // A named activity in the same shop's list is evidence after document navigation.
  const u=new URL(location.href),shop=DDCore.shopName(document);
  const matches=all('tr').filter(r=>all('*',r).some(e=>!e.children.length&&e.textContent.trim()===data.name));
  if(u.origin==='https://fxg.jinritemai.com'&&u.pathname.startsWith('/ffa/marketing/')&&!u.pathname.endsWith('/create')&&shop===data.shop&&matches.length===1)return{state:'published'};
  return{state:state?.token===data.token?state.result:'unknown'};
 }
 function commit(data){
  // Full multi-page verification happens before the durable submit record. Keep the final click synchronous so stopping cannot race a long scan.
  try{const p=root.__ddMarketingProof;if(!p||p.token!==data.token||root.__ddMarketingSubmit||!p.preparedAt||Date.now()-p.preparedAt>5000)throw Error('优惠提交前检查已失效');const schedule=checkVisible(p.data);if(JSON.stringify(schedule)!==JSON.stringify(JSON.parse(p.snapshot).dates))throw Error('优惠活动时间已变化');if(p.revision!==root.__ddMarketingRevision)throw Error('优惠填写后检测到输入操作，请继续本批优惠重新核对');button('提交');}catch(e){return{state:'not-submitted',message:e.message};}
  let scheduled=false;const baseline=new Set(successNodes()),state={token:data.token,result:'pending',observe:()=>{if(successNodes().some(e=>!baseline.has(e))){state.result='published';observer.disconnect();}}},observer=new MutationObserver(()=>{if(scheduled)return;scheduled=true;setTimeout(()=>{scheduled=false;if(state.result!=='published')state.observe();},300);});root.__ddMarketingSubmit=state;observer.observe(document.body,{childList:true,subtree:true,characterData:true});button('提交').click();state.observe();setTimeout(()=>observer.disconnect(),60000);return{state:state.result};
 }
 root.DDMarketing={fill,prepareCommit,commit,commitState};
})(globalThis);
