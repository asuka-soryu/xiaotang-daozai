const phases = {
  Running: ['执行中', 'running'], Completed: ['已完成', 'succeeded'],
  Aborted: ['已中止', 'paused'], Unknown: ['状态未知', 'idle']
};

function quota(account) {
  const reasons = {paused:'已暂停', unavailable:'暂不可用', pending:'等待刷新', stale:'数据已过期'};
  const name = (account.name || account.provider || 'AI 额度').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
  const snap = account.snapshot;
  if (account.stale || !snap) return name + ' · ' + (reasons[account.reason] || '暂不可用');
  const relay = (snap.relay || {}).amounts || [];
  const values = relay.map(a => {
    const amount = a.unlimited ? '不限量' : a.remaining != null ? '剩余 ' + a.remaining + ' ' + a.unit
      : a.used != null ? '已用 ' + a.used + ' ' + a.unit : '暂不可用';
    return a.label + ' ' + amount;
  });
  if (!values.length) for (const w of (snap.windows || []).concat(snap.extra || [])) {
    values.push(w.label + ' 剩余 ' + (w.amount ? w.amount.remaining + '/' + w.amount.limit : w.remaining + '%'));
  }
  return name + ' · ' + (values.join('  ') || '暂无可用额度');
}

function refresh(input) {
  const m = input.codexMonitor;
  const rows = m && m.sessions || [];
  const online = m && m.connected;
  const count = online ? rows.filter(r => r.state === 'Running').length : 0;
  const summary = !m ? '未授权读取会话状态' : !online ? '监控失联 · 状态未知'
    : count + ' 个会话执行中' + (!rows.length ? ' · 等待新活动' : '');
  const items = rows.slice(0, 8).map(r => {
    const phase = online && phases[r.state] || phases.Unknown;
    const date = new Date(r.updatedAt);
    const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(n => ('0'+n).slice(-2)).join(':');
    return {label:r.instanceId.slice(0,4) + ' / ' + r.sessionId.slice(-8), state:phase[1], detail:phase[0] + ' · ' + time};
  });
  const accounts = input.quotaAccounts || [];
  const lines = accounts.length ? accounts.map(quota) : ['AI 额度 · 未授权账号'];
  if (rows.length > 8) lines.unshift('另有 ' + (rows.length - 8) + ' 个会话');
  const note = Array.from(lines.join('\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' ')).slice(0,300).join('');
  const seen = (input.storage || {}).seen || [];
  const output = {status:{label:'Codex',state:count ? 'running' : 'idle',summary,items,note},
    pinned:{text:'Codex',value:online ? count + ' 执行中' : '未知',icon:'clock'}};
  for (const e of online && m.events || []) {
    if (seen.includes(e.id)) continue;
    seen.push(e.id);
    if (e.state === 'Running' && (input.settings || {}).notify_start !== 'true') continue;
    if (e.state === 'Unknown' || !phases[e.state]) continue;
    output.notice = {id:e.id, title:'Codex · ' + (e.state === 'Running' ? '开始执行' : phases[e.state][0]),
      body:'会话 ' + e.sessionId.slice(-8)};
    break;
  }
  output.storage = {seen:seen.slice(-64)};
  return output;
}
