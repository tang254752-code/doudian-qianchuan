'use strict';
const select=document.getElementById('targetTab'),start=document.getElementById('start'),refresh=document.getElementById('refresh'),status=document.getElementById('status');
let tabs=[];
function say(text,error=false){status.textContent=text;status.dataset.error=String(error);}
async function send(type,extra={}){const result=await chrome.runtime.sendMessage({type,...extra});if(!result?.ok)throw Error(result?.error||'工具未连接，请重新打开工作台');return result.value;}
function selected(){const tab=tabs.find(item=>String(item.id)===select.value);document.getElementById('targetUrl').textContent=tab?.url||'';start.disabled=!tab;return tab;}
async function load(){
  refresh.disabled=true;start.disabled=true;const previous=select.value;
  try{
    tabs=await send('suite:clean-tabs');select.replaceChildren();
    const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=tabs.length?'请选择要处理的账户网页':'还没有找到千川网页';select.append(placeholder);
    for(const tab of tabs){const option=document.createElement('option');option.value=String(tab.id);option.textContent=tab.title+' — '+new URL(tab.url).hostname;select.append(option);}
    if(tabs.some(tab=>String(tab.id)===previous))select.value=previous;
    say(tabs.length?'请选择目标网页，点击后将切到该网页打开原清理面板。':'请先打开并登录巨量千川，然后点击“刷新列表”。');selected();
  }catch(error){say(error.message,true);}finally{refresh.disabled=false;}
}
select.addEventListener('change',()=>{selected();say('确认目标网页后，点击“打开清理面板”。');});
refresh.addEventListener('click',load);
start.addEventListener('click',async()=>{
  const tab=selected();if(!tab)return;start.disabled=true;
  try{
    const origin=new URL(tab.url).origin;
    const granted=await chrome.permissions.request({origins:[origin+'/*']});
    if(!granted)throw Error('未授予这个网页的访问权限，清理尚未启动');
    await send('suite:clean-start',{tabId:tab.id,origin});say('已打开清理面板，请在选中的千川网页上继续操作。');
  }catch(error){say(error.message,true);}finally{selected();}
});
load();
const cleanHelpBtn=document.getElementById('cleanHelpBtn'),cleanHelpDialog=document.getElementById('cleanHelpDialog'),cleanHelpClose=document.getElementById('cleanHelpClose');
if(cleanHelpBtn&&cleanHelpDialog)cleanHelpBtn.addEventListener('click',()=>cleanHelpDialog.showModal());
if(cleanHelpClose&&cleanHelpDialog)cleanHelpClose.addEventListener('click',()=>cleanHelpDialog.close());
if(cleanHelpDialog)cleanHelpDialog.addEventListener('click',e=>{if(e.target===cleanHelpDialog)cleanHelpDialog.close();});
