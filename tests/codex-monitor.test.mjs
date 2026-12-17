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
