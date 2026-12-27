(function(root){
 'use strict';
 const norm=s=>String(s||'').replace(/[\s：:*＊]/g,'');
 const leaves=a=>a.filter(e=>!a.some(x=>x!==e&&e.contains(x)));
 const enabled=e=>!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!/(?:^|[-_\s])disabled(?:$|[-_\s])/i.test(typeof e.className==='string'?e.className:'');
 function selectTarget(e,visible){
   for(let p=e,n=0;p&&n<4;p=p.parentElement,n++){
     const r=p.getBoundingClientRect();if(r.height>95||r.width>750)break;
     const inputs=[...(p.matches('input[readonly]')?[p]:[]),...p.querySelectorAll('input[readonly]:not([type=hidden])')].filter(x=>visible(x)&&enabled(x)&&x.getBoundingClientRect().width>=45&&x.getBoundingClientRect().height>=18);
     if(inputs.length===1)return inputs[0];if(inputs.length>1)return null;
     const controls=[...(p.matches('select,[role=combobox],.ovui-select__input')?[p]:[]),...p.querySelectorAll('select,[role=combobox],.ovui-select__input')].filter(x=>visible(x)&&enabled(x)&&x.getBoundingClientRect().height>=20&&x.getBoundingClientRect().height<=75);
     const unique=leaves(controls);if(unique.length===1)return unique[0];if(unique.length>1)return null;
   }
   return e;
 }
 function trigger(doc,visible,known){
   if(known&&visible(known)&&enabled(known))return known;
   const headings=leaves([...doc.querySelectorAll('div,span,label,h2,h3,h4,p,strong')].filter(e=>visible(e)&&norm(e.textContent)==='选择要添加素材的商品'));
   if(headings.length!==1)return null;
   const h=headings[0].getBoundingClientRect();
   const a=[...doc.querySelectorAll('button,[role=combobox],select,div,span')].filter(e=>{
     if(!visible(e)||!enabled(e)||e.contains(headings[0])||!/^选择商品/.test(norm(e.textContent))||e.textContent.length>250||e.querySelector('input[type=checkbox],[role=checkbox]'))return false;
     const r=e.getBoundingClientRect();return r.width>0&&r.width<750&&r.height>0&&r.height<95&&r.top>=h.top&&r.top-h.bottom<150&&Math.abs(r.left-h.left)<350;
   });
   // A text label may be nested in a custom select. The outermost short row
   // receives its click even when there is no combobox role or stable class.
   const outer=a.filter(e=>!a.some(x=>x!==e&&x.contains(e)));
   const resolved=[...new Set(outer.map(e=>selectTarget(e,visible)).filter(Boolean))];return resolved.length===1?resolved[0]:null;
 }
 function panel(doc,id,visible){
   const seeds=[...doc.querySelectorAll('[role=listbox],[role=menu],[class*="select-popup" i],[class*="select-dropdown" i],[class*="selectDropdown"]')].filter(visible);
   const all=leaves([...doc.querySelectorAll('label,span,div')].filter(e=>visible(e)&&norm(e.textContent)==='全选'));
   // The site's popup can be portaled to the body with generated class names.
   // Its boundary has search + checkboxes and must not include the page form.
   for(const label of all){for(let p=label.parentElement,n=0;p&&p!==doc.body&&n<9;p=p.parentElement,n++){
     if(p.querySelector('input:not([type=checkbox]):not([type=radio]):not([type=hidden])')&&QCProductPicker.choices(p,visible).length&& !/选择要添加素材的商品|添加视频|投放日预算/.test(p.textContent)){seeds.push(p);break;}
   }}
   const candidates=[...new Set(seeds)].filter(e=>{
     if(!visible(e)||/选择要添加素材的商品|添加视频|投放日预算/.test(e.textContent))return false;
     const r=e.getBoundingClientRect();return r.width>=100&&r.width<1000&&r.height>20&&QCProductPicker.choices(e,visible).length>0&&(/全选/.test(e.textContent)||QCProductPicker.exactId(e.textContent,id));
   });
   const matching=candidates.filter(e=>QCProductPicker.exactId(e.textContent,id));const small=leaves(matching.length?matching:candidates);return small.length===1?small[0]:null;
 }
 function state(box,id,visible){
   if(!box)return {found:false,selected:false,others:[]};
   const row=QCProductPicker.result(box,id,visible);let choices=row?QCProductPicker.choices(row,visible):[];
   const ids=[...new Set([...box.textContent.matchAll(/(?:商品\s*)?ID\s*[:：]\s*(\d{5,40})/gi)].map(m=>m[1]))];
   if(!choices.length&&ids.length===1&&ids[0]===id&&!box.querySelector('input[type=checkbox]:disabled,[role=checkbox][aria-disabled=true],[class*="checkbox" i][class*="disabled" i]')){
     const anchors=leaves([...box.querySelectorAll('span,div,p,small')].filter(e=>visible(e)&&/^ID\s*[:：]\s*\d{5,40}$/i.test(e.textContent.trim())));
     // The demonstrated picker contains one product and a separate "全选".
     // Use that checkbox only after proving this is the sole exact-ID row.
     if(anchors.length===1)for(const label of leaves([...box.querySelectorAll('label,span,div')].filter(e=>visible(e)&&norm(e.textContent)==='全选')))for(let p=label,n=0;p&&p!==box&&n<4;p=p.parentElement,n++){const c=QCProductPicker.choices(p,visible);if(c.length===1){choices=c;break;}if(c.length>1)break;}
   }
   return {found:choices.length===1,selected:choices.length===1&&choices[0].checked(),target:choices.length===1?choices[0].target:null,row,others:ids.filter(x=>x!==id&&QCProductPicker.checked(box,x,visible))};
 }
 function buttonText(e){const copy=e.cloneNode(true);for(const icon of copy.querySelectorAll('svg,img,i,[aria-hidden=true],[role=img]'))icon.remove();return norm(copy.textContent).replace(/^[▶▷►▸➕＋+]+/,'');}
 function videoButton(doc,visible){const a=[...doc.querySelectorAll('button,[role=button],a,.ovui-button')].filter(e=>visible(e)&&[buttonText(e),norm(e.getAttribute('aria-label')),norm(e.getAttribute('title'))].includes('添加视频'));const outer=a.filter(e=>!a.some(x=>x!==e&&x.contains(e)));return outer.length===1?outer[0]:null;}
 function diagnostic(doc,id,visible){const box=panel(doc,id,visible),s=state(box,id,visible),video=videoButton(doc,visible),field=trigger(doc,visible);return {triggerFound:Boolean(field),trigger:field?{tag:field.tagName,readOnly:Boolean(field.readOnly),placeholder:field.getAttribute('placeholder')||''}:null,panelFound:Boolean(box),targetFound:s.found,targetSelected:s.selected,otherSelectedCount:s.others.length,checkboxes:box?QCProductPicker.choices(box,visible).map(c=>({selected:c.checked(),tag:c.target.tagName,role:c.target.getAttribute('role')||''})).slice(0,35):[],videoButtonFound:Boolean(video),videoButtonEnabled:Boolean(video&&enabled(video)),videoButton:video?{tag:video.tagName,label:buttonText(video)}:null};}
 root.QCMaterialProducts={trigger,panel,state,videoButton,enabled,diagnostic};
})(globalThis);
