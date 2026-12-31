(function(root){
 'use strict';
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const visible=e=>Boolean(e&&e.isConnected&&e.getClientRects().length>0&&getComputedStyle(e).display!=='none'&&getComputedStyle(e).visibility!=='hidden');
 const all=(s,p=document)=>[...p.querySelectorAll(s)];

 function checkCancelled(){if(root.__ddCouponCancelled)throw Error('已停止当前优惠券填写');}
 function one(s,p=document,label=s){
  const items=all(s,p).filter(visible);
  if(items.length!==1)throw Error(`优惠券页面控件无法唯一识别：${label}`);
  return items[0];
 }
 async function wait(fn,label,ms=20000){
  const end=Date.now()+ms;
  while(Date.now()<end){
   checkCancelled();
   let v;try{v=fn();}catch{}
   if(v)return v;
   await sleep(100);
  }
  throw Error(`${label}未就绪，请检查优惠券页面`);
 }
 async function setInput(el,value,label='输入框'){
  if(!el||el.disabled||el.readOnly)throw Error(`${label}不可编辑`);
  el.scrollIntoView({block:'center'});
  el.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(value));
  el.dispatchEvent(new Event('input',{bubbles:true}));
  el.dispatchEvent(new Event('change',{bubbles:true}));
  await sleep(80);
  el.blur();
  await sleep(120);
  if(!el.isConnected||String(el.value).trim()!==String(value).trim())throw Error(`${label}未完整写入（期望 ${value}，实际 ${el.value}）`);
 }
 function radioLabelText(r){return (r.closest('label')?.textContent||'').replace(/\s+/g,'').trim();}
 function findRadioGroupByMember(predicate,groupLabel){
  const radios=all('input[type="radio"]').filter(r=>predicate(radioLabelText(r)));
  if(!radios.length)throw Error(`未找到「${groupLabel}」单选组`);
  const group=radios[0].closest('.ecom-mcenter-radio-group,[class*="radio-group"]')||radios[0].parentElement?.parentElement;
  if(!group)throw Error(`无法定位「${groupLabel}」单选容器`);
  return group;
 }
 async function chooseRadioInGroup(memberPred,targetPred,label){
  const group=findRadioGroupByMember(memberPred,label);
  const matches=all('input[type="radio"]',group).filter(r=>targetPred(radioLabelText(r)));
  if(matches.length!==1)throw Error(`无法唯一识别「${label}」选项`);
  const r=matches[0];
  if(r.disabled)throw Error(`「${label}」选项当前不可用`);
  if(!r.checked){
   (r.closest('label')||r).scrollIntoView({block:'center'});
   r.click();
   await sleep(180);
  }
  if(!r.checked){
   (r.closest('label')||r).click();
   await sleep(180);
  }
  if(!r.checked)throw Error(`切换「${label}」未生效`);
  return r;
 }
 function checkRadioInGroup(memberPred,targetPred){
  const group=findRadioGroupByMember(memberPred,'单选校验');
  const matches=all('input[type="radio"]',group).filter(r=>targetPred(radioLabelText(r)));
  return matches.length===1&&matches[0].checked===true;
 }
 async function ensurePublicPromoChannel(){
  const cards=all('[class*="radio-card"]').filter(e=>visible(e)&&!/__inactive/.test(e.className)&&!all('[class*="radio-card"]',e).length);
  const allCards=all('[class*="radio-card"]').filter(e=>visible(e)&&(e.innerText||'').trim().startsWith('全网公开推广'));
  if(!allCards.length)throw Error('未找到「全网公开推广」卡片');
  const card=allCards[0];
  if(/inactive/i.test(card.className)){
   card.scrollIntoView({block:'center'});
   card.click();
   await sleep(350);
  }
  if(/inactive/i.test(card.className))throw Error('切换「全网公开推广」未生效');
 }
 function verifyThreeMonthDates(){
  const sVal=one('input[placeholder="开始日期"]',document,'开始日期').value;
  const eVal=one('input[placeholder="结束日期"]',document,'结束日期').value;
  const s=Date.parse(sVal),e=Date.parse(eVal);
  if(!Number.isFinite(s)||!Number.isFinite(e))return null;
  const days=(e-s)/86400000;
  // Near 3 months covers 84..96 calendar days (e.g. Feb 28 vs 31-day months) and <=180d rule.
  if(days>=84&&days<=96)return {start:sVal,end:eVal,days:Math.round(days)};
  return null;
 }
 async function selectNearThreeMonths(){
  const already=verifyThreeMonthDates();
  const startInput=one('input[placeholder="开始日期"]',document,'开始日期');
  startInput.scrollIntoView({block:'center'});
  for(let attempt=0;attempt<2;attempt++){
   checkCancelled();
   startInput.focus();
   startInput.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}));
   startInput.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}));
   startInput.click();
   const shortcutBtn=await wait(()=>{
    const nodes=all('.arco-picker-shortcuts button, .arco-picker-shortcuts li, .arco-picker-range-container button').filter(e=>visible(e)&&(e.textContent||'').trim()==='近3月');
    return nodes[0]||null;
   },'领取时间「近3月」快捷按钮',6000).catch(()=>null);
   if(shortcutBtn){
    shortcutBtn.click();
    await sleep(350);
    const picker=all('.arco-picker-range-container').find(visible);
    if(picker){
     const ok=all('button',picker).find(b=>visible(b)&&(b.textContent||'').trim()==='确定');
     if(ok&&!ok.disabled){ok.click();await sleep(350);}
    }
    const okDates=await wait(()=>verifyThreeMonthDates(),'领取时间近3月更新',4000).catch(()=>null);
    if(okDates)return okDates;
   }
   if(attempt===0&&already)return already;
  }
  const finalDates=verifyThreeMonthDates();
  if(!finalDates)throw Error('领取时间未能设置为「近3月」，请检查日期控件');
  return finalDates;
 }
 function mainPerUserSelect(){
  const selects=all('.ecom-mcenter-select').filter(e=>visible(e)&&!e.closest('.ecom-mcenter-drawer-content,.ecom-mcenter-modal-content,[role="dialog"]'));
  if(selects.length!==1)throw Error('无法唯一识别「每人限领」下拉框');
  return selects[0];
 }
 async function selectPerUser(expectedLabel){
  const widget=mainPerUserSelect();
  const readVal=()=>(widget.querySelector('.ecom-mcenter-select-selection-item')?.textContent||'').replace(/\s+/g,'').trim();
  if(readVal()===expectedLabel)return;
  const selector=one('.ecom-mcenter-select-selector',widget,'每人限领选择器');
  selector.scrollIntoView({block:'center'});
  selector.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}));
  selector.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0}));
  selector.click();
  const opt=await wait(()=>{
   const matches=all('.ecom-mcenter-select-item.ecom-mcenter-select-item-option').filter(e=>visible(e)&&(e.getAttribute('title')===expectedLabel||(e.textContent||'').trim()===expectedLabel));
   return matches.length===1?matches[0]:null;
  },`每人限领选项「${expectedLabel}」`,8000);
  opt.click();
  await wait(()=>readVal()===expectedLabel,`每人限领设为「${expectedLabel}」`,6000);
  await sleep(200);
 }
 function selectedProductCount(){
  const m=(document.body?.innerText||'').match(/已选数量\s*(\d+)\s*个/);
  return m?Number(m[1]):0;
 }
 function mainFormProductRows(){
 return all('tr').filter(r=>visible(r)&&!r.closest('.ecom-mcenter-drawer-content,.ecom-mcenter-modal-content,[role="dialog"]'));
}
function mainFormHasProductRow(productId){
 if(!productId)return false;
 const rows=mainFormProductRows();
 return rows.some(r=>{
  const rk=String(r.getAttribute('data-row-key')||'').split('_')[0];
  const txt=String(r.innerText||r.textContent||'');
  const idMatch=rk===productId||txt.includes(productId);
  if(!idMatch)return false;
  // Require price/action cell to be rendered (not a bare placeholder or skeleton row)
  const hasPrice=/[¥￥]\s*\d/.test(txt);
  const hasDelete=/删除|移除/.test(txt);
  return hasPrice||hasDelete;
 });
}
function mainFormTableSpinning(){
 return all('.ecom-mcenter-spin-spinning').some(e=>visible(e)&&!e.closest('.ecom-mcenter-drawer-content,.ecom-mcenter-modal-content,[role="dialog"]'));
}
async function chooseSingleProduct(productId,shop){
  if(!/^\d{5,40}$/.test(String(productId||'')))throw Error('商品ID格式无效');
  if(selectedProductCount()>0)throw Error('当前新建优惠券页已有已选商品，未覆盖');
  const addBtns=all('button').filter(b=>visible(b)&&(b.textContent||'').trim()==='添加商品');
  if(addBtns.length!==1||addBtns[0].disabled)throw Error('「添加商品」按钮不可用');
  addBtns[0].scrollIntoView({block:'center'});
  addBtns[0].click();
  const drawer=await wait(()=>all('.ecom-mcenter-drawer-content').find(visible),'添加商品选择窗',12000);
  const closeDrawer=async()=>{
   const cancel=all('button',drawer).find(b=>visible(b)&&(b.textContent||'').trim()==='取消')||drawer.querySelector('.ecom-mcenter-drawer-close');
   if(cancel){try{cancel.click();await sleep(250);}catch{}}
  };
  try{
   const searchInput=await wait(()=>{
    const inps=all('input#search_value, input[placeholder*="商品ID"]',drawer).filter(visible);
    return inps.length===1?inps[0]:null;
   },'商品选择窗商品ID输入框',10000);
   await setInput(searchInput,productId,'商品ID搜索框');
   searchInput.focus();
   searchInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));
   searchInput.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));
   const searchBtn=all('button.ecom-mcenter-input-search-button',drawer).find(visible)||all('button',drawer).find(b=>visible(b)&&/查询|搜索/.test((b.textContent||'').trim()));
   if(!searchBtn)throw Error('未找到商品选择窗搜索按钮');
   searchBtn.click();
   await sleep(400);
   await wait(()=>{
    if(all('.ecom-mcenter-spin-spinning',drawer).some(visible))return false;
    const rows=all('tr[data-row-key]',drawer).filter(visible);
    if(rows.some(r=>String(r.getAttribute('data-row-key')||'').split('_')[0]===productId))return true;
    return Boolean(drawer.querySelector('.ecom-mcenter-table-placeholder'))||rows.length===0;
   },'商品搜索结果加载',20000);
   // Give table brief settle if old unfiltered rows were still unmounting
   for(let retry=0;retry<8;retry++){
    const rows=all('tr[data-row-key]',drawer).filter(visible);
    if(rows.some(r=>String(r.getAttribute('data-row-key')||'').split('_')[0]===productId))break;
    if(drawer.querySelector('.ecom-mcenter-table-placeholder'))break;
    await sleep(200);
   }
   const rows=all('tr[data-row-key]',drawer).filter(visible);
   const matched=rows.filter(r=>String(r.getAttribute('data-row-key')||'').split('_')[0]===productId);
   if(!matched.length)throw Error(`商品选择窗未搜到商品ID ${productId}（当前店铺：${shop}，请确认商品在售且ID无误）`);
   for(const r of rows){
    const id=String(r.getAttribute('data-row-key')||'').split('_')[0];
    const cb=r.querySelector('input[type="checkbox"]');
    if(id!==productId&&cb?.checked)throw Error('商品选择窗存在本商品以外的勾选项，已停止');
   }
   const targetRow=matched[0];
   const cb=one('input[type="checkbox"]',targetRow,'商品勾选框');
   if(cb.disabled){
    const reason=(targetRow.innerText||'').replace(/\s+/g,' ').trim().slice(0,160);
    throw Error(`商品 ${productId} 当前不可选：${reason}`);
   }
   if(!cb.checked){cb.click();await sleep(180);}
   if(!cb.checked){(cb.closest('label')||cb).click();await sleep(180);}
   if(!cb.checked)throw Error(`勾选商品 ${productId} 未生效`);
   const confirmBtns=all('button',drawer).filter(b=>visible(b)&&/^(?:选择|确定)$/.test((b.textContent||'').trim()));
   if(confirmBtns.length!==1||confirmBtns[0].disabled)throw Error('商品选择窗右下角「选择」按钮不可用');
   confirmBtns[0].click();
   await wait(()=>!visible(drawer),'关闭商品选择窗',10000);
   await wait(()=>selectedProductCount()===1&&!mainFormTableSpinning()&&mainFormHasProductRow(productId),'已选商品明细行加载完成',12000);
   await sleep(400);
  }catch(e){
   if(visible(drawer))await closeDrawer();
   throw e;
  }
 }
 function explainErrors(){
  const fieldErrs=[],toastErrs=[],seen=new Set();
  const pushUnique=(arr,raw)=>{
   const t=String(raw||'').replace(/\s+/g,' ').trim();
   if(!t||seen.has(t))return;
   seen.add(t);arr.push(t);
  };
  for(const e of all('[role="alert"], [class*="form-item-explain-error"]').filter(visible)){
   const txt=(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim();
   if(!txt)continue;
   const item=e.closest('.ecom-mcenter-form-item,[class*="form-item"]');
   const lbl=item?.querySelector('label,.ecom-mcenter-form-item-label')?.textContent?.replace(/[\s*:：]+/g,' ').trim()||'';
   pushUnique(fieldErrs,lbl&&!txt.includes(lbl)?`${lbl}：${txt}`:txt);
  }
  for(const e of all('.ecom-mcenter-message-error, .auxo-message-error, .byted-message-error').filter(visible)){
   pushUnique(toastErrs,e.innerText||e.textContent||'');
  }
  return [...fieldErrs,...toastErrs];
 }
 function verifyFilled(cfg,expectedShop,productId){
  const u=new URL(location.href);
  if(u.origin!=='https://fxg.jinritemai.com'||u.pathname!=='/ffa/marketing/coupon/detail')throw Error('当前不是抖店新建优惠券页面');
  const shop=DDCore.shopName(document,{strict:true});
  if(expectedShop&&shop!==expectedShop)throw Error(`优惠券页面店铺（${shop}）与目标店铺（${expectedShop}）不一致`);
  const pubCard=all('[class*="radio-card"]').find(e=>visible(e)&&(e.innerText||'').trim().startsWith('全网公开推广'));
  if(!pubCard||/inactive/i.test(pubCard.className))throw Error('推广方式不是「全网公开推广」');
  const dates=verifyThreeMonthDates();
  if(!dates)throw Error('领取时间未处于「近3月」范围');
  if(cfg.useTimeMode==='valid_days'){
   if(!checkRadioInGroup(t=>t.includes('限制有效天数'),t=>t.includes('限制有效天数')))throw Error('使用时间未选中「限制有效天数」');
   if(one('#valid_period',document,'有效天数').value.trim()!==String(cfg.validDays))throw Error('限制有效天数数值不一致');
  }else{
   if(!checkRadioInGroup(t=>t.includes('与领取时间相同'),t=>t.includes('与领取时间相同')))throw Error('使用时间未选中「与领取时间相同」');
  }
  if(!checkRadioInGroup(t=>t.startsWith('开启自动续期'),cfg.autoRenew?t=>t.startsWith('开启自动续期'):t=>t==='不开启'))throw Error('自动续期状态与设定不一致');
  if(!checkRadioInGroup(t=>t==='立减',t=>t==='立减'))throw Error('优惠方式不是「立减」');
  if(Number(one('#credit',document,'立减面额').value)!==cfg.credit)throw Error('立减面额数值与设定不一致');
  if(cfg.quantityMode==='limited'){
   if(!checkRadioInGroup(t=>t==='限制数量',t=>t==='限制数量'))throw Error('券发放量未选中「限制数量」');
   if(one('#total_amount',document,'券发放数量').value.trim()!==String(cfg.totalAmount))throw Error('券发放数量与设定不一致');
  }else{
   if(!checkRadioInGroup(t=>t==='限制数量',t=>t==='不限'))throw Error('券发放量未选中「不限」');
  }
  const perUserExpected=CouponCore.perUserLabel(cfg.perUser);
  const perUserActual=(mainPerUserSelect().querySelector('.ecom-mcenter-select-selection-item')?.textContent||'').replace(/\s+/g,'').trim();
  if(perUserActual!==perUserExpected)throw Error(`每人限领不一致（期望 ${perUserExpected}，实际 ${perUserActual}）`);
  if(!checkRadioInGroup(t=>t.startsWith('指定商品'),t=>t.startsWith('指定商品')))throw Error('商品范围未选中「指定商品（商品券）」');
  if(selectedProductCount()!==1)throw Error(`已选商品数量异常（期望 1 个，当前 ${selectedProductCount()} 个）`);
  if(productId&&!mainFormHasProductRow(productId)){
   throw Error(`主表单已选商品列表中未核实到已加载完成的商品ID ${productId}`);
  }
  if(mainFormTableSpinning())throw Error('已选商品列表仍在加载中，暂未提交');
  const defaultName=one('#coupon_name',document,'优惠券名称').value.trim();
  if(!defaultName)throw Error('抖店默认优惠券名称为空，请检查页面加载');
  const errs=explainErrors();
  if(errs.length)throw Error(`页面存在校验错误：${errs[0]}`);
  const submitBtns=all('button').filter(b=>visible(b)&&(b.textContent||'').trim()==='提交');
  if(submitBtns.length!==1||submitBtns[0].disabled)throw Error('底部「提交」按钮不可用');
  return {shop,dates,couponName:defaultName,submitBtn:submitBtns[0]};
 }
 function readShop(){
  const shop=DDCore.shopName(document,{strict:true});
  return {shop,url:location.href};
 }
 async function fill(data){
  if(root.__ddCouponBusy||root.__ddCouponSubmit)throw Error('本优惠券页面已有进行中的任务');
  root.__ddCouponBusy=true;root.__ddCouponCancelled=false;root.__ddCouponProof=null;
  try{
   const cfg=CouponCore.normalizeConfig(data?.config||{});
   const expectedShop=String(data?.expectedShop||'').trim();
   const productId=String(data?.productId||'').trim();
   if(!/^\d{5,40}$/.test(productId))throw Error('缺少有效的商品ID');

   await wait(()=>{
    const u=new URL(location.href);
    if(u.origin!=='https://fxg.jinritemai.com'||u.pathname!=='/ffa/marketing/coupon/detail')return false;
    return Boolean(DDCore.shopName(document)&&document.querySelector('#coupon_name')&&document.querySelector('#credit')&&document.querySelector('input[placeholder="开始日期"]'));
   },'新建优惠券页面加载',25000);
   const shop=DDCore.shopName(document,{strict:true});
   if(expectedShop&&shop!==expectedShop)throw Error(`当前登录抖店（${shop}）与所选目标店铺（${expectedShop}）不一致，已停止`);

   // 1. 推广方式 -> 全网公开推广
   await ensurePublicPromoChannel();
   // 2. 领取时间 -> 近3月
   await selectNearThreeMonths();
   // 3. 使用时间 -> 限制有效天数 (默认2天) 或 与领取时间相同
   if(cfg.useTimeMode==='valid_days'){
    await chooseRadioInGroup(t=>t.includes('限制有效天数'),t=>t.includes('限制有效天数'),'使用时间：限制有效天数');
    const vp=await wait(()=>all('#valid_period').find(visible),'有效天数输入框',6000);
    await setInput(vp,cfg.validDays,'有效天数');
   }else{
    await chooseRadioInGroup(t=>t.includes('与领取时间相同'),t=>t.includes('与领取时间相同'),'使用时间：与领取时间相同');
   }
   // 4. 自动续期
   await chooseRadioInGroup(t=>t.startsWith('开启自动续期'),cfg.autoRenew?t=>t.startsWith('开启自动续期'):t=>t==='不开启','自动续期');
   // 5. 先切到「指定商品（商品券）」（避免立减面额按全店近30天均价 80% 上限误拦截）
   await chooseRadioInGroup(t=>t.startsWith('指定商品'),t=>t.startsWith('指定商品'),'商品范围：指定商品');
   await sleep(120);
   // 6. 优惠方式 -> 立减 + 立减面额（必须在点击「添加商品」前填好）
   await chooseRadioInGroup(t=>t==='立减',t=>t==='立减','优惠方式：立减');
   await setInput(one('#credit',document,'立减面额'),cfg.credit,'立减面额');
   const creditErr=explainErrors().find(t=>/面额|区间|资损|折扣|金额/.test(t));
   if(creditErr)throw Error(`立减面额校验未通过：${creditErr}`);
   // 7. 券发放量 + 每人限领
   if(cfg.quantityMode==='limited'){
    await chooseRadioInGroup(t=>t==='限制数量',t=>t==='限制数量','券发放量：限制数量');
    const ta=await wait(()=>all('#total_amount').find(visible),'券发放数量输入框',6000);
    await setInput(ta,cfg.totalAmount,'券发放数量');
   }else{
    await chooseRadioInGroup(t=>t==='限制数量',t=>t==='不限','券发放量：不限');
   }
   await selectPerUser(CouponCore.perUserLabel(cfg.perUser));
   // 8. 添加该独立商品（优惠券名称保持抖店自动生成的默认名称，不改动 #coupon_name）
   await chooseSingleProduct(productId,shop);
   await sleep(150);

   // 9. 最终全字段复核
   const verified=verifyFilled(cfg,expectedShop||shop,productId);
   const token=crypto.randomUUID();
   root.__ddCouponProof={token,cfg,couponName:verified.couponName,shop:verified.shop,productId,preparedAt:Date.now()};
   return {
    token,
    shop:verified.shop,
    couponName:verified.couponName,
    dates:verified.dates,
    message:`商品 ${productId} 立减 ¥${cfg.credit} 已填写并核对通过`
   };
  }finally{
   root.__ddCouponBusy=false;
  }
 }
 function successNodes(){
  return all('body *').filter(e=>!e.children.length&&visible(e)&&/^(?:优惠券|活动)?(?:创建|设置|提交|新建|发布)成功[！!。]?$/.test((e.textContent||'').trim()));
 }
 function visibleModal(){
  const modals=all('[role="dialog"], .ecom-mcenter-modal-content, .auxo-modal-content').filter(e=>visible(e)&&!e.classList.contains('ecom-mcenter-drawer-content'));
  return modals.length?modals[modals.length-1]:null;
 }
 function blockingModalText(){
  const modal=visibleModal();
  if(!modal)return '';
  return (modal.innerText||'').replace(/\s+/g,' ').trim().slice(0,180);
 }
 function isCheckingModal(modal,text){
  if(!modal||!text)return false;
  if(/^(?:价格风险校验中|风险校验中|正在校验|校验中|检查中|提交中|处理中|加载中)/.test(text)||/(?:价格风险校验中|风险校验中|正在校验价格)/.test(text)){
   const actionBtns=all('button',modal).filter(b=>visible(b)&&!b.disabled&&(b.textContent||'').trim().length>0);
   if(!actionBtns.length)return true;
   if(actionBtns.every(b=>/^(?:取消|关闭)$/.test((b.textContent||'').trim())))return true;
  }
  return Boolean(modal.querySelector('[class*="spin-spinning"], [class*="loading"]'))&&text.length<30;
 }
 function findAutoConfirmButton(modal){
  if(!modal)return null;
  const rx=/^(?:确认提交|继续提交|仍要提交|确认创建|继续创建|仍要创建|确认发布|继续发布|确定|确认)$/;
  const btns=all('button',modal).filter(b=>visible(b)&&!b.disabled&&rx.test((b.textContent||'').replace(/\s+/g,'').trim()));
  return btns.length===1?btns[0]:null;
 }
 function commit(data){
  if(root.__ddCouponSubmit)return {state:'unknown'};
  let verified;
  try{
   const p=root.__ddCouponProof;
   if(!p||p.token!==data?.token)throw Error('优惠券提交凭据不匹配或已失效');
   verified=verifyFilled(p.cfg,p.shop,p.productId);
   if(blockingModalText())throw Error('页面存在待处理弹窗，未自动提交');
  }catch(e){
   return {state:'not-submitted',message:e?.message||String(e)};
  }
  const baseline=new Set(successNodes());
  const state={
   token:data.token,
   shop:verified.shop,
   couponName:root.__ddCouponProof.couponName,
   startUrl:location.href,
   clickedAt:Date.now(),
   confirmClicks:0,
   lastConfirmSig:'',
   lastConfirmAt:0,
   result:'pending',
   error:'',
   observe:()=>{
    if(successNodes().some(e=>!baseline.has(e))){state.result='committed';observer.disconnect();return;}
    const u=new URL(location.href);
    if(u.origin==='https://fxg.jinritemai.com'&&u.pathname.startsWith('/ffa/marketing/coupon')&&u.pathname!=='/ffa/marketing/coupon/detail'){
     state.result='committed';observer.disconnect();return;
    }
   }
  };
  let scheduled=false;
  const observer=new MutationObserver(()=>{
   if(scheduled)return;scheduled=true;
   setTimeout(()=>{scheduled=false;if(state.result==='pending')state.observe();},200);
  });
  root.__ddCouponSubmit=state;
  observer.observe(document.body,{childList:true,subtree:true,characterData:true});
  verified.submitBtn.click();
  state.observe();
  setTimeout(()=>observer.disconnect(),60000);
  return commitState(data);
 }
 function commitState(data){
  const state=root.__ddCouponSubmit;
  const u=new URL(location.href);
  const shop=DDCore.shopName(document);
  if(state?.token===data?.token){
   state.observe();
   if(state.result==='committed')return {state:'committed',message:'优惠券已确认提交成功'};
   if(Date.now()-state.clickedAt>600){
    const modal=visibleModal();
    if(modal){
     const modalTxt=blockingModalText();
     if(isCheckingModal(modal,modalTxt)){
      return {state:'checking',message:`正在等待抖店校验：${modalTxt}`};
     }
     // Auto-click confirmation button (max 2 distinct confirmations) when requested by user.
     const confirmBtn=findAutoConfirmButton(modal);
     if(confirmBtn&&state.confirmClicks<2&&(modalTxt!==state.lastConfirmSig||Date.now()-state.lastConfirmAt>2500)){
      state.confirmClicks++;
      state.lastConfirmSig=modalTxt;
      state.lastConfirmAt=Date.now();
      confirmBtn.click();
      return {state:'checking',message:`已自动确认「${(confirmBtn.textContent||'').trim()}」，等待提交结果…`};
     }
     if(Date.now()-state.lastConfirmAt>1200){
      return {state:'needs_confirm',message:`提交后弹出提示框，已保留原页供你确认：${modalTxt}`};
     }
     return {state:'checking',message:'正在等待确认弹窗关闭…'};
    }
    const errs=explainErrors();
    if(errs.length)return {state:'failed',message:`提交未通过：${errs.slice(0,3).join('；')}`};
   }
   return {state:'pending'};
  }
  // Navigation away from /detail onto /ffa/marketing/coupon/home replaces JS context, so root.__ddCouponSubmit is cleared!
  if(u.origin==='https://fxg.jinritemai.com'&&u.pathname.startsWith('/ffa/marketing/coupon')&&u.pathname!=='/ffa/marketing/coupon/detail'&&(!data?.shop||!shop||shop===data.shop)){
   return {state:'committed',message:'页面已跳转至优惠券管理，确认创建成功'};
  }
  return {state:'unknown'};
 }
 root.DDCouponPage={readShop,fill,commit,commitState,cancelFill:()=>{root.__ddCouponCancelled=true;return {ok:true};}};
})(globalThis);
