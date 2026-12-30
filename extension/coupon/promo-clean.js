(function(root){
 'use strict';
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const visible=e=>Boolean(e&&e.isConnected&&e.getClientRects().length>0&&getComputedStyle(e).display!=='none'&&getComputedStyle(e).visibility!=='hidden');
 const all=(s,p=document)=>[...p.querySelectorAll(s)];

 function checkCancelled(){
  if(root.__ddPromoCleanCancelled)throw Error('已停止作废优惠操作');
 }
 async function wait(fn,label,ms=20000){
  const end=Date.now()+ms;
  while(Date.now()<end){
   checkCancelled();
   let v;try{v=fn();}catch{}
   if(v)return v;
   await sleep(120);
  }
  throw Error(`${label}未就绪，请打开原页检查`);
 }
 function tableSpinning(scope=document){
  return all('.ecom-mcenter-spin-spinning,.ecom-mcenter-spin-blur,.auxo-spin-spinning',scope).some(el=>{
   if(el.classList?.contains('ecom-mcenter-spin-blur'))return true;
   return visible(el);
  });
 }
 function tableIsEmpty(scope=document){
  if(all('.ecom-mcenter-table-placeholder,.auxo-empty',scope).some(visible))return true;
  return /暂无数据|无匹配|没有找到/.test((scope.querySelector('tbody')?.innerText||'').trim());
 }
 // Wait until initial page table finishes its mount fetch before touching any search input/button!
 async function waitInitialTableSettled(scope=document,label='页面初始列表'){
  await wait(()=>{
   if(tableSpinning(scope))return false;
   const hasRows=all('tr[data-row-key]',scope).filter(visible).length>0;
   return hasRows||tableIsEmpty(scope);
  },label,18000);
  await sleep(280);
  if(tableSpinning(scope)){
   await wait(()=>!tableSpinning(scope),label,15000);
   await sleep(220);
  }
 }
 function apiXhrCount(pathHint=''){
  try{
   return performance.getEntriesByType('resource').filter(r=>{
    if(r.initiatorType!=='xmlhttprequest'&&r.initiatorType!=='fetch')return false;
    const name=String(r.name||'');
    // Exclude background telemetry/heartbeat requests so they never masquerade as search responses!
    if(/zijieapi\.com|snssdk\.com|bytegoofy\.com|bytescm\.com|mcs\.|mon\.|log\.|collect| batch\/?\?biz_id=/i.test(name))return false;
    if(pathHint&&!name.includes(pathHint))return true;
    return true;
   }).length;
  }catch{return 0;}
 }
 async function waitQuerySettled(scope=document,label='查询结果',baseApiCount=null){
  const t0=Date.now();
  let sawActivity=false;
  while(Date.now()-t0<4500){
   checkCancelled();
   if(tableSpinning(scope)||(baseApiCount!==null&&apiXhrCount()>baseApiCount)){
    sawActivity=true;
    break;
   }
   await sleep(60);
  }
  if(sawActivity||tableSpinning(scope)){
   await wait(()=>!tableSpinning(scope),label,18000);
  }
  await sleep(280);
  if(tableSpinning(scope)){
   await wait(()=>!tableSpinning(scope),label,15000);
   await sleep(200);
  }
  return sawActivity;
 }
 async function setNativeInput(el,value,label='搜索框'){
  if(!el||el.disabled||el.readOnly)throw Error(`${label}不可编辑`);
  el.scrollIntoView({block:'center'});
  el.focus();
  const strVal=String(value);
  const prevVal=el.value;
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
  if(setter)setter.call(el,strVal);
  else el.value=strVal;
  if(el._valueTracker){
   try{el._valueTracker.setValue(prevVal);}catch{}
  }
  el.dispatchEvent(new Event('input',{bubbles:true}));
  el.dispatchEvent(new Event('change',{bubbles:true}));
  await sleep(100);
  if(String(el.value).trim()!==strVal.trim()){
   throw Error(`${label}写入失败（期望 ${strVal}，实际 ${el.value}）`);
  }
 }
 function verifyPage(expectedPath,expectedShop,pageLabel){
  const u=new URL(location.href);
  if(u.origin!=='https://fxg.jinritemai.com'||!u.pathname.startsWith(expectedPath)){
   throw Error(`当前页面不是「${pageLabel}」（${u.pathname}）`);
  }
  const shop=DDCore.shopName(document,{strict:true});
  if(!shop)throw Error(`未能识别「${pageLabel}」顶部店铺名称，请确认已登录抖店`);
  if(expectedShop&&shop!==expectedShop){
   throw Error(`当前抖店（${shop}）与已锁定店铺（${expectedShop}）不一致，已停止操作`);
  }
  return shop;
 }
 function mainButtons(text,nearInput=null){
  const candidates=all('button').filter(b=>visible(b)&&!b.disabled&&(b.textContent||'').trim()===text&&!b.closest('.ecom-mcenter-drawer-content,.ecom-mcenter-modal-content,[role="dialog"]'));
  if(candidates.length<=1||!nearInput)return candidates;
  const formScope=nearInput.closest('form,[class*="filter" i],[class*="search" i]')||nearInput.parentElement?.parentElement?.parentElement;
  const scoped=formScope?candidates.filter(b=>formScope.contains(b)):[];
  return scoped.length?scoped:candidates;
 }
 function clickButtonRobust(btn){
  btn.scrollIntoView({block:'center'});
  btn.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}));
  btn.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}));
  btn.click();
 }
 async function closeOpenDrawers(){
  const drawers=all('.ecom-mcenter-drawer-content').filter(visible);
  for(const d of drawers){
   const closeBtn=d.querySelector('.ecom-mcenter-drawer-close')||all('button',d).find(b=>visible(b)&&/^(取消|关闭|确定)$/.test((b.textContent||'').trim()));
   if(closeBtn){closeBtn.click();await sleep(220);}
  }
 }
 function findPriceRiskRow(productId){
  const pid=String(productId||'').trim();
  const re=new RegExp(`商品\\s*ID\\s*[：:]\\s*${pid}(?:\\D|$)`);
  for(const tr of all('tr[data-row-key], .ecom-mcenter-table-tbody tr').filter(visible)){
   const rk=String(tr.getAttribute('data-row-key')||'');
   if(rk===pid||rk.startsWith(pid+'_'))return tr;
   if(re.test(tr.innerText||tr.textContent||''))return tr;
  }
  return null;
 }
 function hasOtherProductRows(productId){
  const pid=String(productId||'').trim();
  for(const tr of all('tr[data-row-key]').filter(visible)){
   const rk=String(tr.getAttribute('data-row-key')||'');
   if(rk&&rk!==pid&&!rk.startsWith(pid+'_'))return true;
  }
  return false;
 }

 // 1) Inspect product on /ffa/marketing/price-risk -> 叠加详情
 async function inspectProductOverlay(data={}){
  root.__ddPromoCleanCancelled=false;
  const pid=String(data.productId||'').trim();
  if(!/^\d{5,40}$/.test(pid))throw Error('价格风控查询的商品ID格式无效');
  const shop=await wait(()=>verifyPage('/ffa/marketing/price-risk',data.expectedShop||'','价格风控'),'价格风控页面',20000);
  await closeOpenDrawers();
  await waitInitialTableSettled(document,'价格风控初始列表');

  const findSearchInput=()=>{
   const inps=all('input[placeholder*="商品 ID"],input[placeholder*="商品ID"]').filter(e=>visible(e)&&!e.closest('.ecom-mcenter-drawer-content,[role="dialog"]'));
   return inps.length===1?inps[0]:null;
  };
  const searchInp=await wait(findSearchInput,'价格风控商品ID输入框',15000);

  const allFilterBtn=all('button,span,div').find(e=>visible(e)&&!e.children.length&&(e.textContent||'').trim()==='全部商品'&&e.closest('[class*="filter" i],[class*="quick" i],form,main'));
  if(allFilterBtn){
   const btn=allFilterBtn.closest('button')||allFilterBtn;
   if(btn.tagName==='BUTTON'&&!/primary|active|selected|checked/i.test(btn.className||'')){
    clickButtonRobust(btn);
    await waitQuerySettled(document,'切换全部商品',apiXhrCount());
   }
  }

  for(let attempt=0;attempt<2;attempt++){
   await setNativeInput(searchInp,pid,'价格风控商品ID输入框');
   const queryBtns=mainButtons('查询',searchInp);
   if(!queryBtns.length)throw Error('价格风控页面未找到「查询」按钮');
   const baseApi=apiXhrCount();
   clickButtonRobust(queryBtns[0]);
   await waitQuerySettled(document,'价格风控查询结果',baseApi);
   const filtered=!tableSpinning(document)&&(Boolean(findPriceRiskRow(pid))||(!hasOtherProductRows(pid)&&(tableIsEmpty(document)||all('tr[data-row-key]').filter(visible).length===0)));
   if(filtered)break;
  }

  await wait(()=>{
   if(tableSpinning(document))return false;
   if(findPriceRiskRow(pid))return true;
   if(!hasOtherProductRows(pid)&&(tableIsEmpty(document)||all('tr[data-row-key]').filter(visible).length===0))return true;
   return false;
  },`价格风控商品 ${pid} 查询结果刷新`,10000);

  if(String(searchInp.value).trim()!==pid)throw Error('价格风控搜索框商品ID被重置，请重试');
  const row=findPriceRiskRow(pid);
  if(!row){
   return {shop,productId:pid,found:false,minPriceText:'',riskFlags:[],giftIds:[],discountIds:[],couponCount:0};
  }

  const tds=all('td',row).map(c=>(c.innerText||'').replace(/\s+/g,' ').trim());
  const minPriceText=tds[2]||'';
  const rowText=(row.innerText||'').replace(/\s+/g,' ').trim();
  const riskFlags=['0元风险','低于红线价','低于风险折扣'].filter(flag=>rowText.includes(flag));

  const overlayBtn=all('button,a,span',row).find(e=>visible(e)&&(e.textContent||'').trim()==='叠加详情');
  if(!overlayBtn)throw Error(`商品 ${pid} 行未找到「叠加详情」按钮`);
  clickButtonRobust(overlayBtn.closest('button,a')||overlayBtn);

  const drawer=await wait(()=>{
   const d=all('.ecom-mcenter-drawer-content').find(el=>visible(el)&&/叠加详情/.test(el.innerText||''));
   if(!d||tableSpinning(d))return null;
   const txt=d.innerText||'';
   if(!/参与活动列表/.test(txt))return null;
   if(/暂无参与活动/.test(txt)||all('tr',d).length>=2||tableIsEmpty(d))return d;
   return null;
  },`商品 ${pid} 叠加详情抽屉`,15000);

  await sleep(180);
  const drawerText=(drawer.innerText||'').replace(/\s+/g,' ').trim();
  for(const flag of ['0元风险','低于红线价','低于风险折扣']){
   if(drawerText.includes(flag)&&!riskFlags.includes(flag))riskFlags.push(flag);
  }

  const giftSet=new Set(),discountSet=new Set();
  let couponCount=0;
  for(const tr of all('tr',drawer)){
   const cells=all('th,td',tr).map(c=>(c.innerText||'').replace(/\s+/g,' ').trim());
   const parsed=CouponCore.classifyOverlayRow({rowKey:tr.getAttribute('data-row-key'),cells});
   if(!parsed)continue;
   if(parsed.kind==='coupon')couponCount++;
   else if(parsed.kind==='gift'){
    if(!parsed.id||!/^\d{8,32}$/.test(parsed.id))throw Error(`叠加详情中识别到新人礼金但未读到有效数字活动ID（${parsed.nameText}）`);
    giftSet.add(parsed.id);
   }else if(parsed.kind==='discount'){
    if(!parsed.id||!/^\d{8,32}$/.test(parsed.id))throw Error(`叠加详情中识别到单品直降但未读到有效数字活动ID（${parsed.nameText}），已拒绝盲删`);
    discountSet.add(parsed.id);
   }
  }

  await closeOpenDrawers();
  await wait(()=>!all('.ecom-mcenter-drawer-content').some(visible),'关闭叠加详情抽屉',8000).catch(()=>{});

  return {
   shop,
   productId:pid,
   found:true,
   minPriceText,
   riskFlags,
   giftIds:[...giftSet],
   discountIds:[...discountSet],
   couponCount
  };
 }

 function findConfirmModal(){
  const modals=all('.ecom-mcenter-modal.ecom-mcenter-modal-confirm,.ecom-mcenter-modal-content,[role="dialog"]').filter(m=>visible(m)&&/失效/.test(m.innerText||''));
  return modals.find(m=>!modals.some(other=>other!==m&&m.contains(other)))||modals[0]||null;
 }
 async function confirmInvalidationModal(expectedBtnTexts,label){
  const modal=await wait(()=>findConfirmModal(),`${label}确认弹窗`,10000);
  const btns=all('button',modal).filter(visible);
  const okBtn=btns.find(b=>expectedBtnTexts.includes((b.textContent||'').trim()));
  if(!okBtn||okBtn.disabled)throw Error(`${label}确认弹窗未找到可用的「${expectedBtnTexts.join('/')}」按钮`);
  const baseApi=apiXhrCount();
  clickButtonRobust(okBtn);
  await wait(()=>!findConfirmModal(),`${label}确认弹窗关闭`,12000);
  await waitQuerySettled(document,`${label}列表刷新`,baseApi);
 }

 // 2) Invalidate 新人礼金 by exact activityId on /ffa/marketing/union/allowance/home
 async function invalidateGiftById(data={}){
  root.__ddPromoCleanCancelled=false;
  const aid=String(data.activityId||'').trim();
  if(!/^\d{8,32}$/.test(aid))throw Error(`新人礼金活动ID格式无效：${aid}`);
  const shop=await wait(()=>verifyPage('/ffa/marketing/union/allowance/home',data.expectedShop||'','新人礼金活动管理'),'新人礼金页面',20000);
  await waitInitialTableSettled(document,'新人礼金初始列表');

  const findInp=()=>{
   const list=all('input#apply_id,input[name="apply_id"],input[placeholder*="活动ID"]').filter(visible);
   return list.length===1?list[0]:null;
  };
  const inp=await wait(findInp,'新人礼金「活动ID」搜索框',15000);

  const idRe=new RegExp(`ID\\s*[：:]\\s*${aid}(?:\\D|$)`);
  const findTargetRow=()=>{
   for(const tr of all('tr[data-row-key], .ecom-mcenter-table-tbody tr').filter(visible)){
    if(String(tr.getAttribute('data-row-key')||'')===aid)return tr;
    if(idRe.test(tr.innerText||tr.textContent||''))return tr;
   }
   return null;
  };
  const hasUnrelatedRows=()=>all('tr[data-row-key]').filter(visible).some(tr=>{
   const rk=String(tr.getAttribute('data-row-key')||'');
   return rk&&rk!==aid&&!idRe.test(tr.innerText||tr.textContent||'');
  });

  for(let attempt=0;attempt<2;attempt++){
   await setNativeInput(inp,aid,'新人礼金活动ID搜索框');
   const qBtns=mainButtons('查询',inp);
   if(!qBtns.length)throw Error('新人礼金页面未找到「查询」按钮');
   const baseApi=apiXhrCount();
   clickButtonRobust(qBtns[0]);
   await waitQuerySettled(document,'新人礼金查询结果',baseApi);
   if(!hasUnrelatedRows())break;
  }

  await wait(()=>{
   if(tableSpinning(document))return false;
   if(findTargetRow()&&!hasUnrelatedRows())return true;
   if(!hasUnrelatedRows()&&(tableIsEmpty(document)||all('tr[data-row-key]').filter(visible).length===0))return true;
   return false;
  },`新人礼金活动 ${aid} 精确过滤结果`,2500).catch(()=>{});

  if(String(inp.value).trim()!==aid)throw Error('新人礼金活动ID搜索框内容变化，已停止作废');
  if(hasUnrelatedRows())throw Error(`新人礼金查询未完成过滤（仍显示其他活动行），已停止作废以防误操作`);
  const row=findTargetRow();
  if(!row)return {shop,activityId:aid,invalidated:false,reason:'not_found'};

  const findInvalidateAction=r=>all('span,button,a',r).find(e=>visible(e)&&(e.textContent||'').trim()==='作废');
  const act=findInvalidateAction(row);
  if(!act)return {shop,activityId:aid,invalidated:false,reason:'already_inactive'};

  clickButtonRobust(act);
  await confirmInvalidationModal(['失效','确定'],'新人礼金作废');

  let verified=await wait(()=>{
   const cur=findTargetRow();
   return !cur||!findInvalidateAction(cur);
  },'新人礼金状态更新',4500).then(()=>true,()=>false);

  if(!verified){
   const qBtns=mainButtons('查询',inp);
   if(qBtns[0])clickButtonRobust(qBtns[0]);
   await waitQuerySettled(document,'新人礼金二次复核',apiXhrCount());
   verified=await wait(()=>{
    const cur=findTargetRow();
    return !cur||!findInvalidateAction(cur);
   },`核实新人礼金 ${aid} 已失效`,8000).then(()=>true,()=>false);
  }
  if(!verified)throw Error(`新人礼金 ${aid} 点击失效后仍显示「作废」按钮，已暂停以免叠加资损`);
  return {shop,activityId:aid,invalidated:true,reason:'ok'};
 }

 // Strict row-level matcher for 单品直降: NEVER allows clicking any row that doesn't match expectedActivityIds + fiber product check!
 function refreshFiberStamps(){
  try{document.dispatchEvent(new CustomEvent('__dd_stamp_limitsales_fiber'));}catch{}
 }
 function limitsalesRowMatchesId(tr,aid,pid){
  const rk=String(tr.getAttribute('data-row-key')||'').trim();
  const campId=String(tr.dataset?.ddCampaignId||'').trim();
  const merchId=String(tr.dataset?.ddMerchantId||'').trim();
  const idMatched=(campId&&campId===aid)||(merchId&&merchId===aid)||rk===aid||(aid.length>=15&&(rk.startsWith(aid)||rk.endsWith(aid)));
  if(!idMatched)return false;
  // If MAIN-world fiber product metadata is stamped and complete, verify productId membership too!
  if(tr.dataset?.ddProductsComplete==='1'){
   const pids=String(tr.dataset.ddProductIds||'').split(',').filter(Boolean);
   if(!pids.includes(pid))return false;
  }
  return true;
 }

 // 3) Invalidate 单品直降 ONLY for exact expectedActivityIds discovered in 叠加详情 (1A lock: zero blind clicks!)
 async function invalidateDiscountsByProduct(data={}){
  root.__ddPromoCleanCancelled=false;
  const pid=String(data.productId||'').trim();
  if(!/^\d{5,40}$/.test(pid))throw Error(`单品直降查询的商品ID格式无效：${pid}`);
  const expectedIds=Array.isArray(data.expectedActivityIds)?[...new Set(data.expectedActivityIds.map(x=>String(x||'').trim()).filter(Boolean))]:[];
  if(!expectedIds.length||expectedIds.some(id=>!/^\d{8,32}$/.test(id))){
   throw Error(`缺少商品 ${pid} 在叠加详情中的单品直降活动ID，拒绝盲目操作单品直降列表`);
  }

  const shop=await wait(()=>verifyPage('/ffa/marketing/tools/limitsales',data.expectedShop||'','单品直降活动管理'),'单品直降页面',20000);
  await waitInitialTableSettled(document,'单品直降初始列表');

  const findPidInput=()=>{
   const list=all('input#product_id,input[name="product_id"],input[placeholder*="商品ID"]').filter(visible);
   return list.length===1?list[0]:null;
  };
  let inp=await wait(findPidInput,'单品直降「商品ID」搜索框',15000);

  if(String(inp.value||'').trim()&&String(inp.value||'').trim()!==pid){
   const resetBtns=mainButtons('重置',inp);
   if(resetBtns.length){
    const baseApi=apiXhrCount();
    clickButtonRobust(resetBtns[0]);
    await waitQuerySettled(document,'单品直降重置',baseApi);
    inp=await wait(findPidInput,'单品直降「商品ID」搜索框',10000);
   }
  }

  const runSearchQuery=async()=>{
   inp=await wait(findPidInput,'单品直降「商品ID」搜索框',10000);
   await setNativeInput(inp,pid,'单品直降商品ID搜索框');
   inp.focus();
   inp.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));
   inp.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));
   const qBtns=mainButtons('查询',inp);
   if(!qBtns.length)throw Error('单品直降页面未找到「查询」按钮');
   const baseApi=apiXhrCount();
   clickButtonRobust(qBtns[0]);
   await waitQuerySettled(document,'单品直降查询结果',baseApi);
   refreshFiberStamps();
  };

  await runSearchQuery();
  // Request MAIN-world fiber stamping callback if provided, or check data-row-key directly
  const findInvalidateAction=r=>all('span,button,a',r).find(e=>visible(e)&&(e.textContent||'').trim()==='作废');
  const anyMatchingRow=()=>all('tr[data-row-key]').filter(visible).some(tr=>expectedIds.some(aid=>limitsalesRowMatchesId(tr,aid,pid)));
  const hasForeignRowsByFiber=()=>all('tr[data-row-key]').filter(visible).some(tr=>{
   if(tr.dataset?.ddProductsComplete==='1'){
    const pids=String(tr.dataset.ddProductIds||'').split(',').filter(Boolean);
    if(!pids.includes(pid))return true;
   }
   return false;
  });

  // If query didn't take effect on first click (e.g. target ID not visible yet & table isn't empty), retry search once
  if((!anyMatchingRow()&&!tableIsEmpty(document))||hasForeignRowsByFiber()){
   await runSearchQuery();
  }

  inp=findPidInput();
  if(!inp||String(inp.value).trim()!==pid){
   throw Error(`单品直降搜索框商品ID不一致（期望 ${pid}），已停止作废`);
  }
  if(hasForeignRowsByFiber()){
   throw Error(`单品直降查询未成功过滤到商品 ${pid}（列表仍含其他商品活动），已立即停机保护其他优惠`);
  }
  const unmatchedActiveCount=all('tr[data-row-key]').filter(tr=>visible(tr)&&Boolean(findInvalidateAction(tr))&&!expectedIds.some(aid=>limitsalesRowMatchesId(tr,aid,pid))).length;
  if(!anyMatchingRow()&&unmatchedActiveCount>0){
   throw Error(`单品直降查询结果未找到目标活动（ID:${expectedIds.join('、')}），但列表存在其他可作废活动，疑似查询未生效，已立即停机保护`);
  }

  let invalidatedCount=0;
  const invalidatedIds=[];
  const invalidatedKeys=[];

  // Strictly iterate ONLY over the exact expectedActivityIds from 叠加详情 — NEVER touch any other row!
  for(const aid of expectedIds){
   checkCancelled();
   inp=findPidInput();
   if(!inp||String(inp.value).trim()!==pid){
    throw Error(`单品直降搜索框商品ID被篡改（期望 ${pid}），已立即停止`);
   }
   const matchingRows=all('tr[data-row-key]').filter(tr=>visible(tr)&&limitsalesRowMatchesId(tr,aid,pid));
   if(matchingRows.length>1){
    throw Error(`单品直降活动ID ${aid} 匹配到多行（${matchingRows.length} 行），拒绝自动点击作废`);
   }
   if(matchingRows.length===0){
    // Activity not found under this product filter (already deleted/expired or filtered out)
    continue;
   }
   const targetRow=matchingRows[0];
   const act=findInvalidateAction(targetRow);
   if(!act){
    // Already invalidated (no 作废 action on this exact row)
    invalidatedIds.push(aid);
    continue;
   }
   const rowKey=String(targetRow.getAttribute('data-row-key')||'');
   clickButtonRobust(act);
   await confirmInvalidationModal(['确定','失效'],'单品直降作废');
   refreshFiberStamps();

   let gone=await wait(()=>{
    const same=all('tr[data-row-key]').find(tr=>visible(tr)&&limitsalesRowMatchesId(tr,aid,pid));
    return !same||!findInvalidateAction(same);
   },`单品直降 ${aid} 状态更新`,4500).then(()=>true,()=>false);

   if(!gone){
    await runSearchQuery();
    gone=await wait(()=>{
     const same=all('tr[data-row-key]').find(tr=>visible(tr)&&limitsalesRowMatchesId(tr,aid,pid));
     return !same||!findInvalidateAction(same);
    },`核实单品直降 ${aid} 已失效`,8000).then(()=>true,()=>false);
   }
   if(!gone)throw Error(`单品直降 ${aid} 点击确定后仍显示「作废」按钮，已暂停以免叠加资损`);
   invalidatedCount++;
   invalidatedIds.push(aid);
   if(rowKey)invalidatedKeys.push(rowKey);
  }

  return {shop,productId:pid,invalidatedCount,invalidatedIds,invalidatedKeys};
 }

 root.DDCouponPromoClean={
  cancel(){root.__ddPromoCleanCancelled=true;},
  inspectProductOverlay,
  invalidateGiftById,
  invalidateDiscountsByProduct,
  limitsalesRowMatchesId
 };
})(globalThis);
