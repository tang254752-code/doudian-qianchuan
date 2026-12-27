(function(root){
 'use strict';
 function mount(parent,{onChange=()=>{}}={}){
  parent.classList.add('title-editor');
  parent.innerHTML='<div class="title-head-bar"><p class="title-summary" role="status" aria-live="polite"></p><div class="title-actions"><button type="button" class="btn-secondary" data-add>＋ 添加</button><button type="button" class="btn-secondary" data-paste>批量粘贴</button><button type="button" class="btn-ghost" data-undo hidden>撤销</button><div class="more-wrap"><button type="button" class="icon-btn" data-more aria-haspopup="true" aria-expanded="false" title="更多操作">···</button><div class="more-menu" data-more-menu hidden><button type="button" class="menu-item" data-dedup>去重标题</button><hr class="menu-sep"><button type="button" class="menu-item danger" data-clear>清空全部</button></div></div></div></div><div class="title-table-wrap"><table class="title-table"><thead><tr><th>#</th><th>标题内容</th><th>字数</th><th>校验</th><th></th></tr></thead><tbody></tbody></table></div><dialog data-paste-dialog><h2>批量粘贴标题</h2><p class="dialog-sub">每行一条，按顺序追加；重复内容会高亮标出。</p><textarea rows="8" aria-label="批量标题内容"></textarea><p role="alert" data-error></p><div class="dialog-actions"><button type="button" class="btn-secondary" data-cancel>取消</button><button type="button" class="primary" data-apply>追加标题</button></div></dialog>';
  const body=parent.querySelector('tbody'),summary=parent.querySelector('.title-summary'),dialog=parent.querySelector('dialog'),paste=dialog.querySelector('textarea'),error=dialog.querySelector('[data-error]');
  const moreBtn=parent.querySelector('[data-more]'),moreMenu=parent.querySelector('[data-more-menu]');
  const closeMore=()=>{moreMenu.hidden=true;moreBtn.setAttribute('aria-expanded','false');};
  moreBtn.onclick=e=>{e.stopPropagation();const open=moreMenu.hidden;moreMenu.hidden=!open;moreBtn.setAttribute('aria-expanded',String(open));};
  parent.ownerDocument.addEventListener('click',e=>{if(!moreMenu.hidden&&!parent.querySelector('.more-wrap').contains(e.target))closeMore();});
  let isLocked=false,deletedTitles=null;
  const rows=()=>[...body.children],values=()=>rows().map(tr=>tr.querySelector('input').value);
  function notify(){deletedTitles=null;update();onChange();}
  function update(){
   const analysis=QCCore.titleAnalysis(values()),duplicateMap=new Map(analysis.duplicates.map(d=>[d.index,d.first])),allDuplicates=new Set(analysis.duplicates.flatMap(d=>[d.index,d.first]));
   summary.textContent=`已填 ${analysis.count} / ${analysis.max} 条 · ${analysis.duplicates.length?'发现 '+analysis.duplicates.length+' 条重复':'无重复'}`;
   summary.classList.toggle('duplicate-summary',analysis.duplicates.length>0||analysis.count>analysis.max);
   for(const [index,tr] of rows().entries()){
    const input=tr.querySelector('input'),value=input.value.trim(),note=tr.querySelector('[data-check]');tr.querySelector('[data-number]').textContent=index+1;input.setAttribute('aria-label',`标题第${index+1}行`);tr.querySelector('[data-length]').textContent=[...value].length;
    note.textContent=duplicateMap.has(index)?`与第${duplicateMap.get(index)+1}行重复`:allDuplicates.has(index)?'与后续重复':value?'正常':'待填';
    tr.classList.toggle('duplicate-title',allDuplicates.has(index));input.setAttribute('aria-invalid',allDuplicates.has(index)?'true':'false');tr.querySelector('button').setAttribute('aria-label',`删除第${index+1}行标题`);
    for(const e of tr.querySelectorAll('input,button'))e.disabled=isLocked;
   }
   parent.querySelector('[data-add]').disabled=isLocked||rows().length>=QCCore.MAX_TITLES;parent.querySelector('[data-paste]').disabled=isLocked;parent.querySelector('[data-dedup]').disabled=isLocked||!analysis.duplicates.length;
   parent.querySelector('[data-clear]').disabled=isLocked||(rows().length===1&&!values().some(v=>v.length));
   const undo=parent.querySelector('[data-undo]');undo.hidden=!deletedTitles;undo.disabled=isLocked;
  }
  function appendRow(value=''){
   const tr=document.createElement('tr'),number=document.createElement('td'),content=document.createElement('td'),length=document.createElement('td'),check=document.createElement('td'),action=document.createElement('td'),input=document.createElement('input'),remove=document.createElement('button');
   number.dataset.number='';length.dataset.length='';check.dataset.check='';input.type='text';input.value=value;input.placeholder='填写一条标题（共1-30条，留空不计）';remove.type='button';remove.className='row-remove-btn';remove.textContent='×';remove.title='删除';content.append(input);action.append(remove);tr.append(number,content,length,check,action);body.append(tr);
   input.addEventListener('input',notify);remove.onclick=()=>{if(isLocked)return;tr.remove();if(!rows().length)appendRow();notify();};return input;
  }
  function set(value){deletedTitles=null;body.replaceChildren();const titles=QCCore.getTitles(value);(titles.length?titles:['']).forEach(v=>appendRow(v));update();}
  parent.querySelector('[data-add]').onclick=()=>{if(isLocked||rows().length>=QCCore.MAX_TITLES)return;const input=appendRow();notify();input.focus();};
  parent.querySelector('[data-paste]').onclick=()=>{if(isLocked)return;error.textContent='';paste.value='';dialog.showModal();};parent.querySelector('[data-cancel]').onclick=()=>dialog.close();
  parent.querySelector('[data-apply]').onclick=()=>{if(isLocked)return;const added=QCCore.getTitles(paste.value),current=QCCore.getTitles(values());if(!added.length){error.textContent='请先粘贴标题，每行一条';return;}if(current.length+added.length>QCCore.MAX_TITLES){error.textContent=`追加后共${current.length+added.length}条，最多${QCCore.MAX_TITLES}条；尚未改动表格`;return;}set([...current,...added]);dialog.close();notify();};
  parent.querySelector('[data-dedup]').onclick=()=>{closeMore();if(isLocked)return;const raw=values(),remove=new Set(QCCore.titleAnalysis(raw).duplicates.map(d=>d.index));set(raw.filter((_,i)=>!remove.has(i)));notify();};
  parent.querySelector('[data-clear]').onclick=()=>{closeMore();if(isLocked||(rows().length===1&&!values().some(v=>v.length)))return;const saved=values();set([]);deletedTitles=saved;update();onChange();};
  parent.querySelector('[data-undo]').onclick=()=>{if(isLocked||!deletedTitles)return;const saved=deletedTitles;deletedTitles=null;body.replaceChildren();saved.forEach(v=>appendRow(v));update();onChange();};
  set([]);
  return {values,set,setLocked(value){isLocked=Boolean(value);update();if(isLocked&&dialog.open)dialog.close();if(isLocked)closeMore();},focusIssue(){const analysis=QCCore.titleAnalysis(values()),index=analysis.duplicates[0]?.index??values().findIndex(v=>!v.trim());const input=rows()[index<0?0:index]?.querySelector('input');input?.scrollIntoView({block:'center',behavior:'smooth'});input?.focus();}};
 }
 root.QCTitleEditor={mount};
})(globalThis);
