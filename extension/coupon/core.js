(function(root){
 'use strict';
 const CREATE_URL='https://fxg.jinritemai.com/ffa/marketing/coupon/detail?type=1&categorySource=2&scope=all';
 const MANAGE_URL='https://fxg.jinritemai.com/ffa/marketing/coupon/home?tab=manage&list_tab=coupon&data_tab=coupon';
 const PER_USER_VALUES=['1','2','3','4','5','6','7','8','9','10','unlimited'];

 function perUserLabel(value){
  const v=String(value??'10').trim();
  if(v==='unlimited'||v==='0'||v==='不限')return '不限';
  const n=Number(v.replace(/张$/,''));
  if(!Number.isInteger(n)||n<1||n>10)throw Error('每人限领仅支持 1～10 张或不限');
  return `${n}张`;
 }
 function normalizePerUser(value){
  const lbl=perUserLabel(value);
  return lbl==='不限'?'unlimited':lbl.replace(/张$/,'');
 }
 function validateCredit(value){
  const n=Number(value);
  if(!Number.isInteger(n)||n<1||n>1000)throw Error('立减面额需为 1～1000 的整数（抖店立减券规则）');
  return n;
 }
 function normalizeConfig(raw={}){
  const credit=validateCredit(raw.credit??20);
  const useTimeMode=raw.useTimeMode==='same_as_claim'?'same_as_claim':'valid_days';
  const validDays=Number(raw.validDays??2);
  if(useTimeMode==='valid_days'&&(!Number.isInteger(validDays)||validDays<1||validDays>180))throw Error('限制有效天数需为 1～180 的整数');
  const autoRenew=raw.autoRenew!==false;
  const quantityMode=raw.quantityMode==='unlimited'?'unlimited':'limited';
  const totalAmount=Number(raw.totalAmount??999999);
  if(quantityMode==='limited'&&(!Number.isInteger(totalAmount)||totalAmount<1||totalAmount>99999999))throw Error('券发放数量需为 1～99999999 的整数');
  const perUser=normalizePerUser(raw.perUser??'10');
  const followPages=raw.followPages===true;
  return {
   credit,
   useTimeMode,
   validDays:useTimeMode==='valid_days'?validDays:2,
   autoRenew,
   quantityMode,
   totalAmount:quantityMode==='limited'?totalAmount:999999,
   perUser,
   followPages
  };
 }
 function parseProductIds(text){
  const parts=String(text??'').split(/[\r\n,，;；\s]+/).map(s=>s.trim()).filter(Boolean);
  const out=[],seen=new Set();
  for(const p of parts){
   if(!/^\d{5,40}$/.test(p))throw Error(`商品ID「${p.slice(0,30)}」格式不正确（需为 5～40 位纯数字）`);
   if(!seen.has(p)){seen.add(p);out.push(p);}
  }
  return out;
 }
 const api={CREATE_URL,MANAGE_URL,PER_USER_VALUES,perUserLabel,normalizePerUser,validateCredit,normalizeConfig,parseProductIds};
 if(typeof module==='object')module.exports=api;
 root.CouponCore=api;
})(globalThis);
