(() => {
  const defaults={enabled:true,dub:true,subs:true,duck:6,rate:1,voice:''};
  let cfg, s, timer;
  const request=data=>document.dispatchEvent(new CustomEvent('ty-request-v1',{detail:JSON.stringify(data)}));
  const msg=async data=>{try{return await chrome.runtime.sendMessage(data)}catch{return 'error'}};
  const clean=t=>t.replace(/\s+/g,' ').trim();
  const hasHan=t=>/\p{Script=Han}/u.test(t);
  const videoID=()=>location.pathname==='/watch'?new URLSearchParams(location.search).get('v'):location.pathname.match(/^\/(?:shorts|live)\/([^/?]+)/)?.[1];
  function restore(st){
    if(st.base!=null && Math.abs(st.v.volume-st.lower)<.002)st.v.volume=st.base;
    st.base=null;
  }
  function stop(st,reset=true){
    st.release=0;st.buffer='';
    if(st.saying){st.saying=null;msg({type:'stop'})}
    st.pending=null;
    restore(st);
    if(reset){st.last='';st.previous='';st.caption.textContent='';st.sample='';st.batchStart=null;st.recent=''}
  }
  function clear(){
    if(!s)return;
    const old=s;s=null;
    old.events.abort();stop(old);
    old.box.remove();old.p.classList.remove('ty-hide-cc');
    request({reset:true});
  }
  function status(st,label){
    if(label===st.label)return;
    st.label=label;
    st.badge.textContent='听译  ·  '+label;
    st.badge.title='单击重新检测音轨和字幕';
    st.badge.style.opacity='1';
    clearTimeout(st.fade);
    st.fade=setTimeout(()=>{st.badge.style.opacity=''},4200);
  }
  function bind(p,v,id){
    const box=document.createElement('div');
    box.className='ty-player';
    const badge=document.createElement('button'),caption=document.createElement('span');
    badge.type='button';badge.className='ty-badge';caption.className='ty-caption';
    box.append(badge,caption);p.append(box);
    badge.onclick=e=>{e.preventDefault();e.stopPropagation();clear();tick()};
    const st=s={p,v,id,box,caption,badge,token:crypto.randomUUID(),events:new AbortController(),start:Date.now(),next:0,cues:[],previous:'',last:''};
    // Keep the current sentence and deduplication state across speed changes.
    for(const event of ['pause','seeking','ended','emptied','waiting']){
      v.addEventListener(event,()=>stop(st),{signal:st.events.signal});
    }
    v.addEventListener('volumechange',()=>{
      if(v.muted)stop(st);
      else if(st.base!=null && Math.abs(v.volume-st.lower)>.002)st.base=null;
    },{signal:st.events.signal});
    status(st,'正在识别语言');
  }
  document.addEventListener('ty-report-v1',e=>{
    if(!s || typeof e.detail!=='string' || e.detail.length>12000000)return;
    if(s.imported)return;
    let r;try{r=JSON.parse(e.detail)}catch{return}
    if(r.token!==s.token)return;
    if(r.original){
      if(!s.original)stop(s);
      s.original=true;s.p.classList.remove('ty-hide-cc');status(s,'中文原声');return;
    }
    if(r.native && !s.native)stop(s);
    s.native=r.native;s.has=r.has;s.lang=r.track||r.lang;s.info=r.ccStatus;
    if(Array.isArray(r.cues)){
      let list=r.cues.filter(x=>Array.isArray(x)&&Number.isFinite(x[0])&&typeof x[2]==='string'&&x[2].length<=500);
      s.cues=list.map(([t,d,txt],i)=>({t,end:Math.min(t+(Number(d)||4000),list[i+1]?.[0]??Infinity),txt:clean(txt)}));
      s.last='';s.previous='';
    }
  });
  function at(cues,ms){
    let a=0,b=cues.length;
    while(a<b){const m=(a+b)>>1;if(cues[m].t<=ms)a=m+1;else b=m}
    const c=cues[a-1];return c && ms<c.end ? c : null;
  }
  // YouTube rolls captions across several windows. Exclude CC system notices,
  // join Chinese words, and retain only the newly arrived part of each line.
  function spokenLine(t){
    return clean(t)
      .replace(/([\p{Script=Han}，。？！：；、])\s+(?=[\p{Script=Han}，。？！：；、])/gu,'$1')
      .replace(/\s+([。？！、，])/g,'$1')
      .replace(/^(?:(?:嗯+|呃+|啊+)[，,、\s]+)+/,'')
      .replace(/[（(](?:音乐|掌声|笑声|音樂)[)）]|\[[^\]]{1,45}\]|【[^】]{1,45}】|[♪♫]/g,'')
      .replace(/(?:嗯+|呃+)[，,]/g,'')
      .trim();
  }
  function ccNotice(t){
    return /自动生成|自動產生|自動生成|自动翻译|自動翻譯|自动创建|点[击按].{0,16}(?:设置|字幕|齿轮)|字幕.{0,12}(?:设置|选项|语言|樣式)|翻译为中文|Chinese\s*\((?:Simplified|Traditional)\)|auto[- ]generated|click.{0,8}settings|→|^简体中文$|^中文[（(]简体[）)]$/i.test(t);
  }
  function readCC(p){
    const lines=[];
    for(const line of p.querySelectorAll('.caption-window')){
      if(line.classList.contains('ytp-caption-window-preview') || line.closest('.ytp-settings-menu'))continue;
      const strs=[...line.querySelectorAll('.ytp-caption-segment')].map(e=>e.textContent);
      const t=spokenLine(strs.join(''));
      if(!t || ccNotice(t) || lines.includes(t)) continue;
      lines.push(t);
    }
    if(!lines.length){
      const all=spokenLine([...p.querySelectorAll('.ytp-caption-segment')].map(e=>e.textContent).join(''));
      if(!ccNotice(all))return all;
    }
    return lines.join('');
  }
  function delta(old,now){
    if(!old)return now;
    if(old.includes(now))return '';
    if(now.startsWith(old))return now.slice(old.length).trim();
    for(let n=Math.min(old.length,now.length);n>=2;n--){
      if(old.slice(-n)===now.slice(0,n))return now.slice(n).trim();
    }
    return now;
  }
  function speak(st,item){
    const v=st.v;
    if(s!==st||v.paused||v.seeking||v.muted||st.native||st.err||!cfg.dub)return;
    const position=v.currentTime*1000;
    const speed=Math.max(.25,v.playbackRate);
    item.start??=position;
    if(st.saying){
      const prev=st.pending;
      if(prev && prev.end>position && position-prev.start<1600 &&
          prev.text.length+item.text.length<(speed>1?30:55)){
        item.text=prev.text+(/[，。！？]$/.test(prev.text)?'':'，')+item.text;
        item.start=prev.start;
      }
      st.pending=item;return;
    }
    if(!v.volume && st.base==null)return;
    const time=Math.max(.7,(item.end-v.currentTime*1000)/1000/v.playbackRate);
    // Gentle compensation for long lines instead of racing every deadline.
    const units=item.text.replace(/[\s，。！？、；：]/g,'').replace(/[A-Za-z0-9.-]+/g,'词语').length;
    const pace=Math.max(.75,Math.min(2.1,cfg.rate*speed));
    const rate=Math.min(speed>1?2.1:2,Math.max(pace,Math.min(1.2*pace,units/(time*5.2))));
    st.release=0;
    st.saying=item;
    if(st.base==null){
      st.base=v.volume;st.lower=st.base*cfg.duck/100;
      v.volume=st.lower;
    }
    msg({type:'speak',text:item.text.slice(0,390),rate,speed,voice:cfg.voice,volume:st.base}).then(result=>{
      if(st.saying!==item||s!==st)return;
      st.saying=null;
      if(result==='fallback'){st.fallback=true;status(st,'在线音色暂不可用 · 本地配音')}
      else if(result==='end')st.fallback=false;
      if(result==='missing'||result==='error'){
        st.err=result==='missing'?'未找到中文语音':'朗读失败，点击重试';
        status(st,st.err);
      }
      const next=st.pending;st.pending=null;
      if(next && next.end>v.currentTime*1000 && !st.err && !v.paused && !v.seeking && !v.muted && v.readyState>=2)speak(st,next);
      else if(!st.err && !v.paused && !v.muted && (result==='end'||result==='fallback'))st.release=Date.now()+(v.playbackRate>1?1400:850);
      else restore(st);
    });
  }
  function tick(){
    if(!chrome.runtime?.id){clearInterval(timer);clear();return}
    if(!cfg?.enabled||(!cfg.dub&&!cfg.subs)){clear();return}
    const id=videoID();
    const p=document.querySelector('ytd-reel-video-renderer[is-active] .html5-video-player') || document.querySelector('#movie_player') || document.querySelector('.html5-video-player');
    const v=p?.querySelector('video.html5-main-video,video');
    if(!id||!v){clear();return}
    if(s && (s.id!==id || s.v!==v || s.p!==p || !s.box.isConnected))clear();
    if(p.classList.contains('ad-showing')||p.classList.contains('ad-interrupting')){
      if(s&&!s.ad){s.ad=true;stop(s);s.box.hidden=true;p.classList.remove('ty-hide-cc')}
      return;
    }
    if(!s)bind(p,v,id);
    const st=s, now=Date.now();
    if(st.ad){st.ad=false;st.box.hidden=false;st.next=0}
    if(st.release && now>=st.release && !st.saying){st.release=0;restore(st)}
    if(st.original)return;
    if(!st.imported&&now>=st.next){
      st.next=now+(now-st.start<8000?800:3500);
      request({id,token:st.token,dub:cfg.dub,subs:cfg.subs});
    }
    if(st.original || s!==st)return;
    const timed=st.cues.length>0;
    p.classList.toggle('ty-hide-cc',timed || (!cfg.subs && !!st.has));
    const c=timed?at(st.cues,v.currentTime*1000):null;
    const live=timed?'':readCC(p);
    const txt=c?.txt||live;
    const render=cfg.subs&&c?c.txt:'';
    if(st.caption.textContent!==render)st.caption.textContent=render;
    if(hasHan(txt))st.seen=true;
    if(!st.err){
      if(st.fallback)status(st,'在线音色暂不可用 · 本地配音');
      else if(st.imported)status(st,cfg.dub?'本地字幕 · 中文配音':'本地字幕');
      else if(st.native)status(st,'YouTube 中文音轨'+(cfg.subs && (timed||st.seen)?' · 中文字幕':''));
      else if(timed||st.seen)status(st,(cfg.dub?'普通话配音':'原声')+(cfg.subs?' · 中文字幕':''));
      else if(now-st.start>8500)status(st,st.has?(st.info||'等待中文字幕，可导入字幕'):'暂无字幕，可导入字幕');
    }
    if(!cfg.dub||st.native||st.err||v.paused||v.seeking||v.readyState<2||v.muted)return;
    if(st.saying && v.playbackRate>1 && v.currentTime*1000>st.saying.end+700*v.playbackRate){
      const queued=st.pending;
      stop(st,false);
      if(queued && queued.end>v.currentTime*1000)speak(st,queued);
    }
    if(timed)st.buffer='';
    if(st.buffer && (now-st.bufferAt>550 || !txt)){
      const line=st.buffer;st.buffer='';
      speak(st,{text:line,end:v.currentTime*1000+Math.max(2700,line.length*230)});
    }
    if(!txt){st.last='';st.previous='';st.sample='';st.batchStart=null;return}
    if(!timed){
      const speed=Math.max(1,v.playbackRate);
      if(st.sample!==txt){
        st.sample=txt;st.changed=now;
        st.batchStart??=now;
      }
      if(now-st.changed<180/speed && now-(st.batchStart??now)<600/speed)return;
      st.batchStart=null;
    }
    const k=timed?String(c.t):txt;
    if(st.last===k)return;
    let text=spokenLine(timed?txt:delta(st.previous,txt));
    st.last=k;st.previous=txt;
    if(!hasHan(text)||ccNotice(text)||/[ぁ-ヿ가-힣]/.test(text))return;
    if(!timed && text===st.recent && now-st.recentAt<1900)return;
    st.recent=text;st.recentAt=now;
    text=text.replace(/^[，。！、：；\s]+/,'').replace(/([。！？])\1+/g,'$1');
    if(!text)return;
    if(!timed){
      if(!st.buffer)st.bufferAt=now;
      text=(st.buffer||'')+text;
      if(text.length<9 && !/[。！？]$/.test(text)){st.buffer=text;return}
      st.buffer='';
    }
    speak(st,{text,end:c?.end||v.currentTime*1000+Math.max(3000,text.length*230)});
  }
  const css=document.createElement('style');
  css.textContent='.ty-hide-cc .ytp-caption-window-container{visibility:hidden!important}.ty-player{position:absolute;inset:0;pointer-events:none;z-index:55;text-align:center;color:white;font-family:"Microsoft YaHei",sans-serif}.ty-caption{position:absolute;bottom:12%;left:50%;transform:translateX(-50%);width:max-content;max-width:88%;font-size:clamp(16px,2vw,34px);font-weight:500;line-height:1.48;background:#000c;padding:2px 10px;border-radius:4px;text-wrap:balance;overflow-wrap:anywhere}.ty-caption:empty{display:none}.ty-badge{position:absolute;top:8%;left:2%;background:#092528e6;color:#efffff;border:1px solid #65d9c688;padding:7px 12px;font:500 13px "Microsoft YaHei",sans-serif;border-radius:6px;cursor:pointer;opacity:0;pointer-events:auto;transition:opacity .25s}.html5-video-player:not(.ytp-autohide):hover .ty-badge,.ty-badge:focus,.ty-badge:hover{opacity:1}';
  document.documentElement.append(css);
  chrome.runtime.onMessage.addListener((m,from,reply)=>{
    if(m.type==='status')reply({label:s?.label,lang:s?.lang,videoId:s?.id,mode:s?.cues.length?'时间轴':s?.seen?'播放器字幕':''});
    if(m.type==='localSub'){
      if(!s || m.videoId!==s.id || !Array.isArray(m.cues)||!m.cues.length){reply({ok:false});return}
      stop(s);s.imported=true;s.original=false;s.native=false;s.err=null;s.has=true;s.cues=m.cues;
      tick();reply({ok:true});
    }
    if(m.type==='clearSub'){clear();tick();reply({ok:true})}
    if(m.type==='retry'){clear();tick();reply({})}
  });
  chrome.storage.onChanged.addListener((change,area)=>{
    if(area!=='local'||!cfg)return;
    for(const k in defaults)if(change[k])cfg[k]=change[k].newValue??defaults[k];
    if(s?.imported&&cfg.enabled&&(cfg.dub||cfg.subs)){stop(s);s.err=null;s.fallback=false;tick()}
    else {clear();tick()}
  });
  window.addEventListener('pagehide',clear);
  document.addEventListener('yt-navigate-start',clear);
  chrome.storage.local.get(defaults).then(o=>{cfg=o;tick();timer=setInterval(tick,65)});
})();
