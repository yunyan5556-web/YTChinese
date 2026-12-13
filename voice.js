// Keep the speech queue short and cancel only the current owner's utterance.
let active;
const retryAfter=new Map();
const voices=()=>new Promise(resolve=>chrome.tts.getVoices(list=>resolve(list.filter(v=>/^zh(-|$)|^cmn/i.test(v.lang||'') && !/HK|yue/i.test(v.lang)).sort((a,b)=>score(b)-score(a)))));
const score=v=>(v.remote?0:10)+(/CN|Hans/i.test(v.lang)?5:0)+(/Yaoyao/i.test(v.voiceName)?2:0);
function stop(){
  if(!active)return;
  const old=active;active=null;
  chrome.tts.stop();
  old.finish('stopped');
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  const tab=sender.tab?.id;
  if(m.type==='voices'){voices().then(reply);return true}
  if(m.type==='stop'){if(active && active.tab===tab)stop();reply({});return}
  if(m.type!=='speak'||typeof m.text!=='string'||!m.text||m.text.length>400)return;
  if(active && active.tab!==tab && !sender.tab?.active && tab!=null){reply('busy');return}
  stop();
  let done=false;
  const task={tab,finish(status){
    if(done)return;done=true;
    if(active===task)active=null;
    reply(task.fallback&&status==='end'?'fallback':status);
  }};
  active=task;
  play();
  function play(){
  voices().then(list=>{
    if(task!==active)return;
      let v=list.find(o=>o.voiceName===m.voice)||list[0];
    if(!v)return task.finish('missing');
    const local=list.find(t=>!t.remote);
      const fast=Number(m.speed)>1;
      if(fast && local && v.remote && retryAfter.get(v.voiceName)>Date.now()){
        v=local;task.fallback=true;
      }
    const run=(voice,backup)=>{
      let began=false,replaced=false;
      const fail=()=>{
        if(active!==task||replaced)return;
        if(!backup||began){task.finish('error');return}
          replaced=true;task.fallback=true;
          if(fast)retryAfter.set(voice.voiceName,Date.now()+45000);
        chrome.tts.stop();
        run(backup,null);
      };
      chrome.tts.speak(m.text.replace(/[<>]/g,''),{
        voiceName:voice.voiceName,lang:voice.lang,rate:Math.min(2.6,Math.max(.65,Number(m.rate)||1)),
        volume:Math.min(1,Math.max(0,Number(m.volume)||0)),enqueue:false,
        onEvent(e){
          if(replaced || active!==task)return;
          if(e.type==='start'||e.type==='word')began=true;
          if(e.type==='error')fail();
          else if(['end','cancelled','interrupted'].includes(e.type))task.finish(e.type);
        }
      },()=>{if(chrome.runtime.lastError)fail()});
        if(backup)setTimeout(()=>{if(!began)fail()},fast?550:2300);
    };
    run(v,v.remote?local:null);
    setTimeout(()=>{if(active===task)stop()},Math.max(6500,Math.min(35000,m.text.length*480+3000)));
  }).catch(()=>task.finish('error'));
  }
  return true;
});
chrome.tabs.onRemoved.addListener(id=>{if(active?.tab===id)stop()});
