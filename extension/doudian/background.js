'use strict';
(function(){
async function openManager(){
 await SuiteOpen('doudian');
}

chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(msg?.type!=='dd-panel'||sender.id!==chrome.runtime.id||sender.frameId!==0||!sender.tab)return;
 try{if(new URL(sender.url||sender.tab.url).origin!=='https://fxg.jinritemai.com')return;}catch{return;}
 if(!['status','start','stop','open','resume'].includes(msg.action))return;
 (async()=>{
  if(msg.action==='open'){await openManager();return {ok:true};}
  const state=await chrome.runtime.sendMessage({type:'dd-manager',action:msg.action,tabId:sender.tab.id});
  return state||{connected:false};
 })().then(reply,()=>reply({connected:false,message:'请先打开清单工作台，并保持它打开。'}));
 return true;
});

})();
