(function(root){
 'use strict';
 function copyEntry(value){
  const u=new URL(value);const keys=['copyid','cid','entrance'];
  if(u.origin!=='https://fxg.jinritemai.com'||u.username||u.password||u.pathname!=='/ffa/g/create'||keys.some(k=>u.searchParams.getAll(k).length!==1)||u.searchParams.get('entrance')!=='copy'||['id','goods_id','product_id','editid','draft_id','draftId'].some(k=>u.searchParams.has(k)))throw Error('请选择从“发布相似品”打开的复制页面');
  const productId=u.searchParams.get('copyid'),categoryId=u.searchParams.get('cid');
  if(!/^\d{5,40}$/.test(productId)||!/^\d{1,40}$/.test(categoryId))throw Error('复制页面的商品或类目编号无效');
  return {productId,categoryId,url:`https://fxg.jinritemai.com/ffa/g/create?copyid=${productId}&cid=${categoryId}&entrance=copy`};
 }
 // The shop counts these title brackets as one each (verified by the user's 60/60 example).
 const titleUnits=value=>Array.from(String(value)).reduce((sum,c)=>sum+(c.codePointAt(0)<=127||c==='【'||c==='】'?1:2),0);
 function validateTitle(value){const title=String(value).trim(),n=titleUnits(title);if(n<15||n>60||/[\r\n\t]/.test(title))throw Error('标题需15–60字符，汉字计2；请手动调整，不会自动截断');return title;}
 function validateImage(info){if(!['image/png','image/jpeg'].includes(info.type))throw Error('请选择 PNG 或 JPG 图片');if(!Number.isFinite(info.size)||info.size<=0||info.size>5000000)throw Error('图片大小需在5MB以内');if(info.width<600||info.height<600||info.width!==info.height)throw Error('请使用宽高至少600像素的1:1主图');}
 function imagesMatch(before,after,{allowSameFirst=false}={}){return before.main.length>0&&before.main.length===after.main.length&&(allowSameFirst||before.main[0]!==after.main[0])&&before.main.slice(1).every((v,i)=>v===after.main[i+1])&&before.portrait.length===after.portrait.length&&before.portrait.every((v,i)=>v===after.portrait[i]);}
 function prepareRefill(rows,ids){
  const chosen=new Set(ids);if(rows.some(r=>chosen.has(r.id)&&['opening','filling','publishing'].includes(r.status)))throw Error('请先停止本批，等待当前步骤结束');
  return rows.map(r=>{if(!chosen.has(r.id)||!['ready','error','interrupted'].includes(r.status))return r;
   const previousPage=r.tabId?{tabId:r.tabId,pageUrl:r.pageUrl,sessionId:r.sessionId,title:r.title}:r.previousPage;
   return {...r,status:'queued',selected:true,tabId:null,pageUrl:null,sessionId:null,template:undefined,sourceProductId:undefined,previousPage,message:'可修改标题和主图；再次开始将按上方所选来源另开页面，上次页面保留。'};
  });
 }
 function promotionConfig(value={}){const c={enabled:true,discount:10,gift:10,quantity:999,perUser:8,...value};for(const key of ['discount','gift'])if(!Number.isFinite(c[key])||c[key]<=0||c[key]>99999||Math.abs(c[key]*100-Math.round(c[key]*100))>0.000001)throw Error('优惠金额需为正数，最多两位小数');if(!Number.isInteger(c.quantity)||c.quantity<1||c.quantity>1000)throw Error('活动限量需1～1000件');if(!Number.isInteger(c.perUser)||c.perUser<1||c.perUser>10)throw Error('每人限购需1～10件');c.enabled=c.enabled!==false;return c;}
 function resolveCreated(row,goods,sourceId){
  const afterOnly=row.lookupMode==='after-publish';
  if(afterOnly?!Number.isFinite(row.publishStartedAt):(!Array.isArray(row.baselineIds)||!Number.isFinite(row.openedAt)))throw Error('缺少本次发布时间记录，无法确认新商品');
  const earliest=afterOnly?Math.floor(row.publishStartedAt/1000)*1000:row.openedAt-120000,latest=Number.isFinite(row.publishedAt)?row.publishedAt+1000:Date.now()+1000;
  const found=goods.filter(g=>g.title===row.title&&!(row.baselineIds||[]).includes(g.id)&&g.id!==sourceId&&Number.isFinite(g.createdAt)&&g.createdAt>=earliest&&(!afterOnly||g.createdAt<=latest));
  if(found.length!==1)throw Error('未能唯一确认本次新商品，请稍后核对商品管理');return found[0];
 }
 function duplicateRow(row,id){return{id,title:row.title,assetId:row.assetId,filename:row.filename,keepSourceMain:row.keepSourceMain===true,imageInfo:row.imageInfo?structuredClone(row.imageInfo):null,status:'queued',selected:true,message:'已复制标题和主图，开始后会按上方所选来源新建一条商品'};}
 function shopName(doc=document,{strict=false}={}){
  const selectors=[
   '[class*="index_headerShopName__"] [class*="index_userName__"]',
   '[class*="headerShopName"] [class*="userName"]',
   '#fxg-pc-header [class*="userName"]'
  ];
  for(const sel of selectors){
   const hits=[...doc.querySelectorAll(sel)].filter(e=>e.textContent&&e.textContent.trim());
   if(hits.length===1)return hits[0].textContent.trim();
   if(hits.length>1&&strict)throw Error('页面结构无法唯一识别当前店铺');
  }
  if(strict)throw Error('未能读取当前店铺');
  return '';
 }
 const api={copyEntry,shopName,titleUnits,validateTitle,validateImage,imagesMatch,prepareRefill,promotionConfig,resolveCreated,duplicateRow};if(typeof module==='object')module.exports=api;root.DDCore=api;
})(globalThis);
