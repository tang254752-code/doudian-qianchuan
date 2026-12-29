(function (root) {
  'use strict';
  const columns = ['productId', 'roi', 'dailyBudget', 'title', 'planName', 'videos'];
  const labels = { productId: '商品ID', roi: '综合营销ROI', dailyBudget: '投放日预算', title: '标题（用||分隔）', planName: '计划名称', videos: '视频ID或完整文件名（可选）' };
  function getTitles(value) {
    return (Array.isArray(value)?value:String(value??'').split(/\r?\n|\|\|/)).map(s=>String(s).trim()).filter(Boolean);
  }
  const MAX_TITLES=30;
  function titleAnalysis(value){
    const source=Array.isArray(value)?value:String(value??'').split(/\r?\n|\|\|/),seen=new Map(),duplicates=[];let count=0;
    source.forEach((v,index)=>{const key=String(v??'').trim().replace(/\s+/g,' ');if(!key)return;count++;if(seen.has(key))duplicates.push({index,first:seen.get(key)});else seen.set(key,index);});
    return {count,duplicates,max:MAX_TITLES};
  }
  function validateTitles(value){
    const titles=getTitles(value),analysis=titleAnalysis(titles);
    if(!titles.length||titles.length>MAX_TITLES)throw Error(`标题需要1至${MAX_TITLES}条，当前${titles.length}条`);
    if(analysis.duplicates.length){const d=analysis.duplicates[0];throw Error(`第${d.index+1}条标题与第${d.first+1}条重复，请修改或去重`);}
    return titles;
  }
  const statusLabels = { queued: '等待填写', opening: '正在打开', filling: '正在填写', needs_help: '需要处理', waiting_upload: '等你选视频', waiting_titles: '等你处理标题', waiting_video: '待你添加视频', ready: '已填待发布', skipped: '已跳过', interrupted: '已中断' };
  function moneyCents(v) {
    const s = String(v ?? '').trim();
    if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('日预算请输入正数，最多两位小数');
    const [a,b=''] = s.split('.');
    const n = Number(a) * 100 + Number(b.padEnd(2,'0'));
    if (!Number.isSafeInteger(n) || n <= 0) throw new Error('日预算金额无效');
    return n;
  }
  function validate(rows, cap) {
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('请先添加计划');
    if (rows.length > 200) throw new Error('每批最多200条，请拆成多批');
    const names = new Set(); let total = 0;
    const clean = rows.map((row, i) => {
      const r = Object.fromEntries(columns.map(k => [k, String(row[k] ?? '').trim()]));
      if (!/^\d{5,40}$/.test(r.productId)) throw new Error(`第${i+1}行：商品ID须为5到40位数字`);
      if (!/^\d+(\.\d+)?$/.test(r.roi) || !Number.isFinite(Number(r.roi)) || Number(r.roi) <= 0) throw new Error(`第${i+1}行：ROI须为正数`);
      total += moneyCents(r.dailyBudget);
      if (!Number.isSafeInteger(total)) throw new Error('合计金额过大');
      if (!r.title || !r.planName) throw new Error(`第${i+1}行：请填写标题和计划名称`);
      let titles;try{titles=validateTitles(r.title);}catch(e){throw Error(`第${i+1}行：${e.message}`);}
      r.title=titles.join(' || ');
      if (names.has(r.planName)) throw new Error(`第${i+1}行：计划名称重复，请修改后重试`);
      names.add(r.planName);
      return {...r, videos: r.videos.split(/[;；\n]/).map(s=>s.trim()).filter(Boolean).join(';')};
    });
    if (cap !== undefined && String(cap).trim() !== '' && total > moneyCents(cap)) throw new Error('所有计划的日预算合计超过本批每日上限');
    return {rows:clean, totalCents:total};
  }
  function parseTable(text) {
    const lines = text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim());
    if (!lines.length) return [];
    const sep = lines[0].includes('\t') ? '\t' : ',';
    const parse = line => {
      const out=[]; let s='', q=false;
      for(let i=0;i<line.length;i++) {
        const c=line[i];
        if(c==='"' && q && line[i+1]==='"') {s+='"';i++;}
        else if(c==='"') q=!q;
        else if(c===sep && !q) {out.push(s);s='';} else s+=c;
      }
      if(q) throw new Error('不支持单元格内换行，请将标题保持在一行');
      out.push(s); return out;
    };
    if (/商品|product/i.test(parse(lines[0])[0])) lines.shift();
    return lines.map(line => {const cells=parse(line); if(cells.length<5||cells.length>6) throw new Error('每行需要5列，或含视频的6列'); return Object.fromEntries(columns.map((k,i)=>[k,cells[i]||'']));});
  }
  function csv(rows) {
    const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
    return '\uFEFF'+[columns.map(k=>labels[k]),...rows.map(r=>columns.map(k=>r[k]))].map(a=>a.map(quote).join(',')).join('\r\n');
  }
  function allowedUrl(raw) {
    const u=new URL(raw);
    if(u.protocol!=='https:' || u.hostname!=='qianchuan.jinritemai.com' || u.username || u.password) throw new Error('入口必须是官方千川 https://qianchuan.jinritemai.com/ 下的地址');
    if(/(?:token|password|session|ticket|code)=/i.test(u.search)) throw new Error('入口含登录参数，请进入建计划页后重新设置');
    return u.href;
  }
  function creationEntry(raw) {
    const u=new URL(allowedUrl(raw));
    if(u.pathname.replace(/\/$/,'')!=='/create-ad/overall-product')throw Error('请选择千川乘方的新建计划页（create-ad/overall-product）');
    const accountId=u.searchParams.get('aavid');
    if(!/^\d{5,40}$/.test(accountId||''))throw Error('新建页面缺少投放账户ID，请从千川乘方新建计划进入');
    if([...u.searchParams.keys()].some(k=>/^(?:id|plan_?id|campaign_?id|ad_?id|promotion_?id|mode|action)$/i.test(k)))throw Error('请使用空白新建页，不能使用已有计划的编辑地址');
    // Only copy the observed account identifier to a fresh Chengfang cost-control creation address.
    return {accountId,url:u.origin+'/create-ad/overall-product?aavid='+accountId+'&smartBidType=0'};
  }
  function tagList(value){return [...new Set((Array.isArray(value)?value:String(value??'').split(/[,，;；、\r\n]+/)).map(v=>String(v).trim()).filter(Boolean))];}
  function sameTags(a,b){const la=tagList(a),lb=tagList(b);return la.length===lb.length&&la.every(t=>lb.includes(t));}
  function rowTag(row,shared){const tags=tagList(shared.videoTags??shared.videoTag),chosen=tagList(row.videoTag);if(chosen.length&&chosen.every(t=>tags.includes(t)))return chosen.join('\n');return tags.join('\n');}
  function sharedRows(pairs,shared) {
    if(!shared||typeof shared!=='object')throw Error('请填写本批公共参数');
    const videoMode=shared.videoMode==='tag_library'?'tag_library':'skip_video';
    const videoTags=tagList(shared.videoTags??shared.videoTag);
    if(videoMode==='tag_library'&&(!videoTags.length||videoTags.length>100||videoTags.some(t=>t.length>100)))throw Error('请至少选择 1 个视频标签');
    return pairs.map(r=>({...r,roi:String(shared.roi??'').trim(),dailyBudget:String(shared.dailyBudget??'').trim(),title:getTitles(shared.title).join(' || '),videos:'',videoMode,videoTag:rowTag(r,shared),videoTagOptions:videoTags}));
  }
  function inferShared(rows) {
    const shared={};
    for(const k of ['roi','dailyBudget','title','videoMode','videoTag']){
      const values=[...new Set(rows.map(r=>k==='title'?getTitles(r[k]).join('\n'):k==='videoTag'?tagList(r[k]).join('\n'):String(r[k]??(k==='videoMode'?'skip_video':'')).trim()))];
      shared[k]=values.length===1?values[0]:'';
    }
    if(!['tag_library','skip_video'].includes(shared.videoMode))shared.videoMode='skip_video';
    const selectedUnion=tagList(rows.flatMap(r=>tagList(r.videoTag)));
    shared.videoTags=selectedUnion.length?selectedUnion:tagList(rows.flatMap(r=>tagList(r.videoTagOptions||r.videoTag)));
    if(!shared.videoTag&&shared.videoTags.length)shared.videoTag=shared.videoTags.join('\n');
    return shared;
  }
  function parsePairs(text) {
    const lines=String(text).replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim());
    return lines.flatMap((line,i)=>{
      const separator=line.includes('\t')?'\t':',';const cells=[];let value='',quoted=false;
      for(let n=0;n<line.length;n++){const c=line[n];if(c==='"'&&quoted&&line[n+1]==='"'){value+='"';n++;}else if(c==='"')quoted=!quoted;else if(c===separator&&!quoted){cells.push(value.trim());value='';}else value+=c;}if(quoted)throw Error(`第${i+1}行引号未闭合`);cells.push(value.trim());
      if(i===0&&/^(商品\s*ID|productId)$/i.test(cells[0]))return [];
      if(cells.length<2||cells.length>3||!/^\d{5,40}$/.test(cells[0])||!cells[1])throw Error(`第${i+1}行需要商品ID、计划名称，可选第三列视频标签`);
      return [{productId:cells[0],planName:cells[1],...(cells[2]?{videoTag:cells[2]}:{})}];
    });
  }
  function truncateUtf16(str,maxLen){let out='';for(const ch of Array.from(String(str||''))){if(out.length+ch.length>maxLen)break;out+=ch;}return out;}
  function normalizePlanPrefix(raw){return String(raw??'').trim().replace(/\/-\d{1,3}$/,'').replace(/\/+$/,'').trim();}
  function formatPrefixPlanName(prefix,index){const base=normalizePlanPrefix(prefix);if(!base)return '';const suffix='/-'+String(index+1).padStart(2,'0');return truncateUtf16(base,Math.max(1,50-suffix.length))+suffix;}
  const api={columns,labels,statusLabels,moneyCents,validate,parseTable,csv,allowedUrl,getTitles,creationEntry,sharedRows,inferShared,parsePairs,tagList,sameTags,rowTag,MAX_TITLES,titleAnalysis,validateTitles,normalizePlanPrefix,formatPrefixPlanName};
  root.QCCore=api;
  if(typeof module!=='undefined') module.exports=api;
})(globalThis);
