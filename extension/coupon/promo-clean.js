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
  return all('.ecom-mcenter-spin-spinning,.auxo-spin-spinning',scope).some(visible);
 }
 function xhrCount(){
  try{
   return performance.getEntriesByType('resource').filter(r=>r.initiatorType==='xmlhttprequest'||r.initiatorType==='fetch').length;
  }catch{return 0;}
 }
 async function waitSpinDone(scope=document,label='列表加载',minWaitMs=260,timeoutMs=20000,baseXhr=null,{requireNetwork=false}={}){
  const t0=Date.now();
  let sawSpin=false,sawXhr=false;
  const detectLimit=baseXhr!==null?6000:minWaitMs;
  while(Date.now()-t0<detectLimit){
   checkCancelled();
   if(tableSpinning(scope))sawSpin=true;
   if(baseXhr!==null&&xhrCount()>baseXhr)sawXhr=true;
   if(sawSpin||sawXhr)break;
   await sleep(60);
  }
  if(requireNetwork&&baseXhr!==null&&!sawSpin&&!sawXhr){
   throw Error(`${label}未检测到查询请求响应，已暂停以防误操作未筛选列表`);
  }
  if(sawSpin||tableSpinning(scope)){
   await wait(()=>!tableSpinning(scope),label,timeoutMs);
  }
  // Wait a brief quiet window in case a chained render/XHR settles right after
  await sleep(260);
  if(tableSpinning(scope)){
   await wait(()=>!tableSpinning(scope),label,timeoutMs);
   await sleep(180);
  }
 }
 async function setNativeInput(el,value,label='搜索框'){
  if(!el||el.disabled||el.readOnly)throw Error(`${label}不可编辑`);
  el.scrollIntoView({block:'center'});
  el.focus();
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
  if(setter)setter.call(el,String(value));
  else el.value=String(value);
  el.dispatchEvent(new Event('input',{bubbles:true}));
  el.dispatchEvent(new Event('change',{bubbles:true}));
  await sleep(80);
  if(String(el.value).trim()!==String(value).trim()){
   throw Error(`${label}写入失败（期望 ${value}，实际 ${el.value}）`);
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
 function mainButtons(text){
  return all('button').filter(b=>visible(b)&&!b.disabled&&(b.textContent||'').trim()===text&&!b.closest('.ecom-mcenter-drawer-content,.ecom-mcenter-modal-content,[role="dialog"]'));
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
 function tableIsEmpty(scope=document){
  if(all('.ecom-mcenter-table-placeholder,.auxo-empty',scope).some(visible))return true;
  return /暂无数据|无匹配|没有找到/.test((scope.querySelector('tbody')?.innerText||'').trim());
 }

 // 1) Inspect product on /ffa/marketing/price-risk -> 叠加详情
 async function inspectProductOverlay(data={}){
  root.__ddPromoCleanCancelled=false;
  const pid=String(data.productId||'').trim();
  if(!/^\d{5,40}$/.test(pid))throw Error('价格风控查询的商品ID格式无效');
  const shop=await wait(()=>verifyPage('/ffa/marketing/price-risk',data.expectedShop||'','价格风控'), '价格风控页面', 20000);
  await closeOpenDrawers();

  const searchInp=await wait(()=>{
   const inps=all('input[placeholder*="商品 ID"],input[placeholder*="商品ID"]').filter(e=>visible(e)&&!e.closest('.ecom-mcenter-drawer-content,[role="dialog"]'));
   return inps.length===1?inps[0]:null;
  },'价格风控商品ID输入框',15000);

  // Ensure "全部商品" quick filter is active if available so non-risk items are included
  const allFilterBtn=all('button,span,div').find(e=>visible(e)&&!e.children.length&&(e.textContent||'').trim()==='全部商品'&&e.closest('[class*="filter" i],[class*="quick" i],form,main'));
  if(allFilterBtn){
   const btn=allFilterBtn.closest('button')||allFilterBtn;
   if(btn.tagName==='BUTTON'&&!/primary|active|selected|checked/i.test(btn.className||'')){
    btn.click();await sleep(150);
   }
  }

  await setNativeInput(searchInp,pid,'价格风控商品ID输入框');
  const queryBtns=mainButtons('查询');
  if(!queryBtns.length)throw Error('价格风控页面未找到「查询」按钮');
  const xhr0=xhrCount();
  queryBtns[0].click();
  await waitSpinDone(document,'价格风控查询结果',280,20000,xhr0);

  // Wait until table reflects this exact productId (no stale rows from other products)
  await wait(()=>{
   if(tableSpinning(document))return false;
   if(findPriceRiskRow(pid))return true;
   if(!hasOtherProductRows(pid)&&(tableIsEmpty(document)||all('tr[data-row-key]').filter(visible).length===0))return true;
   return false;
  },`价格风控商品 ${pid} 查询结果刷新`,15000);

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
  (overlayBtn.closest('button,a')||overlayBtn).click();

  const drawer=await wait(()=>{
   const d=all('.ecom-mcenter-drawer-content').find(el=>visible(el)&&/叠加详情/.test(el.innerText||''));
   if(!d||tableSpinning(d))return null;
   const txt=d.innerText||'';
   if(!/参与活动列表/.test(txt))return null;
   if(/暂无参与活动/.test(txt)||all('tr',d).length>=2||tableIsEmpty(d))return d;
   return null;
  },`商品 ${pid} 叠加详情抽屉`,15000);

  await sleep(160);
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
    if(!parsed.id)throw Error(`叠加详情中识别到新人礼金但未读到活动ID（${parsed.nameText}）`);
    giftSet.add(parsed.id);
   }else if(parsed.kind==='discount'){
    discountSet.add(parsed.id||parsed.nameText);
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
  okBtn.click();
  await wait(()=>!findConfirmModal(),`${label}确认弹窗关闭`,12000);
  await waitSpinDone(document,`${label}列表刷新`,260,15000);
 }

 // 2) Invalidate 新人礼金 by activityId on /ffa/marketing/union/allowance/home
 async function invalidateGiftById(data={}){
  root.__ddPromoCleanCancelled=false;
  const aid=String(data.activityId||'').trim();
  if(!/^\d{8,32}$/.test(aid))throw Error(`新人礼金活动ID格式无效：${aid}`);
  const shop=await wait(()=>verifyPage('/ffa/marketing/union/allowance/home',data.expectedShop||'','新人礼金活动管理'),'新人礼金页面',20000);

  const inp=await wait(()=>{
   const list=all('input#apply_id,input[name="apply_id"],input[placeholder*="活动ID"]').filter(visible);
   return list.length===1?list[0]:null;
  },'新人礼金「活动ID」搜索框',15000);

  await setNativeInput(inp,aid,'新人礼金活动ID搜索框');
  const qBtns=mainButtons('查询');
  if(!qBtns.length)throw Error('新人礼金页面未找到「查询」按钮');
  const xhr1=xhrCount();
  qBtns[0].click();
  await waitSpinDone(document,'新人礼金查询结果',280,20000,xhr1);

  const idRe=new RegExp(`ID\\s*[：:]\\s*${aid}(?:\\D|$)`);
  const findTargetRow=()=>{
   for(const tr of all('tr[data-row-key], .ecom-mcenter-table-tbody tr').filter(visible)){
    if(String(tr.getAttribute('data-row-key')||'')===aid)return tr;
    if(idRe.test(tr.innerText||tr.textContent||''))return tr;
   }
   return null;
  };
  const hasUnrelatedRows=()=>all('tr[data-row-key]').filter(visible).some(tr=>String(tr.getAttribute('data-row-key')||'')!==aid);

  await wait(()=>{
   if(tableSpinning(document))return false;
   if(findTargetRow())return true;
   if(!hasUnrelatedRows()&&(tableIsEmpty(document)||all('tr[data-row-key]').filter(visible).length===0))return true;
   return false;
  },`新人礼金活动 ${aid} 查询结果`,15000);

  if(String(inp.value).trim()!==aid)throw Error('新人礼金活动ID搜索框内容变化，已停止作废');
  const row=findTargetRow();
  if(!row)return {shop,activityId:aid,invalidated:false,reason:'not_found'};

  const findInvalidateAction=r=>all('span,button,a',r).find(e=>visible(e)&&(e.textContent||'').trim()==='作废');
  const act=findInvalidateAction(row);
  if(!act)return {shop,activityId:aid,invalidated:false,reason:'already_inactive'};

  act.scrollIntoView({block:'center'});
  act.click();
  await confirmInvalidationModal(['失效','确定'],'新人礼金作废');

  // Verify the row truly lost its 作废 action (re-click 查询 once if still visible due to delayed refresh)
  let verified=await wait(()=>{
   const cur=findTargetRow();
   return !cur||!findInvalidateAction(cur);
  },'新人礼金状态更新',4500).then(()=>true,()=>false);

  if(!verified){
   qBtns[0]?.click();
   await waitSpinDone(document,'新人礼金二次复核',260,12000);
   verified=await wait(()=>{
    const cur=findTargetRow();
    return !cur||!findInvalidateAction(cur);
   },`核实新人礼金 ${aid} 已失效`,8000).then(()=>true,()=>false);
  }
  if(!verified)throw Error(`新人礼金 ${aid} 点击失效后仍显示「作废」按钮，已暂停以免叠加资损`);
  return {shop,activityId:aid,invalidated:true,reason:'ok'};
 }

 // 3) Invalidate 单品直降 by productId on /ffa/marketing/tools/limitsales
 async function invalidateDiscountsByProduct(data={}){
  root.__ddPromoCleanCancelled=false;
  const pid=String(data.productId||'').trim();
  if(!/^\d{5,40}$/.test(pid))throw Error(`单品直降查询的商品ID格式无效：${pid}`);
  const shop=await wait(()=>verifyPage('/ffa/marketing/tools/limitsales',data.expectedShop||'','单品直降活动管理'),'单品直降页面',20000);

  const findPidInput=()=>{
   const list=all('input#product_id,input[name="product_id"],input[placeholder*="商品ID"]').filter(visible);
   return list.length===1?list[0]:null;
  };
  let inp=await wait(findPidInput,'单品直降「商品ID」搜索框',15000);

  // Reset first if a prior query value exists so React table state refreshes cleanly
  if(String(inp.value||'').trim()&&String(inp.value||'').trim()!==pid){
   const resetBtns=mainButtons('重置');
   if(resetBtns.length){
    resetBtns[0].click();
    await waitSpinDone(document,'单品直降重置',220,12000);
    inp=await wait(findPidInput,'单品直降「商品ID」搜索框',10000);
   }
  }

  await setNativeInput(inp,pid,'单品直降商品ID搜索框');
  const qBtns=mainButtons('查询');
  if(!qBtns.length)throw Error('单品直降页面未找到「查询」按钮');
  const xhr2=xhrCount();
  qBtns[0].click();
  await waitSpinDone(document,'单品直降查询结果',340,20000,xhr2,{requireNetwork:true});

  const findInvalidateAction=r=>all('span,button,a',r).find(e=>visible(e)&&(e.textContent||'').trim()==='作废');
  const activeRows=()=>all('tr[data-row-key]').filter(tr=>visible(tr)&&Boolean(findInvalidateAction(tr)));

  let invalidatedCount=0;
  const invalidatedKeys=[];
  for(let guard=0;guard<10;guard++){
   checkCancelled();
   inp=findPidInput();
   if(!inp||String(inp.value).trim()!==pid){
    throw Error(`单品直降搜索框商品ID校验不一致（期望 ${pid}），已停止作废以防误删其他活动`);
   }
   const rows=activeRows();
   if(!rows.length)break;
   const targetRow=rows[0];
   const rowKey=String(targetRow.getAttribute('data-row-key')||'');
   const act=findInvalidateAction(targetRow);
   if(!act)break;
   act.scrollIntoView({block:'center'});
   act.click();
   await confirmInvalidationModal(['确定','失效'],'单品直降作废');

   let gone=await wait(()=>{
    const same=all('tr[data-row-key]').find(tr=>visible(tr)&&String(tr.getAttribute('data-row-key')||'')===rowKey);
    return !same||!findInvalidateAction(same);
   },'单品直降状态更新',4500).then(()=>true,()=>false);

   if(!gone){
    mainButtons('查询')[0]?.click();
    await waitSpinDone(document,'单品直降二次复核',260,12000);
    gone=await wait(()=>{
     const same=all('tr[data-row-key]').find(tr=>visible(tr)&&String(tr.getAttribute('data-row-key')||'')===rowKey);
     return !same||!findInvalidateAction(same);
    },'核实单品直降已失效',8000).then(()=>true,()=>false);
   }
   if(!gone)throw Error(`商品 ${pid} 的单品直降点击确定后仍显示「作废」按钮，已暂停以免叠加资损`);
   invalidatedCount++;
   if(rowKey)invalidatedKeys.push(rowKey);
  }

  return {shop,productId:pid,invalidatedCount,invalidatedKeys};
 }

 root.DDCouponPromoClean={
  cancel(){root.__ddPromoCleanCancelled=true;},
  inspectProductOverlay,
  invalidateGiftById,
  invalidateDiscountsByProduct
 };
})(globalThis);
