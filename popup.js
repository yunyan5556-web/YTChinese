const $=id=>document.getElementById(id);
const cfg={enabled:true,dub:true,subs:true,duck:6,rate:1,voice:''};
const display=()=>{$('percent').value=cfg.duck+'%';$('speed').value=Number(cfg.rate).toFixed(2)+'×'};
const note=t=>$('note').textContent=t;
let tab;
const page=async type=>{try{return await chrome.tabs.sendMessage(tab.id,{type})}catch{return {}}};
async function update(){
  const {label,mode}=await page('status');
  $('status').textContent=!cfg.enabled||(!cfg.dub&&!cfg.subs)?'自动听译已关闭':label?[label,mode].filter(Boolean).join(' · '):'请打开或刷新 YouTube 视频页';
}
function source(){
  $('source').textContent=$('voice').selectedOptions[0]?.dataset.source||'优先选择本地普通话';
}
function group(name,list,descr){
  const g=document.createElement('optgroup');g.label=name;
  for(const [id,label] of list){
    const o=new Option(label,id);o.dataset.source=descr;g.append(o);
  }
  if(g.children.length)$('voice').append(g);
}
async function init(){
  [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  Object.assign(cfg,await chrome.storage.local.get(cfg));
  const list=await chrome.runtime.sendMessage({type:'voices'});
  $('voice').add(new Option('随风择声',''));
  for(const online of [true,false]){
    const arr=list.map((v,i)=>({...v,label:poetic(v,i)})).filter(v=>!!v.remote===online);
    group(online?'在线 · 谷歌':'本机 · 微软',arr.map(v=>[v.voiceName,v.label]),online?'谷歌在线普通话 · 连接失败时转本地朗读':'本机合成 · 无需网络语音服务');
  }
  for(const key in cfg){
    const el=$(key),bool=typeof cfg[key]==='boolean';
    el[bool?'checked':'value']=cfg[key];
    if(key==='voice'&&el.selectedIndex===-1)el.value='';
    el.oninput=()=>{if(key!=='voice')cfg[key]=bool?el.checked:Number(el.value);display()};
    el.onchange=async()=>{
      note('');
      if(key==='voice'){
        cfg.voice=el.value;source();
      }else el.oninput();
      await chrome.storage.local.set({[key]:cfg[key]});update();
    };
  }
  source();display();update();setInterval(update,1600);
  $('retry').onclick=async()=>{await page('retry');update()};
  $('clear').onclick=async()=>{let r=await page('clearSub');note(r.ok?'已恢复自动字幕':'请在视频页操作');update()};
  $('import').onclick=async()=>{
    const r=await page('status');
    if(!r.videoId)return note('请先打开或刷新视频页');
    chrome.tabs.create({url:chrome.runtime.getURL('settings.html?tab='+tab.id+'&video='+encodeURIComponent(r.videoId)+'#sub')});
  };
  $('demo').onclick=async()=>{
    const btn=$('demo');btn.disabled=true;btn.textContent='试听中';note('');
    try{
      const result=await chrome.runtime.sendMessage({type:'speak',text:'风穿过竹林，远山渐渐亮了起来。',volume:.75,voice:cfg.voice,rate:cfg.rate});
      if(result==='missing'||result==='error')note('语音未能播放，请检查音色设置。');
      else if(result==='fallback')note('在线服务未响应，刚才使用了本地声音。');
    }finally{btn.disabled=false;btn.textContent='试听'}
  };
}
init();
