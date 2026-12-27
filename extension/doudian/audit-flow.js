(function(root){
 'use strict';
 const productId=row=>row.publishedProductId||row.audit?.productId||null;
 function compareIds(a,b){try{const x=BigInt(a),y=BigInt(b);return x>y?1:x<y?-1:0;}catch{return String(a).localeCompare(String(b));}}
 function bindId(row,value,rows){const id=String(value).trim();if(!/^\d{5,40}$/.test(id))throw Error('请填写完整的纯数字商品ID');const shop=row.publishedShop||row.template?.shop;if(!shop)throw Error('缺少该任务的店铺记录，无法绑定');if(id===row.sourceProductId)throw Error('请填写新商品ID，不是来源商品ID');if(rows.some(r=>r!==row&&(r.publishedShop||r.template?.shop)===shop&&productId(r)===id))throw Error('此商品ID已经属于清单中的另一条任务');row.publishedShop=shop;row.publishedProductId=id;if(row.status==='publish_unknown'){row.status='published';row.selected=false;}delete row.audit;row.message='已记录商品ID：'+id+'；将按ID核对审核结果';}
 function resolve(row,records,options={}){
  const known=productId(row),shop=row.publishedShop||row.template?.shop,usedIds=options.usedIds instanceof Set?options.usedIds:new Set(),preferLatest=options.preferLatest!==false;
  if(known){
   const matches=records.filter(x=>(!shop||x.shop===shop)&&x.id===known&&Number.isFinite(x.submittedAt));
   if(!matches.length)return{state:'missing',productId:known};
   const recent=Math.max(...matches.map(x=>x.submittedAt)),newest=matches.filter(x=>x.submittedAt===recent),states=new Set(newest.map(x=>x.status));
   if(states.size!==1)return{state:'pending',productId:known};
   return{state:newest[0].status,productId:known,submittedAt:recent,detail:newest[0].detail||''};
  }
  const sameTitle=records.filter(x=>(!shop||x.shop===shop)&&x.id!==row.sourceProductId&&x.id!==row.template?.productId&&!usedIds.has(x.id)&&/^\d{5,40}$/.test(x.id)&&x.title===row.title&&Number.isFinite(x.submittedAt));
  if(!sameTitle.length)return{state:'missing'};
  const baseStart=row.publishStartedAt??row.openedAt,hasWindow=Number.isFinite(baseStart);
  const earliest=hasWindow?Math.floor(baseStart/1000)*1000-5*60000:0;
  // Never match historical products submitted before this task started (allows 5min clock skew).
  const eligible=hasWindow?sameTitle.filter(x=>x.submittedAt>=earliest):sameTitle;
  if(!eligible.length)return{state:'missing'};
  let pool=eligible;
  if(hasWindow){
   const rawLatest=row.publishedAt??row.publishFinishedAt??Math.max(Date.now(),baseStart+120000),latest=rawLatest+5*60000;
   const strict=eligible.filter(x=>x.submittedAt<=latest);
   if(strict.length)pool=strict;
   else if(!preferLatest)return{state:'missing'};
  }
  const ids=[...new Set(pool.map(x=>x.id))];
  if(ids.length>1&&!preferLatest)return{state:'ambiguous'};
  const maxTime=id=>Math.max(...eligible.filter(x=>x.id===id).map(x=>x.submittedAt));
  ids.sort((a,b)=>(maxTime(b)-maxTime(a))||compareIds(b,a));
  const chosenId=ids[0],idMatches=sameTitle.filter(x=>x.id===chosenId),recent=Math.max(...idMatches.map(x=>x.submittedAt)),newest=idMatches.filter(x=>x.submittedAt===recent),states=new Set(newest.map(x=>x.status));
  if(states.size!==1)return{state:'pending',productId:chosenId};
  return{state:newest[0].status,productId:chosenId,submittedAt:recent,detail:newest[0].detail||''};
 }
 function shopUsedMap(owners){
  const map=new Map();
  for(const r of owners){const id=productId(r),shop=r.publishedShop||r.template?.shop||'';if(!id)continue;if(!map.has(shop))map.set(shop,new Set());map.get(shop).add(id);}
  return map;
 }
 function resolveRows(rows,records,owners){
  const usedByShop=shopUsedMap(owners||rows),results=new Array(rows.length);
  const indices=rows.map((_,i)=>i).sort((a,b)=>{
   const ak=Boolean(productId(rows[a])),bk=Boolean(productId(rows[b]));if(ak!==bk)return ak?-1:1;
   return ((rows[b].publishStartedAt??rows[b].openedAt??0)-(rows[a].publishStartedAt??rows[a].openedAt??0));
  });
  for(const i of indices){
   const row=rows[i],shop=row.publishedShop||row.template?.shop||'';if(!usedByShop.has(shop))usedByShop.set(shop,new Set());
   const usedIds=usedByShop.get(shop),res=resolve(row,records,{usedIds,preferLatest:true});
   if(res.productId)usedIds.add(res.productId);
   results[i]=res;
  }
  return results;
 }
 async function wait(rows,io){
  if(!rows.length||rows.some(r=>!['published','publish_unknown'].includes(r.status)))throw Error('有未提交的商品，不能开始审核查询');
  let restored=false;for(const row of rows)if(!row.publishedProductId&&productId(row)){row.publishedProductId=productId(row);restored=true;}if(restored)await io.save();
  while(!io.stopped()){
   const now=io.now||Date.now,started=now();
   const records=await io.read(rows);if(io.stopped())return{complete:false};
   const results=resolveRows(rows,records,io.owners||rows),ids=results.map(r=>r.productId).filter(Boolean);
   if(new Set(ids).size!==ids.length){for(const r of rows){r.audit={state:'ambiguous'};r.message='多个任务匹配同一商品，请核对新商品ID';}await io.save();return{complete:false,ambiguous:true};}
   for(let i=0;i<rows.length;i++){const row=rows[i],result=results[i];row.audit={...result,checkedAt:Date.now()};if(result.productId){row.publishedProductId=result.productId;row.status='published';row.selected=false;}
    row.message=({pending:io.once?'已确认提交，当前审核中':'审核中，每5秒自动查询',missing:io.once?'本次查询尚未找到提交记录，请核对当前商品原页':'审核记录暂未同步，每5秒继续查询',approved:'审核通过',rejected:'审核驳回，请打开审核页处理',ambiguous:'同名新商品无法唯一匹配，请核对商品ID'}[result.state]||'审核状态待确认')+(result.detail?'：'+result.detail:'');}
   await io.save();if(results.some(r=>r.state==='rejected'))return{complete:false,rejected:true};if(results.some(r=>r.state==='ambiguous'))return{complete:false,ambiguous:true};if(results.every(r=>r.state==='approved'))return{complete:true};
   if(io.once)return{complete:false};if(!io.stopped())await io.sleep(Math.max(0,5000-(now()-started)));
  }return{complete:false};
 }
 async function captureIds(rows,io){
  if(rows.some(r=>!['published','publish_unknown'].includes(r.status)))throw Error('商品尚未提交发布，不能补录ID');
  if(io.stopped())return{missing:rows.filter(r=>!productId(r)).length};
  const records=rows.some(r=>!productId(r))?await io.read(rows):[];if(io.stopped())return{stopped:true};
  const results=resolveRows(rows,records,io.owners||rows);
  for(let i=0;i<rows.length;i++){
   const row=rows[i],known=productId(row),result=results[i],id=result.productId,shop=row.publishedShop||row.template?.shop;
   if(known){if(!row.publishedProductId)row.publishedProductId=known;if(row.status==='publish_unknown'){row.status='published';row.selected=false;}continue;}
   const conflict=id&&((io.owners||rows).some(r=>r!==row&&(r.publishedShop||r.template?.shop)===shop&&productId(r)===id)||results.some((r,j)=>j!==i&&(rows[j].publishedShop||rows[j].template?.shop)===shop&&r.productId===id));
   if(typeof id==='string'&&/^\d{5,40}$/.test(id)&&!conflict){
    if(shop)row.publishedShop=shop;
    row.publishedProductId=id;row.productIdSource='submission-record';
    if(row.status==='publish_unknown'){row.status='published';row.selected=false;}
    const st=['pending','approved','rejected'].includes(result.state)?result.state:'id_recorded';
    row.audit={state:st,productId:id,checkedAt:Date.now(),detail:result.detail||''};
    row.message='已自动记录商品ID：'+id+(st==='approved'?'（审核通过）':st==='rejected'?'（审核驳回）':st==='pending'?'（审核中）':'');
   }else{
    row.audit={state:conflict||result.state==='ambiguous'?'ambiguous':'missing_id',checkedAt:Date.now()};
    row.message=conflict||result.state==='ambiguous'?'商品记录无法唯一对应，请核对商品ID':'送审记录暂未找到同名商品，将尝试从商品管理补查';
   }
  }
  await io.save();return{missing:rows.filter(r=>!productId(r)).length};
 }
 const api={resolve,wait,captureIds,productId,bindId,compareIds};if(typeof module==='object')module.exports=api;root.DDAuditFlow=api;
})(globalThis);
