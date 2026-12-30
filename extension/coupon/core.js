(function(root){
 'use strict';
 const CREATE_URL='https://fxg.jinritemai.com/ffa/marketing/coupon/detail?type=1&categorySource=2&scope=all';
 const MANAGE_URL='https://fxg.jinritemai.com/ffa/marketing/coupon/home?tab=manage&list_tab=coupon&data_tab=coupon';
 const PRICE_RISK_URL='https://fxg.jinritemai.com/ffa/marketing/price-risk';
 const GIFT_HOME_URL='https://fxg.jinritemai.com/ffa/marketing/union/allowance/home';
 const DISCOUNT_HOME_URL='https://fxg.jinritemai.com/ffa/marketing/tools/limitsales';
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
  const invalidateFirst=raw.invalidateFirst!==false;
  const followPages=raw.followPages===true;
  return {
   credit,
   useTimeMode,
   validDays:useTimeMode==='valid_days'?validDays:2,
   autoRenew,
   quantityMode,
   totalAmount:quantityMode==='limited'?totalAmount:999999,
   perUser,
   invalidateFirst,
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
 function classifyOverlayRow(row={}){
  const cells=Array.isArray(row.cells)?row.cells.map(c=>String(c||'').replace(/\s+/g,' ').trim()):[];
  if(cells.length<2)return null;
  const typeText=cells[0],nameText=cells[1];
  if(typeText==='活动类型'&&nameText==='活动名称')return null;
  const keyStr=String(row.rowKey||'').trim();
  const idFromCell=nameText.match(/ID\s*[：:]\s*(\d{8,32})/i)?.[1]||'';
  const idFromKey=/^\d{8,32}$/.test(keyStr)?keyStr:'';
  const id=idFromCell||idFromKey;
  // Never invalidate existing coupons (公开优惠券 / 商品优惠券 / 全店优惠券 / 人群券 etc.)
  if(/优惠券|粉丝券|主播券|达人券/.test(typeText)||/优惠券/.test(nameText)){
   return {kind:'coupon',id,typeText,nameText};
  }
  if(/新人礼金/.test(typeText)||/新人礼金/.test(nameText)){
   return {kind:'gift',id,typeText,nameText};
  }
  if(/限量抢购|单品直降|限时限量/.test(typeText)||(/^单品促销/.test(typeText)&&!/秒杀|拼团|定金/.test(typeText))){
   return {kind:'discount',id,typeText,nameText};
  }
  return {kind:'other',id,typeText,nameText};
 }
 const api={
  CREATE_URL,MANAGE_URL,PRICE_RISK_URL,GIFT_HOME_URL,DISCOUNT_HOME_URL,
  PER_USER_VALUES,perUserLabel,normalizePerUser,validateCredit,normalizeConfig,parseProductIds,classifyOverlayRow
 };
 if(typeof module==='object')module.exports=api;
 root.CouponCore=api;
})(globalThis);
