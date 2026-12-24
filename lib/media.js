import { stale } from './data.js?v=4';

// Retained for the standalone CDN diagnostics and their existing checks.
export function coverCrop(vw,vh,pw,ph){const ratio=pw/ph;let w=vw,h=vh;if(vw/vh>ratio)w=vh*ratio;else h=vw/ratio;return {x:(vw-w)/2,y:(vh-h)/2,width:w,height:h};}
export function allowedMediaURL(value){try{const u=new URL(value);return u.protocol==='https:'&&/(^|\.)bilivideo\.(com|cn)$/.test(u.hostname)&&!u.username&&!u.password&&!u.port;}catch{return false;}}

const PLAYER_ORIGIN='https://www.bilibili.com';
const PLAYER_URL=new URL('/blackboard/live/live-activity-player.html',PLAYER_ORIGIN);
PLAYER_URL.search=new URLSearchParams({cid:'1863473244',mute:'1',danmaku:'0',sendpanel:'0',quality:'0',entrance:'0',reload:'0',fullscreen:'0',send:'0',recommend:'0',logo:'0',enableCtrlUI:'0',enableAutoPlayTips:'0'}).toString();

export function coverPlayer(width,height){const w=Math.max(width,height*16/9);return {width:w,height:w*9/16};}

export class LiveBackground{
  constructor(frame){
    this.frame=frame;this.enabled=true;this.active=false;this.loading=false;this.blocked=false;
    this.status=document.getElementById('mediaStatus');
    this.toggle=document.getElementById('mediaToggle');
    this.retry=document.getElementById('mediaRetry');
    this.resize=()=>{const size=coverPlayer(innerWidth,innerHeight);frame.style.width=`${size.width}px`;frame.style.height=`${size.height}px`;};
    this.resize();window.addEventListener('resize',this.resize,{passive:true});
    frame.addEventListener('load',()=>{if(!frame.getAttribute('src'))return;this.command('changeVolume',{volume:0});this.command('play',this.enabled&&!document.hidden&&!stale(this.dashboard,this.failed));});
    frame.addEventListener('error',()=>{if(this.loading||this.active)this.fail('B站播放器加载失败');});
    window.addEventListener('message',event=>this.receive(event));
    this.toggle.addEventListener('click',()=>{this.enabled=false;this.stop();this.label('直播背景已暂停');this.showRetry('恢复直播背景');});
    this.retry.addEventListener('click',()=>{
      this.enabled=true;this.blocked=false;
      if(!document.hidden&&frame.getAttribute('src')&&this.dashboard?.live&&!stale(this.dashboard,this.failed)){this.connecting();this.command('changeVolume',{volume:0});this.command('play',true);}
      else this.update(this.dashboard,this.failed,true);
    });
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){if(frame.getAttribute('src')){this.stop();this.label('直播背景已暂停 · 页面在后台');}}
      else this.update(this.dashboard,this.failed,true);
    });
  }
  label(text){if(this.status.textContent!==text)this.status.textContent=text;}
  showRetry(label){document.getElementById("retryLabel").textContent=label.startsWith("恢复")?"恢复":label.startsWith("播放")?"播放":"重试";this.retry.hidden=false;this.retry.setAttribute('aria-label',label);}
  command(type,value){this.frame.contentWindow?.postMessage(`setPlayer-${JSON.stringify({type,value})}`,PLAYER_ORIGIN);}
  connecting(){
    this.loading=true;this.toggle.hidden=false;this.label('正在连接 B站静音播放器…');this.retry.hidden=true;
    clearTimeout(this.startTimer);
    this.startTimer=setTimeout(()=>{if(this.loading)this.fail('B站播放器未能启动');},30000);
  }
  receive(event){
    if(event.origin!==PLAYER_ORIGIN||event.source!==this.frame.contentWindow||!this.frame.getAttribute('src')||typeof event.data!=='string'||!event.data.startsWith('playerOperation-'))return;
    let message;try{message=JSON.parse(event.data.slice('playerOperation-'.length));}catch{return;}
    if(!message||typeof message!=='object')return;
    if(message.type==='volumeChange'){if(message.value?.disabled===false&&Number(message.value.value)>0)this.command('changeVolume',{volume:0});return;}
    if(message.type==='liveStateChange'&&[0,2].includes(message.value?.status)){
      this.fail(message.value.status===0?'B站播放器显示已关播 · 等待监测更新':'B站播放器正在轮播');return;
    }
    if(message.type==='playing'||message.type==='MutePlay'){
      if(!this.enabled||document.hidden||!this.dashboard?.live||stale(this.dashboard,this.failed)){this.stop();return;}
      clearTimeout(this.startTimer);this.command('changeVolume',{volume:0});this.loading=false;this.blocked=false;this.active=true;
      document.body.dataset.media='playing';this.label('直播背景 · 静音直连');this.toggle.hidden=false;this.retry.hidden=true;
    }else if(message.type==='NotAutoPlay'){
      clearTimeout(this.startTimer);this.loading=false;this.active=false;this.blocked=true;
      document.body.dataset.media='wallpaper';this.toggle.hidden=true;this.label('轻触播放 · 浏览器限制自动播放');this.showRetry('播放静音直播背景');
    }else if(message.type==='paused'&&this.active){
      this.fail('直播背景已暂停');
    }
  }
  stop(){
    clearTimeout(this.startTimer);if(this.frame.getAttribute('src'))this.command('play',false);this.active=false;this.loading=false;
    this.frame.removeAttribute('src');document.body.dataset.media='wallpaper';this.toggle.hidden=true;this.retry.hidden=true;
  }
  fail(message){this.stop();this.blocked=true;this.label(message);this.showRetry('重试直播背景');}
  update(d,failed=false,force=false){
    this.dashboard=d;this.failed=failed;
    document.getElementById('mediaControls').hidden=!d?.live||Boolean(stale(d,failed));
    if(!d||stale(d,failed)||!d.live){
      this.stop();
      this.blocked=false;this.label(d?.live?'等待核验 · 静谧背景':'静谧背景 · 等待开播');return;
    }
    if(!this.enabled){this.label('直播背景已暂停');this.showRetry('恢复直播背景');return;}
    if(document.hidden||this.active||this.loading||(!force&&this.blocked))return;
    this.connecting();this.frame.src=PLAYER_URL.href;
  }
  info(){const size=coverPlayer(innerWidth,innerHeight);return {playing:document.body.dataset.media==='playing',width:Math.round(size.width),height:Math.round(size.height),muted:true,status:this.status.textContent};}
}

