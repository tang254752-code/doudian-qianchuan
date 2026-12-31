'use strict';
(function(){
  const KEY='suite_theme';
  const root=document.documentElement;
  if(window.self!==window.top)root.classList.add('in-iframe');
  function readTheme(){
    try{return localStorage.getItem(KEY)==='light'?'light':'dark';}catch{return 'dark';}
  }
  const SUN_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';
  const MOON_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
  function syncButtons(theme){
    const nextLabel=theme==='dark'?'切换到浅色模式':'切换到深色模式';
    const icon=theme==='dark'?SUN_SVG:MOON_SVG;
    for(const btn of document.querySelectorAll('[data-theme-toggle]')){
      btn.innerHTML=icon;
      btn.title=nextLabel;
      btn.setAttribute('aria-label',nextLabel);
    }
  }
  function apply(theme,broadcast=false){
    const resolved=theme==='light'?'light':'dark';
    root.setAttribute('data-theme',resolved);
    syncButtons(resolved);
    if(broadcast){
      try{localStorage.setItem(KEY,resolved);}catch{}
      for(const frame of document.querySelectorAll('iframe')){
        try{frame.contentWindow?.postMessage({type:'suite-theme',theme:resolved},'*');}catch{}
      }
    }
  }
  apply(readTheme(),false);

  // GPU-composited dual-layer cursor-following aurora orbs (translate3d only: zero :root style recalc / zero repaint).
  let orb1=null,orb2=null;
  let tx=(window.innerWidth||1280)*0.5,ty=(window.innerHeight||800)*0.35;
  let cx=tx,cy=ty,cx2=tx,cy2=ty,rafId=0;
  function commitPositions(){
    if(orb1)orb1.style.transform=`translate3d(${(cx-340).toFixed(1)}px,${(cy-340).toFixed(1)}px,0)`;
    if(orb2)orb2.style.transform=`translate3d(${(cx2-410).toFixed(1)}px,${(cy2-410).toFixed(1)}px,0)`;
  }
  function step(){
    rafId=0;
    cx+=(tx-cx)*0.15;
    cy+=(ty-cy)*0.15;
    cx2+=(tx-cx2)*0.08;
    cy2+=(ty-cy2)*0.08;
    commitPositions();
    if(Math.abs(tx-cx)>0.8||Math.abs(ty-cy)>0.8||Math.abs(tx-cx2)>0.8||Math.abs(ty-cy2)>0.8){
      rafId=window.requestAnimationFrame(step);
    }
  }
  function moveTo(x,y){
    if(Math.abs(x-tx)<2&&Math.abs(y-ty)<2)return;
    tx=x;ty=y;
    if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
      cx=cx2=x;cy=cy2=y;commitPositions();return;
    }
    if(!rafId)rafId=window.requestAnimationFrame(step);
  }
  function mountOrbs(){
    if(orb1||!document.body)return;
    const layer=document.createElement('div');
    layer.className='aurora-layer';
    layer.setAttribute('aria-hidden','true');
    orb1=document.createElement('div');orb1.className='aurora-orb aurora-orb-1';
    orb2=document.createElement('div');orb2.className='aurora-orb aurora-orb-2';
    layer.append(orb2,orb1);
    document.body.prepend(layer);
    commitPositions();
  }
  window.addEventListener('pointermove',e=>{
    if(Number.isFinite(e.clientX)&&Number.isFinite(e.clientY))moveTo(e.clientX,e.clientY);
  },{passive:true});

  document.addEventListener('DOMContentLoaded',()=>{
    mountOrbs();
    apply(readTheme(),false);
    document.addEventListener('click',e=>{
      const btn=e.target.closest('[data-theme-toggle]');
      if(!btn)return;
      const next=root.getAttribute('data-theme')==='light'?'dark':'light';
      apply(next,true);
    });
  });
  window.addEventListener('storage',e=>{
    if(e.key===KEY)apply(readTheme(),false);
  });
  window.addEventListener('message',e=>{
    if(e.data&&e.data.type==='suite-theme')apply(e.data.theme,false);
  });
})();
