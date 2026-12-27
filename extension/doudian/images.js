(function(root){
 'use strict';
 const ALLOWED_TYPES=['image/png','image/jpeg','image/webp'];
 function decodeWithTimeout(file,{decode=f=>createImageBitmap(f),timeout=15000}={}){
  return new Promise((resolve,reject)=>{
   let settled=false;
   const timer=setTimeout(()=>{settled=true;reject(Error('图片读取超时，请重新选择这张图片；其他行可继续'));},timeout);
   Promise.resolve().then(()=>decode(file)).then(bitmap=>{
    clearTimeout(timer);
    if(settled){bitmap?.close?.();return;}
    settled=true;resolve(bitmap);
   },e=>{
    clearTimeout(timer);
    if(!settled){settled=true;reject(Error('图片无法读取：'+(e?.message||e)));}
   });
  });
 }
 async function prepare(file,{decode=f=>createImageBitmap(f),timeout=15000,maxBytes=5000000}={}){
  if(!['image/png','image/jpeg'].includes(file.type))throw Error('请选择 PNG / JPG 图片');
  if(!Number.isFinite(file.size)||file.size<=0)throw Error('图片文件为空或无法读取');
  if(file.size>maxBytes)throw Error('上传副本需在5MB以内，请重新选择图片以自动压缩');
  const bitmap=await decodeWithTimeout(file,{decode,timeout});
  try{
   const info={type:file.type,size:file.size,width:bitmap.width,height:bitmap.height};
   if(info.width<600||info.height<600||info.width!==info.height)throw Error('请使用至少600×600像素的方形图片');
   return info;
  }finally{bitmap.close();}
 }
 function encodeSquare(bitmap,sx,sy,sSide,outSide,mime='image/jpeg',quality=0.92,canvasFactory=()=>document.createElement('canvas')){
  const canvas=canvasFactory();canvas.width=outSide;canvas.height=outSide;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('浏览器无法处理图片');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,outSide,outSide);
  ctx.imageSmoothingEnabled=true;
  if('imageSmoothingQuality' in ctx)ctx.imageSmoothingQuality='high';
  ctx.drawImage(bitmap,sx,sy,sSide,sSide,0,0,outSide,outSide);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
   canvas.width=canvas.height=1;
   blob?resolve(blob):reject(Error('图片处理导出失败，请重新选择'));
  },mime,mime==='image/jpeg'?quality:undefined));
 }
 async function forUpload(file,{decode=f=>createImageBitmap(f),encodeSquareFn=encodeSquare,timeout=30000,minSquare=800}={}){
  if(!ALLOWED_TYPES.includes(file?.type))throw Error('请选择 PNG / JPG / WEBP 图片');
  if(!Number.isFinite(file.size)||file.size<=0)throw Error('图片文件为空或无法读取');
  let timer,expired=false,bitmap=null;
  const work=(async()=>{
   bitmap=await decodeWithTimeout(file,{decode,timeout:Math.min(15000,timeout)});
   if(expired){bitmap.close();bitmap=null;throw Error('图片处理超时');}
   try{
    const w=bitmap.width,h=bitmap.height;
    if(w<100||h<100)throw Error('图片尺寸过小（需至少100×100像素），无法放大为主图');
    const minDim=Math.min(w,h);
    const cropped=w!==h,upscaled=minDim<minSquare,reformatted=file.type==='image/webp',over5MB=file.size>5000000;
    if(!cropped&&!upscaled&&!reformatted&&!over5MB){
     return{file,info:{type:file.type,size:file.size,width:w,height:h},compressed:false,cropped:false,upscaled:false,normalized:false,originalWidth:w,originalHeight:h,originalSize:file.size};
    }
    const sx=Math.floor((w-minDim)/2),sy=Math.floor((h-minDim)/2);
    let side=Math.max(minSquare,minDim);
    const baseName=String(file.name||'image').replace(/\.[^.]+$/,'')||'image';
    if(file.type==='image/png'&&!over5MB&&side<=2000){
     const pngBlob=await encodeSquareFn(bitmap,sx,sy,minDim,side,'image/png');
     if(expired)throw Error('图片处理超时');
     if(pngBlob?.size>0&&pngBlob.size<=5000000&&pngBlob.type==='image/png'){
      const outPng=new File([pngBlob],baseName+'.png',{type:'image/png',lastModified:file.lastModified||Date.now()});
      return{file:outPng,info:{type:'image/png',size:outPng.size,width:side,height:side},compressed:false,cropped,upscaled,normalized:true,originalWidth:w,originalHeight:h,originalSize:file.size};
     }
    }
    for(let round=0;round<5;round++){
     const qualities=side===minSquare?[0.94,0.88,0.82,0.74]:[0.94,0.88,0.82];
     for(const quality of qualities){
      if(expired)throw Error('图片处理超时');
      const blob=await encodeSquareFn(bitmap,sx,sy,minDim,side,'image/jpeg',quality);
      if(expired)throw Error('图片处理超时');
      if(blob?.size>0&&blob.size<=5000000&&blob.type==='image/jpeg'){
       const output=new File([blob],baseName+'.jpg',{type:'image/jpeg',lastModified:file.lastModified||Date.now()});
       return{file:output,info:{type:'image/jpeg',size:output.size,width:side,height:side},compressed:over5MB,cropped,upscaled,normalized:cropped||upscaled||reformatted,originalWidth:w,originalHeight:h,originalSize:file.size};
      }
     }
     if(side<=minSquare)break;
     side=Math.max(minSquare,Math.floor(side*0.75));
    }
    throw Error('图片规整压缩后仍超过5MB，请更换图片');
   }finally{bitmap?.close();bitmap=null;}
  })();
  try{
   return await Promise.race([
    work,
    new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;bitmap?.close();bitmap=null;reject(Error('图片处理超时，请重选；其他行可继续'));},timeout);})
   ]);
  }finally{clearTimeout(timer);}
 }
 async function equalImagePixels(file,remote,{decode=f=>createImageBitmap(f),canvasFactory=()=>document.createElement('canvas'),cancelled=()=>false,maeThreshold=7.5,closeRatioThreshold=0.90}={}){
  let a,b,canvasA,canvasB;
  try{
   a=await decode(file);if(cancelled())return false;
   b=await decode(remote);if(cancelled())return false;
   // Compare normalized 64x64 thumbnails so CDN resizing / JPEG-WebP re-encoding of the same image still matches.
   const size=64,ratioA=a.width/Math.max(1,a.height),ratioB=b.width/Math.max(1,b.height);
   if(Math.abs(ratioA-ratioB)>0.08)return false;
   canvasA=canvasFactory();canvasB=canvasFactory();
   canvasA.width=canvasA.height=canvasB.width=canvasB.height=size;
   const ctxA=canvasA.getContext('2d',{willReadFrequently:true}),ctxB=canvasB.getContext('2d',{willReadFrequently:true});
   if(!ctxA||!ctxB)return false;
   ctxA.fillStyle='#ffffff';ctxA.fillRect(0,0,size,size);
   ctxB.fillStyle='#ffffff';ctxB.fillRect(0,0,size,size);
   ctxA.drawImage(a,0,0,size,size);
   ctxB.drawImage(b,0,0,size,size);
   const dA=ctxA.getImageData(0,0,size,size).data,dB=ctxB.getImageData(0,0,size,size).data;
   const totalPx=size*size;
   let diffSum=0,closePx=0;
   for(let i=0;i<dA.length;i+=4){
    const dr=Math.abs(dA[i]-dB[i]),dg=Math.abs(dA[i+1]-dB[i+1]),db=Math.abs(dA[i+2]-dB[i+2]);
    const avg=(dr+dg+db)/3;
    diffSum+=avg;
    if(dr<=22&&dg<=22&&db<=22)closePx++;
   }
   const mae=diffSum/totalPx,closeRatio=closePx/totalPx;
   return mae<=maeThreshold&&closeRatio>=closeRatioThreshold;
  }finally{
   a?.close?.();b?.close?.();
   if(canvasA)canvasA.width=canvasA.height=1;
   if(canvasB)canvasB.width=canvasB.height=1;
  }
 }
 async function matchesRemote(file,src,{fetchImage=(url,options)=>fetch(url,options),timeout=5000}={}){
  const normalizedUrl=/^\/\//.test(src||'')?'https:'+src:String(src||'');
  if(!/^https:\/\//.test(normalizedUrl)||!file?.size||file.size>5000000)return false;
  const controller=new AbortController();let timer;
  try{return await Promise.race([(async()=>{
   // Try omit first (CDN clean), then include if cookie-gated.
   let response=null;
   try{response=await fetchImage(normalizedUrl,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});}catch{}
   if(!response?.ok&&!controller.signal.aborted){
    try{response=await fetchImage(normalizedUrl,{signal:controller.signal,credentials:'include'});}catch{}
   }
   if(!response?.ok)return false;
   const remote=await response.blob();if(controller.signal.aborted||remote.size>10000000)return false;
   if(remote.size===file.size){const [a,b]=await Promise.all([file.arrayBuffer(),remote.arrayBuffer()]);if(controller.signal.aborted)return false;
   const first=new Uint8Array(a),second=new Uint8Array(b);if(first.length===second.length&&first.every((v,i)=>v===second[i]))return true;}
   return await equalImagePixels(file,remote,{cancelled:()=>controller.signal.aborted});
  })(),new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(false);},timeout);})]);}catch{return false;}finally{clearTimeout(timer);controller.abort();}
 }
 const api={prepare,forUpload,matchesRemote,equalImagePixels,encodeSquare};root.DDImages=api;if(typeof module==='object')module.exports=api;
})(globalThis);
