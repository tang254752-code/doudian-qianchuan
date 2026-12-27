(function(root){
 'use strict';
 const norm=s=>String(s??'').trim().replace(/\s+/g,' ');
 const text=e=>norm(e?.textContent);
 const enabled=e=>e&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!/(?:^|[-_\s])disabled(?:$|[-_\s])/i.test(e.getAttribute('class')||'');
 function values(scope,visible){
  if(!scope)return [];const inline=inlineInputs(scope,visible);if(inline.length)return [...new Set(inline.map(e=>norm(inputValue(e))).filter(Boolean))];const result=[];
  for(const e of scope.querySelectorAll('*')){if(!visible(e))continue;for(const a of ['title','aria-label','data-tooltip-content','data-title'])if(e.getAttribute(a))result.push(norm(e.getAttribute(a)));if(e.matches('input,textarea'))result.push(norm(e.value));const entry=e.closest('p,li,[class*="title-item" i],[class*="title-card" i],[class*="titleItem"],[class*="titleCard"]');if((!entry||entry===e||!scope.contains(entry))&&!e.matches('script,style,button')&&e.textContent?.length<=4000)result.push(text(e));}
  return [...new Set(result.filter(Boolean))];
 }
 function count(scope){const m=String(scope?.textContent||'').replace(/[\s:：]/g,'').match(/已添加(\d+)\/\d+/);return m?Number(m[1]):null;}
 function inlineInputs(scope,visible){return scope?[...scope.querySelectorAll('input:not([type=hidden]):not([type=password]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=number]),textarea,[contenteditable=true]')].filter(e=>{if(!visible(e))return false;const d=e.closest('[role=dialog],[aria-modal=true],dialog');if(d&&d!==scope&&!d.contains(scope))return false;return /标题|title/i.test([e.getAttribute('placeholder'),e.getAttribute('aria-label'),e.getAttribute('data-placeholder'),e.getAttribute('name'),e.closest('label')?.textContent].filter(Boolean).join(' '));}):[];}
 const inputValue=e=>String(e?.isContentEditable?e.textContent:e?.value||'');
 function actualCount(scope,visible){const fields=inlineInputs(scope,visible);return fields.length?fields.filter(e=>norm(inputValue(e))).length:count(scope);}
 function fieldLimit(e,scope){if(e.maxLength>0)return e.maxLength;for(let p=e.parentElement,n=0;p&&p!==scope&&n<3;p=p.parentElement,n++){if(p.querySelectorAll('input,textarea,[contenteditable=true]').length>1)break;const m=text(p).match(/\b\d+\s*\/\s*(\d+)\b/);if(m&&!/已添加/.test(text(p)))return Number(m[1]);}return null;}
 function has(scope,title,visible){return values(scope,visible).includes(norm(title));}
 function openButton(scope,visible){const found=[];for(const e of scope.querySelectorAll('button,[role=button],a,[class*="button" i]')){if(!visible(e)||!enabled(e))continue;const exact=text(e)==='添加标题'||e.getAttribute('aria-label')==='添加标题',child=[...e.querySelectorAll('span')].some(x=>visible(x)&&text(x)==='添加标题');if(exact||child)found.push(e);}const leaf=found.filter(e=>!found.some(x=>x!==e&&e.contains(x)));return leaf.length===1?leaf[0]:null;}
 function confirm(scope,visible,includeDisabled=false){const basic=QCProductPicker.confirm(scope,visible,includeDisabled);if(basic)return basic;const found=[...scope.querySelectorAll('[class*="button" i],[class*="btn" i]')].filter(e=>visible(e)&&(includeDisabled||enabled(e))&&/^(确定|确认|添加|完成)$/.test(text(e)));const leaf=found.filter(e=>!found.some(x=>x!==e&&e.contains(x)));return leaf.length===1?leaf[0]:null;}
 function plan(scope,titles,visible,saved){
  const source=JSON.stringify(titles),kind=inlineInputs(scope,visible).length?'inline':'dialog',existing=actualCount(scope,visible);if(existing===null)throw Error('无法读取标题已添加数量，请在原页展开标题区域');
  const target=titles.length;if(existing>target)throw Error(`页面已有${existing}条标题，超过清单目标${target}条；已有标题已保留，请核对`);
  const prior=saved?.source===source&&saved.target===target&&(kind==='dialog'?saved.kind!=='inline':saved.kind==='inline')?saved:null;if(prior&&existing<prior.baseline)throw Error('页面原有标题数量减少，请核对后再继续');
  const present=values(scope,visible),missing=titles.filter(t=>!present.includes(norm(t))),need=target-existing;
  if(missing.length<need)throw Error('页面标题数量与可识别内容不一致，请核对后继续，避免重复添加');
  return {source,kind,target,baseline:prior?.baseline??existing,baselineValues:prior?.baselineValues||[],planned:missing.slice(0,need),verified:prior?.verified||[],phase:'filling'};
 }
 function proof(scope,titles,visible,record){
  if(!scope)return false;const fields=inlineInputs(scope,visible);
  if(fields.length){const filled=fields.map(inputValue).filter(norm);if(fields.length!==titles.length||filled.length!==titles.length)return false;if(record?.kind==='inline'&&record.source===JSON.stringify(titles)&&record.phase==='confirmed')return record.verified.every(t=>filled.some(v=>norm(v)===norm(t)))&&(record.baselineValues||[]).every(v=>filled.includes(v));return titles.every(t=>filled.some(v=>norm(v)===norm(t)));}
  if(record?.source===JSON.stringify(titles)&&record.phase==='confirmed')return count(scope)===record.target&&record.verified.every(t=>has(scope,t,visible));
  return count(scope)===titles.length&&titles.every(t=>has(scope,t,visible));
 }
 async function runInline(row,api){
  const titles=QCCore.validateTitles(row.title),key='qc_title_fill:'+row.id;let record=plan(api.area(),titles,api.visible,await api.read(key));record.kind='inline';
  let fields=inlineInputs(api.area(),api.visible);const baseline=fields.map(inputValue).filter(norm);record.baselineValues=record.baselineValues.length?record.baselineValues:baseline;
  if(fields.length>record.target)throw Error(`页面有${fields.length}个标题框，目标${record.target}条；请先核对多余空白框，已有文字已保留`);
  const checkLengths=()=>{const limits=inlineInputs(api.area(),api.visible).map(e=>fieldLimit(e,api.area())).filter(n=>n>0),limit=limits.length?Math.min(...limits):null;if(!limit)return;for(const title of record.planned)if(title.length>limit)throw Error(`清单第${titles.indexOf(title)+1}条标题为${title.length}字，当前输入框最多${limit}字；请修改标题后继续，未截断原文`);};
  checkLengths();await api.store(key,record);
  while(fields.length<record.target){
   await api.guard();const before=fields.length;api.say(`标题目标${record.target}条 · 已填${actualCount(api.area(),api.visible)}条\n正在补足标题输入框：${before}/${record.target}…`);
   const add=api.open();if(!add)throw Error('找不到可用的添加标题按钮，已有标题已保留');await api.click(add);
   fields=await api.poll(()=>{const now=inlineInputs(api.area(),api.visible);return now.length>before?now:null;},'添加标题后没有出现新输入框，已有内容已保留；请点“继续自动补齐标题”重试');
   if(fields.length>record.target)throw Error('新增标题框数量超过目标，已有内容已保留，请核对');checkLengths();
  }
  for(const title of record.planned){
   await api.guard();fields=inlineInputs(api.area(),api.visible);if(fields.some(e=>norm(inputValue(e))===norm(title)))continue;
   const empty=fields.find(e=>!norm(inputValue(e))&&!e.readOnly&&enabled(e));if(!empty)throw Error('没有可填写的空白标题框，已有内容已保留');
   const before=actualCount(api.area(),api.visible),index=fields.indexOf(empty);api.say(`标题目标${record.target}条 · 已填${before}条\n正在填入第${before+1}/${record.target}条标题…`);
   try{await api.setInput(empty,title,{resolve:()=>{const current=inlineInputs(api.area(),api.visible);return inputValue(current[index])===title?current[index]:current.find(e=>inputValue(e)===title);}});}catch(e){throw Error(`第${before+1}/${record.target}条标题未填成功：${e.message}；已填内容保留`);}
   await api.poll(()=>actualCount(api.area(),api.visible)===before+1&&inlineInputs(api.area(),api.visible).some(e=>inputValue(e)===title),'输入后的标题内容没有保留，请检查平台提示');
   const current=inlineInputs(api.area(),api.visible).map(inputValue);if(!record.baselineValues.every(v=>current.includes(v)))throw Error('原有手填标题发生变化，请在原页核对');
   record.verified=[...new Set([...record.verified,title])];await api.store(key,record);
  }
  record.phase='confirmed';await api.poll(()=>proof(api.area(),titles,api.visible,record),`标题尚未全部填满并核实${record.target}条，请在原页继续`);
  await api.store(key,record);api.say(`已填满并核实${record.target}条标题，原有${record.baseline}条内容已保留。`);return record;
 }
 async function run(row,api,{manualFirst=false}={}){
  const titles=QCCore.validateTitles(row.title),key='qc_title_fill:'+row.id;
  if(inlineInputs(api.area(),api.visible).length)return runInline(row,api);
  let record=plan(api.area(),titles,api.visible,await api.read(key));await api.store(key,record);
  let remaining=record.planned.slice();
  while(remaining.length){
   await api.guard();const before=count(api.area());if(before===null)throw Error('无法核对当前标题数量');
   if(before>=record.target)break;
   api.say(`标题目标${record.target}条 · 当前${before}条 · 待补${record.target-before}条\n正在保留手填标题并自动补齐…`);
   if(!api.dialog()){if(manualFirst)await api.poll(()=>api.dialog(),'请在千川点“添加标题”，或点助手“继续自动补齐标题”');else{const add=api.open();if(!add)throw Error('找不到唯一的添加标题按钮');await api.click(add);}}
   const result=await api.poll(()=>inlineInputs(api.area(),api.visible).length?{inline:true}:api.dialog(),'未识别到标题输入区，已填内容保留；请点助手“继续自动补齐标题”重试');manualFirst=false;if(result.inline)return runInline(row,api);const box=result;
   let entries=api.inputs(box).filter(e=>!norm(e.isContentEditable?e.textContent:e.value));
   if(!entries.length)entries=await api.poll(()=>{const current=api.dialog(),a=current&&api.inputs(current).filter(e=>!norm(e.isContentEditable?e.textContent:e.value));return a?.length?a:null;},'标题窗口没有空白输入框，已有内容已保留；请新增空白标题行');
   const batch=entries.length===1&&entries[0].tagName==='TEXTAREA'&&/每行|批量|多个/.test(api.hint(entries[0])+' '+box.textContent),take=Math.min(batch?remaining.length:entries.length,remaining.length,record.target-before),adding=remaining.slice(0,take);
   if(batch)await api.setInput(entries[0],adding.join('\n'));
   else for(let n=0;n<adding.length;n++){try{await api.setInput(entries[n],adding[n]);}catch(e){throw Error(`补到第${before+n+1}/${record.target}条时停止：${e.message}；已有标题保留`);}}
   const button=api.confirm(api.dialog()||box);if(!button)throw Error('标题已填入，但确定按钮不可用，请核对标题长度或页面提示');
   await api.click(button);
   await api.poll(()=>count(api.area())===before+adding.length,`已尝试添加${adding.length}条，但数量未达到${before+adding.length}条；请在原页核对，勿重复添加`,15000);
   await api.poll(()=>adding.every(t=>has(api.area(),t,api.visible)),'数量已增加，但标题内容尚未全部核实，请在原页核对',10000);
   record.verified=[...new Set([...record.verified,...adding])];remaining=remaining.slice(take);await api.store(key,record);
  }
  record.phase='confirmed';if(!proof(api.area(),titles,api.visible,record))throw Error(`标题尚未达到并核实${record.target}条，请在原页继续`);
  await api.store(key,record);api.say(`标题已补齐至${record.target}条；原有${record.baseline}条已保留。`);return record;
 }
 root.QCTitleFill={values,count,actualCount,inlineInputs,fieldLimit,has,openButton,confirm,plan,proof,runInline,run};
})(globalThis);
