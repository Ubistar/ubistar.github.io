export function attachModuleInteractions(root,{open,toast=()=>{},setTimer=setTimeout,clearTimer=clearTimeout}){
  let press=null,suppressUntil=0;
  const cancel=()=>{if(!press)return;clearTimer(press.timer);press.node.classList.remove('is-pressing');press=null;};
  const find=target=>target.closest?.('[data-module]');
  const nested=target=>target.closest?.('a,input,select,button:not([data-module])');
  root.addEventListener('pointerdown',e=>{
    const node=find(e.target);if(!node||nested(e.target)||e.button>0||e.pointerType==='mouse')return;
    cancel();const held={node,x:e.clientX,y:e.clientY,id:e.pointerId,timer:null};press=held;node.classList.add('is-pressing');
    held.timer=setTimer(()=>{if(press!==held)return;node.classList.remove('is-pressing');suppressUntil=Date.now()+900;press=null;open(node);},430);
  },{passive:true});
  root.addEventListener('pointermove',e=>{if(press&&(Math.hypot(e.clientX-press.x,e.clientY-press.y)>10))cancel();},{passive:true});
  root.addEventListener('pointerup',cancel,{passive:true});root.addEventListener('pointercancel',cancel,{passive:true});
  root.addEventListener('scroll',cancel,{passive:true,capture:true});
  root.addEventListener('contextmenu',e=>{if(find(e.target)){e.preventDefault();}});
  root.addEventListener('click',e=>{const node=find(e.target);if(!node||nested(e.target))return;if(Date.now()<suppressUntil){e.preventDefault();return;}if(e.pointerType==='touch'){toast();return;}open(node);});
  root.addEventListener('keydown',e=>{const node=find(e.target);if(node&&e.target===node&&(e.key==='Enter'||e.key===' ')){e.preventDefault();cancel();open(node);}});
  return cancel;
}
// A damped mass-spring response, sampled ahead of time for compositor animations.
// No layout reads, map generation or JavaScript animation loop runs per frame.
function springFrames(duration,closing=false){
  const z=closing?.96:.84,w=closing?21:15.5,d=w*Math.sqrt(1-z*z),frames=[];
  for(let i=0;i<=72;i++){const t=i/72*duration/1000,p=i===72?1:1-Math.exp(-z*w*t)*(Math.cos(d*t)+z/Math.sqrt(1-z*z)*Math.sin(d*t));frames.push({offset:i/72,p});}
  return frames;
}
const smooth=(from,to,x)=>{const p=Math.max(0,Math.min(1,(x-from)/(to-from)));return p*p*(3-2*p);};
function cornerRadii(node,rect){
  const style=getComputedStyle(node),sx=rect.width/node.offsetWidth,sy=rect.height/node.offsetHeight;
  return ['borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius'].map(key=>{
    const pair=style[key].split(/\s+/),horizontal=pair[0],vertical=pair[1]||horizontal;
    const x=horizontal.endsWith('%')?parseFloat(horizontal)*rect.width/100:parseFloat(horizontal)*sx;
    const y=vertical.endsWith('%')?parseFloat(vertical)*rect.height/100:parseFloat(vertical)*sy;
    return {x:Math.min(rect.width/2,x||0),y:Math.min(rect.height/2,y||0)};
  });
}
function scaledRadii(from,to,p,sx,sy){
  // Counter-scale each corner so its visible radius matches the source/target.
  const r=from.map((v,i)=>({x:v.x+(to[i].x-v.x)*p,y:v.y+(to[i].y-v.y)*p}));
  return r.map(v=>`${Math.max(0,v.x/sx)}px`).join(' ')+' / '+r.map(v=>`${Math.max(0,v.y/sy)}px`).join(' ');
}
// Animate the glass independently of the content. The transition never copies pixels
// from the wallpaper or video. Reversing on an early close reuses the current pose.
export class ModuleDialog {
  constructor(dialog, panel, close) {
    this.dialog = dialog;
    this.panel = panel;
    this.reduce = matchMedia('(prefers-reduced-motion: reduce)');
    this.scrim = document.createElement('div');
    this.scrim.className = 'scrim';
    dialog.prepend(this.scrim);
    close.addEventListener('click', () => this.close());
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.close(); });
    this.scrim.addEventListener('click', () => this.close());
    this.animations = [];
  }

  replaceContent(html) {
    if (this.motion) this.nextContent = html;
    else this.panel.querySelector('.detail-content').innerHTML = html;
  }

  show(node) {
    if (this.dialog.open) return;
    this.source = node;
    this.panel.classList.remove('recovering');
    this.previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    this.dialog.showModal();
    this.panel.querySelector('.detail-scroll').scrollTop = 0;
    this.run(false);
  }

  close() {
    if (!this.dialog.open || this.closing) return this.motion;
    this.closing = true;
    if (this.motion) {
      for (const anim of this.animations) anim.reverse();
      return this.motion;
    }
    return this.run(true);
  }

  finish() {
    this.animations.forEach(a => a.cancel());
    this.animations.length = 0;
    this.surface?.remove();
    this.copy?.remove();
    this.motion = null;
    this.dialog.classList.remove('in-motion');
    if (this.closing) {
      this.dialog.close();
      document.documentElement.style.overflow = this.previousOverflow;
      this.source.classList.remove('lifted');
      this.source.focus({preventScroll:true});
      this.closing = false;
    } else if (this.nextContent != null) {
      this.replaceContent(this.nextContent);
    }
    if (!this.reduce.matches && document.body.dataset.lite !== 'true') {
      const surface = this.dialog.open ? this.panel : this.source;
      surface.classList.add('recovering');
      surface.addEventListener('animationend',()=>surface.classList.remove('recovering'),{once:true});
    }
    this.nextContent = null;
  }

  run(back) {
    const {panel, dialog, source} = this;
    const a = source.getBoundingClientRect(), b = panel.getBoundingClientRect();
    if (this.reduce.matches || document.body.dataset.lite === 'true' ||
        !source.animate || !a.width || !a.height || a.bottom < 0 || a.top > innerHeight) {
      this.finish();
      return;
    }
    const dx = a.x + a.width/2 - b.x - b.width/2;
    const dy = a.y + a.height/2 - b.y - b.height/2;
    const start = cornerRadii(source,a), end = cornerRadii(panel,b);
    const create = (element,box,kind) => {
      element.classList.add(kind);
      element.setAttribute('aria-hidden','true');
      element.inert = true;
      Object.assign(element.style, {
        left:box.x+'px',top:box.y+'px',width:box.width+'px',height:box.height+'px',
        minHeight:'0',maxHeight:'none',margin:'0'
      });
      dialog.append(element);
      return element;
    };
    this.surface = create(document.createElement('div'),b,'motion-shell');
    const copy = source.cloneNode(true);
    copy.removeAttribute('data-module');
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    copy.classList.remove('lifted','is-pressing','recovering');
    this.copy = create(copy,a,'copy');
    source.classList.remove('recovering');
    source.classList.add('lifted');
    dialog.classList.add('in-motion');

    const duration = back ? 385 : 505;
    const frames = springFrames(duration,back);
    const animate = (el,pose) => {
      const anim = el.animate(frames.map(({p,offset}) => ({offset,...pose(back?1-p:p)})),
        {duration,fill:'both',easing:'linear'});
      this.animations.push(anim);
      return anim;
    };
    const move = (x,y) => 'translate3d('+x+'px,'+y+'px,0)';
    animate(this.scrim, p => ({opacity:Math.max(0,Math.min(1,p))}));
    animate(this.surface,p => {
      const sx = a.width/b.width*(1-p)+p, sy = a.height/b.height*(1-p)+p;
      return {
        transform: move(dx*(1-p),dy*(1-p))+' scale('+sx+','+sy+')',
        borderRadius:scaledRadii(start,end,p,sx,sy)
      };
    });
    animate(this.copy,p => ({
      transform:move(-dx*p,-dy*p),opacity:1-smooth(.24,.77,p)
    }));
    const last = animate(panel,p => ({
      transform:move(dx*(1-p)*.34,dy*(1-p)*.34),opacity:smooth(.68,.99,p)
    }));
    this.motion = last.finished.then(() => this.finish(),() => this.finish());
    return this.motion;
  }
}
