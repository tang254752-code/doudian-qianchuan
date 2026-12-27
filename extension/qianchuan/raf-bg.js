(function(){
 'use strict';
 if(window.__qcBgRafInstalled)return;
 window.__qcBgRafInstalled=true;
 const nativeRAF=window.requestAnimationFrame.bind(window);
 const nativeCAF=window.cancelAnimationFrame.bind(window);
 let seq=1000000;
 const timers=new Map();
 window.requestAnimationFrame=function(cb){
  if(typeof cb!=='function')return nativeRAF(cb);
  if(!document.hidden)return nativeRAF(cb);
  const id=++seq;
  const tid=setTimeout(()=>{
   timers.delete(id);
   try{cb(performance.now());}catch(e){setTimeout(()=>{throw e;},0);}
  },16);
  timers.set(id,{tid,cb});
  return id;
 };
 window.cancelAnimationFrame=function(id){
  const item=timers.get(id);
  if(item){
   clearTimeout(item.tid);
   timers.delete(id);
   return;
  }
  return nativeCAF(id);
 };
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&timers.size){
   const pending=[...timers.entries()];
   timers.clear();
   for(const [,item] of pending){
    clearTimeout(item.tid);
    nativeRAF(item.cb);
   }
  }
 });
})();
