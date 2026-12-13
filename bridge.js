// Only player operations live in the page. No extension APIs or arbitrary URLs.
(() => {
  const zh = s => /^(zh|cmn|yue|zho)([-_.]|$)|普通话|國語|国语|中文|Chinese|Mandarin/i.test(s || '');
  const code = t => {
    const info = t?.getLanguageInfo?.() || t?.languageInfo || t || {};
    return info.languageCode || info.lang || info.id || t?.id || info.displayName || '';
  };
  const safe = f => { try {return f()} catch {} };
  const send = obj => document.dispatchEvent(new CustomEvent('ty-report-v1',{detail:JSON.stringify(obj)}));
  const opt = (p,k) => safe(()=>p.getOption('captions',k));
  const set = (p,track)=>safe(()=>p.setOption('captions','track',track));
  const activePlayer = () => document.querySelector('ytd-reel-video-renderer[is-active] .html5-video-player') || document.querySelector('#movie_player') || document.querySelector('.html5-video-player');
  let session;
  function reset(){
    const s=session;
    session=null;
    if(!s || safe(()=>s.p.getVideoData().video_id)!==s.id) return;
    if(s.ccChanged) set(s.p,s.before || {});
    if(s.audioChanged && s.oldAudio) safe(()=>s.p.setAudioTrack(s.oldAudio));
  }
  function inspect(cmd){
    const {id, token, dub, subs}=cmd;
    const p=activePlayer();
    if(!p || p.classList.contains('ad-showing')) return;
    const data=safe(()=>p.getVideoData()) || {};
    if(data.video_id && data.video_id!==id) return;
    let r=safe(()=>p.getPlayerResponse());
    if(!r?.videoDetails && window.ytInitialPlayerResponse?.videoDetails?.videoId===id) r=window.ytInitialPlayerResponse;
    if(r?.videoDetails?.videoId!==id && data.video_id!==id) return;
    if(r?.videoDetails && r.videoDetails.videoId!==id) r=null;
    if(session?.token!==token || session.p!==p) {
      reset();
      session={id,p,token,before:opt(p,'track'),oldAudio:safe(()=>p.getAudioTrack()), tries:0};
    }
    const s=session;
    const a=safe(()=>p.getAudioTrack());
    const audios=safe(()=>p.getAvailableAudioTracks()) || [];
    const fmt=r?.streamingData?.adaptiveFormats || [];
    const original=fmt.find(f=>f.audioTrack?.audioIsDefault)?.audioTrack;
    const renderer=r?.captions?.playerCaptionsTracklistRenderer;
    const tracks=renderer?.captionTracks || opt(p,'tracklist') || [];
    const asr=tracks.find(t=>t.kind==='asr' || t.vssId?.startsWith('a.'));
    const originalLang=code(original) || r?.microformat?.playerMicroformatRenderer?.defaultAudioLanguage || asr?.languageCode || data.language;
    const spoken=code(a);
    const chinese=audios.find(t=>zh(code(t)) && !/yue|粤语|Cantonese/i.test(code(t)));
    if(zh(originalLang) && (!spoken || zh(spoken) || !audios.length) && !s.audioChanged){
      send({token,original:true});return;
    }
    if(dub && chinese && !zh(spoken) && !s.audioChanged){
      s.oldAudio=a;
      s.audioChanged=true;
      safe(()=>p.setAudioTrack(chinese));
    }
    const native=zh(spoken) || (s.audioChanged && zh(code(safe(()=>p.getAudioTrack()))));
    if(!tracks.length && !s.loaded){
      s.loaded=true;safe(()=>p.loadModule('captions'));
    }
    const manual=tracks.filter(t=>zh(t.languageCode)).sort((a,b)=>Number(/TW|Hant|HK/i.test(a.languageCode))-Number(/TW|Hant|HK/i.test(b.languageCode)))[0];
    const idx=renderer?.audioTracks?.[renderer.defaultAudioTrackIndex||0]?.defaultCaptionTrackIndex;
    const src=manual || tracks[idx] || asr || tracks.find(t=>t.isTranslatable!==false) || tracks[0];
    const target=manual?.languageCode || 'zh-Hans';
    const report={token,native:!!native,lang:originalLang || spoken || src?.languageCode || '',has:!!src,target,track:src?.languageCode || '',ccStatus:s.ccStatus||''};
    send(report);
    if(!src || (!subs && (!dub || native))) return;
    // Prefer YouTube's own translated, timed cues. If unavailable use the live player.
    s.rounds=(s.rounds||0)+1;
    // Allow the player to obtain translated CC first, before requesting a timed copy.
    // Avoid duplicate timedtext downloads for automatic captions.
    if(manual && s.rounds>=12 && !s.fetched && src.baseUrl && !p.querySelector('.ytp-caption-segment')){
      s.fetched=true;
      const u=new URL(src.baseUrl,location.href);
      if(u.origin===location.origin && u.pathname==='/api/timedtext' && (!u.searchParams.has('v') || u.searchParams.get('v')===id)){
        u.searchParams.set('fmt','json3');
        if(!manual) u.searchParams.set('tlang',target);
        fetch(u,{credentials:'same-origin',signal:AbortSignal.timeout(5500)}).then(async x=>{
          s.ccStatus=x.ok?'等待字幕内容':x.status===429?'服务限流，请稍后重试':'字幕服务 '+x.status;
          return x.json();
        }).then(j=>{
          if(s!==session || !Array.isArray(j.events)) return;
          const cues=j.events.filter(e=>e.segs?.length).map(e=>[e.tStartMs,e.dDurationMs,e.segs.map(z=>z.utf8).join('').trim()]).filter(c=>c[2]);
          if(cues.length && cues.slice(0,80).some(c=>/\p{Script=Han}/u.test(c[2]))){
            s.timed=true;
            send({...report,cues});
          }
        }).catch(()=>{});
      }
    }
    if(s.timed) return;
    const cur=opt(p,'track');
    const already=zh(cur?.translationLanguage?.languageCode || cur?.languageCode);
    if(!already && s.tries++<3){
      s.ccChanged=true;
      if(!opt(p,'tracklist')?.length) safe(()=>p.loadModule('captions'));
      const local=opt(p,'tracklist')?.find(t=>t.languageCode===src.languageCode && (t.kind||'')===(src.kind||''));
      const wanted={languageCode:src.languageCode};
      if(src.kind)wanted.kind=src.kind;
      if(src.name?.simpleText && src.kind!=='asr')wanted.name=src.name.simpleText;
      if(!manual) wanted.translationLanguage={languageCode:target};
      set(p,wanted);
    }
  }
  document.addEventListener('ty-request-v1',e=>{
    if(typeof e.detail!=='string'||e.detail.length>600) return;
    safe(()=>{
      const cmd=JSON.parse(e.detail);
      if(cmd.reset) reset();
      else if(typeof cmd.id==='string' && cmd.id && typeof cmd.token==='string') inspect(cmd);
    });
  });
})();
