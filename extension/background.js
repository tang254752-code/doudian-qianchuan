'use strict';
importScripts('suite-core.js');
globalThis.SuiteOpen=SuiteCore.createOpener(chrome);
importScripts('qianchuan/background.js','doudian/background.js');
chrome.action.onClicked.addListener(()=>SuiteOpen().catch(console.error));
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id===chrome.runtime.id&&!sender.tab&&sender.url?.startsWith(chrome.runtime.getURL(''))&&message?.type==='suite:open-tool'){
    SuiteOpen(message.tool).then(id=>reply({ok:true,value:{tabId:id}}),error=>reply({ok:false,error:error?.message||String(error)}));
    return true;
  }
  if(sender.id!==chrome.runtime.id||!SuiteCore.isPage(sender.url,chrome.runtime.getURL('clean.html')))return;
  if(!['suite:clean-tabs','suite:clean-start'].includes(message?.type))return;
  (async()=>{
    if(message.type==='suite:clean-tabs'){
      return (await chrome.tabs.query({})).filter(tab=>SuiteCore.isCleaningUrl(tab.url)).map(tab=>({id:tab.id,title:tab.title||'千川网页',url:tab.url}));
    }
    if(!Number.isInteger(message.tabId))throw Error('请先选择千川网页');
    const tab=await chrome.tabs.get(message.tabId);
    if(!SuiteCore.isCleaningUrl(tab.pendingUrl||tab.url))throw Error('这个标签页已跳转，请刷新列表并重新选择千川网页');
    if(message.origin&&new URL(tab.url).origin!==message.origin)throw Error('网页地址已变化，请重新选择');
    await chrome.tabs.update(tab.id,{active:true});
    await chrome.windows.update(tab.windowId,{focused:true});
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:['dock-ui.js','cleaner/scanner.js']});
    return {started:true};
  })().then(value=>reply({ok:true,value}),error=>reply({ok:false,error:error?.message||String(error)}));
  return true;
});
