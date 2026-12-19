import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {observe} from '../extensions/codex-monitor/backend.mjs';

const script = readFileSync(new URL('../spike/examples/codex-monitor/main.js', import.meta.url), 'utf8');
const refresh = vm.runInNewContext(script + '\nrefresh');
const row = {instanceId:'one', sessionId:'session', turnId:'t1', updatedAt:Date.now(), state:'Running'};
const snapshot = {connected:true, sessions:[row], events:[{...row,id:'one:session:t1:Running'}]};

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
  assert.match(labels(next),/B · 余额.*剩余 12 USD/);
  assert.doesNotMatch(labels(next),/%|重置/);
  assert.doesNotMatch(labels(click(next,'details')),/one \/ s0/);
});

test('relay, stale data and unauthorized accounts', () => {
  const account = {name:'Relay',snapshot:{relay:{amounts:[{label:'余额',remaining:0,unit:'USD'}]}}};
  assert.match(refresh({quotaAccounts:[account]}).status.note,/剩余 0 USD/);
  assert.match(refresh({quotaAccounts:[{...account,stale:true,reason:'stale'}]}).status.note,/数据已过期$/);
  assert.match(refresh({}).status.note,/未授权/);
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

test('starts are opt-in and disconnects cannot notify', () => {
  const settings = {notify_start:'true'};
  assert.equal(refresh({codexMonitor:snapshot}).notice,undefined);
  const first = refresh({codexMonitor:snapshot, settings});
  assert.equal(first.notice.id,snapshot.events[0].id);
  assert.equal(refresh({codexMonitor:snapshot,settings,storage:first.storage}).notice,undefined);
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
