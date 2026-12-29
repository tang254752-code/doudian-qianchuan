(function(root){
 'use strict';const sleep=ms=>new Promise(r=>setTimeout(r,ms)),visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
 async function read(data){
  const u=new URL(location.href);if(u.origin!=='https://fxg.jinritemai.com'||u.pathname!=='/ffa/g/list'||u.searchParams.get('tab')!=='all'||u.searchParams.get('product_id')!==data.title)throw Error('商品查询页面不匹配');
  let previous='',stable=0;for(let i=0;i<80;i++){
   const shop=DDCore.shopName(document),input=document.querySelector('input[placeholder*="请输入商品名称"]'),tab=[...document.querySelectorAll('[role="tab"][aria-selected="true"]')].find(e=>e.textContent==='全部'),table=document.querySelector('.ecom-g-table');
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
 async function locateSimilar(data){
  const targetId=String(data?.productId||'').trim();
  if(!/^\d{5,40}$/.test(targetId))throw Error('原商品ID格式无效');
  const u=new URL(location.href);
  if(u.origin!=='https://fxg.jinritemai.com'||u.pathname!=='/ffa/g/list'||u.searchParams.get('tab')!=='all'||u.searchParams.get('product_id')!==targetId)throw Error('商品定位页面不匹配');
  let previous='',stable=0;
  for(let i=0;i<80;i++){
   const shop=DDCore.shopName(document),input=document.querySelector('input[placeholder*="请输入商品名称"]'),tab=[...document.querySelectorAll('[role="tab"][aria-selected="true"]')].find(e=>e.textContent==='全部'),table=document.querySelector('.ecom-g-table');
   if(shop&&input?.value===targetId&&tab&&table&&![...document.querySelectorAll('.ecom-g-spin-spinning')].some(visible)){
    const count=document.body.innerText.match(/共\s*(\d+)\s*条/);if(!count){await sleep(250);continue;}
    const rows=[...table.querySelectorAll('tr[data-row-key]')];
    if(Number(count[1])>0&&!rows.length){await sleep(250);continue;}
    const matched=rows.filter(e=>e.getAttribute('data-row-key')===targetId);
    const sig=JSON.stringify([Number(count[1]),rows.map(e=>e.getAttribute('data-row-key'))]);
    stable=sig===previous?stable+1:0;previous=sig;
    if(stable<4){await sleep(250);continue;}
    if(!matched.length)throw Error(`商品管理中未找到商品ID ${targetId}（当前店铺：${shop}）`);
    if(matched.length!==1)throw Error(`商品管理匹配到多条相同ID ${targetId}，已停止`);
    const row=matched[0];
    // Strict safety: ONLY click "发布相似品", never "编辑".
    const findBtn=scope=>[...scope.querySelectorAll('a,button,span,div')].find(e=>e.children.length===0&&(e.textContent||'').trim()==='发布相似品');
    let btn=findBtn(row);
    if(!btn){
     const more=[...row.querySelectorAll('a,button,span,div')].find(e=>e.children.length===0&&(e.textContent||'').trim()==='更多');
     if(more){
      more.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));
      more.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
      more.click();
      await sleep(500);
      const popups=[...document.querySelectorAll('.ecom-g-dropdown:not(.ecom-g-dropdown-hidden),[role="menu"]')].filter(visible);
      for(const pop of popups){btn=findBtn(pop);if(btn)break;}
     }
    }
    if(!btn)throw Error(`商品 ${targetId} 操作栏未找到「发布相似品」按钮，请检查商品状态或手动打开`);
    const clickTarget=btn.closest('a,button,[role="menuitem"]')||btn;
    if(clickTarget.disabled||clickTarget.getAttribute?.('aria-disabled')==='true')throw Error(`商品 ${targetId} 的「发布相似品」当前不可用`);
    return {ok:true,shop,productId:targetId};
   }else stable=0;
   await sleep(250);
  }
  throw Error('商品管理搜索未就绪，请检查抖店登录状态');
 }
 root.DDCatalog={read,locateSimilar};
})(globalThis);
