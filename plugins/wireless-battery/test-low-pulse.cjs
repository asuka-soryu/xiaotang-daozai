const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, "daozi/asuka.batteryhub/main.js"), "utf8"), context);
const evaluate = expression => vm.runInContext(expression, context);
let checks = 0;
for (const type of ["keyboard", "mouse", "headset", "earbuds", "controller", "phone", "microphone", "speaker", "device"]) {
    evaluate(`var d = describe({id:"test",name:"Test",type:"${type}",battery:10,connected:true}, {}, false)`);
    const ring = evaluate("ring(d,0,0,22)");
    const pulse = ring.group.find(node => node.loop);
    assert.equal(pulse.loop.kind, "pulse");
    assert.equal(pulse.loop.period_ms, 1800);
    assert.equal(pulse.stroke, "#FF5A5A");
    assert.equal(ring.group.find(node => node.group).group[0].path,
        evaluate(`glyphs["${type === "earbuds" ? "headset" : type}"]`));
    assert.equal(evaluate("ring(d,0,0,22,true)").group.some(node => node.loop), false);
    checks++;
}
for (const overrides of ["battery:80", "charging:true", "full:true", "sleeping:true", "pending:true", "battery:-1"]) {
    evaluate(`var d = describe({id:"test",name:"Test",type:"keyboard",battery:10,connected:true,${overrides}}, {}, false)`);
    assert.equal(evaluate("ring(d,0,0,22)").group.some(node => node.loop), false);
    checks++;
}
evaluate('var d = describe({id:"test",name:"Test",type:"keyboard",battery:0,connected:true}, {}, false)');
assert.equal(evaluate("ring(d,0,0,22)").group.some(node => node.loop), true);
assert.equal(evaluate('pinned([d],{mode:"low"},22)').canvas.height, 22);
assert.equal(evaluate('pinned([describe({...d,battery:80},{},false)],{mode:"low"},22)'), null);
console.log(`Passed ${checks + 3} low-battery pulse checks`);
