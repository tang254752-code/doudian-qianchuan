(function(root){
 'use strict';const sleep=ms=>new Promise(r=>setTimeout(r,ms)),visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
 async function read(data){
  const u=new URL(location.href);if(u.origin!=='https://fxg.jinritemai.com'||u.pathname!=='/ffa/g/list'||u.searchParams.get('tab')!=='all'||u.searchParams.get('product_id')!==data.title)throw Error('商品查询页面不匹配');
  let previous='',stable=0;for(let i=0;i<80;i++){
   const shop=document.querySelector('[class*="index_headerShopName__"] [class*="index_userName__"]')?.textContent.trim(),input=document.querySelector('input[placeholder*="请输入商品名称"]'),tab=[...document.querySelectorAll('[role="tab"][aria-selected="true"]')].find(e=>e.textContent==='全部'),table=document.querySelector('.ecom-g-table');
   if(shop&&shop!==data.shop)throw Error('商品查询店铺不匹配');
   if(shop&&input?.value===data.title&&tab&&table&&![...document.querySelectorAll('.ecom-g-spin-spinning')].some(visible)){
    const rows=[...table.querySelectorAll('tr[data-row-key]')].map(e=>({id:e.getAttribute('data-row-key'),title:e.querySelector('[class*="style_productNameNew__"]')?.textContent.trim(),createdAt:Date.parse(e.querySelector('[class*="style_timeSortTitle__"]')?.innerText.match(/\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2}:\d{2}/)?.[0]?.replace(/\s+/,' ')||'')}));
    const count=document.body.innerText.match(/共\s*(\d+)\s*条/);if(!count){await sleep(250);continue;}
    if(Number(count[1])>0&&!rows.length)throw Error('商品列表尚未渲染，请重试');
    const sig=JSON.stringify(rows);stable=sig===previous?stable+1:0;previous=sig;if(stable>=4)return{goods:rows};
   }else stable=0;
   await sleep(250);
  }throw Error('商品查询未就绪，请检查页面');
 }
 root.DDCatalog={read};
})(globalThis);
