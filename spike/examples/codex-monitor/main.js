const phases = {
  Running: ['运行中', 'running', '#57E5AE'], Completed: ['已完成', 'succeeded', '#8BBFFF'],
  Aborted: ['已中止', 'paused', '#FFB775'], Unknown: ['状态未知', 'idle', '#FFCA72']
};

const blue = '#68B6FF', muted = '#A9BDD6', white = '#F3F8FF';
function clean(s) {
  let value = '';
  for (const c of String(s || '')) {
    const n = c.charCodeAt(0);
    value += n < 32 || (n >= 127 && n <= 159) ? ' ' : c;
    if (value.length >= 40) break;
  }
  return value.trim();
}
const number = n => String(+n.toFixed(4));
const text = (s,x,y,size,fill,width,weight=400,align='left') =>
  ({text:s,at:[x,y],size,fill,weight,align,max_width:width,lines:1});
const line = (x,y,w) => ({line:[x,y,x+w,y],stroke:'#FFFFFF1A',width:1});
const card = (y,h) => ({rect:[1,y,385,h],r:14,stroke:'#FFFFFF20',width:1,fill:'#20202099'});

function resetTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const d = new Date(seconds * 1000);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = n => ('0'+n).slice(-2);
  return `${d.getMonth()+1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())} 重置`;
}

function dailyReset(now, offsetMinutes) {
  const localMillis = now + offsetMinutes * 60000;
  const millisIntoDay = ((localMillis % 86400000) + 86400000) % 86400000;
  const minutes = Math.ceil((86400000 - millisIntoDay) / 60000);
  const pad = n => String(n).padStart(2,'0');
  return `${pad(Math.floor(minutes / 60))}小时${pad(minutes % 60)}分后重置`;
}

function quota(account, now, offsetMinutes) {
  const reasons = {paused:'已暂停', unavailable:'暂不可用', pending:'等待刷新', stale:'数据已过期'};
  const name = clean(account.name || account.provider) || 'AI 额度';
  const snap = account.snapshot;
  if (account.stale || account.reason || !snap) return [{name,value:reasons[account.reason] || '暂不可用',warn:true}];
  const windows = (snap.windows || []).concat(snap.extra || []);
  const rows = [];
  function add(a,w) {
    const label = clean(a.label || w?.label);
    const title = label && label !== name ? name + ' · ' + label : name;
    if (a.unlimited) return rows.push({name:title,value:'不限量'});
    const daily = w?.seconds === 86400 || /每日|今日|今天|daily|1d/i.test(label);
    const used = !Number.isFinite(a.remaining) && Number.isFinite(a.used);
    const amount = used ? a.used : a.remaining;
    const limit = Number.isFinite(a.limit) && a.limit > 0 ? a.limit : null;
    const kind = used ? '已用' : '剩余';
    const pct = limit && Number.isFinite(amount) ? amount / limit * 100 : w?.remaining;
    const value = Number.isFinite(amount) ? `${kind} ${number(amount)}${limit ? ' / '+number(limit) : ''} ${clean(a.unit)}`.trim() : '';
    const valid = Number.isFinite(pct) && pct >= 0;
    rows.push({name:title,kind,pct:valid ? pct : null,daily,
      reset:daily ? dailyReset(now,offsetMinutes) : resetTime(w?.reset),
      value:value || (valid ? '' : '暂不可用'),warn:!valid && !value});
  }
  for (const a of snap.relay?.amounts || []) {
    const match = windows.findIndex(w => w.label === a.label);
    add(a,match >= 0 ? windows.splice(match,1)[0] : null);
  }
  for (const w of windows) add(w.amount || {},w);
  return rows.length ? rows : [{name,value:'暂无可用额度',warn:true}];
}

function pinnedCanvas(runningCount, dailyQuota, state) {
  const remaining = Number.isFinite(dailyQuota?.pct) ? Math.max(0,Math.min(100,dailyQuota.pct)) : null;
  const running = runningCount > 0;
  const indicator = state === 'succeeded' ? '#648775' : '#65707C';
  const nodes = [
    {image:'codex.svg',rect:[2.5,2.5,15,15],fit:'contain'},
    {circle:[17.5,18,2],fill:running ? '#57E5AE' : indicator,
      ...(running ? {glow:true,loop:{kind:'pulse',period_ms:2800}} : {})},
    {circle:[46,11,8.7],stroke:'#28313D',width:2.4},
    ...(remaining == null ? [
      {text:'--',at:[46,13],size:6,fill:'#8B929B',weight:700,align:'center',max_width:16,lines:1}
    ] : [
      {id:'daily-quota-arc',
        arc:{c:[46,11],r:8.7,start:-90,sweep:remaining*3.6},
        stroke:'#57E5AE',width:2.4,cap:'round',animate:{ms:300,ease:'linear'}},
      {id:'daily-quota-value',text:`${Math.round(remaining)}%`,at:[46,13],size:6,
        fill:'#F3F8FF',weight:700,align:'center',max_width:16,lines:1,roll:true}
    ])
  ];
  return {width:58,nodes};
}

function pager(nodes,key,page,total,y) {
  if (total <= 1) return;
  nodes.push(text(`${page+1} / ${total}`,329,y+4,11,muted,56,500,'center'));
  for (const dir of [-1,1]) {
    const x = 329 + dir * 37;
    nodes.push({rect:[x-13,y-13,26,26],r:7,fill:'#94BFFF0D',hover:{fill:'#94BFFF30'},
      hit:{action:key+(dir===1 ? '_next' : '_prev')}},
      {points:[[x-dir*2,y-4],[x+dir*2,y],[x-dir*2,y+4]],stroke:blue,width:1.7,cap:'round'});
  }
}

function panel(rows,overall,summary,quotas,view) {
  const expanded = view.expanded && rows.length > 0;
  const details = expanded ? rows.slice(view.sessions*3,view.sessions*3+3) : [];
  const paging = expanded && rows.length > 3;
  const h = 80 + details.length*23;
  const color = overall[2];
  const nodes = [card(1,h),
    {path:'M18 17 L24 23 L18 29 M27 29 H34',stroke:blue,width:2,cap:'round'},
    text('Codex++ 会话状态',44,28,15,white,250,700),
    {rect:[16,40,Math.min(339,42+Array.from(summary).length*14),29],r:14,fill:color+'18',stroke:color+'55',width:1},
    {circle:[31,54.5,4],fill:color},text(summary,43,60,14,color,300,600)];
  if (rows.length) nodes.push({points:expanded ? [[354,19],[360,25],[366,19]] : [[357,17],[363,23],[357,29]],stroke:muted,width:2,cap:'round'},
    {rect:[1,1,385,paging ? 38 : 78],r:14,fill:'#FFFFFF00',hit:{action:'details'},hover:{fill:'#FFFFFF09'}});
  if (paging) nodes.push({rect:[1,39,267,38],r:10,fill:'#FFFFFF00',hit:{action:'details'}});
  if (expanded) nodes.push(line(17,79,353));
  details.forEach((item,i) => {
    const y = 96+i*23;
    nodes.push(text(item.label,18,y,12,muted,178),text(item.detail,369,y,12,item.color,185,500,'right'));
  });
  if (paging) pager(nodes,'sessions',view.sessions,Math.ceil(rows.length/3),55);
  const top = h+11;
  const visible = quotas.slice(view.quota*2,view.quota*2+2);
  const height = 41+visible.length*78;
  nodes.push(card(top,height),{translate:[17,top+13],group:[
    {path:'M0 4 C0 -1 18 -1 18 4 C18 9 0 9 0 4 Z M0 8 Q9 13 18 8 V11 Q9 17 0 11 Z M0 14 Q9 19 18 14 V17 Q9 23 0 17 Z',fill:blue}]},
    text('AI 中转站额度',44,top+28,15,white,214,700));
  pager(nodes,'quota',view.quota,Math.ceil(quotas.length/2),top+22);
  visible.forEach((q,i) => {
    const y = top+36+i*78;
    if (i) nodes.push(line(17,y-3,353));
    if (q.name) nodes.push(text(q.name,18,y+15,12,muted,q.reset ? 218 : 350,500));
    if (q.reset) nodes.push(text(q.reset,369,y+15,11,muted,129,400,'right'));
    if (q.pct == null) {
      nodes.push(text(q.value,18,y+46,16,q.warn ? phases.Unknown[2] : white,350,600));
      return;
    }
    const percent = q.pct > 0 && q.pct < 0.1 ? '<0.1%' : +q.pct.toFixed(1)+'%';
    nodes.push(text(percent,17,y+47,26,white,120,700),
      text(q.value || q.kind,369,y+45,13,muted,226,500,'right'),
      {rect:[18,y+58,351,6],r:3,fill:'#90B7F02F'});
    const width = Math.min(1,q.pct/100)*351;
    if (width>0) nodes.push({rect:[18,y+58,width,6],r:Math.min(width/2,3),fill:'#47ACFF'});
  });
  return {height:top+height+2,nodes};
}

function action(input) {
  return refresh(input);
}

function pageIndex(value, action, key, total) {
  const delta = action===key+'_next' ? 1 : action===key+'_prev' ? -1 : 0;
  return (Math.min(value || 0,total-1)+total+delta)%total;
}

function refresh(input) {
  const m = input.codexMonitor;
  const rows = m && m.sessions || [];
  const online = m && m.connected;
  const count = online ? rows.filter(r => r.state === 'Running').length : 0;
  let overall = phases.Unknown;
  if (online && rows.length) {
    overall = count ? phases.Running : phases[rows[0].state] || phases.Unknown;
  }
  const summary = !m ? '未授权读取会话状态' : !online ? '监控失联 · 状态未知'
    : count ? `运行中 · ${count} 个会话` : overall[0] + ' · 0 个运行中';
  const items = rows.map(r => {
    const phase = online && phases[r.state] || phases.Unknown;
    const date = new Date(r.updatedAt);
    const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(n => ('0'+n).slice(-2)).join(':');
    return {label:r.instanceId.slice(0,4) + ' / ' + r.sessionId.slice(-8), state:phase[1], color:phase[2],detail:phase[0] + ' · ' + time};
  });
  const accounts = input.quotaAccounts || [];
  const quotas = [];
  const now = input.now ?? Date.now();
  const offsetMinutes = input.tz?.offset_minutes ?? 0;
  for (const account of accounts) quotas.push(...quota(account,now,offsetMinutes));
  if (!quotas.length) quotas.push({value:'未授权账号',warn:true});
  const dailyQuota = quotas.find(q => q.daily);
  const previous = input.storage || {};
  const id = input.action?.id;
  const view = {expanded:id==='details' ? !previous.expanded : !!previous.expanded,
    sessions:pageIndex(previous.sessions,id,'sessions',Math.max(1,Math.ceil(rows.length/3))),
    quota:pageIndex(previous.quota,id,'quota',Math.ceil(quotas.length/2))};
  const seen = (previous.seen || []).slice();
  const note = Array.from(quotas.slice(0,2).map(q => [q.name,q.value].filter(Boolean).join(' · ')).join('\n')).slice(0,300).join('');
  const output = {status:{label:'Codex',state:overall[1],summary,items:items.slice(0,8).map(({label,state,detail})=>({label,state,detail})),note},
    canvas:panel(items,overall,summary,quotas,view),
    pinned:{canvas:pinnedCanvas(count,dailyQuota,overall[1])}};
  for (const e of online && m.events || []) {
    if (seen.includes(e.id)) continue;
    seen.push(e.id);
    if (e.state === 'Running' && (input.settings || {}).notify_start !== 'true') continue;
    if (e.state === 'Unknown' || !phases[e.state]) continue;
    output.notice = {id:e.id, title:'Codex · ' + (e.state === 'Running' ? '开始执行' : phases[e.state][0]),
      body:'会话 ' + e.sessionId.slice(-8)};
    break;
  }
  output.storage = {...view,seen:seen.slice(-64)};
  return output;
}
