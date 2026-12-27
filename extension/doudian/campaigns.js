(function(root){
 'use strict';
 const core=typeof module==='object'?require('./core.js'):root.DDCore;
 const urls={discount:'https://fxg.jinritemai.com/ffa/marketing/tools/limitsales/create?refer=new',gift:'https://fxg.jinritemai.com/ffa/marketing/union/allowance/create?activityId=7089387213862994213'};
 async function runBatch(input,io){
  const rows=input.filter(r=>r.promoConfig?.enabled),seen=new Set(),errors=[],blocked=new Set();
  for(const row of rows){
   if(row.status!=='published'||!/^\d{5,40}$/.test(row.publishedProductId)||!row.publishedShop)throw Error('尚未确认新商品，不能设置优惠');
   const key=row.publishedShop+':'+row.publishedProductId;if(seen.has(key))throw Error('新商品ID重复，请先核对清单');seen.add(key);row.promos??={};
  }
  for(const kind of ['discount','gift']){
   if(io.stopped())break;const groups=new Map();
   for(const row of rows){
    if(blocked.has(row.id)||row.promos[kind]?.status==='done')continue;
    if(['submitting','unknown'].includes(row.promos[kind]?.status)){blocked.add(row.id);errors.push({ids:[row.id],message:'优惠提交结果待确认，请核对原页；不会自动重试'});continue;}
    const config=core.promotionConfig(row.promoConfig),key=JSON.stringify([row.publishedShop,config]);if(!groups.has(key))groups.set(key,{rows:[],config});groups.get(key).rows.push(row);
   }
   for(const group of groups.values()){
    if(io.stopped())break;const members=group.rows;if(members.length>50)throw Error('同一优惠活动最多处理50个新商品');
    const productIds=members.map(r=>r.publishedProductId),shop=members[0].publishedShop,label=kind==='discount'?'单品直降':'新人礼金',name=(kind==='discount'?'批量直降':'批量礼金')+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
    const makeItem=(status,step,message,extra={})=>({status,step,name,productIds,message,...extra});
    for(const row of members){row.promos[kind]=makeItem('opening','打开页面',`正在为${members.length}个商品创建同一${label}活动`);row.message=row.promos[kind].message;}await io.save();
    let activeMembers=members,currentTab=null;
    const setGroupState=async(targetRows,status,step,message,extra={})=>{for(const row of targetRows){row.promos[kind]={...(row.promos[kind]||{}),name,status,step,message,...extra};row.message=message;}await io.save();};
    try{
     const tab=await io.open(urls[kind]);currentTab=tab;
     await setGroupState(members,'opening','打开页面',`正在为${members.length}个商品创建同一${label}活动`,{tabId:tab.id,sessionId:io.sessionId,pageUrl:urls[kind]});
     if(io.stopped()){await setGroupState(members,'ready','打开页面','本批已停止，活动尚未提交');break;}
     await setGroupState(members,'filling','填写与核对',`${label}：正在批量填写并核对${members.length}个商品`);
     const data={kind,shop,productIds,config:group.config,name};
     const result=await io.call(tab.id,'fill',data);
     const alreadySet=new Set((result.alreadyDone||[]).map(x=>x.id)),disabledMap=new Map((result.disabledErrors||[]).map(x=>[x.id,x.reason]));
     const alreadyRows=members.filter(r=>alreadySet.has(r.publishedProductId));
     const disabledRows=members.filter(r=>disabledMap.has(r.publishedProductId));
     activeMembers=members.filter(r=>!alreadySet.has(r.publishedProductId)&&!disabledMap.has(r.publishedProductId));
     if(alreadyRows.length)await setGroupState(alreadyRows,'done','后台已生效',`${label}：检测到该商品已在活动中，已同步为已设置`,{tabId:null});
     for(const r of disabledRows){
      blocked.add(r.id);
      const reason=disabledMap.get(r.publishedProductId);
      await setGroupState([r],'error','填写与核对',`${label}（填写与核对）：${reason}`);
      errors.push({ids:[r.id],message:`${label}：${reason}`});
     }
     if(result.empty||!activeMembers.length){await io.close(tab.id).catch(()=>{});continue;}
     const token=result.token;
     await setGroupState(activeMembers,'ready','提交前核对',result.message,{token,productIds:activeMembers.map(r=>r.publishedProductId)});
     if(io.stopped())break;await setGroupState(activeMembers,'ready','提交前核对',`${label}：正在核对商品ID、金额和限购，核对后提交`,{token});
     await io.call(tab.id,'prepareCommit',{token});if(io.stopped())break;
     await setGroupState(activeMembers,'submitting','提交','正在提交整批'+label,{token});
     if(io.stopped()){await setGroupState(activeMembers,'ready','提交','本批已停止，活动尚未提交',{token});break;}
     let resultState;try{resultState=await io.call(tab.id,'commit',{token});}catch{resultState={state:'unknown'};}
     if(resultState?.state==='not-submitted'){await setGroupState(activeMembers,'ready','提交',resultState.message,{token});throw Error(resultState.message);}
     await setGroupState(activeMembers,'submitting','确认提交结果','正在提交整批'+label,{token});
     for(let i=0;i<(io.attempts??90)&&resultState?.state!=='published';i++){await io.sleep(500);try{resultState=await io.call(tab.id,'commitState',{token,name,shop});}catch{resultState={state:'unknown'};}}
     if(resultState?.state!=='published'){await setGroupState(activeMembers,'unknown','确认提交结果',label+'整批提交结果待确认，请核对原页，不会自动重试',{token});throw Error(label+'整批提交结果待确认，请核对原页，不会自动重试');}
     await setGroupState(activeMembers,'done','已完成',`${label}已创建，包含${activeMembers.length}个商品`,{token,tabId:null});await io.close(tab.id).catch(()=>{});
    }catch(e){
     const cur=activeMembers[0]?.promos?.[kind];
     const nextStatus=cur?.status==='submitting'?'unknown':['done','unknown','ready'].includes(cur?.status)?cur.status:'error';
     const step=cur?.step||'填写与核对',detail=`${label}（${step}）：${e.message}`;
     for(const row of activeMembers)blocked.add(row.id);errors.push({ids:activeMembers.map(r=>r.id),message:detail});
     await setGroupState(activeMembers,nextStatus,step,detail);
    }
   }
  }
  for(const row of rows)if(['discount','gift'].every(k=>row.promos[k]?.status==='done'))row.message='商品已发布，已加入本批单品直降和新人礼金';await io.save();return{errors};
 }
 async function run(row,io){const result=await runBatch([row],io);if(result.errors.length)throw Error(result.errors[0].message);}
 const api={run,runBatch,urls};if(typeof module==='object')module.exports=api;root.DDCampaigns=api;
})(globalThis);
