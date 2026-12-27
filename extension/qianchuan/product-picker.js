(function(root){
 'use strict';
 const norm=s=>String(s||'').replace(/[\s：:*＊]/g,'').toLowerCase();
 const exactId=(s,id)=>String(s||'').split(/[^0-9]+/).includes(String(id));
 const choiceSelector='input[type=checkbox],input[type=radio],[role=checkbox],[role=radio]';
 const enabled=e=>!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!/(?:^|[-_\s])disabled(?:$|[-_\s])/i.test(typeof e.className==='string'?e.className:'');
 const isOn=e=>e.checked===true||e.getAttribute('aria-checked')==='true'||e.getAttribute('aria-selected')==='true'||e.getAttribute('data-checked')==='true'||/(?:^|[-_\s])(?:is-?)?(checked|selected)(?:$|[-_\s])/i.test(typeof e.className==='string'?e.className:'');
 function textInputs(scope,visible){return [...scope.querySelectorAll('input:not([type=hidden]):not([type=password]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=number]):not([type=date]):not([type=submit]):not([type=button])')].filter(e=>visible(e)&&enabled(e)&&!e.readOnly);}
 function named(scope,names,visible,includeDisabled=false){const labels=names.map(norm);return [...scope.querySelectorAll('button,[role=button],input[type=button],input[type=submit],a')].filter(e=>visible(e)&&(includeDisabled||enabled(e))&&[e.textContent,e.getAttribute('aria-label'),e.getAttribute('title'),e.tagName==='INPUT'?e.value:''].some(t=>labels.includes(norm(t))));}
 function confirm(scope,visible,includeDisabled=false){const a=[...scope.querySelectorAll('button,[role=button],input[type=button],input[type=submit]')].filter(e=>visible(e)&&(includeDisabled||enabled(e))&&[e.textContent,e.getAttribute('aria-label'),e.tagName==='INPUT'?e.value:''].some(t=>/^(确定|确认|完成|确认选择|确定添加|添加所选商品)(?:\d+|[（(][\d/个已选择商品项]+[）)])?$/.test(norm(t))));return a.length===1?a[0]:null;}
 function drawerConfirm(doc,visible,includeDisabled=false){
   // Prefer confirm buttons inside a visible drawer while excluding unrelated background modals (e.g. .ovui-modal).
   const inDrawer=[...doc.querySelectorAll('.ovui-drawer button,.ovui-drawer [role=button],[class*="drawer" i] button,[class*="drawer" i] [role=button]')].filter(e=>visible(e)&&!e.closest('.ovui-modal,[aria-modal=true][class*="modal" i]')&&(includeDisabled||enabled(e))&&[e.textContent,e.getAttribute('aria-label')].some(t=>/^(确定|确认|完成|确认选择|确定添加)(?:\d+|[（(][\d/个已选择商品项]+[）)])?$/.test(norm(t))));
   const unique=[...new Set(inDrawer)];
   return unique.length===1?unique[0]:confirm(doc,visible,includeDisabled);
 }
 function nextButton(scope,visible,includeDisabled=false){const a=[...scope.querySelectorAll('button,[role=button],input[type=button],input[type=submit]')].filter(e=>visible(e)&&(includeDisabled||enabled(e))&&[e.textContent,e.getAttribute('aria-label'),e.tagName==='INPUT'?e.value:''].some(t=>/^下一步$/.test(norm(t))));return a.length===1?a[0]:null;}
 function hasVisibleHeading(scope,labels,visible){
   return [...scope.querySelectorAll('h1,h2,h3,h4,div,span,p')].some(e=>visible(e)&&e.children.length===0&&!e.closest('button,a,[role=button],tr,td,[role=row]')&&labels.includes(norm(e.textContent)));
 }
 function isProductSearchInput(e){
   const t=[e?.getAttribute('placeholder'),e?.getAttribute('aria-label')].filter(Boolean).join('|');
   return /商品名称\s*\/\s*(?:商品)?ID|请输入商品名称\/ID|商品ID搜索/i.test(t);
 }
 function hasMainRoiOrBudgetInput(scope,visible){
   return textInputs(scope,visible).some(i=>/综合营销ROI|投放日预算/i.test(i.getAttribute('aria-label')||i.getAttribute('placeholder')||''));
 }
 function boxSizeOk(doc,r,minW,minH){
   if(r.width>=minW&&r.height>=minH)return true;
   if(r.width<=0||r.height<=0)return false;
   const w=doc?.defaultView,vw=Number(w?.innerWidth)||0,vh=Number(w?.innerHeight)||0;
   // Windows minimized or collapsed background windows shrink innerWidth/innerHeight (e.g. 160x28),
   // shrinking fixed drawers with them; do not reject valid drawers solely on desktop pixel thresholds.
   return Boolean((vw>0&&vw<minW+40)||(vh>0&&vh<minH+40)||doc?.hidden);
 }
 function panel(doc,visible){
   const hasFooterBtn=e=>Boolean(confirm(e,visible,true)||nextButton(e,visible,true));
   const isDirectAnchorPicker=e=>{
     if(!visible(e)||!hasFooterBtn(e))return false;
     if(!textInputs(e,visible).some(isProductSearchInput))return false;
     const txt=e.textContent||'';
     if(!/商品|货品/.test(txt))return false;
     if(hasVisibleHeading(e,['为商品添加抖音号','添加自选素材'],visible))return false;
     const r=e.getBoundingClientRect();
     return boxSizeOk(doc,r,240,100);
   };
   // Fast path: anchor directly on the unmistakable product search input (请输入商品名称/ID搜索)
   // and climb to the smallest container that also holds 下一步 / 确定.
   const directInputs=textInputs(doc,visible).filter(isProductSearchInput);
   if(directInputs.length===1){
     const directInput=directInputs[0];
     let portalSplit=false;
     for(let p=directInput.parentElement,n=0;p&&p!==doc.body&&p!==doc.documentElement&&n<22;p=p.parentElement,n++){
       if(isDirectAnchorPicker(p)){
         if(!hasMainRoiOrBudgetInput(p,visible))return p;
         portalSplit=true;
         break;
       }
     }
     // If the footer (下一步/确定) is rendered in a sibling portal outside the drawer body,
     // OR if the drawer is rendered inline with the main ROI form, return the drawer body itself.
     if((portalSplit||hasFooterBtn(doc))&&!hasVisibleHeading(doc,['为商品添加抖音号','添加自选素材'],visible)){
       let bestBody=null;
       for(let p=directInput.parentElement,n=0;p&&p!==doc.body&&p!==doc.documentElement&&n<22;p=p.parentElement,n++){
         if(!visible(p)||hasMainRoiOrBudgetInput(p,visible))break;
         const txt=p.textContent||'';
         const r=p.getBoundingClientRect();
         if(boxSizeOk(doc,r,240,150)&&(/只看可投商品|共\s*\d+\s*条记录|已选\s*\d+\s*\/\s*\d+|商品信息/.test(txt))){
           bestBody=p;
           if(/共\s*\d+\s*条记录|已选\s*\d+\s*\/\s*\d+/.test(txt))break;
         }
       }
       if(bestBody)return bestBody;
     }
   }
   const isPicker=e=>{
     if(!visible(e)||!textInputs(e,visible).length||!hasFooterBtn(e))return false;
     const txt=e.textContent||'';
     if(!/商品|货品/.test(txt))return false;
     if(hasMainRoiOrBudgetInput(e,visible))return false;
     if(hasVisibleHeading(e,['为商品添加抖音号','添加自选素材'],visible))return false;
     const r=e.getBoundingClientRect();
     return boxSizeOk(doc,r,240,100);
   };
   const seeds=[...doc.querySelectorAll('[role=dialog],[aria-modal=true],dialog[open],[class*="modal" i],[class*="drawer" i],[class*="dialog" i]')].filter(visible);
   for(const input of textInputs(doc,visible)){for(let p=input.parentElement,n=0;p&&p!==doc.body&&p!==doc.documentElement&&n<22;p=p.parentElement,n++){if(isPicker(p)){seeds.push(p);break;}}}
   const candidates=[...new Set(seeds)].filter(isPicker);
   const leaf=candidates.filter(e=>!candidates.some(x=>x!==e&&e.contains(x)));return leaf.length===1?leaf[0]:null;
 }
 function douyinPanel(doc,visible){
   const seeds=[...doc.querySelectorAll('[role=dialog],[aria-modal=true],dialog[open],[class*="modal" i],[class*="drawer" i],[class*="dialog" i]')].filter(visible);
   for(const node of [...doc.querySelectorAll('h1,h2,h3,h4,div,span,p')].filter(e=>visible(e)&&norm(e.textContent)==='为商品添加抖音号')){
     for(let p=node.parentElement,n=0;p&&p!==doc.body&&p!==doc.documentElement&&n<22;p=p.parentElement,n++){if(confirm(p,visible,true)&&!hasMainRoiOrBudgetInput(p,visible)){seeds.push(p);break;}}
   }
   const candidates=[...new Set(seeds)].filter(e=>{if(!visible(e)||!/为商品添加抖音号/.test(norm(e.textContent))||hasMainRoiOrBudgetInput(e,visible)||!confirm(e,visible,true))return false;const r=e.getBoundingClientRect();return boxSizeOk(doc,r,260,150);});
   const leaf=candidates.filter(e=>!candidates.some(x=>x!==e&&e.contains(x)));
   if(leaf.length===1)return leaf[0];
   // Portal-split fallback: drawer body (holding 抖音号 search input & rows) and footer (确定)
   // may be rendered in separate containers that only meet at the outer ROI form.
   const dySearch=textInputs(doc,visible).filter(i=>/抖音号名称或ID|抖音号.*搜索/i.test((i.getAttribute('placeholder')||'')+(i.getAttribute('aria-label')||'')));
   if(dySearch.length===1&&(drawerConfirm(doc,visible,true)||hasVisibleHeading(doc,['为商品添加抖音号'],visible))){
     let best=null;
     for(let p=dySearch[0].parentElement,n=0;p&&p!==doc.body&&p!==doc.documentElement&&n<22;p=p.parentElement,n++){
       if(!visible(p)||hasMainRoiOrBudgetInput(p,visible))break;
       const r=p.getBoundingClientRect(),t=p.textContent||'';
       if(boxSizeOk(doc,r,260,150)&&/授权类型|授权状态|共\s*\d+\s*条记录|抖音号/.test(t)){
         best=p;
         if(/授权类型|共\s*\d+\s*条记录/.test(t)&&douyinRows(p,visible).length>0)break;
       }
     }
     if(best)return best;
   }
   return null;
 }
 function douyinRows(scope,visible){
   if(!scope)return [];
   const raw=[...scope.querySelectorAll('tr,[role=row]')].filter(e=>visible(e)&&!e.closest('thead')&&!e.querySelector('th,[role=columnheader]')&&/(?:抖音号\s*)?ID\s*[:：]\s*\d{5,30}/i.test(e.textContent||''));
   const rows=raw.filter(e=>!raw.some(x=>x!==e&&e.contains(x)));
   const out=[];
   for(const row of rows){
     const c=choices(row,visible);if(c.length!==1)continue;
     const t=row.textContent||'';
     out.push({row,choice:c[0],isOfficial:/官方/.test(t),isActive:/授权生效/.test(t),text:t.trim().slice(0,120)});
   }
   return out;
 }
 function materialDrawer(doc,visible){
   const isMatBody=e=>{
     if(!visible(e)||hasMainRoiOrBudgetInput(e,visible))return false;
     const t=e.textContent||'';
     if(!/添加视频/.test(t)||!/添加标题/.test(t))return false;
     const r=e.getBoundingClientRect();
     return boxSizeOk(doc,r,300,200);
   };
   const seeds=[...doc.querySelectorAll('[role=dialog],[aria-modal=true],dialog[open],.ovui-drawer,[class*="modal" i],[class*="drawer" i],[class*="dialog" i]')].filter(visible);
   const headingNodes=[...doc.querySelectorAll('h1,h2,h3,h4,div,span,p')].filter(e=>visible(e)&&e.children.length===0&&!e.closest('button,a,[role=button],tr,td,[role=row]')&&norm(e.textContent)==='添加自选素材');
   for(const node of headingNodes){
     for(let p=node.parentElement,n=0;p&&p!==doc.body&&p!==doc.documentElement&&n<22;p=p.parentElement,n++){
       if(confirm(p,visible,true)&&isMatBody(p)){seeds.push(p);break;}
     }
   }
   const candidates=[...new Set(seeds)].filter(e=>isMatBody(e)&&/添加自选素材/.test(norm(e.textContent))&&Boolean(confirm(e,visible,true)));
   const leaf=candidates.filter(e=>!candidates.some(x=>x!==e&&e.contains(x)));
   if(leaf.length===1)return leaf[0];
   // Portal-split fallback: footer 确定 may sit outside the drawer body or alongside an unrelated background modal (.ovui-modal).
   if(headingNodes.length===1){
     for(let p=headingNodes[0].parentElement,n=0;p&&p!==doc.body&&p!==doc.documentElement&&n<22;p=p.parentElement,n++){
       if(!visible(p)||hasMainRoiOrBudgetInput(p,visible))break;
       if(isMatBody(p))return p;
     }
   }
   // Last-resort: a single visible .ovui-drawer holding 添加视频 + 添加标题 (even if heading text changed wrapper).
   const ovui=[...doc.querySelectorAll('.ovui-drawer')].filter(e=>isMatBody(e)&&/添加自选素材/.test(norm(e.textContent)));
   if(ovui.length===1)return ovui[0];
   return null;
 }
 function productRowScopes(doc,id,visible){
   const modal=douyinPanel(doc,visible)||materialDrawer(doc,visible)||panel(doc,visible);
   const anchors=[...doc.querySelectorAll('span,div,p,small,td,a')].filter(e=>visible(e)&&!modal?.contains(e)&&e.textContent.length<200&&exactId(e.textContent,id));
   const leaves=anchors.filter(e=>!anchors.some(x=>x!==e&&e.contains(x)));
   const scopes=[];
   for(const a of leaves){
     for(let p=a.parentElement,n=0;p&&p!==doc.body&&n<8;p=p.parentElement,n++){
       if(p.matches('table,tbody,[role=table],[role=grid]')||/投放日预算|综合营销roi/.test(norm(p.textContent)))break;
       const ids=[...p.textContent.matchAll(/(?:商品\s*)?ID\s*[:：]\s*(\d{15,40})/gi)].map(m=>m[1]);
       if(ids.some(other=>other!==id))break;
       if(p.matches('tr,[role=row]')||/自选素材|添加抖音号|手动添加抖音号|管理抖音号/.test(p.textContent)){scopes.push(p);break;}
     }
   }
   return [...new Set(scopes)];
 }
 function openDouyinButtonInScopes(scopes,visible){
   const btns=[];
   for(const p of scopes){
     const raw=[...p.querySelectorAll('button,a,[role=button],span,div')].filter(e=>visible(e)&&/^(?:手动添加|添加|选择)抖音号$/.test(norm(e.textContent)));
     const leaf=raw.filter(e=>!raw.some(x=>x!==e&&e.contains(x)));
     const resolved=[...new Set(leaf.map(e=>e.closest('button,a,[role=button]')||e))].filter(e=>p.contains(e)&&visible(e)&&enabled(e));
     if(resolved.length===1)btns.push(resolved[0]);
   }
   const unique=[...new Set(btns)];return unique.length===1?unique[0]:null;
 }
 function hasBoundDouyinInScopes(scopes,id,visible){
   return scopes.some(p=>{
     if([...p.querySelectorAll('button,a,[role=button],span')].some(e=>visible(e)&&/^管理抖音号$/.test(norm(e.textContent))))return true;
     return [...p.querySelectorAll('span,div,p,small')].some(e=>visible(e)&&e.children.length===0&&/^ID[:：]\d{5,14}$/i.test(norm(e.textContent))&&!exactId(e.textContent,id));
   });
 }
 function needsDouyinWarningInScopes(scopes,id,visible){
   if(hasBoundDouyinInScopes(scopes,id,visible))return false;
   return scopes.some(p=>[...p.querySelectorAll('div,span,p,small')].some(e=>visible(e)&&e.children.length===0&&/请?选择要投放的抖音号/.test(norm(e.textContent))));
 }
 function openDouyinButton(doc,id,visible){
   return openDouyinButtonInScopes(productRowScopes(doc,id,visible),visible);
 }
 function needsDouyinWarning(doc,id,visible){
   return needsDouyinWarningInScopes(productRowScopes(doc,id,visible),id,visible);
 }
 function openMaterialButton(doc,id,visible){
   const scopes=productRowScopes(doc,id,visible);
   if(openDouyinButtonInScopes(scopes,visible)||needsDouyinWarningInScopes(scopes,id,visible))return null;
   const btns=[];
   for(const p of scopes){
     const raw=[...p.querySelectorAll('button,a,[role=button],span,div')].filter(e=>visible(e)&&/^(?:添加|编辑|管理|补充)自选素材$/.test(norm(e.textContent)));
     const leaf=raw.filter(e=>!raw.some(x=>x!==e&&e.contains(x)));
     const resolved=[...new Set(leaf.map(e=>e.closest('button,a,[role=button]')||e))].filter(e=>p.contains(e)&&visible(e)&&enabled(e));
     if(resolved.length===1)btns.push(resolved[0]);
   }
   const unique=[...new Set(btns)];return unique.length===1?unique[0]:null;
 }
 function searchInput(scope,visible){
   const a=textInputs(scope,visible),ranked=a.map(e=>{const t=[e.getAttribute('placeholder'),e.getAttribute('aria-label'),...(e.labels?[...e.labels].map(x=>x.textContent):[])].filter(Boolean).join('|');let score=/商品\s*ID|商品id|货品\s*ID|商品编号/i.test(t)?100:0;if(e.type==='search')score=Math.max(score,70);if(/搜索|查询|查找/.test(t))score=Math.max(score,60);if(/价格|金额|库存|数量|SKU|规格/i.test(t))score=0;return {e,score};}).sort((a,b)=>b.score-a.score);
   if(ranked[0]?.score>0&&ranked[0].score!==ranked[1]?.score)return ranked[0].e;
   // A sole editable text box inside a verified product picker is its search
   // input; readonly search-mode dropdowns and numeric filters are excluded.
   return a.length===1?a[0]:null;
 }
 function mode(scope,visible){const a=[...scope.querySelectorAll('select,[role=combobox],button,[class*="select" i]')].filter(e=>visible(e)&&enabled(e)&&norm(e.tagName==='SELECT'?e.selectedOptions[0]?.textContent:e.textContent)==='商品名称');const leaf=a.filter(e=>!a.some(x=>x!==e&&e.contains(x)));return leaf.length===1?leaf[0]:null;}
 function modeIdOptions(doc,visible){const a=[...doc.querySelectorAll('[role=option],li,span,div')].filter(e=>visible(e)&&norm(e.textContent)==='商品id');return a.filter(e=>!a.some(x=>x!==e&&e.contains(x)));}
 function modeIdOption(doc,visible,excluded=new Set()){const a=modeIdOptions(doc,visible).filter(e=>!excluded.has(e)&&!e.closest('th,td,thead,[role=columnheader]'));const options=a.filter(e=>e.matches('[role=option]')||e.closest('[role=listbox],[role=menu],[class*="dropdown" i],[class*="select-popup" i]'));const pool=options.length?options:a;return pool.length===1?pool[0]:null;}
 function searchAction(scope,input,visible){
   const labels=named(scope,['搜索','查询','查找','搜索商品','search'],visible);if(labels.length===1)return labels[0];
   const r=input.getBoundingClientRect();const raw=[...scope.querySelectorAll('button,[role=button],[class*="search" i],[data-icon*="search" i],svg[aria-label*="search" i],svg[aria-label*="搜索"]')].filter(e=>{if(!visible(e)||!enabled(e)||e===input||e.contains(input)||e.querySelector('input'))return false;const b=e.getBoundingClientRect(),dy=Math.abs((b.top+b.bottom-r.top-r.bottom)/2);return b.width>0&&b.width<=74&&b.height>0&&b.height<=74&&b.left>=r.right-64&&b.left<=r.right+80&&dy<=30;});
   const controls=[...new Set(raw.map(e=>e.closest('button,[role=button]')||(e instanceof HTMLElement?e:e.parentElement)))];const leaf=controls.filter(e=>!controls.some(x=>x!==e&&e.contains(x)));const searchMarked=leaf.filter(e=>/search|搜索|查询/i.test((typeof e.className==='string'?e.className:'')+' '+e.getAttribute('aria-label')+' '+e.getAttribute('title')+' '+(e.querySelector('[class*="search" i],[data-icon*="search" i]')?'search':'')));const pool=searchMarked.length?searchMarked:leaf;return pool.length===1?pool[0]:null;
 }
 function choices(row,visible){const all=[...(row.matches(choiceSelector)?[row]:[]),...row.querySelectorAll(choiceSelector)];
   const native=all.filter(e=>e.tagName==='INPUT'&&enabled(e));const entries=[];
   for(const e of native){let target=visible(e)?e:null;const wrappers=[];for(let p=e.parentElement,n=0;p&&p!==row.parentElement&&n<5;p=p.parentElement,n++){if(p.querySelectorAll('input[type=checkbox],input[type=radio]').length>1)break;if(p.tagName==='LABEL'||p.matches('[role=checkbox],[role=radio],[class*="checkbox" i],[class*="radio" i]')){wrappers.push(p);if(!target&&visible(p))target=p;}}if(target&&enabled(target))entries.push({control:e,target,checked:()=>isOn(e)||isOn(target)||wrappers.some(isOn)});}
   for(const e of all.filter(e=>e.tagName!=='INPUT'&&visible(e)&&enabled(e)&&!e.querySelector('input[type=checkbox],input[type=radio]')))entries.push({control:e,target:e,checked:()=>isOn(e)});
   if(!entries.length&&!all.some(e=>e.tagName==='INPUT')){const a=[...(row.matches('[class*="checkbox" i]')?[row]:[]),...row.querySelectorAll('[class*="checkbox" i]')].filter(e=>visible(e)&&enabled(e));const leaf=a.filter(e=>!a.some(x=>x!==e&&e.contains(x)));if(leaf.length===1)entries.push({control:leaf[0],target:leaf[0],checked:()=>isOn(leaf[0])});}
   return entries;
 }
 function result(scope,id,visible){
   const anchors=[...scope.querySelectorAll('span,div,p,small,td,a')].filter(e=>visible(e)&&e.textContent.length<350&&exactId(e.textContent,id));const leaves=anchors.filter(e=>!anchors.some(x=>x!==e&&e.contains(x)));const found=[];
   for(const a of leaves){for(let p=a,n=0;p&&p!==scope&&n<10;p=p.parentElement,n++){if(textInputs(p,visible).length)break;const ids=[...p.textContent.matchAll(/(?:商品\s*)?ID\s*[:：]\s*(\d{5,40})/gi)].map(m=>m[1]);if(ids.some(other=>other!==id))break;const c=choices(p,visible);if(c.length===1){found.push(p);break;}if(c.length>1)break;}}
   const unique=[...new Set(found)],minimal=unique.filter(e=>!unique.some(x=>x!==e&&e.contains(x)));return minimal.length===1?minimal[0]:null;
 }
 function checked(scope,id,visible){const row=result(scope,id,visible);const a=row?choices(row,visible):[];return a.length===1&&a[0].checked();}
 function diagnostic(doc,visible){
   const p=panel(doc,visible),dp=douyinPanel(doc,visible),md=materialDrawer(doc,visible);
   const scope=p||dp||md||doc;
   const directSearchCount=textInputs(doc,visible).filter(isProductSearchInput).length;
   const visibleNextCount=[...doc.querySelectorAll('button,[role=button],input[type=button],input[type=submit]')].filter(e=>visible(e)&&/^下一步$/.test(norm(e.textContent||e.value||''))).length;
   const visibleConfirmButtons=[...doc.querySelectorAll('button,[role=button],input[type=button],input[type=submit]')].filter(e=>visible(e)&&/^(确定|确认|完成|确认选择|确定添加|添加所选商品)/.test(norm(e.textContent||e.value||''))).map(e=>({text:(e.textContent||e.value||'').trim().slice(0,20),disabled:Boolean(e.disabled||e.getAttribute('aria-disabled')==='true'),inDrawer:Boolean(e.closest('.ovui-drawer,[class*="drawer" i]')),inModal:Boolean(e.closest('.ovui-modal,[aria-modal=true][class*="modal" i]'))}));
   const visibleDrawers=[...doc.querySelectorAll('.ovui-drawer,[role=dialog],[aria-modal=true]')].filter(visible).slice(0,6).map(e=>{const r=e.getBoundingClientRect();return {cls:(typeof e.className==='string'?e.className:'').slice(0,60),w:Math.round(r.width),h:Math.round(r.height),hasAddVideo:/添加视频/.test(e.textContent||''),hasAddTitle:/添加标题/.test(e.textContent||''),hasMatTitle:/添加自选素材/.test(norm(e.textContent||'')),hasConf:Boolean(confirm(e,visible,true)),hasRoi:hasMainRoiOrBudgetInput(e,visible)};});
   const visibleMainRoiInput=textInputs(doc,visible).some(i=>/综合营销ROI|投放日预算/i.test(i.getAttribute('aria-label')||i.getAttribute('placeholder')||''));
   const viewport={w:Number(doc?.defaultView?.innerWidth)||0,h:Number(doc?.defaultView?.innerHeight)||0,hidden:Boolean(doc?.hidden),hasFocus:Boolean(doc?.hasFocus?.())};
   return {panelFound:Boolean(p),douyinPanelFound:Boolean(dp),materialDrawerFound:Boolean(md),pickerTrace:{viewport,directSearchCount,visibleNextCount,visibleConfirmCount:visibleConfirmButtons.length,visibleConfirmButtons,visibleDrawers,visibleMainRoiInput,douyinHeadingVisible:hasVisibleHeading(doc,['为商品添加抖音号'],visible),materialHeadingVisible:hasVisibleHeading(doc,['添加自选素材'],visible)},inputs:textInputs(scope,visible).slice(0,15).map(e=>({tag:e.tagName,type:e.type,placeholder:e.getAttribute('placeholder')||'',label:e.getAttribute('aria-label')||''})),buttons:[...scope.querySelectorAll('button,[role=button]')].filter(visible).slice(0,25).map(e=>({text:(e.textContent||'').trim().slice(0,50),label:e.getAttribute('aria-label')||'',title:e.getAttribute('title')||''})),confirmationFound:Boolean(p&&(confirm(p,visible)||nextButton(p,visible)))};
 }
 root.QCProductPicker={panel,douyinPanel,douyinRows,materialDrawer,openDouyinButton,needsDouyinWarning,hasBoundDouyin:(doc,id,visible)=>hasBoundDouyinInScopes(productRowScopes(doc,id,visible),id,visible),openMaterialButton,nextButton,searchInput,searchAction,mode,modeIdOption,modeIdOptions,result,choices,checked,confirm,drawerConfirm,diagnostic,exactId};
})(globalThis);
