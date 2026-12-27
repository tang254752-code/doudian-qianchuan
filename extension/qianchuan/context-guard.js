(function(root){
 'use strict';
 const lost=e=>e?.code==='QC_EXTENSION_RELOADED'||/extension context invalidated|context (?:has been )?invalidated|extension (?:has been )?(?:unloaded|disabled)/i.test(String(e?.message||e||''));
 const unavailable=()=>Object.assign(Error('助手已重新加载，此页旧助手已停用'),{code:'QC_EXTENSION_RELOADED'});
 function create({api,onInvalidated=()=>{},onError=()=>{},timers=root}){
  let retired=false,timer=null,listening=true;
  function close(){listening=false;if(timer!==null){timers.clearInterval(timer);timer=null;}}
  function retire(){if(retired)return;retired=true;close();try{onInvalidated();}catch{}}
  function check(){if(retired)return false;try{if(!api()?.runtime?.id){retire();return false;}return true;}catch{retire();return false;}}
  async function call(fn){if(!check())throw unavailable();try{const result=await fn(api());if(!check())throw unavailable();return result;}catch(e){if(lost(e)||!check()){retire();throw unavailable();}throw e;}}
  function callbackError(e){if(lost(e)||!check()){retire();return;}try{onError(e);}catch{}}
  function callback(fn){return (...args)=>{if(!listening||!check())return;return call(()=>fn(...args)).catch(callbackError);};}
  const storage={get:key=>call(c=>c.storage.local.get(key)),set:value=>call(c=>c.storage.local.set(value)),remove:key=>call(c=>c.storage.local.remove(key))};
  return {storage,call,check,close,isRetired:()=>retired,
   send:message=>call(c=>c.runtime.sendMessage(message)),
   listenStorage:fn=>call(c=>c.storage.onChanged.addListener(callback(fn))),
   watch(){if(timer===null&&check()){listening=true;timer=timers.setInterval(check,2000);}}
  };
 }
 const api={create,isInvalidated:lost};root.QCContextGuard=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
