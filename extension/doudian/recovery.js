(function(root){
 'use strict';
 async function resume(row,io){
  if(io.stopped())return;
  if(['published','publish_unknown','publishing'].includes(row.status)||row.publishStartedAt){if(!['published','publish_unknown'].includes(row.status)){row.status='publish_unknown';row.selected=false;await io.save();}if(!io.stopped())await io.confirm();return;}
  const state=await io.inspect();if(io.stopped())return;
  if(['published','unknown'].includes(state.state)){row.status='publish_unknown';row.selected=false;row.message='原页已有提交迹象，正在核对，不重复填写';await io.save();if(!io.stopped())await io.confirm();return;}
  if(state.state!=='editable')throw Error('原页面无法继续，请检查原页或使用“再做一条”');
  if(!io.resumeInPlace){row.status='opening';row.message='正在原标签页重新载入当前条';await io.save();if(io.stopped())return;
  await io.reload();if(io.stopped())return;}
  row.status='filling';row.message='正在继续填写当前条';await io.save();if(io.stopped())return;
  const result=await io.fill();row.status='ready';row.selected=false;row.message=result.message;await io.save();if(io.stopped())return;
  await io.publish();
 }
 const api={resume};root.DDRecovery=api;if(typeof module==='object')module.exports=api;
})(globalThis);
