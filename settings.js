const params=new URLSearchParams(location.search);
const tabId=Number(params.get('tab')),videoId=params.get('video');
const $=id=>document.getElementById(id);
function parseSubs(raw){
  const time=s=>s.replace(',','.').split(':').reduce((a,b)=>a*60+Number(b),0)*1000;
  const cues=[];
  for(const part of raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split(/\n\s*\n/)){
    const m=part.match(/^((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})[^\n]*\n([\s\S]+)$/m);
    if(!m)continue;
    const t=time(m[1]),end=time(m[2]),txt=m[3].replace(/<[^>]*>|\{\\[^}]*\}/g,'').replace(/\s+/g,' ').trim().slice(0,380);
    if(txt&&end>t&&Number.isFinite(end))cues.push({t,end,txt});
  }
  return cues.sort((a,b)=>a.t-b.t);
}
$('file').onchange=async()=>{
  const file=$('file').files[0];if(!file)return;
  const note=t=>$('result').textContent=t;
  if(file.size>3145728)return note('文件不能超过 3 MB。');
  try{
    const cues=parseSubs(await file.text());
    if(!cues.length||!cues.some(c=>/\p{Script=Han}/u.test(c.txt)))return note('未识别到带时间码的中文字幕。');
    const r=await chrome.tabs.sendMessage(tabId,{type:'localSub',videoId,cues});
    if(!r?.ok)return note('请在原视频页重新导入。');
    note('已载入 '+cues.length+' 条字幕。');$('back').hidden=false;
  }catch{note('请刷新原视频页后重新导入。')}
};
$('back').onclick=()=>chrome.tabs.update(tabId,{active:true});
