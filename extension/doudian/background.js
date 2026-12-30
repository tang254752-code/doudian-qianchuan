'use strict';
(function(){
async function openManager(tool='doudian'){
 await SuiteOpen(tool);
}

chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||sender.frameId!==0||!sender.tab)return;
 try{if(new URL(sender.url||sender.tab.url).origin!=='https://fxg.jinritemai.com')return;}catch{return;}
 if(msg?.type==='dd-panel'){
  if(!['status','start','stop','open','resume'].includes(msg.action))return;
  (async()=>{
   if(msg.action==='open'){await openManager('doudian');return {ok:true};}
   const state=await chrome.runtime.sendMessage({type:'dd-manager',action:msg.action,tabId:sender.tab.id});
   return state||{connected:false};
  })().then(reply,()=>reply({connected:false,message:'请先打开清单工作台，并保持它打开。'}));
  return true;
 }
 if(msg?.type==='coupon-panel'){
  if(!['status','start','stop','open','resume'].includes(msg.action))return;
  (async()=>{
   if(msg.action==='open'){await openManager('coupon');return {ok:true};}
   const state=await chrome.runtime.sendMessage({type:'coupon-manager',action:msg.action,tabId:sender.tab.id});
   return state||{connected:false};
  })().then(reply,()=>reply({connected:false,message:'请先打开优惠券工作台，并保持它打开。'}));
  return true;
 }
});

})();
