'use strict';
const frames=new Map(),buttons=[...document.querySelectorAll('[data-tool]')];
const pages={clean:'clean.html',qianchuan:'qianchuan/manager.html',doudian:'doudian/manager.html',coupon:'coupon/manager.html'};
function show(){
  let saved='clean';try{saved=localStorage.getItem('suite.selectedTool')||saved;}catch{}
  const requested=location.hash.slice(1)||saved,id=SuiteCore.toolIds.includes(requested)?requested:'clean';
  SuiteCore.selectTool({id,frames,create:key=>{
    const frame=document.createElement('iframe');frame.id='panel-'+key;frame.className='tool-frame';frame.src=pages[key];    const tab=document.getElementById('tab-'+key);frame.title=tab?.querySelector('.tab-label')?.textContent?.trim()||tab?.textContent?.trim()||key;
    frame.setAttribute('role','tabpanel');frame.setAttribute('aria-labelledby','tab-'+key);frame.setAttribute('allow','clipboard-read; clipboard-write');
    document.getElementById('panels').append(frame);return frame;
  }});
  for(const button of buttons){const active=button.dataset.tool===id;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}
  try{localStorage.setItem('suite.selectedTool',id);}catch{}
}
for(const button of buttons){
  button.addEventListener('click',()=>{location.hash=button.dataset.tool;});
  button.addEventListener('keydown',event=>{
    if(!['ArrowRight','ArrowLeft','Home','End'].includes(event.key))return;
    event.preventDefault();let index=buttons.indexOf(button);
    index=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
    buttons[index].focus();buttons[index].click();
  });
}
window.addEventListener('hashchange',show);show();
function refreshRunningDots(){
  for(const button of buttons){
    const id=button.dataset.tool,frame=frames.get(id);
    let running=false;
    try{
      const doc=frame?.contentDocument;
      if(doc){
        running=Boolean(
          doc.querySelector('#batchProgress.is-running')||
          (doc.getElementById('stop')&&!doc.getElementById('stop').disabled)||
          (doc.getElementById('stopBtn')&&!doc.getElementById('stopBtn').hidden&&!doc.getElementById('stopBtn').disabled)
        );
      }
    }catch{}
    button.classList.toggle('is-running',running);
  }
}
setInterval(refreshRunningDots,1500);
