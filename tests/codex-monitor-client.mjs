import start from '../extensions/codex-monitor/backend.mjs';
import {setTimeout as wait} from 'node:timers/promises';

// Supply only the observeAll interface. Transport, credential validation and host are real.
let observed = false;
const sessionQuery = {observeAll(handler, {onStatus}) {
  observed = true;
  setImmediate(() => {
    for (const [sessionId, end] of [['a','turn/complete'], ['b','turn/aborted'], ['c',null]]) {
      const turn = 't-' + sessionId;
      const emit = (type, seq, time = Date.now()) => handler({type, seq, time:new Date(time).toISOString(), data:{turn}}, {sessionId});
      emit('turn/start', 1, Date.now()-100000);
      onStatus({sessionId, turn, status:'running'});
      emit('turn/start', 2);
      onStatus({sessionId, turn, status:'running'});
      if (end) { emit(end, 3); emit(end, 3); }
      onStatus({sessionId, turn, status:'idle'});
    }
  });
  return () => {};
}};
const api = start({sessionQuery, dataDir:'fixture', config:{credentials:process.argv[2]}});
await wait(1000);
process.exit(observed && api.start() ? 0 : 1);
