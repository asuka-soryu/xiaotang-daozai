import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {observe} from '../extensions/codex-monitor/backend.mjs';

const script = readFileSync(new URL('../spike/examples/codex-monitor/main.js', import.meta.url), 'utf8');
const refresh = vm.runInNewContext(script + '\nrefresh');
const row = {instanceId:'one', sessionId:'session', turnId:'t1', updatedAt:Date.now(), state:'Running'};
const snapshot = {connected:true, sessions:[row], events:[{...row,id:'one:session:t1:Running'}]};

test('Codex Monitor uses a valid non-loopback refresh interval', () => {
  const manifest = JSON.parse(readFileSync(new URL('../spike/examples/codex-monitor/plugin.json', import.meta.url), 'utf8'));
  const seconds = manifest.refreshSeconds ?? 60;
  assert.ok(Number.isInteger(seconds) && seconds >= 60 && seconds <= 86400);
});

test('expanded sessions, two quota periods and account paging fit the SDK canvas', () => {
  const input = {codexMonitor:{connected:true,sessions:Array.from({length:8},(_,i)=>({...row,sessionId:`s${i}`}))},
    quotaAccounts:[{name:'A',snapshot:{relay:{amounts:[{label:'日',remaining:68.5,limit:100,unit:'USD'}]},
      windows:[{label:'日',remaining:68.5,reset:1900000000},{label:'周',remaining:25}]}},
      {name:'B',snapshot:{relay:{amounts:[{label:'余额',remaining:12,unit:'USD'}]}}}]};
  const action = vm.runInNewContext(script + '\naction');
  const click = (prev,id) => action({...input,storage:prev.storage,action:{id}});
  const open = click(refresh(input),'details');
  assert.ok(open.canvas.height <= 360);
  const labels = result => result.canvas.nodes.map(n => n.text).join(' ');
  assert.match(labels(open),/运行中 · 8 个会话/);
  assert.match(labels(open),/重置.*68.5%.*25%/);
  assert.match(labels(click(open,'sessions_next')),/one \/ s3/);
  const next = click(open,'quota_next');
  assert.match(labels(next),/B · 余额.*剩余 12.0 USD/);
  assert.doesNotMatch(labels(next),/%|重置/);
  assert.doesNotMatch(labels(click(next,'details')),/one \/ s0/);
});

test('relay, stale data and unauthorized accounts', () => {
  const account = {name:'Relay',snapshot:{relay:{amounts:[{label:'余额',remaining:0,unit:'USD'}]}}};
  assert.match(refresh({quotaAccounts:[account]}).status.note,/剩余 0.0 USD/);
  assert.match(refresh({quotaAccounts:[{...account,stale:true,reason:'stale'}]}).status.note,/数据已过期$/);
  assert.match(refresh({}).status.note,/未授权/);
});

test('daily and monthly relay quotas render as paired rings only for one account', () => {
  const account = {id:'relay-one',name:'Codex 中转站',snapshot:{
    relay:{amounts:[
      {label:'日额度',remaining:7.5977,limit:50,unit:'USD'},
      {label:'月额度',remaining:605.3642,limit:1000,unit:'USD'}
    ]},
    windows:[
      {label:'日额度',seconds:86400,remaining:15.1954},
      {label:'月额度',seconds:2592000,remaining:60.53642}
    ]
  }};
  const paired = refresh({now:Date.UTC(2026,11,19,7,55,30),tz:{offset_minutes:480},
    quotaAccounts:[account]});
  const nodes = paired.canvas.nodes;
  assert.ok(Math.abs(nodes.find(n => n.id==='daily-quota-arc').arc.sweep-54.70344)<1e-9);
  assert.ok(Math.abs(nodes.find(n => n.id==='monthly-quota-arc').arc.sweep-217.931112)<1e-9);
  assert.ok(nodes.some(n => n.text==='剩余 7.6/50.0 USD'));
  assert.ok(nodes.some(n => n.text==='剩余 605.4/1000.0 USD'));
  assert.ok(nodes.some(n => n.text==='08小时05分后重置'));
  assert.ok(nodes.some(n => n.text==='日额度剩余'));
  assert.ok(nodes.some(n => n.text==='月额度剩余'));
  assert.ok(nodes.some(n => n.text==='本月已用 39.5%'));
  assert.equal(nodes.some(n => n.text==='AI 中转站额度'),false);
  assert.deepEqual(Array.from(nodes.find(n => n.rect?.[2]===385 && n.rect?.[3]===78).rect),[1,91,385,78]);
  assert.deepEqual(Array.from(nodes.find(n => n.id==='daily-quota-arc').arc.c),[42,130]);
  assert.equal(nodes.find(n => n.id==='daily-quota-arc').arc.r,24);
  for (const period of ['daily','monthly']) {
    const track = nodes.find(n => n.id===`${period}-quota-track`);
    const arc = nodes.find(n => n.id===`${period}-quota-arc`);
    assert.deepEqual(Array.from(track.circle.slice(0,2)),Array.from(arc.arc.c));
    assert.equal(track.circle[2],arc.arc.r);
    assert.equal(track.animate,undefined);
    assert.equal(arc.animate,undefined);
  }
  const percent = nodes.find(n => n.text==='15.2%');
  assert.equal(percent.size,13);
  assert.equal(percent.max_width,42);
  const full = refresh({quotaAccounts:[{id:'relay-full',name:'Relay',snapshot:{
    relay:{amounts:[
      {label:'daily',remaining:99.9,limit:100,unit:'USD'},
      {label:'monthly',remaining:500,limit:1000,unit:'USD'}
    ]},
    windows:[
      {label:'daily',seconds:86400,remaining:99.9},
      {label:'monthly',seconds:2592000,remaining:50}
    ]
  }}]}).canvas.nodes.find(n => n.text==='99.9%');
  assert.equal(full.size,13);
  assert.equal(full.max_width,42);

  const separateAccounts = refresh({quotaAccounts:[
    {...account,id:'relay-day',snapshot:{...account.snapshot,relay:{amounts:[account.snapshot.relay.amounts[0]]},windows:[account.snapshot.windows[0]]}},
    {...account,id:'relay-month',snapshot:{...account.snapshot,relay:{amounts:[account.snapshot.relay.amounts[1]]},windows:[account.snapshot.windows[1]]}}
  ]});
  assert.equal(separateAccounts.canvas.nodes.some(n => n.id==='daily-quota-arc'),false);
  assert.equal(separateAccounts.canvas.nodes.some(n => n.id==='monthly-quota-arc'),false);
});

test('paired quota rings show remaining balance when the provider reports usage', () => {
  const result = refresh({quotaAccounts:[{id:'relay-used',name:'Relay',snapshot:{
    relay:{amounts:[
      {label:'daily',used:20,limit:100,unit:'USD'},
      {label:'monthly',used:395,limit:1000,unit:'USD'}
    ]},
    windows:[
      {label:'daily',seconds:86400,remaining:80},
      {label:'monthly',seconds:2592000,remaining:60.5}
    ]
  }}]});
  const nodes = result.canvas.nodes;
  assert.ok(Math.abs(nodes.find(n => n.id==='daily-quota-arc').arc.sweep-288)<1e-9);
  assert.ok(Math.abs(nodes.find(n => n.id==='monthly-quota-arc').arc.sweep-217.8)<1e-9);
  assert.ok(nodes.some(n => n.text==='剩余 80.0/100.0 USD'));
  assert.ok(nodes.some(n => n.text==='剩余 605.0/1000.0 USD'));
  assert.ok(nodes.some(n => n.text==='本月已用 39.5%'));
  assert.ok(Math.abs(result.pinned.canvas.nodes.find(n => n.id==='daily-quota-arc').arc.sweep-288)<1e-9);
});

test('Codex status icon uses the official mark with distinct motion and state symbols', () => {
  const render = state => refresh({codexMonitor:{connected:true,sessions:[{...row,state}]}});
  const running = render('Running').canvas.nodes;
  assert.ok(running.some(n => n.image==='codex.svg'));
  assert.ok(running.some(n => n.group?.[0]?.arc && n.loop?.kind==='spin'));
  assert.ok(running.some(n => n.text==='Codex++ 会话状态'));
  assert.equal(running.some(n => n.rect?.[0]===16 && n.rect?.[1]===40),false);
  assert.ok(render('Completed').canvas.nodes.some(n => n.points?.length===3));
  assert.equal(render('Aborted').canvas.nodes.filter(n => n.line?.length===4).length,2);
  assert.ok(render('Unknown').canvas.nodes.some(n => n.text==='?'));
});

test('pinned capsule uses vector status and actual daily remaining percentage', () => {
  const result = refresh({
    now:Date.UTC(2026,11,19,7,55,30),
    tz:{offset_minutes:480},
    codexMonitor:{connected:true,sessions:[{...row,state:'Running'}]},
    quotaAccounts:[{name:'Relay',snapshot:{relay:{amounts:[
      {label:'每日',remaining:32,limit:100,used:68,unit:'USD'}
    ]},windows:[{label:'每日',seconds:86400,remaining:32}]} }]
  });
  const pinned = result.pinned.canvas;
  assert.equal(pinned.width,58);
  const serializedNodes = JSON.stringify(pinned.nodes);
  assert.match(serializedNodes,/\"image\":\"codex.svg\"/);
  const indicator = pinned.nodes[1];
  assert.equal(Array.from(indicator.circle).join(','),'17.5,18,2');
  assert.equal(indicator.fill,'#57E5AE');
  assert.equal(indicator.glow,true);
  assert.equal(indicator.loop.kind,'pulse');
  assert.equal(indicator.loop.period_ms,2800);
  assert.equal(Array.from(pinned.nodes[0].rect).join(','),'2.5,2.5,15,15');
  assert.equal(pinned.nodes[0].fit,'contain');
  assert.equal(pinned.nodes.find(n => n.id==='daily-quota-arc').animate.ms,300);
  assert.equal(pinned.nodes.find(n => n.id==='daily-quota-arc').arc.sweep,115.2);
  assert.match(pinned.nodes.find(n => n.id==='daily-quota-value').text,/^32%$/);
  assert.ok(result.canvas.nodes.some(n => n.text==='08小时05分后重置'));

  const idle = refresh({codexMonitor:{connected:true,sessions:[]},
    quotaAccounts:[{name:'Relay',stale:true,reason:'stale'}]});
  assert.equal(idle.pinned.canvas.nodes[1].loop,undefined);
  assert.equal(idle.pinned.canvas.nodes[1].glow,undefined);
  assert.equal(idle.pinned.canvas.nodes[1].fill,'#65707C');
  assert.equal(idle.pinned.canvas.nodes.find(n => n.text==='--').fill,'#8B929B');
  assert.equal(idle.pinned.canvas.nodes.some(n => n.id==='daily-quota-arc'),false);

  const completed = refresh({codexMonitor:{connected:true,sessions:[{...row,state:'Completed'}]}});
  assert.equal(completed.pinned.canvas.nodes[1].fill,'#648775');
  assert.equal(completed.pinned.canvas.nodes[1].loop,undefined);
  assert.equal(completed.pinned.canvas.nodes[1].glow,undefined);
});

test('daily countdown rolls over at local midnight without changing weekly resets', () => {
  const quotaAccounts = [{name:'Relay',snapshot:{windows:[
    {label:'每日',remaining:30}
  ]}}];
  for (const [now,expected] of [
    [Date.UTC(2026,11,19,15,59,59),'00小时01分后重置'],
    [Date.UTC(2026,11,19,16,0,0),'24小时00分后重置'],
    [Date.UTC(2026,11,19,16,1,0),'23小时59分后重置']
  ]) {
    const labels = refresh({now,tz:{offset_minutes:480},quotaAccounts}).canvas.nodes.map(n => n.text);
    assert.ok(labels.includes(expected));
  }
  const newYorkLabels = refresh({now:Date.UTC(2026,11,20,4,0,0),
    tz:{offset_minutes:-300},quotaAccounts}).canvas.nodes.map(n => n.text);
  assert.ok(newYorkLabels.includes('01小时00分后重置'));
});

test('only opted-in starts notify; completed events and disconnects stay silent', () => {
  const settings = {notify_start:'true'};
  assert.equal(refresh({codexMonitor:snapshot}).notice,undefined);
  const first = refresh({codexMonitor:snapshot, settings});
  assert.equal(first.notice.id,snapshot.events[0].id);
  assert.equal(refresh({codexMonitor:snapshot,settings,storage:first.storage}).notice,undefined);
  const completed = {...row,state:'Completed'};
  const completedMonitor = {connected:true,sessions:[completed],
    events:[{...completed,id:'one:session:t1:Completed'}]};
  assert.equal(refresh({codexMonitor:completedMonitor}).notice,undefined);
  assert.equal(refresh({codexMonitor:completedMonitor,settings}).notice,undefined);
  const offline = refresh({codexMonitor:{...snapshot,connected:false},settings});
  assert.equal(offline.notice,undefined);
  assert.match(offline.status.items[0].detail,/状态未知/);
});

test('recovery requires new turn-bound activity and does not forward content', () => {
  const since = Date.now();
  const sent = [];
  observe({observeAll(handler, {onStatus}) {
    const meta = {sessionId:'s'};
    handler({type:'turn/start',time:since-1,seq:1,data:{turn:'t'}},meta);
    onStatus({...meta,turn:'t',status:'running'});
    handler({type:'turn/complete',time:since,seq:2,data:{}},meta);
    assert.equal(sent.length,0);
    handler({type:'tool/result',time:since,seq:3,data:{turn:'t',output:'private'}},meta);
    onStatus({...meta,turn:'t',status:'idle'});
  }},e => sent.push(e),since);
  assert.deepEqual(sent.map(e => e.state),['Running','Unknown']);
  assert.ok(!JSON.stringify(sent).includes('private'));
});
