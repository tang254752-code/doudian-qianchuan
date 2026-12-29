(function(root){
 'use strict';
 const compact=s=>String(s||'').replace(/\s/g,'');
 const text=e=>String(e?.textContent||'').trim().replace(/\s+/g,' ');
 const popupSelector='[role=listbox],[role=menu],[role=tree],[class*="dropdown" i],[class*="popover" i],[class*="popup" i]';
 function controlText(e){
   if(!e)return '';if(e.tagName==='SELECT')return text(e.selectedOptions[0]);if(e.tagName==='INPUT')return String(e.value||e.placeholder||'');
   const clone=e.cloneNode(true),selector='input:not([type=hidden]):not([type=password]):not([type=checkbox]):not([type=radio])';
   const stripPopups=copy=>{for(const p of copy.querySelectorAll(popupSelector))if(p.matches('[role=listbox],[role=menu],[role=tree]')||!/reference|trigger|anchor/i.test(p.className||''))p.remove();};
   const original=[...e.querySelectorAll(selector)],copies=[...clone.querySelectorAll(selector)];
   const plain=clone.cloneNode(true);stripPopups(plain);const base=compact(plain.textContent),meaningful=base.replace(/^(?:来源|标签|类型|素材评估|素材评价)[:：]?/,'').replace(/[×✕⌄⌃∨∧]/g,'');const added=new Set();
   for(let i=0;i<copies.length;i++){const input=original[i],style=getComputedStyle(input);let value='';if(input.getClientRects().length&&style.display!=='none'&&style.visibility!=='hidden'){const current=String(input.value||'').trim();if(current&&!base.includes(compact(current))&&!added.has(current))value=current;else if(!current&&!meaningful&&!added.size)value=input.getAttribute('placeholder')||'';}if(value)added.add(value);copies[i].replaceWith(clone.ownerDocument.createTextNode(value));}
   stripPopups(clone);return text(clone);
 }
 const enabled=e=>e&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!/(?:^|[-_\s])disabled(?:$|[-_\s])/i.test(e.className||'');
 const nodes=(scope,selector,visible)=>scope?[...scope.querySelectorAll(selector)].filter(visible):[];
 function leaves(scope,test,visible){const all=nodes(scope,'span,div,p,label,button,a,li,strong,small,[role=option]',visible).filter(test);return all.filter(e=>!all.some(x=>x!==e&&e.contains(x)));}
 function exact(scope,label,visible){return leaves(scope,e=>text(e)===label,visible);}
 function videoConfirm(box,visible,includeDisabled=false){
   if(!box)return null;const standard=QCProductPicker.confirm(box,visible,includeDisabled);if(standard)return standard;
   const labels=leaves(box,e=>/^(?:确定|确认)(?:\s*[（(]?\s*\d+\s*[）)]?)?$/.test(text(e)),visible),found=[];
   for(const label of labels){const target=label.closest('button,[role=button],a,[class*="button" i],[class*="btn" i]');if(!target||!box.contains(target)||!visible(target)||!includeDisabled&&!enabled(target))continue;const r=target.getBoundingClientRect();if(r.width>=30&&r.width<=300&&r.height>=18&&r.height<=90)found.push(target);}
   const unique=[...new Set(found)];return unique.length===1?unique[0]:null;
 }
 function panel(doc,visible){
   const seeds=nodes(doc,'[role=dialog],[aria-modal=true],dialog[open],[class*="drawer" i],[class*="modal" i]',visible);
   for(const anchor of leaves(doc,e=>/^已?选择\d+(?:\/\d+)?[:：]?$/.test(compact(e.textContent)),visible))for(let p=anchor.parentElement,n=0;p&&p!==doc.body&&n<12;p=p.parentElement,n++){if(/来源[:：]/.test(compact(p.textContent))&&videoConfirm(p,visible,true)){seeds.push(p);break;}}
   const candidates=[...new Set(seeds)].filter(e=>/已?选择\d+(?:\/\d+)?/.test(compact(e.textContent))&&/来源[:：]/.test(compact(e.textContent))&&videoConfirm(e,visible,true));
   const leaf=candidates.filter(e=>!candidates.some(x=>x!==e&&e.contains(x)));return leaf.length===1?leaf[0]:null;
 }
 function trigger(box,label,visible,known){
   if(known&&visible(known)&&enabled(known))return known;
   // Captions such as “标签：” can be a sibling of the real select. Resolve
   // that adjacent control before considering a text-only caption container.
   const anchors=exact(box,label,visible).concat(exact(box,label+'：',visible),exact(box,label+':',visible));const found=[];
   for(const a of anchors)for(let p=a.parentElement,n=0;p&&p!==box&&n<4;p=p.parentElement,n++){
     const ar=a.getBoundingClientRect();const controls=nodes(p,'[role=combobox],select,input:not([type=hidden]):not([type=checkbox]):not([type=radio]),[class*="select" i]',visible).filter(e=>{const r=e.getBoundingClientRect();return enabled(e)&&r.height>=20&&r.height<=75&&r.width>=60&&!/dropdown|popup/i.test(e.className||'')&&Math.abs((r.top+r.bottom)/2-(ar.top+ar.bottom)/2)<45;});
     const outer=controls.filter(e=>!controls.some(x=>x!==e&&x.contains(e)));if(outer.length===1){const field=outer[0],r=p.getBoundingClientRect();found.push(field.tagName==='INPUT'&&r.height<=90&&r.width<=700?p:field);break;}if(outer.length>1)break;
   }
   const associated=[...new Set(found)];if(associated.length===1)return associated[0];
   const all=nodes(box,'select,[role=combobox],button,div,span,label',visible).filter(e=>{if(!enabled(e))return false;const r=e.getBoundingClientRect();if(r.width<90||r.height>90)return false;const t=compact(e.tagName==='SELECT'?e.getAttribute('aria-label')||e.textContent:controlText(e));return (t.startsWith(label+'：')||t.startsWith(label+':'))&&t.length<160;});
   const leaf=all.filter(e=>!all.some(x=>x!==e&&e.contains(x)));if(leaf.length===1){const field=leaf[0],controls=nodes(field,'[role=combobox],select,[class*="select" i]',visible).filter(e=>enabled(e)&&e.getBoundingClientRect().height>=20&&e.getBoundingClientRect().height<=75&&!/dropdown|popup/i.test(e.className||''));const outer=controls.filter(e=>!controls.some(x=>x!==e&&x.contains(e)));return outer.length===1?outer[0]:field;}
   return null;
 }
 function count(box,kind,visible){const rx=kind==='selected'?/^已?选择(\d+)(?:\/(\d+))?[:：]?$/:/^共(\d+)条记录$/;const values=leaves(box,e=>rx.test(compact(e.textContent)),visible).map(e=>compact(e.textContent).match(rx));return values.length===1?{count:Number(values[0][1]),max:kind==='selected'?(values[0][2]?Number(values[0][2]):500):null}:null;}
 function tagNames(scope,visible){return leaves(scope,e=>{const s=text(e);return s&&s.length<=100&&!e.closest('[aria-hidden=true],svg,[role=img]')&&!/^(?:请搜索|请选择|搜索标签|标签[:：]?|暂无数据|暂无标签|加载中[.。…]*)$/.test(s)&&!e.querySelector('input,video');},visible).map(text).filter((s,i,a)=>a.indexOf(s)===i).slice(0,80);}
 function tagPopup(doc,box,visible){
   if(!box)return null;
   const anchor=trigger(box,'标签',visible);if(!anchor)return null;const ar=anchor.getBoundingClientRect();
   const searchPattern=/^(?:请搜索|搜索标签|请输入标签|搜索)(?:\.\.\.|…)?$/;
   const hasSearch=e=>nodes(e,'input',visible).some(i=>!i.readOnly&&!i.disabled&&searchPattern.test((i.getAttribute('placeholder')||'').trim()));
   const hasOptionArea=e=>Boolean(e.querySelector('[role=listbox],[role=tree],[role=menu],[role=option],[role=checkbox],input[type=checkbox],[class*="option" i],[class*="list" i],[class*="menu" i]'));
   const nearby=e=>{const r=e.getBoundingClientRect();return r.width>=100&&r.width<=700&&r.height>=45&&r.height<=650&&(!ar||Math.abs(r.left-ar.left)<260&&r.bottom>=ar.top-200&&r.top<=ar.bottom+180);};
   const seeds=nodes(doc,popupSelector,visible);const searchSeeds=[];
   for(const input of nodes(doc,'input',visible).filter(e=>!e.readOnly&&!e.disabled&&searchPattern.test((e.getAttribute('placeholder')||'').trim()))){
     const ir=input.getBoundingClientRect();if(ar&&(Math.abs(ir.left-ar.left)>280||ir.top>ar.bottom+250||ir.bottom<ar.top-500))continue;
     for(let p=input.parentElement,n=0;p&&p!==box&&p!==doc.body&&n<8;p=p.parentElement,n++){
       if(nearby(p)&&(tagNames(p,visible).length||hasOptionArea(p))){searchSeeds.push(p);break;}
     }
   }
   const eligible=a=>[...new Set(a)].filter(e=>e!==box&&!e.contains(box)&&!e.querySelector('video')&&nearby(e)&&(tagNames(e,visible).length||hasSearch(e)));
   const search=eligible(searchSeeds),a=search.length?search:eligible(seeds);const leaf=a.filter(e=>!a.some(x=>x!==e&&e.contains(x)));return leaf.length===1?leaf[0]:null;
 }
 function selected(e){return !!e&&(e.checked===true||e.getAttribute('aria-checked')==='true'||e.getAttribute('aria-selected')==='true'||e.getAttribute('data-checked')==='true'||e.getAttribute('data-state')==='checked'||/(?:^|[-_\s])(?:is-?)?(checked|selected)(?:$|[-_\s])/i.test(e.className||''));}
 function tagChoice(popup,label,visible){
   if(!popup)return null;const labels=exact(popup,label,visible),found=[];
   // A text span named checkbox__label is decorative. Keep walking to its
   // enclosing option so a hidden native input owns the checked state.
   for(const a of labels)for(let p=a,n=0;p&&p!==popup.parentElement&&n<5;p=p.parentElement,n++){const c=QCProductPicker.choices(p,visible).filter(c=>c.control.matches('input[type=checkbox],input[type=radio],[role=checkbox],[role=radio]'));if(c.length===1){found.push({row:p,...c[0]});break;}if(c.length>1)break;}
   const a=found.filter((x,i)=>found.findIndex(y=>y.control===x.control)===i);if(a.length===1)return a[0];if(a.length>1||labels.length!==1)return null;
   const labelNode=labels[0];let option=labelNode.closest('label,[role=option],[role=treeitem],li');
   if(!option||!popup.contains(option))option=labelNode;
   // Clicking an exact option label also supports custom rows whose check
   // mark is drawn with CSS/SVG rather than an accessible checkbox control.
   if(!enabled(option)||option.closest('[aria-disabled=true]'))return null;
   const check=()=>{for(let p=labelNode,n=0;p&&p!==popup&&n<5;p=p.parentElement,n++){if(selected(p))return true;const marks=nodes(p,'[role=checkbox],[class*="check" i]',visible);if(marks.some(selected))return true;if(tagNames(p,visible).length>1)break;}return false;};
   return {row:option,control:option,target:labelNode,checked:check,labelFallback:true};
 }
 function onlyTag(field,tag){const value=compact(controlText(field)).replace(/^标签[:：]/,'');if(!value.includes(compact(tag)))return false;const rest=value.replace(compact(tag),'');return /^[×✕xX⌄⌃∨∧vV\s]*(?:1)?[⌄⌃∨∧vV\s]*$/.test(rest);}
 function matchesSelectedTags(field,wantedTags){
   if(!wantedTags.length)return false;
   if(wantedTags.length===1)return onlyTag(field,wantedTags[0]);
   const raw=compact(controlText(field)).replace(/^标签[:：]/,'');
   let rest=raw,shown=0;
   for(const t of [...wantedTags].sort((a,b)=>b.length-a.length)){
     const ct=compact(t);
     if(ct&&rest.includes(ct)){rest=rest.split(ct).join('');shown++;}
   }
   if(!shown)return false;
   const m=rest.match(/^[×✕xX⌄⌃∨∧vV\s+]*(\d+)?[⌄⌃∨∧vV\s]*$/);
   if(!m)return false;
   if(shown===wantedTags.length&&(!m[1]||Number(m[1])===wantedTags.length))return true;
   const num=m[1]?Number(m[1]):0;
   return num===wantedTags.length||num===wantedTags.length-shown;
 }
 function selectedChoices(pop,visible){const all=QCProductPicker.choices(pop,visible);for(const name of tagNames(pop,visible)){const c=tagChoice(pop,name,visible);if(c?.labelFallback&&c.checked()&&!all.some(x=>x.control===c.control))all.push(c);}return all.filter(c=>c.checked());}
 function diagnostic(doc,visible,wanted=''){
   const wantedTags=typeof QCCore!=='undefined'&&QCCore.tagList?QCCore.tagList(wanted):[String(wanted||'').trim()].filter(Boolean);
   const primaryTag=wantedTags[0]||wanted;
   const box=panel(doc,visible),source=box&&trigger(box,'来源',visible),field=box&&trigger(box,'标签',visible),pop=tagPopup(doc,box,visible),choice=pop&&tagChoice(pop,primaryTag,visible),next=box&&nextPageButton(box,visible);
   return {wantedTag:wanted,wantedTags,videoPanelFound:Boolean(box),currentSourceText:controlText(source).slice(0,150),tagTriggerFound:Boolean(field),selectedTagText:controlText(field).slice(0,150),tagTrigger:field?{tag:field.tagName,role:field.getAttribute('role')||'',class:typeof field.className==='string'?field.className:'',inputs:nodes(field,'input:not([type=password])',visible).slice(0,5).map(e=>({placeholder:e.getAttribute('placeholder')||'',readOnly:e.readOnly,disabled:e.disabled,displayValue:e.readOnly?String(e.value||'').slice(0,100):''}))}:null,tagPopupFound:Boolean(pop),visibleTags:pop?tagNames(pop,visible):[],targetFound:Boolean(choice),targetSelected:Boolean(choice?.checked()),labelFallback:Boolean(choice?.labelFallback),searchFound:Boolean(pop&&QCProductPicker.searchInput(pop,visible)),optionControls:pop?nodes(pop,'input,[role=checkbox],[role=option],[class*="check" i]',visible).slice(0,15).map(e=>({tag:e.tagName,type:e.type||'',role:e.getAttribute('role')||'',class:typeof e.className==='string'?e.className:'',selected:selected(e)})):[],pagination:box?{currentPage:currentPage(box,visible),total:count(box,'total',visible),pageSize:controlText(pageSize(box,visible)),nextArrowFound:Boolean(next),confirmFound:Boolean(videoConfirm(box,visible)),nextArrow:next?{tag:next.tagName,class:next.getAttribute('class')||'',label:next.getAttribute('aria-label')||''}:null}:null,selectedVideos:box?count(box,'selected',visible):null};
 }
 function pageSize(box,visible){const a=nodes(box,'select,[role=combobox],input:not([type=hidden]):not([type=password]),button,div,span',visible).filter(e=>/^\d+条\/页$/.test(compact(controlText(e)))&&e.getBoundingClientRect().height<=65);const leaf=a.filter(e=>!a.some(x=>x!==e&&e.contains(x)));return leaf.length===1?leaf[0]:null;}
 function pager(box,visible){const size=pageSize(box,visible);if(!size)return null;for(let p=size.parentElement,n=0;p&&p!==box&&n<6;p=p.parentElement,n++){if(count(p,'total',visible))return p;}return null;}
 function pageButton(box,n,visible){const p=pager(box,visible);if(!p)return null;const a=exact(p,String(n),visible).map(e=>e.closest('button,a,[role=button],li')||e).filter(enabled);const unique=[...new Set(a)];return unique.length===1?unique[0]:null;}
 function currentPage(box,visible){const p=pager(box,visible);if(!p)return null;const a=nodes(p,'button,a,li,[role=button],span,div',visible).filter(e=>/^\d+$/.test(text(e))&&(['page','true'].includes(e.getAttribute('aria-current'))||e.getAttribute('aria-selected')==='true'||/(?:^|[-_\s])(?:is-?)?(active|actived|selected|current)(?:$|[-_\s])/i.test(e.className||'')));const values=[...new Set(a.map(e=>Number(text(e))))];return values.length===1?values[0]:null;}
 function nextPageButton(box,visible){
   const p=pager(box,visible);if(!p)return null;
   const target=e=>{for(let x=e,n=0;x&&x!==p&&n<5;x=x.parentElement,n++){if(x.matches('button,a,[role=button],li')||/(?:^|[-_\s])next(?:$|[-_\s])/i.test(x.getAttribute('class')||''))return x;}return e instanceof HTMLElement?e:e.parentElement;};
   const usable=e=>{if(!e||!p.contains(e)||!visible(e)||!enabled(e)||e.querySelector('input,select,textarea')||/^\d+$/.test(text(e)))return false;for(let x=e;x&&x!==p;x=x.parentElement)if(!enabled(x))return false;const r=e.getBoundingClientRect();return r.width>=8&&r.width<=80&&r.height>=8&&r.height<=70;};
   const all=nodes(p,'button,a,[role=button],li,span,div,svg',visible),ranked=[];
   for(const e of all){const attrs=[e.getAttribute('aria-label'),e.getAttribute('title'),e.getAttribute('data-icon')].filter(Boolean).join(' '),cls=e.getAttribute('class')||'',label=text(e);if(/prev|previous|上一页|前一页|quick|jump/i.test(attrs+' '+cls))continue;let score=/^(?:下一页|下页|后一页|next(?: page)?)$/i.test(attrs.trim())?300:/(?:^|[-_\s])next(?:$|[-_\s])/i.test(cls)?200:/^(?:>|›|❯|〉|→)$/.test(label)?120:/(?:chevron|arrow)[-_ ]?right|right[-_ ]?(?:chevron|arrow)/i.test(attrs+' '+cls)?100:0;const control=target(e);if(score&&usable(control))ranked.push({control,score});}
   if(ranked.length){const best=Math.max(...ranked.map(x=>x.score)),controls=[...new Set(ranked.filter(x=>x.score===best).map(x=>x.control))];if(controls.length===1)return controls[0];return null;}
   // The unlabelled chevron sits immediately after the numbered pages and
   // before the visible “跳转” caption. Never click the jump text/input.
   const digits=all.filter(e=>/^\d+$/.test(text(e))&&e.getBoundingClientRect().width<=70),jump=exact(p,'跳转',visible);if(!digits.length||jump.length!==1)return null;const edge=Math.max(...digits.map(e=>e.getBoundingClientRect().right)),end=jump[0].getBoundingClientRect().left;
   const controls=[...new Set(all.filter(e=>{const r=e.getBoundingClientRect();return !text(e)&&r.left>=edge-2&&r.right<=end+2&&r.width>=8;}).map(target).filter(usable))];const outer=controls.filter(e=>!controls.some(x=>x!==e&&x.contains(e)));return outer.length===1?outer[0]:null;
 }
 function pageAll(box,visible){return tagChoice(box,'本页全选',visible);}
 function fullPageChecked(box,visible){const choice=pageAll(box,visible);if(!choice?.checked())return false;for(let p=choice.control,n=0;p&&p!==box&&n<5;p=p.parentElement,n++)if(p.indeterminate||p.getAttribute('aria-checked')==='mixed'||p.getAttribute('data-state')==='indeterminate'||/(?:^|[-_\s])indeterminate(?:$|[-_\s])/i.test(p.getAttribute('class')||''))return false;return true;}
 function pageContent(box,visible){
   if(!box)return null;const boundary=pager(box,visible)?.getBoundingClientRect().top??box.getBoundingClientRect().bottom;
   const inList=e=>visible(e)&&e.getBoundingClientRect().bottom<=boundary+2;
   const names=leaves(box,e=>/^[^\n<>]{1,260}\.(?:mp4|mov|m4v|webm|avi|mkv)$/i.test(text(e)),inList).map(text);
   if(names.length)return JSON.stringify([...new Set(names)]);
   const images=nodes(box,'img',inList).filter(e=>e.getBoundingClientRect().width>=60&&e.getBoundingClientRect().height>=60).map(e=>e.currentSrc||e.getAttribute('src')).filter(Boolean);
   return images.length?JSON.stringify([images.length,...images.slice(0,12)]):null;
 }
 async function runInternal(row,api){
   const {doc,visible,click,poll,setInput,guard,store,read,planCount,say}=api;
   const tagRaw=String(row.videoTag||'').trim(),wantedTags=QCCore.tagList(tagRaw),tag=wantedTags.join('、'),key='qc_tag_video:'+row.id;
   if(!wantedTags.length)throw Error('本条未选择视频标签，请回工作台选择');
   say(`视频标签：${tag}\n正在核对“本地上传”素材窗口…`);
   let checkpoint=await read(key);const before=planCount();let box=panel(doc,visible);
   const sameSavedTag=cp=>Boolean(cp&&(cp.tag===tagRaw||QCCore.sameTags(cp.tag,tagRaw)));
   if(!box&&checkpoint?.productId===row.productId&&sameSavedTag(checkpoint)&&checkpoint.count>0&&before===checkpoint.count){return {tag:tagRaw,count:before};}
   if(checkpoint?.phase==='confirming')throw Error('上次视频确认结果尚未核实，请先核对本页视频数量；工具不会直接重复添加');
   if(!box&&before!==0)throw Error('本页已有视频或数量无法识别，请先核对素材，避免重复添加');
   if(!box){const open=api.open();if(!open)throw Error('找不到可用的“添加视频”按钮，请核对素材商品勾选');await click(open);box=await poll(()=>panel(doc,visible),'未识别到视频素材窗口，请手动打开“添加视频”后继续');}
   const getBox=()=>panel(doc,visible),filter=label=>trigger(getBox(),label,visible,api.knownTrigger?.(label,getBox()));
   let source=filter('来源');if(!source)throw Error('找不到视频来源下拉框');
   if(source.tagName==='SELECT'){
     const option=[...source.options].find(o=>text(o)==='本地上传');if(!option)throw Error('来源没有“本地上传”');if(source.value!==option.value){await guard();source.value=option.value;source.dispatchEvent(new Event('change',{bubbles:true}));}
   }else if(!compact(controlText(source)).includes('本地上传')){await click(source,{selectTrigger:true});const option=await poll(()=>{const a=exact(doc,'本地上传',visible).filter(e=>!source.contains(e));return a.length===1?a[0]:null;},'找不到唯一的“本地上传”来源选项');await click(option);}
   await poll(()=>filter('来源')&&compact(controlText(filter('来源'))).includes('本地上传'),'来源切换未生效');
   say(`视频标签：${tag}\n来源已为本地上传，正在打开标签列表…`);
   const ensureTags=async()=>{let p=tagPopup(doc,getBox(),visible);const e=filter('标签');if(!e)throw Error('找不到视频“标签”下拉框');if(!p){say(`视频标签：${tag}\n正在点击“标签”展开你添加的标签列表…`);await click(e,{selectTrigger:true});p=await poll(()=>tagPopup(doc,getBox(),visible),'点击后未识别到标签列表，请手动展开“标签”后继续');}return p;};
   let pop=await ensureTags();const initialSearch=QCProductPicker.searchInput(pop,visible);if(initialSearch?.value)await setInput(initialSearch,'');
   pop=await poll(()=>{const p=tagPopup(doc,getBox(),visible);return p&&tagNames(p,visible).length?p:null;},'标签已展开，但没有加载出可选标签；请核对千川标签列表后继续');
   say(`要选择的完整标签：${tag}\n已识别列表：${tagNames(pop,visible).join('、')||'等待选项加载'}\n正在查找对应选项…`);
   for(let limit=0;limit<30;limit++){
     pop=await ensureTags();
     const targets=wantedTags.map(t=>tagChoice(pop,t,visible)).filter(Boolean);
     const other=selectedChoices(pop,visible).find(c=>!targets.some(tc=>tc.control===c.control));
     if(!other)break;
     if(limit===29)throw Error('其他标签未能清除');
     await click(other.target);
   }
   for(const singleTag of wantedTags){
     pop=await ensureTags();
     let choice=tagChoice(pop,singleTag,visible);
     let usedSearch=false;
     if(!choice){
       const search=QCProductPicker.searchInput(pop,visible);
       if(search){await setInput(search,singleTag);usedSearch=true;}
       try{choice=await poll(()=>tagChoice(tagPopup(doc,getBox(),visible)||pop,singleTag,visible),`找不到完整标签“${singleTag}”`);}
       catch(e){
         await guard();const current=tagPopup(doc,getBox(),visible)||pop,currentSearch=QCProductPicker.searchInput(current,visible);
         if(currentSearch?.value)await setInput(currentSearch,'');
         const available=await poll(()=>{const p=tagPopup(doc,getBox(),visible);return p&&tagNames(p,visible).length?tagNames(p,visible):null;},'未找到指定标签，清空搜索后也未加载出标签列表');
         throw Error(`未找到完整标签“${singleTag}”。当前可见标签：${available.slice(0,12).join('、')}。请将视频标签改为列表中的完整名称；尚未提交确认。`);
       }
     }
     say(`正在勾选完整标签：${singleTag}（共 ${wantedTags.length} 个）\n${choice.labelFallback?'通过标签文字定位自定义选项':'已定位对应复选框'}，选中后会核对上方标签。`);
     if(!choice.checked()&&!(wantedTags.length===1&&onlyTag(filter('标签'),singleTag)))await click(choice.target);
     await poll(()=>{const p=tagPopup(doc,getBox(),visible),current=p&&tagChoice(p,singleTag,visible);return (wantedTags.length===1&&onlyTag(filter('标签'),singleTag))||current?.checked();},`标签“${singleTag}”复选框没有变为选中，请在原页面核对；尚未选择视频`);
     if(usedSearch){
       const pNow=tagPopup(doc,getBox(),visible);const sNow=pNow&&QCProductPicker.searchInput(pNow,visible);
       if(sNow?.value){await setInput(sNow,'');await poll(()=>{const p=tagPopup(doc,getBox(),visible);return p&&tagNames(p,visible).length?p:null;},'清空标签搜索后未恢复标签列表');}
     }
   }
   // Final reconciliation: remove any non-target checked tags visible in the full list.
   for(let limit=0;limit<30;limit++){
     const pNow=tagPopup(doc,getBox(),visible);
     if(!pNow&&wantedTags.length===1&&onlyTag(filter('标签'),wantedTags[0]))break;
     pop=await ensureTags();
     const targets=wantedTags.map(t=>tagChoice(pop,t,visible)).filter(Boolean);
     const others=selectedChoices(pop,visible).filter(c=>!targets.some(tc=>tc.control===c.control));
     if(!others.length)break;
     if(limit===29)throw Error('其他标签未能清除');
     await click(others[0].target);
   }
   if(tagPopup(doc,getBox(),visible)){
     await click(filter('标签'),{selectTrigger:true});await poll(()=>!tagPopup(doc,getBox(),visible),'标签下拉框未收起');
   }
   await poll(()=>matchesSelectedTags(filter('标签'),wantedTags),`点击后未显示所选标签“${tag}”，请复制悬浮窗的标签诊断`,5000);
   const tagText=compact(controlText(filter('标签')));
   if(!matchesSelectedTags(filter('标签'),wantedTags))throw Error('标签筛选与所选标签不一致，请在原页仅保留“'+tag+'”后继续');
   for(const label of ['类型','素材评估','素材评价']){const e=filter(label);if(e&&!new RegExp('^(?:'+label+'[:：])?(?:请选择|全部)$').test(compact(controlText(e))))throw Error(`视频“${label}”还有限制条件，请先清空该条件，再在原页继续，避免漏选视频`);}
   const videoSearch=nodes(getBox(),'input:not([type=checkbox])',visible).filter(e=>/视频.*(?:名称|ID)|(?:名称|ID).*视频/i.test(e.getAttribute('placeholder')||''));if(videoSearch.length===1&&videoSearch[0].value)await setInput(videoSearch[0],'');
   let size=await poll(()=>pageSize(getBox(),visible),'找不到每页条数设置');
   if(compact(controlText(size))!=='90条/页'){
     if(size.tagName==='SELECT'){const option=[...size.options].find(o=>compact(o.textContent)==='90条/页');if(!option)throw Error('当前页面不支持90条/页');await guard();size.value=option.value;size.dispatchEvent(new Event('change',{bubbles:true}));}
     else{await click(size,{selectTrigger:true});await click(await poll(()=>{const a=exact(doc,'90条/页',visible).filter(e=>!size.contains(e));return a.length===1?a[0]:null;},'找不到90条/页选项'));}
   }
   await poll(()=>{const e=pageSize(getBox(),visible);return e&&compact(controlText(e))==='90条/页';},'切换90条/页未生效');
   const stable=async(accept,message='视频列表仍在加载，或无法核对分页与已选数量',timeout=10000,minStableMs=500)=>{let last='',lastAt=0,ticks=0;return poll(()=>{const b=getBox();if(!b||b.querySelector('[aria-busy=true],[role=progressbar]')){ticks=0;lastAt=0;return null;}const t=count(b,'total',visible),p=currentPage(b,visible),s=count(b,'selected',visible);if(!t||!p||!s){ticks=0;lastAt=0;return null;}const info={total:t.count,page:p,selected:s.count,max:s.max};if(accept&&!accept(info,b)){ticks=0;lastAt=0;return null;}const v=t.count+':'+p+':'+s.count;if(v===last){ticks++;}else{last=v;ticks=1;lastAt=Date.now();}return ticks>=3&&Date.now()-lastAt>=minStableMs?info:null;},message,timeout);};
   say(`标签：${tag}\n正在等待视频列表和总数加载，核实后自动逐页全选…`);
   let info=await stable(current=>current.total>0,`标签“${tag}”的视频筛选结果仍未就绪，已保留当前页面，请稍后点“继续本页”`,20000,800);
   const limit=Math.min(info.max,500);
   if(info.total>limit){
     // Qianchuan briefly shows the unfiltered total (e.g. 791) before the tag-filtered response (e.g. 100) lands.
     say(`标签：${tag}\n当前显示 ${info.total} 条（可能仍在刷新筛选结果），再等待确认…`);
     const settled=await poll(()=>{const b=getBox(),t=b&&count(b,'total',visible);return t&&t.count>0&&t.count<=limit?t:null;},'stale-total-check',4500).catch(()=>null);
     if(settled)info=await stable(current=>current.total>0&&current.total<=limit,`标签“${tag}”的视频筛选结果仍未就绪，已保留当前页面，请稍后点“继续本页”`,15000,600);
   }
   const total=info.total;if(total>Math.min(info.max,500))throw Error(`标签“${tag}”共${total}条视频，超过本计划500条限制，请拆分标签后再填写；没有截断添加`);
   const pages=Math.ceil(total/90);let resumable=checkpoint?.phase==='selecting'&&checkpoint.productId===row.productId&&sameSavedTag(checkpoint)&&checkpoint.total===total&&checkpoint.selected===info.selected&&Number.isInteger(checkpoint.page)&&checkpoint.page>=0&&checkpoint.page<=pages&&checkpoint.selected===Math.min(checkpoint.page*90,total);
   // A fully checked first page plus its exact selected count proves that
   // every current selection belongs to this already verified tag filter.
   const sameIdentity=!checkpoint||checkpoint.phase==='selecting'&&checkpoint.productId===row.productId&&sameSavedTag(checkpoint);
   if(!resumable&&sameIdentity&&before===0&&info.page===1&&currentPage(getBox(),visible)===1&&compact(controlText(filter('标签')))===tagText&&count(getBox(),'total',visible)?.count===total&&count(getBox(),'selected',visible)?.count===info.selected&&info.selected===Math.min(90,total)&&fullPageChecked(getBox(),visible)){
     checkpoint={productId:row.productId,tag:tagRaw,total,page:1,selected:info.selected,phase:'selecting',recoveredFromPage:true};await store(key,checkpoint);resumable=true;
     say(`标签：${tag}\n已核对第一页全部${info.selected}条选择，将保留并继续${pages>1?'下一页':'确定添加'}。`);
   }
   if(info.selected!==0&&!resumable)throw Error('已有视频选择，但当前页未能核对为完整第一页，或商品、标签记录不一致；请在原页面核对，已有选择已保留');
   let previousCount=info.selected,startPage=resumable?checkpoint.page+1:1;
   if(!resumable)await store(key,{productId:row.productId,tag:tagRaw,total,page:0,selected:0,phase:'selecting'});
   for(let page=startPage;page<=pages;page++){
     let previousContent=null;
     if(currentPage(getBox(),visible)!==page){previousContent=pageContent(getBox(),visible);const previous=currentPage(getBox(),visible),next=previous===page-1&&nextPageButton(getBox(),visible),b=next||pageButton(getBox(),page,visible);if(!b)throw Error(`找不到下一页箭头或第${page}页按钮，尚未选完全部视频`);say(`标签：${tag}\n已选${previousCount}/${total}条，正在点击${next?'下一页箭头':'第'+page+'页按钮'}…`);await click(b);await poll(()=>currentPage(getBox(),visible)===page,`点击后未切换到第${page}页；保留已选${previousCount}条，请在原页面继续`);}
     info=await stable();if(info.total!==total||info.page!==page||info.selected<previousCount)throw Error('切页后筛选数量改变或已选视频丢失，已停下，请在原页核对');
     if(compact(controlText(filter('标签')))!==tagText)throw Error('视频标签筛选发生变化，已停下');
     const expected=Math.min(page*90,total);let now,attempts=0,lastClick=0,listChanged=!previousContent;
     say(`标签：${tag}\n第${page}/${pages}页 · 正在等待本页素材加载，再核对并全选…`);
     try{
       const deadline=Date.now()+35000;
       while(!now){
         let signature='',ticks=0;
         const decision=await poll(()=>{
           const b=getBox();if(!b||b.querySelector('[aria-busy=true],[role=progressbar]')){ticks=0;return null;}
           const current={total:count(b,'total',visible)?.count,page:currentPage(b,visible),selected:count(b,'selected',visible)?.count},all=pageAll(b,visible),content=pageContent(b,visible);
           if(current.total===undefined||!current.page||current.selected===undefined||!all){ticks=0;return null;}
           if(current.total!==total||current.page!==page||compact(controlText(filter('标签')))!==tagText)throw Error('翻页后筛选或页码发生变化');
           if(current.selected<previousCount||current.selected>expected)throw Error('翻页后已选数量发生变化，已有选择需核对');
           listChanged=!previousContent||Boolean(content&&content!==previousContent);
           if(!listChanged){ticks=0;return null;}
           const checked=all.checked(),complete=current.selected===expected&&fullPageChecked(b,visible);
           const select=!checked&&current.selected<expected&&Date.now()-lastClick>=1800;
           const state=JSON.stringify([content,current.selected,checked,complete]);ticks=state===signature?ticks+1:0;signature=state;
           return ticks>=2&&(complete||select)?{complete,current}:null;
         },`第${page}页素材或全选状态仍未就绪`,Math.max(1,deadline-Date.now()));
         if(decision.complete){now=decision.current;break;}
         if(attempts>=3||(attempts>0&&Date.now()>=deadline))throw Error(attempts===0?'等待本页素材稳定超时，尚未点击本页全选':'本页全选点击后仍未生效');
         const b=getBox(),all=pageAll(b,visible);
         if(!all||all.checked())continue;
         if(currentPage(b,visible)!==page||count(b,'total',visible)?.count!==total||compact(controlText(filter('标签')))!==tagText)throw Error('点击全选前页面已变化');
         const latest=count(b,'selected',visible)?.count;
         if(latest===undefined||latest===expected||previousContent&&pageContent(b,visible)===previousContent)continue;
         if(latest<previousCount||latest>expected)throw Error('点击全选前已有选择发生变化');
         attempts++;lastClick=Date.now();say(`标签：${tag}\n第${page}/${pages}页正在勾选本页全选（${attempts}/3），等待累计${expected}/${total}条…`);
         await click(all.target);
       }
     }catch(cause){
       const b=getBox(),actual=count(b,'selected',visible)?.count,currentTotal=count(b,'total',visible)?.count;
       const error=Error(`第${page}页应累计选择${expected}/${total}条，当前${actual??'无法读取'}条；等待更新后仍未核实，已有选择保留，尚未确认添加`);
       error.videoDiagnostic={...diagnostic(doc,visible,tag),selectionCheck:{page,expected,total,actual:actual??null,currentTotal:currentTotal??null,previousCount,fullPageChecked:fullPageChecked(b,visible),listChanged,clickAttempts:attempts,reason:cause.message}};throw error;
     }
     previousCount=now.selected;
     await store(key,{productId:row.productId,tag:tagRaw,total,page,selected:now.selected,phase:'selecting'});
   }
   info=await stable();if(info.selected!==total)throw Error(`应添加${total}条，实际已选${info.selected}条，尚未确认添加`);
   say(`标签：${tag}\n已选${info.selected}/${total}条，正在点击视频窗口右下角“确定”…`);
   const confirm=videoConfirm(getBox(),visible);if(!confirm)throw Error('已选完视频，但视频窗口的确定按钮不可用');
   await store(key,{productId:row.productId,tag:tagRaw,count:total,phase:'confirming'});await click(confirm);
   await poll(()=>!getBox(),'视频窗口未关闭，请检查平台提示；不要重复确认');
   await poll(()=>planCount()===total,`确认后页面视频数未达到${total}条，请在原页核对，避免重复添加`,20000);
   await store(key,{productId:row.productId,tag:tagRaw,count:total,phase:'confirmed'});return {tag:tagRaw,count:total};
 }
 async function run(row,api){try{return await runInternal(row,api);}catch(e){if(!e.videoDiagnostic)e.videoDiagnostic=diagnostic(api.doc,api.visible,row.videoTag);throw e;}}
 root.QCTagVideos={controlText,panel,trigger,count,tagPopup,tagChoice,tagNames,onlyTag,matchesSelectedTags,diagnostic,pageSize,pager,pageButton,currentPage,nextPageButton,videoConfirm,pageAll,fullPageChecked,pageContent,run};
})(globalThis);
