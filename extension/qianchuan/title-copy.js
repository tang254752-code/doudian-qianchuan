(function(root){
 'use strict';
 function mount(parent,{storage,copy,onDone,onError=()=>{}}){
   const panel=document.createElement('details');panel.id='title-copy-panel';panel.hidden=true;
   panel.innerHTML='<style>#title-copy-panel{margin:10px 0;padding:10px;background:#f5f8fd;border:1px solid #dce6f5;border-radius:8px}#title-copy-panel textarea{resize:vertical;min-height:65px}#title-copy-panel p{margin:5px 0}#title-copy-note{color:#2454a0;font-size:12px}</style><summary>备用：逐条复制标题</summary><small>自动填标题无法完成时，可在这里逐条复制，自己粘贴到千川并确认。</small><p id="title-copy-position"></p><textarea id="title-copy-value" readonly rows="3" aria-label="当前待复制标题"></textarea><div><button id="title-copy-prev">上一条</button><button id="title-copy-button" class="primary">复制本条</button><button id="title-copy-next">下一条</button></div><p id="title-copy-note" role="status"></p><button id="title-copy-done" class="primary">标题已处理，继续下一计划</button>';
   parent.append(panel);const $=id=>panel.querySelector('#'+id);let row=null,titles=[],index=0,copied=[],pending=false,mayContinue=false;
   const key=()=> 'qc_title_copy:'+row.id;
   function render(){panel.hidden=!row;$('title-copy-position').textContent=`第 ${index+1} / ${titles.length} 条 · 已复制 ${copied.length} 条`;$('title-copy-value').value=titles[index]||'';$('title-copy-prev').disabled=pending||index===0;$('title-copy-next').disabled=pending||index>=titles.length-1;$('title-copy-button').disabled=pending;$('title-copy-done').disabled=pending||!mayContinue;}
   async function save(){await storage.set({[key()]:{index,copied}});}
   async function run(fn){if(pending)return;pending=true;render();try{await fn();}catch(e){$('title-copy-note').textContent=e.message;onError(e);}finally{pending=false;render();}}
   $('title-copy-prev').onclick=()=>run(async()=>{index=Math.max(0,index-1);await save();});
   $('title-copy-next').onclick=()=>run(async()=>{index=Math.min(titles.length-1,index+1);await save();});
   $('title-copy-button').onclick=()=>run(async()=>{await copy(titles[index]);if(!copied.includes(index))copied.push(index);await save();$('title-copy-note').textContent=`第${index+1}条已复制，请粘贴到千川并确认，再点“下一条”。`;});
   $('title-copy-done').onclick=()=>run(async()=>{await onDone(row);mayContinue=false;});
   return {panel,async show(r,canContinue=false){if(!r)return;const same=row?.id===r.id;row=r;titles=QCCore.getTitles(r.title);mayContinue=canContinue;if(!same){const saved=(await storage.get(key()))[key()]||{};index=Number.isInteger(saved.index)?Math.max(0,Math.min(titles.length-1,saved.index)):0;copied=Array.isArray(saved.copied)?[...new Set(saved.copied.filter(n=>Number.isInteger(n)&&n>=0&&n<titles.length))]:[];$('title-copy-note').textContent='';}render();},hide(){row=null;panel.hidden=true;}};
 }
 root.QCTitleCopy={mount};
})(globalThis);
