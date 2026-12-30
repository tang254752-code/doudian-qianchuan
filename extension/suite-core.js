(function(root){
  'use strict';
  const toolIds=['clean','qianchuan','doudian','coupon'];
  function isPage(url,expected){
    try{const actual=new URL(url);actual.search='';actual.hash='';return actual.href===expected;}catch{return false;}
  }
  function acceptQianchuan(message,sender,base,id){
    if(!message||typeof message.type!=='string'||sender?.id!==id)return false;
    if(message.type.startsWith('dd-')||message.type.startsWith('suite:'))return false;
    if(isPage(sender.url,base+'qianchuan/manager.html'))return true;
    try{return Boolean(sender.tab)&&new URL(sender.url).origin==='https://qianchuan.jinritemai.com';}catch{return false;}
  }
  function isCleaningUrl(url){
    try{const u=new URL(url);return u.protocol==='https:'&&u.hostname.toLowerCase()!=='fxg.jinritemai.com'&&/(^|\.)(jinritemai|oceanengine)\.com$/i.test(u.hostname);}catch{return false;}
  }
  function selectTool({id,frames,create}){
    if(!toolIds.includes(id))throw Error('未知工具');
    if(!frames.has(id))frames.set(id,create(id));
    for(const [key,frame]of frames)frame.hidden=key!==id;
    return frames.get(id);
  }
  function createOpener(chrome){
    let chain=Promise.resolve();
    return function open(id){
      if(id!==undefined&&!toolIds.includes(id))return Promise.reject(Error('未知工具'));
      const action=async()=>{
        const base=chrome.runtime.getURL('manager.html');
        const found=(await chrome.tabs.query({})).find(t=>isPage(t.pendingUrl||t.url,base));
        if(found){
          await chrome.tabs.update(found.id,{active:true,...(id?{url:base+'#'+id}:{})});
          await chrome.windows.update(found.windowId,{focused:true});return found.id;
        }
        const tab=await chrome.tabs.create({url:base+(id?'#'+id:''),active:true});return tab.id;
      };
      const result=chain.then(action);chain=result.catch(()=>{});return result;
    };
  }
  const api={toolIds,isPage,acceptQianchuan,isCleaningUrl,selectTool,createOpener};
  root.SuiteCore=api;if(typeof module==='object')module.exports=api;
})(globalThis);
