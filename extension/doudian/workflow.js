(function(root){
 'use strict';
 async function publish(row,io){
  if(row.status!=='ready')throw Error('当前状态不允许自动发布');
  if(io.stopped())return;
  const settleMs=io.settleMs??2000;
  if(settleMs>0){
   row.message='填写完成，等待页面稳定 2 秒后发布…';await io.save();
   const end=Date.now()+settleMs;
   while(Date.now()<end){if(io.stopped())return;await io.sleep(Math.min(200,end-Date.now()));}
  }
  if(io.stopped())return;
  const proof=await io.call('preparePublish',{title:row.title});
  if(io.stopped())return;
  row.status='publishing';row.publishToken=proof.token;row.publishStartedAt=Date.now();row.message='正在提交发布；请勿重复操作';
  const unsubmitted=()=>{row.status='ready';delete row.publishStartedAt;delete row.publishToken;};
  try{await io.save();}catch(e){unsubmitted();row.message='保存任务记录失败，尚未发布';throw e;}
  if(io.stopped()){unsubmitted();row.message='本批已停止，尚未发布';await io.save();return;}
  let result,lastRetry=0;
  try{result=await io.call('submit',{token:proof.token});}
  catch{result={state:'unknown'};}
  if(result?.state==='not-submitted'){unsubmitted();row.message=result.message;await io.save();throw Error(result.message);}
  for(let i=0;i<(io.attempts??90)&&result?.state!=='published';i++){
   await io.sleep(500);
   try{result=await io.call('publishState',{token:proof.token,allowRetry:!io.stopped()});}catch{result={state:'unknown'};}
   if(result?.state!=='published'&&(result?.retryCount||0)>lastRetry){lastRetry=result.retryCount;row.message=result.message||`页面无变化，已自动补点发布 (${lastRetry}/3)…`;try{await io.save();}catch{}}
  }
  if(result?.state==='published'&&!result.productId&&!row.publishedProductId){for(let i=0;i<2&&!io.stopped();i++){await io.sleep(400);try{const again=await io.call('publishState',{token:proof.token,allowRetry:false});if(again?.productId){result=again;break;}}catch{}}}
  if(result?.state==='published'){
   if(!row.publishedProductId&&typeof result.productId==='string'&&/^\d{5,40}$/.test(result.productId)&&result.productId!==row.sourceProductId){row.publishedProductId=result.productId;row.productIdSource='publish-result';}
   row.status='published';row.selected=false;row.message=result.message||'页面已确认发布成功';row.publishedAt=Date.now();await io.save();return;
  }
  row.status='publish_unknown';row.publishFinishedAt=Date.now();row.selected=false;row.message='发布结果待确认，请到商品管理核对；不会自动重试或加入重新填写本批。';await io.save();throw Error(row.message);
 }
 async function execute(tabId,method,args,chrome,stopped,namespace='DDSimilar'){
  const entry={DDSimilar:'adapter.js',DDCatalog:'catalog.js',DDMarketing:'marketing.js',DDAudit:'audit.js'}[namespace];if(!entry)throw Error('未知页面适配器');
  await chrome.scripting.executeScript({target:{tabId},files:['doudian/core.js','doudian/images.js','doudian/'+entry]});
  if(['submit','commit'].includes(method)&&stopped())return{state:'not-submitted',message:'本批已停止，尚未提交'};
  const label={inspect:'识别来源',fill:'填写',preparePublish:'发布前检查',submit:'提交发布',publishState:'核对发布结果',read:'查询商品',locateSimilar:'定位相似品',prepareCommit:'优惠提交前检查',commit:'提交优惠',commitState:'核对优惠结果'}[method]||method;
  // Return page-side exceptions as data so Chrome does not lose their message at the injection boundary.
  const result=await chrome.scripting.executeScript({target:{tabId},func:async(method,args,namespace)=>{try{return{ok:true,value:await globalThis[namespace][method](args)};}catch(e){return{ok:false,error:e?.message||String(e)};}},args:[method,args??null,namespace]});
  const response=result[0]?.result;if(response?.ok===false)throw Error(label+'失败：'+response.error);
  if(response?.ok!==true||!response.value)throw Error(label+'页面未返回检查结果，请检查原页');return response.value;
 }
 const api={publish,execute};if(typeof module==='object')module.exports=api;root.DDWorkflow=api;
})(globalThis);
