(function(root){
 'use strict';const sleep=ms=>new Promise(r=>setTimeout(r,ms)),all=(s,p=document)=>[...p.querySelectorAll(s)],visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
 const tabs={pending:'releaseRecord_in_progress',approved:'releaseRecord_success',rejected:'releaseRecord_fail'};
 const unique=(s,p=document)=>{const a=all(s,p).filter(visible);if(a.length!==1)throw Error('审核页面控件不唯一：'+s);return a[0];};
 function identity(data){const u=new URL(location.href);if(u.origin!=='https://fxg.jinritemai.com'||u.pathname!=='/ffa/g/list'||u.searchParams.get('tab')!==tabs[data.status])throw Error('审核查询页面已改变');const shop=unique('[class*="index_headerShopName__"] [class*="index_userName__"]').textContent.trim();if(shop!==data.shop)throw Error('审核查询店铺不匹配');const tab=unique('[role="tab"][aria-selected="true"]');if(!tab.id.endsWith('-tab-'+tabs[data.status]))throw Error('审核标签未就绪');}
 function table(){return unique('.ecom-g-table');}
 function busy(){const t=all('.ecom-g-table').find(visible),wrap=t?.closest('.ecom-g-spin-nested-loading');return !t||!!wrap?.querySelector('.ecom-g-spin-spinning,.ecom-g-spin-blur');}
 async function wait(fn,label,timeout=20000){const end=Date.now()+timeout;while(Date.now()<end){if(root.__ddAuditCancel)throw Error('审核查询已停止');if(fn())return;await sleep(100);}throw Error(label+'超时，请检查审核页');}
 function parseRow(row){const cells=all('td',row),id=cells[0]?.innerText.match(/ID\s*[：:]\s*(\d{10,24})/)?.[1],title=cells[0]?.querySelector('[class*="style_productName__"]')?.textContent.trim(),statusText=cells[1]?.innerText||'',submittedAt=Date.parse(cells[2]?.innerText.trim().replace(/\s+/g,' ')||'');const status=/审核驳回|审核不通过/.test(statusText)?'rejected':/审核通过/.test(statusText)?'approved':/审核中|审核处理中|待审核/.test(statusText)?'pending':null;if(!id||!title||!Number.isFinite(submittedAt)||!status)throw Error('审核记录格式无法识别，未判定通过');return{id,title,submittedAt,status,detail:status==='rejected'?statusText.slice(0,200):''};}
 async function fresh(action){let sawBusy=false,retried=false;const observe=()=>{if(busy())sawBusy=true;},started=Date.now();const watcher=new MutationObserver(observe);watcher.observe(table().closest('.ecom-g-spin-nested-loading'),{childList:true,subtree:true,attributes:true,attributeFilter:['class']});try{action();observe();await wait(()=>{observe();if(!sawBusy&&!retried&&Date.now()-started>2000){retried=true;action();observe();}return sawBusy&&!busy();},'审核查询返回');await sleep(200);}finally{watcher.disconnect();}}
 function sortHeader(){return all('th',table()).find(e=>e.innerText.trim()==='送审时间');}
 async function newestFirst(){for(let i=0;i<3;i++){const head=sortHeader();if(!head)throw Error('无法识别送审时间排序');if(head.getAttribute('aria-sort')==='descending')return;await fresh(()=>sortHeader().click());}throw Error('送审时间排序未生效');}
 async function read(data){
  if(root.__ddAuditReading)throw Error('上一轮审核查询尚未完成');root.__ddAuditReading=true;root.__ddAuditCancel=false;
  try{
   await wait(()=>{try{identity(data);return !!all('form').find(e=>visible(e)&&e.innerText.includes('商品编号'))&&!busy();}catch{return false;}},'审核页面加载');
   const form=all('form').find(e=>visible(e)&&e.innerText.includes('商品编号')),inputs=all('input',form);let idInput=null;const targetId=data.productId||'';if(targetId&&!/^\d{5,40}$/.test(targetId))throw Error('商品ID格式不正确');
   if(inputs.length){const groups=all('.ecom-g-label-wrapper',form).filter(e=>e.querySelector('.ecom-g-label-wrapper-label')?.textContent.trim()==='商品编号');if(groups.length!==1)throw Error('无法识别商品编号筛选框');idInput=unique('input',groups[0]);if(inputs.some(e=>e!==idInput&&e.value.trim()))throw Error('审核页含商品名称筛选，请清空后继续');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(idInput,targetId);idInput.dispatchEvent(new Event('input',{bubbles:true}));idInput.dispatchEvent(new Event('change',{bubbles:true}));}else if(targetId)throw Error('无法识别商品编号筛选框');
   const query=all('button',form).filter(e=>visible(e)&&e.textContent.trim()==='查询');if(query.length!==1||query[0].disabled)throw Error('审核查询按钮不可用');
   // Wait for the tab's form to settle, then explicitly reset paging and sort newest first.
   await sleep(400);identity(data);if(idInput&&idInput.value!==targetId)throw Error('商品编号未写入，停止查询');await fresh(()=>{const b=all('button',all('form').find(e=>visible(e)&&e.innerText.includes('商品编号'))).find(e=>e.textContent.trim()==='查询');if(!b||b.disabled)throw Error('查询按钮不可用');b.click();});identity(data);
   await newestFirst();const first=all('.ecom-g-pagination-item-1').find(visible);if(first&&!first.classList.contains('ecom-g-pagination-item-active'))await fresh(()=>first.click());
   const records=[],seenPages=new Set();
   for(let page=0;page<100;page++){
    identity(data);if(sortHeader()?.getAttribute('aria-sort')!=='descending')throw Error('送审时间排序已变化');const t=table(),rows=all('tr[data-row-key]',t).filter(visible);let oldest=Infinity;for(const r of rows){const value=parseRow(r);if(value.status!==data.status)throw Error('审核返回标签与记录不一致');oldest=Math.min(oldest,value.submittedAt);if(targetId&&value.id!==targetId)throw Error('商品编号筛选未生效，未采信其他商品');if(targetId||!Number.isFinite(data.since)||value.submittedAt>=data.since)records.push(value);}
    if(!rows.length&&!t.querySelector('.ecom-g-table-placeholder'))throw Error('审核列表尚未返回');
    if(targetId)return{records};if(Number.isFinite(data.since)&&oldest<data.since)return{records};
    const pager=all('.ecom-g-pagination').find(visible),active=pager?.querySelector('.ecom-g-pagination-item-active')?.textContent||'1';if(seenPages.has(active))throw Error('审核分页未更新');seenPages.add(active);
    const next=pager?.querySelector('li[title="下一页"]');if(!next||next.getAttribute('aria-disabled')==='true'||next.className.includes('disabled'))return{records};
    await fresh(()=>{const b=next.querySelector('button');if(!b||b.disabled)throw Error('审核下一页不可用');b.click();});
   }throw Error('审核记录页数过多，请检查原页');
  }finally{root.__ddAuditReading=false;}
 }
 root.DDAudit={read,cancel:()=>{root.__ddAuditCancel=true;return{ok:true};}};
})(globalThis);
