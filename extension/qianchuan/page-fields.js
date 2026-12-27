(function(root){
 'use strict';
 const normalize=s=>String(s||'').replace(/[\s：:*＊]/g,'').toLowerCase();
 function editable(scope,visible){return [...scope.querySelectorAll('input:not([type=hidden]):not([type=password]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=submit]):not([type=button]),textarea,[contenteditable=true]')].filter(e=>visible(e)&&!e.disabled&&!e.readOnly);}
 function metadata(e){const a=[e.getAttribute('aria-label'),e.getAttribute('placeholder')];for(const id of (e.getAttribute('aria-labelledby')||'').split(/\s+/)){if(id)a.push(e.ownerDocument.getElementById(id)?.textContent);}if(e.labels)for(const label of e.labels)a.push(label.textContent);return a.filter(Boolean).map(s=>String(s).trim()).filter(s=>s.length<=160);}
 function strength(text,aliases){const s=normalize(text);let best=0;for(const a of aliases){if(s===a)best=Math.max(best,30+a.length);else if(s.length<=a.length+20&&s.includes(a))best=Math.max(best,10+a.length);}return best;}
 function relation(label,input){
   // Match the live label with the actual editable control beside/below it.
   // Explanatory numbers such as suggested bids are never input candidates.
   const l=label.getBoundingClientRect(),r=input.getBoundingClientRect();if(!l.width||!l.height||!r.width||!r.height)return null;
   const above=r.top-l.bottom,dx=Math.abs(r.left-l.left);
   if(above>=-5&&above<=86&&dx<=48)return {distance:Math.max(0,above)*3+dx*.5,kind:'标题下方输入框'};
   const right=r.left-l.right,dy=Math.abs((r.top+r.bottom)/2-(l.top+l.bottom)/2);
   if(right>=-5&&right<=72&&dy<=24)return {distance:Math.max(0,right)+dy*3,kind:'标题右侧输入框'};
   if(label.contains(input)&&l.width<=1000&&l.height<=180)return {distance:0,kind:'字段标签内的输入框'};
   return null;
 }
 function resolve(key,aliases,{scope=root.document,visible}={}){
   const vis=visible||((e)=>e.isConnected&&e.getClientRects().length>0&&root.getComputedStyle(e).visibility!=='hidden');
   const normalized=aliases.map(normalize),all=editable(scope,vis);
   const scored=all.map(e=>{const hints=metadata(e);let score=0;for(const text of hints)score=Math.max(score,strength(text,normalized)?300+strength(text,normalized):0);return {e,score,evidence:score?'输入框自身标签':'',label:'',hints};});
   const nodes=[...scope.querySelectorAll('label,div,span,p,h1,h2,h3,h4,strong,legend,dt')].filter(e=>vis(e)&&e.textContent.length<=160&&strength(e.textContent,normalized));
   const labels=nodes.filter(e=>!nodes.some(other=>other!==e&&e.contains(other)));
   for(const label of labels){
     const options=scored.map(c=>({c,rel:relation(label,c.e)})).filter(x=>x.rel).sort((a,b)=>a.rel.distance-b.rel.distance);
     if(!options.length||options[1]&&options[1].rel.distance-options[0].rel.distance<10)continue;
     const {c,rel}=options[0],score=180+strength(label.textContent,normalized);
     if(score>c.score){c.score=score;c.evidence=rel.kind;c.label=label.textContent.trim().slice(0,100);}
   }
   for(const c of scored){if(key==='dailyBudget'&&c.hints.some(s=>/总预算|预算上限|搜索|search/i.test(s)))c.score=0;if(key==='roi'&&c.hints.some(s=>/搜索|search/i.test(s)))c.score=0;}
   const matches=scored.filter(c=>c.score>=180).sort((a,b)=>b.score-a.score);
   const ambiguous=matches.length>1&&matches[0].score===matches[1].score;
   return {element:!ambiguous&&matches[0]?matches[0].e:null,reason:ambiguous?'有多个同等匹配的输入框':matches.length?'已匹配':'没有匹配到字段标题与输入框',candidates:scored.map(c=>({tag:c.e.tagName,type:c.e.getAttribute('type')||'',id:c.e.id||'',placeholder:c.e.getAttribute('placeholder')||'',labels:c.hints,nearbyLabel:c.label,score:c.score,evidence:c.evidence})).slice(0,30)};
 }
 function inputAt(target,{visible}={}){const direct=target.closest('input,textarea,[contenteditable=true]');if(direct)return direct;if(target.tagName==='LABEL'&&target.control)return target.control;for(let p=target,n=0;p&&n<5;p=p.parentElement,n++){const a=editable(p,visible);if(a.length===1){const r=p.getBoundingClientRect();if(r.width<=1000&&r.height<=400)return a[0];}if(a.length>1)break;}return null;}
 root.QCPageFields={resolve,inputAt};
})(globalThis);
