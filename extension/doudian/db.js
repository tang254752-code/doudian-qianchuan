'use strict';
globalThis.DDStore=(()=>{
 let opening;
 function open(){if(!opening)opening=new Promise((resolve,reject)=>{let settled=false;const r=indexedDB.open('doudian-similar-assistant',1),timer=setTimeout(()=>fail(Error('本地存储打开超时，请关闭其他助手工作台后重试')),10000);function fail(e){if(settled)return;settled=true;clearTimeout(timer);opening=null;reject(e);}
 r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('images');};r.onblocked=()=>fail(Error('本地存储被其他工作台占用，请关闭后重试'));r.onerror=()=>fail(r.error);r.onsuccess=()=>{if(settled){r.result.close();return;}settled=true;clearTimeout(timer);const db=r.result;db.onversionchange=()=>{db.close();opening=null;};resolve(db);};});return opening;}
 async function transaction(store,mode,work){const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction(store,mode);let settled=false,result;const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(result?.result);},timer=setTimeout(()=>{try{tx.abort();}catch{}finish(Error('本地保存超时，请重新选择图片或保存清单'));},15000);tx.oncomplete=()=>finish();tx.onabort=tx.onerror=()=>finish(tx.error||Error('本地保存失败，可能空间不足'));try{result=work(tx.objectStore(store));}catch(e){try{tx.abort();}catch{}finish(e);}});}
 const op=(store,mode,key,value)=>transaction(store,mode,s=>mode==='readonly'?s.get(key):s.put(value,key));
 const prune=keep=>transaction('images','readwrite',s=>{const r=s.openKeyCursor();r.onsuccess=()=>{const c=r.result;if(c){if(!keep.includes(c.key))s.delete(c.key);c.continue();}};});
 return {get:()=>op('meta','readonly','batch'),save:data=>op('meta','readwrite','batch',data),image:key=>op('images','readonly',key),saveImage:(key,file)=>op('images','readwrite',key,file),prune};
})();
