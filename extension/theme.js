'use strict';
(function(){
  const KEY='suite_theme';
  const root=document.documentElement;
  if(window.self!==window.top)root.classList.add('in-iframe');
  function readTheme(){
    try{return localStorage.getItem(KEY)==='light'?'light':'dark';}catch{return 'dark';}
  }
  function syncButtons(theme){
    const nextLabel=theme==='dark'?'切换到浅色模式':'切换到深色模式';
    const icon=theme==='dark'?'☀':'🌙';
    for(const btn of document.querySelectorAll('[data-theme-toggle]')){
      btn.textContent=icon;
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

  // NapCat-style dual-layer cursor-following aurora gradient with smooth inertia.
  let tx=(window.innerWidth||1280)*0.5,ty=(window.innerHeight||800)*0.35;
  let cx=tx,cy=ty,cx2=tx,cy2=ty,rafId=0;
  function commitPositions(){
    root.style.setProperty('--mx',`${cx.toFixed(1)}px`);
    root.style.setProperty('--my',`${cy.toFixed(1)}px`);
    root.style.setProperty('--mx2',`${cx2.toFixed(1)}px`);
    root.style.setProperty('--my2',`${cy2.toFixed(1)}px`);
  }
  function step(){
    rafId=0;
    cx+=(tx-cx)*0.14;
    cy+=(ty-cy)*0.14;
    cx2+=(tx-cx2)*0.075;
    cy2+=(ty-cy2)*0.075;
    commitPositions();
    if(Math.abs(tx-cx)>0.5||Math.abs(ty-cy)>0.5||Math.abs(tx-cx2)>0.5||Math.abs(ty-cy2)>0.5){
      rafId=window.requestAnimationFrame(step);
    }
  }
  function moveTo(x,y){
    tx=x;ty=y;
    if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
      cx=cx2=x;cy=cy2=y;commitPositions();return;
    }
    if(!rafId)rafId=window.requestAnimationFrame(step);
  }
  commitPositions();
  window.addEventListener('pointermove',e=>{
    if(Number.isFinite(e.clientX)&&Number.isFinite(e.clientY))moveTo(e.clientX,e.clientY);
  },{passive:true});

  document.addEventListener('DOMContentLoaded',()=>{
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
