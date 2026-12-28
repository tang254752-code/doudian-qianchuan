(function(){
 'use strict';
 if(window.__qcBgRafInstalled)return;
 window.__qcBgRafInstalled=true;
 const nativeRAF=window.requestAnimationFrame.bind(window);
 const nativeCAF=window.cancelAnimationFrame.bind(window);
 const nativeSetTimeout=window.setTimeout.bind(window);
 const nativeClearTimeout=window.clearTimeout.bind(window);
 let seq=1000000;
 const rafTimers=new Map();
 let tSeq=2000000;
 const pendingTimeouts=new Map();
 const MAX_BRIDGED=30;
 let bridgeReady=false;

 window.addEventListener('message',e=>{
  if(e.source!==window||!e.data)return;
  if(e.data.__qcBgTimer==='ready'){bridgeReady=true;return;}
  if(e.data.__qcBgTimer==='off'){
   bridgeReady=false;
   const pending=[...pendingTimeouts.entries()];
   pendingTimeouts.clear();
   for(const [,entry] of pending)nativeSetTimeout(()=>entry.fn(...entry.args),0);
   return;
  }
  if(e.data.__qcBgTimer!=='res')return;
  const id=e.data.id,entry=pendingTimeouts.get(id);
  if(!entry)return;
  pendingTimeouts.delete(id);
  try{entry.fn(...entry.args);}catch(err){nativeSetTimeout(()=>{throw err;},0);}
 });

 window.setTimeout=function(fn,delay,...args){
  const ms=Number(delay)||0;
  // In occluded/background tabs, Chrome clamps page setTimeout (incl. Vue/async-validator debounces)
  // to >=1000ms (and up to 60s when nested). Bridge bounded short timers (16..1500ms) through the
  // extension service worker's lock-free SLEEP once content.js signals ready.
  if(bridgeReady&&document.hidden&&typeof fn==='function'&&ms>=16&&ms<=1500&&pendingTimeouts.size<MAX_BRIDGED){
   const id=++tSeq;
   pendingTimeouts.set(id,{fn,args});
   window.postMessage({__qcBgTimer:'req',id,ms:Math.round(ms)},'*');
   return id;
  }
  return nativeSetTimeout(fn,delay,...args);
 };
 window.clearTimeout=function(id){
  if(pendingTimeouts.has(id)){
   pendingTimeouts.delete(id);
   return;
  }
  return nativeClearTimeout(id);
 };

 window.requestAnimationFrame=function(cb){
  if(typeof cb!=='function')return nativeRAF(cb);
  if(!document.hidden)return nativeRAF(cb);
  const id=++seq;
  const tid=window.setTimeout(()=>{
   rafTimers.delete(id);
   try{cb(performance.now());}catch(e){nativeSetTimeout(()=>{throw e;},0);}
  },16);
  rafTimers.set(id,{tid,cb});
  return id;
 };
 window.cancelAnimationFrame=function(id){
  const item=rafTimers.get(id);
  if(item){
   window.clearTimeout(item.tid);
   rafTimers.delete(id);
   return;
  }
  return nativeCAF(id);
 };
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&rafTimers.size){
   const pending=[...rafTimers.entries()];
   rafTimers.clear();
   for(const [,item] of pending){
    window.clearTimeout(item.tid);
    nativeRAF(item.cb);
   }
  }
 });
})();
