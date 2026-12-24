import {normalize, current, dateCN, clock, time, hasNumber, pad, createClient, verdict, esc, stale} from './lib/data.js?v=4';
import {attachModuleInteractions, ModuleDialog} from './lib/interaction.js?v=4.0.1';
import {LiveBackground} from './lib/media.js?v=4';
import {reports, historyRows, detail, trend, lastWeek, count, ratio} from './lib/views.js?v=4';

const $ = id => document.getElementById(id);
const client = createClient();
const media = new LiveBackground($('livePlayer'));
const dialog = $('dialog');
const modal = new ModuleDialog(dialog,$('panel'),$('close'));
const body = document.body.dataset;
const cacheKey = 'liwai-observatory-v3';
const state = {data:null, failed:false, busy:false, view:'overview', period:30};
const archive = {page:1, pages:1, limit:10, items:[], from:'', to:''};
const dayFormat = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric',weekday:'long'});
const read = name => { try { return localStorage.getItem(name); } catch { return null; } };
const save = (key,value) => { try { localStorage.setItem(key,value); } catch {} };
const message = error => error.name==='AbortError'?'连接超时，请重试':error.message;
function text(id,value) {
  const node=$(id);
  if (node.textContent!==value) node.textContent=value;
}
function notice(value='') {
  text('message',value);
  $('notice').hidden=!value;
}
function minutes(id,n) {
  const el=$(id), value=hasNumber(n)?Math.floor(n/60):null;
  if(el.dataset.minutes===String(value)) return;
  el.dataset.minutes=String(value);
  el.innerHTML=value===null?'—':`${Math.floor(value/60)}<small>时</small>${pad(value%60)}<small>分</small>`;
}
function metric(id,n,unit) {
  const value=hasNumber(n)?`${count(n)}<small>${unit}</small>`:'—';
  if($(id).innerHTML!==value) $(id).innerHTML=value;
}
function tick(now=Date.now()) {
  const d=state.data;
  if (!d || document.hidden) return;
  if (body.fresh==='yes' && stale(d,state.failed,now)) {
    render();
    return;
  }
  if (state.view!=='overview' && !dialog.open) return;
  const c=current(d,state.failed,now);
  const value=hasNumber(c.status)?clock(c.status):'—';
  if(state.view==='overview' && $('restore').hidden) {
    text('timer',value);
    if ($('timer').dataset.digits!==String(value.length)) $('timer').dataset.digits=value.length;
    minutes('liveTime',c.live);
    minutes('lazyTime',c.lazy);
    text('lazyShare','未开播占比 '+ratio(c.lazy,c.live));
  }
  if(dialog.open && state.detail?.key==='status') {
    const timer=dialog.querySelector('[data-clock]');
    if (timer && timer.textContent!==value) timer.textContent=value;
  }
}

function render() {
  const d=state.data;
  const frozen=stale(d,state.failed);
  const live=d.live&&!frozen;
  body.fresh=frozen?'no':'yes';
  body.live=live?'yes':'no';
  $('health').disabled=false;
  text('connection',frozen?'等待更新':'监测正常');
  text('checked',`${frozen?time(d.lastCheckedAt,true):time(d.lastCheckedAt)} 核验`);
  text('statusText',frozen?'等待核验':live?'正在直播':'暂未开播');
  $('statusIcon').setAttribute('href',live?'#radio':frozen?'#reload':'#moon');
  text('timerLabel',frozen?(d.live?'上次开播计时':'上次未开播计时'):live?'本场已开播':'连续未开播');
  text('roomTitle',d.room?.title||'蠡歪的直播间');
  const art=d.live?'./art/live.webp':'./art/rest.webp';
  if ($('cat').getAttribute('src')!==art) $('cat').src=art;
  $('cat').hidden=false;
  text('sessions','今日共 '+count(d.today.sessionCount,' 场直播'));
  metric('attendance',d.week.attendanceRate,'%');
  metric('streak',d.streakDays,'天');
  text('activeDays','本周开播 '+count(d.week.activeDays,' 天'));
  text('streakNote',d.streakDays>0?'等待煮啵回归':d.today.liveSeconds>0?'今天已出勤':'连续无开播记录');
  const v=verdict(d.today,live);
  text('rating',v.title);
  text('note',v.copy);
  text('archive',`历史档案 · ${d.historyTotal} 天`);
  const days=lastWeek(d);
  const signature=days.map(x=>[x.date,x.liveSeconds,x.lazySeconds,x.reconstructed].join('/')).join(',');
  if (state.chart!==signature) {
    $('weekly').innerHTML=trend(days);
    state.chart=signature;
  }
  if (!state.failed) {
    notice(frozen?`监测已过期，以下为 ${d.today.date} 的最后记录。计时已暂停。`:
      d.today.date!==dateCN()?'等待新一天的记录，今日统计暂时停留在 '+d.today.date+'。':'');
  }
  tick();
  media.update(d,state.failed);
  if (dialog.open && ['status','health','verdict','attendance','streak','week','todaylive','todaylazy'].includes(state.detail?.key)) {
    renderDetail();
  }
}

async function overview(force=false) {
  if(state.busy || document.hidden) return;
  state.busy=$('refresh').disabled=true;
  try {
    const raw=await client.get('overview',{force,ttl:45000});
    if(!(raw.archiveVersion>=2)) throw Error('数据接口正在更新');
    state.data=normalize(raw);
    state.failed=false;
    save(cacheKey,JSON.stringify(state.data));
  } catch(e) {
    state.failed=true;
    notice(message(e)+(state.data?'。已暂停计时，保留最近记录。':'。稍后将自动重试。'));
    if(!state.data) text('connection','连接失败');
  } finally {
    state.busy=$('refresh').disabled=false;
  }
  if (state.data) render();
}

async function insights(days,force=false) {
  const data=await client.get(`insights?days=${days}`,{force});
  if (!Array.isArray(data.items)||data.items.length>days||data.days!==days||!data.from||!data.allTime)
    throw Error('报告数据不完整');
  return data;
}
let reportSequence=0;
async function loadReports(force=false) {
  const seq=++reportSequence, period=state.period;
  const grid=$('reportGrid');
  if(!state.report || state.report.days!==period) grid.innerHTML='<p class="glass empty">正在读取报告…</p>';
  try {
    const data=await insights(period,force);
    if(seq!==reportSequence) return;
    if(state.report!==data || !grid.querySelector('.card')) grid.innerHTML=reports(data);
    state.report=data;
  } catch(e) {
    if(seq===reportSequence) grid.innerHTML=`<p class="glass empty">${esc(message(e))}　<button data-action="reports">重新读取</button></p>`;
  }
}

function pager() {
  $('prev').disabled=archive.loading||archive.page<=1;
  $('next').disabled=archive.loading||archive.page>=archive.pages;
  text('page',archive.page+' / '+archive.pages);
}
function historyMessage(s='') {
  $('historyMessage').hidden=!s;
  text('historyMessage',s);
}
async function loadHistory(force=false) {
  archive.controller?.abort();
  const controller=archive.controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),12000);
  const {page,limit,from,to}=archive;
  const params=new URLSearchParams({page,limit});
  if(from) params.set('from',from);
  if(to) params.set('to',to);
  archive.loading=true;
  pager();
  historyMessage();
  $('rows').innerHTML='<p class="empty">正在读取记录…</p>';
  try {
    const data=await client.get('history?'+params,{force,signal:controller.signal});
    if(controller!==archive.controller) return;
    if (!Array.isArray(data.items)||data.items.length>limit||!Number.isInteger(data.pages)||!Number.isInteger(data.total))
      throw Error('历史数据不完整');
    archive.pages=Math.max(1,data.pages);
    if(page>archive.pages) {
      archive.page=archive.pages;
      return loadHistory(force);
    }
    archive.items=data.items;
    $('rows').innerHTML=historyRows(archive.items);
    text('total',data.total+' 天记录');
    text('range',data.total?`第 ${(page-1)*limit+1}–${Math.min(page*limit,data.total)} 条，共 ${data.total} 条`:'暂无记录');
    if(data.stale) historyMessage('同步有延迟，以下为已保存记录。');
  } catch(e) {
    if(controller===archive.controller) {
      historyMessage(message(e));
      $('rows').innerHTML='<p class="empty"><button data-action="retry-history">重新读取台账</button></p>';
      text('range','等待重新查询');
      text('total','');
    }
  } finally {
    clearTimeout(timeout);
    if(controller===archive.controller) {archive.loading=false;pager();}
  }
}
$('filters').addEventListener('submit',event=>{
  event.preventDefault();
  const from=$('from').value, to=$('to').value;
  if(from && to && from>to) return historyMessage('起始日期不能晚于结束日期。');
  Object.assign(archive,{from,to,page:1});
  loadHistory(true);
});
$('filters').addEventListener('reset',()=>{
  Object.assign(archive,{page:1,limit:10,from:'',to:''});
  loadHistory();
});
$('limit').onchange=()=>{archive.limit=Number($('limit').value);archive.page=1;loadHistory();};
function turnPage(delta) {
  if(archive.loading || archive.page+delta<1 || archive.page+delta>archive.pages) return;
  archive.page+=delta;
  loadHistory();
  $('filters').scrollIntoView({block:'start'});
}
$('prev').onclick=()=>turnPage(-1);
$('next').onclick=()=>turnPage(1);

const titles={
  status:'直播间状态',todaylive:'今日开播',todaylazy:'今日摸鱼',attendance:'本周出勤',
  streak:'连续缺席',week:'本周报告与七日时长',verdict:'今日手记',health:'监测详情',archive:'历史档案',
  trend:'开播趋势',share:'开播时间占比',distribution:'每日开播时长分布',records:'开播时长排行',calendar:'出勤日历'
};
function renderDetail() {
  const {key,day,info}=state.detail;
  const data=state.data, c=data?current(data,state.failed):null;
  modal.replaceContent(detail(key,{data,c,day,media,info}));
}
async function archiveDetail(force=false) {
  const target=state.detail;
  try {
    target.info=await insights(90,force);
    if(dialog.open && target===state.detail) renderDetail();
  } catch(e) {
    if(dialog.open && target===state.detail)
      modal.replaceContent(`<p>${esc(message(e))}　<button data-action="retry-detail">重试</button></p>`);
  }
}
function open(node) {
  if(dialog.open || !node?.isConnected) return;
  const key=node.dataset.module, day=key==='day'?archive.items[node.dataset.index]:null;
  if (!state.data && key!=='archive' && key!=='day' && !node.closest('#reports')) {
    overview(true);return;
  }
  state.detail={key,day,info:state.report};
  text('detailTitle',day?day.date+(day.reconstructed?' · 历史重算':' · 当日记录'):titles[key]);
  if (key==='archive') {
    text('content','正在读取历史档案…');
    archiveDetail();
  } else renderDetail();
  modal.show(node);
}
let tip;
attachModuleInteractions(document,{open,toast:()=>{
  $('toast').hidden=false;
  clearTimeout(tip);
  tip=setTimeout(()=>$('toast').hidden=true,1500);
}});
dialog.addEventListener('close',()=>{if(!dialog.open) state.detail=null;});

function syncView(force=false) {
  if(state.view==='reports') loadReports(force);
  if(state.view==='history') loadHistory(force);
}
async function navigate() {
  if (dialog.open) await modal.close();
  const hash=location.hash.slice(1);
  if(hash==='main') { $('main').focus(); return; }
  state.view=['history','reports'].includes(hash)?hash:'overview';
  document.querySelectorAll('.view').forEach(el=>el.hidden=el.id!=='view-'+state.view);
  document.querySelectorAll('.tabs a').forEach(el=>{
    if(el.hash==='#'+state.view) el.setAttribute('aria-current','page');
    else el.removeAttribute('aria-current');
  });
  scrollTo(0,0);
  syncView();
  tick();
}
window.addEventListener('hashchange',navigate);
document.querySelector('.skip').onclick=event=>{
  event.preventDefault();
  $('main').focus();
};
document.addEventListener('click',async event=>{
  const period=event.target.closest('[data-days]');
  if(period && state.period!==Number(period.dataset.days)) {
    state.period=Number(period.dataset.days);
    document.querySelectorAll('[data-days]').forEach(el=>el.setAttribute('aria-pressed',String(el===period)));
    loadReports();
  }
  const action=event.target.closest('[data-action]')?.dataset.action;
  if(action==='retry-detail') archiveDetail(true);
  if(action==='reports') loadReports(true);
  if(action==='retry-history') loadHistory(true);
  if(action==='history') {await modal.close();location.hash='history';}
  if(action==='reconnect') {
    media.enabled=true;
    media.stop();
    media.update(state.data,state.failed,true);
    modal.close();
  }
});
$('refresh').onclick=()=>{overview(true);syncView(true);};
$('retry').onclick=()=>overview(true);
function focusScene(on) {
  document.body.classList.toggle('clear',on);
  $('shell').inert=on;
  $('restore').hidden=!on;
  $(on?'restore':'hide').focus({preventScroll:true});
  if(!on) tick();
}
$('hide').onclick=()=>focusScene(true);
$('restore').onclick=()=>focusScene(false);
window.addEventListener('keydown',e=>{if(e.key==='Escape' && !$('restore').hidden) focusScene(false);});
function lite(on) {
  body.lite=String(on);
  $('perf').setAttribute('aria-pressed',String(on));
}
lite(read('liwai-lite')==='true');
$('perf').onclick=()=>{lite(body.lite!=='true');save('liwai-lite',body.lite);};
if (matchMedia('(pointer:coarse)').matches) text('hint','长按卡片查看详情');

let secondTimer, refreshTimer;
function schedule() {
  clearInterval(secondTimer);
  clearInterval(refreshTimer);
  if(document.hidden) return;
  const refresh=()=>{
    text('today',dayFormat.format(Date.now()).replace('星期','  星期'));
    overview();
    if (state.view==='reports' && !dialog.open) loadReports();
  };
  refresh();
  tick();
  secondTimer=setInterval(()=>tick(),1000);
  refreshTimer=setInterval(refresh,60000);
}
document.addEventListener('visibilitychange',()=>{
  schedule();
  if(!document.hidden && !dialog.open && state.view==='history') loadHistory();
});
try {
  const saved=read(cacheKey)||read('liwai-overview-v2');
  if(saved) state.data=normalize(JSON.parse(saved));
} catch {}
if(state.data) {
  state.failed=true;
  render();
  notice('正在核验最近记录…');
}
navigate();
schedule();
