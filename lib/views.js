import {hasNumber, esc, duration, dateCN, time, summarize, verdict, clock, pad} from './data.js?v=4';

export const icon = id => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const more = '<svg class="more" aria-hidden="true"><use href="#expand"/></svg>';
export const count = (n,unit='') => hasNumber(n) ? n.toLocaleString('zh-CN')+unit : '—';
const hours = n => hasNumber(n) ? (n/3600).toFixed(1) : '—';
export const ratio = (a,b) => hasNumber(a) && hasNumber(b) && a+b ? (a*100/(a+b)).toFixed(1)+'%' : '—';
const dayAt = (date,n) => new Date(Date.parse(date)+86400000*n).toISOString().slice(0,10);
const span = (items,from,n) => {
  const saved = new Map(items.map(day => [day.date, day]));
  return Array.from({length:n},(_,i) => {
    const date = dayAt(from,i);
    return saved.get(date) || {date};
  });
};
const dates = info => span(info.items,info.from,info.days);
export const lastWeek = data => span([...data.history,data.today],dayAt(data.today.date,-6),7);
const label = d => d.date === dateCN() ? '今天' : d.date.slice(5).replace('-','/');
const describe = d => `${d.date} · ${hasNumber(d.liveSeconds)?'开播 '+duration(d.liveSeconds)+' · 未开播 '+duration(d.lazySeconds):'暂无记录'}${d.reconstructed?' · 历史重算':''}`;

// Each missing date breaks the line. Horizontal tangents keep the curve between
// adjacent samples. Labels stay in HTML so the chart never stretches type.
export function trend(days) {
  if (!days.some(d => hasNumber(d.liveSeconds))) return '<p class="empty">暂无趋势记录</p>';
  const max = Math.max(4,Math.ceil(Math.max(...days.map(d => d.liveSeconds || 0))/14400)*4);
  const points = days.map((d,i) => ({
    d,x:1000*i/(days.length-1),y:100-(d.liveSeconds||0)/36/max
  }));
  const segments = [];
  let line = null;
  for (const p of points) {
    if (!hasNumber(p.d.liveSeconds)) { line=null; continue; }
    if (!line) { line=[]; segments.push(line); }
    line.push(p);
  }
  const paths = segments.map(group => {
    const start = group[0], end = group.at(-1);
    let path = `M${start.x},${start.y}`;
    group.slice(1).forEach(({x,y},i) => {
      const mid=(group[i].x+x)/2;
      path+=days.length>7?` L${x},${y}`:` C${mid},${group[i].y} ${mid},${y} ${x},${y}`;
    });
    return `<path d="${path} V100 H${start.x}Z" fill="url(#area)" stroke="none"/>
      <path d="${path}" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="2.7"/>`;
  }).join('');
  const interval = Math.ceil((points.length-1)/6);
  const columns = points.map(({d,x,y},i) => {
    const showLabel = i===points.length-1 || (i%interval===0 && points.length-1-i>=interval*.65);
    const known = hasNumber(d.liveSeconds);
    const summary = esc(describe(d));
    return `<div class="point ${x<300?'start':x>700?'end':''} ${known?'':'missing'}" style="left:${x/10}%;--y:${y}%;--width:${100/(points.length-1)}%" role="img" aria-label="${summary}">
        ${known && (days.length<=30 || i===points.length-1 || days.length===90 && (!hasNumber(days[i-1]?.liveSeconds)||!hasNumber(days[i+1]?.liveSeconds)))?'<i></i>':''}
        ${showLabel?`<span>${label(d)}</span>`:''}
        <b>${esc(d.date.slice(5))}　${known?duration(d.liveSeconds):'缺失'}${d.reconstructed?' · 重算':''}</b>
      </div>`;
  }).join('');
  return `<div class="chart">
    ${[0,1,2,3,4].map(i => `<div class="rule" style="top:${i*25}%"><span>${max*(4-i)/4}h</span></div>`).join('')}
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>${columns}
  </div>`;
}

function weekly(d) {
  return `<h3>近七日时长</h3><div class="slices">${lastWeek(d).map(day => {
    const {liveSeconds:l,lazySeconds:m}=day;
    const known=hasNumber(l)&&hasNumber(m);
    const scale=Math.max(86400,l+m);
    return `<div title="${esc(describe(day))}"><span>${label(day)}</span><div class="track">${known?
      `<i style="width:${l/scale*100}%"></i><i style="width:${m/scale*100}%"></i>`:''}</div>
      <span>${known?hours(l)+' / '+hours(m)+' h':'缺失'}</span></div>`;
  }).join('')}</div><p class="note">青色为开播，紫色为未开播。空白部分没有记录。</p>`;
}

function calendar(info) {
  const items=dates(info);
  return `<div class="heat" style="--cols:${items.length===90?15:items.length===30?10:7}">
    ${items.map(d=>`<span role="img" aria-label="${esc(describe(d))}" title="${esc(describe(d))}" style="--alpha:${hasNumber(d.liveSeconds)?(d.liveSeconds?Math.min(1,.25+d.liveSeconds/42000):.1):0}">${hasNumber(d.liveSeconds)?'':'–'}</span>`).join('')}
    </div><div class="caption">颜色越亮，开播越久。短横线表示缺失。</div>`;
}

function distribution(summary) {
  const peak=Math.max(1,...summary.distribution);
  const names=['未开播','不足 1 小时','1–4 小时','4–8 小时','8 小时及以上'];
  return `<div class="slices">${summary.distribution.map((n,i) => `<div>
    <span>${names[i]}</span><div class="track"><i style="width:${100*n/peak}%"></i></div><span>${n} 天</span></div>`).join('')}</div>`;
}

function card(key,symbol,title,body,style='') {
  return `<article class="glass card ${style}" role="button" tabindex="0" data-module="${key}" aria-haspopup="dialog" aria-label="查看${title}详情">
    <div class="head">${icon(symbol)}${title}${more}</div>${body}</article>`;
}

export function reports(info) {
  const s=summarize(info.items);
  const metric=(value,unit,note)=>`<div class="value">${value}<small>${unit}</small></div><p class="caption">${note}</p>`;
  return (info.stale?'<p class="notice glass">同步有延迟，以下为已保存记录。</p>':'') +
    card('trend','video','累计开播',metric(s.known?hours(s.live):'—','小时',`${s.active} 天有开播记录`),'metric aqua')+
    card('share','chart','开播时间占比',metric(s.live+s.lazy?s.share.toFixed(1):'—','%',`已记录 ${s.known} / ${info.days} 天`),'metric lilac')+
    card('records','week','完整日日均',metric(hours(s.average),'小时',`${s.closed} 个已结束日期`),'metric gold')+
    card('trend','trend','开播趋势',`<p class="caption">${esc(info.from)} 至 ${esc(info.to)}</p>${trend(dates(info))}`,'wide aqua')+
    card('distribution','chart','每日开播时长分布',distribution(s),'lilac')+
    card('calendar','calendar','出勤日历',calendar(info),'wide gold')+
    card('records','radio','最长开播日',metric(s.best?hours(s.best.liveSeconds):'—','小时',esc(s.best?.date || '暂无完整记录'))+`<span class="read">查看前五名 ${icon('chev')}</span>`,'rose');
}

export function historyRows(items) {
  return items.map((d,i) => `<button class="row" data-module="day" data-index="${i}" aria-haspopup="dialog">
    <span>${esc(d.date)}<small>${d.reconstructed?'历史重算':d.isToday?'今日':esc(d.rating||'当日记录')}</small></span>
    <span>${duration(d.liveSeconds)}</span><span>${duration(d.lazySeconds)}</span>
    <span>${time(d.firstLiveAt)}</span><span>${count(d.sessionCount)}</span>${icon('chev')}</button>`).join('')||
    '<p class="empty">所选日期范围内暂无记录</p>';
}

function stats(entries) {
  return `<dl>${entries.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}
const note='<p class="note">统计仅覆盖保存的记录，历史重算无法补回未监测到的场次。</p>';
const report=copy=>copy?`<p class="quote">${esc(copy)}</p>`:'';
function dayDetail(day) {
  const {liveSeconds:l,lazySeconds:m}=day;
  return stats([['开播时长',duration(l)],['未开播时长',duration(m)],['开播占比',ratio(l,m)],
      ['场次',count(day.sessionCount)],['首次开播',time(day.firstLiveAt)],['最后开播记录',time(day.lastLiveAt)],
      ['记录日期',day.date],['统计来源',day.reconstructed?'历史重算':'监测快照'],
      ['已记录时间',duration(day.monitoredSeconds??(hasNumber(l)&&hasNumber(m)?l+m:null))]]) +
    report(day.report||verdict(day).copy);
}

export function detail(key,{data:d,c,day,media,info}) {
  if (key==='day') return dayDetail(day)+note;
  if (key==='health') return stats([
    ['监测状态',c.frozen?'等待更新':'正常'],['最近检查',time(d.lastCheckedAt,true)],['最近成功',time(d.lastSuccessAt,true)],
    ['云端接收',time(d.snapshotSavedAt,true)],['累计检查',count(d.checkCount)],['累计错误',count(d.errorCount)],
    ['历史归档',count(d.historyTotal,' 天')],['开始观察',d.launchAt?dateCN(d.launchAt):'—']
  ])+'<p>每分钟刷新一次。监测超过三分钟未更新或网络中断时，计时暂停。</p>'+note;
  if (key==='status') {
    const video=media.info();
    return `<div class="detail-clock" data-clock>${hasNumber(c.status)?clock(c.status):'—'}</div>`+
      stats([['最近状态',d.live?'直播中':'未开播'],['开始时间',time(d.statusSince,true)],['最近核验',time(d.lastCheckedAt,true)],
        ['今日开播',duration(c.live)],['今日摸鱼',duration(c.lazy)],['今日场次',count(d.today.sessionCount)]])+
      `<h3>${esc(d.room?.title||'蠡歪的直播间')}</h3><p>房间号 1863473244 · ${esc(video.status)}</p>
      <p class="note">访客浏览器直连 B 站官方播放器，静音居中裁剪。${video.playing?video.width+' × '+video.height:''}</p>
      <div class="detail-actions"><a href="https://live.bilibili.com/1863473244" target="_blank" rel="noopener noreferrer">去直播间</a>
      ${d.live&&!c.frozen?'<button data-action="reconnect">重新连接直播背景</button>':''}</div>`;
  }
  if (['verdict','todaylive','todaylazy'].includes(key)) {
    const today={...d.today,liveSeconds:c.live,lazySeconds:c.lazy,monitoredSeconds:c.live!=null&&c.lazy!=null?c.live+c.lazy:d.today.monitoredSeconds};
    return dayDetail(today)+(key==='verdict'?'<h3>本周报告</h3>'+report(d.week.report):weekly(d))+note;
  }
  if (key==='streak') return stats([['连续无开播记录',count(d.streakDays,' 天')]])+weekly(d)+note;
  if (key==='week'||key==='attendance') {
    const w=d.week;
    return stats([['本周开播',duration(w.liveSeconds)],['本周未开播',duration(w.lazySeconds)],
      ['开播时间占比',count(w.attendanceRate,'%')],['有开播记录',count(w.activeDays,' 天')],['周起始',w.weekStart||'—'],['统计截至',d.today.date]])+
      report(w.report)+weekly(d)+note;
  }

  const s=summarize(info.items);
  if (key==='archive') {
    const a=info.allTime;
    return stats([['已归档',count(a.days,' 天')],['最早记录',a.firstDate],['最近记录',a.lastDate],
      ['累计开播',duration(a.liveSeconds)],['有开播记录',count(a.activeDays,' 天')],['近 90 天重算',count(s.reconstructed,' 天')]])+
      '<h3>最近 90 天</h3>'+calendar(info)+'<div class="detail-actions"><button data-action="history">查看历史台账</button></div>'+note;
  }
  const totals=stats([['累计开播',s.known?duration(s.live):'—'],['累计未开播',s.known?duration(s.lazy):'—'],
    ['开播时间占比',ratio(s.live,s.lazy)],['完整日日均',duration(s.average)],['有开播记录',count(s.active,' 天')],['已记录',count(s.known,' 天')]]);
  if (key==='calendar') return calendar(info)+totals+'<h3>每日开播</h3>'+stats(dates(info).reverse().map(d=>[d.date,duration(d.liveSeconds)]))+note;
  if (key==='records') {
    const top=info.items.filter(d=>!d.isToday&&hasNumber(d.liveSeconds)&&hasNumber(d.lazySeconds))
      .sort((a,b)=>b.liveSeconds-a.liveSeconds).slice(0,5);
    return '<h3>开播时长前五名</h3>'+stats(top.map((d,i)=>[pad(i+1)+' · '+d.date,duration(d.liveSeconds)]))+
      '<p class="note">仅计入已结束日期，今日不参与排名。</p>'+distribution(s)+note;
  }
  return `<p>${esc(info.from)} 至 ${esc(info.to)}</p>`+totals+
    (key==='distribution'?'':trend(dates(info)))+'<h3>已结束日期的开播时长分布</h3>'+distribution(s)+note;
}
