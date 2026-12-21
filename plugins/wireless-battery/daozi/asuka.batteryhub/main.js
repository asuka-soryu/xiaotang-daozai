const glyphs = {
    mouse: "M3 6 C3 -1 13 -1 13 6 V10 C13 17 3 17 3 10 Z M8 1 V6",
    keyboard: "M1 3 H15 V13 H1 Z M4 6 H5 M8 6 H9 M12 6 H13 M5 10 H11",
    headset: "M1 11 V8 C1 -1 15 -1 15 8 V11 M1 8 H4 V14 H2 L1 13 Z M15 8 H12 V14 H14 L15 13 Z",
    controller: "M6 11 L3 14 Q0 15 1 10 L2 6 Q3 2 6 4 H10 Q13 2 14 6 L15 10 Q16 15 13 14 L10 11 Z M4 7 H7 M5.5 5.5 V8.5 M10 8 H10.5 M12 6 H12.5",
    phone: "M5 1 H11 Q12 1 12 2 V14 Q12 15 11 15 H5 Q4 15 4 14 V2 Q4 1 5 1 Z M7 12.5 H9",
    microphone: "M5 4 C5 0 11 0 11 4 V8 C11 12 5 12 5 8 Z M2 8 C2 15 14 15 14 8 M8 13 V15",
    speaker: "M1 6 H4 L8 2 V14 L4 10 H1 Z M10 5 Q13 8 10 11 M13 3 Q17 8 13 13",
    device: "M1 4 H13 V12 H1 Z M15 7 V9 M4 7 V9 M7 7 V9",
    bolt: "M9 1 L3 9 H7 L6 15 L13 6 H9 Z"
};

function text(value, x, y, size, fill, max_width, align = "left") {
    return {text:value, at:[x,y], size, weight:600, fill, max_width, align};
}

// BatteryHub taskbar: 28 px cell, 1 px inset, 2.5 px stroke, 20% gap on power.
function ring(d, x, y, size, expanded = false) {
    const kind = d.type === "earbuds" ? "headset" : d.type;
    const path = typeof glyphs[kind] === "string" ? glyphs[kind] : glyphs.device;
    const gap = d.power ? 72 : 0;
    const start = -90 + gap/2;
    const span = 360-gap;
    const cap = gap || expanded ? "round" : "butt";
    const nodes = [{arc:{c:[14,14],r:11.75,start,sweep:span},stroke:"$text",opacity:0.28,width:2.5,cap}];
    if (d.battery > 0) {
        nodes.push({arc:{c:[14,14],r:11.75,start,sweep:span*d.battery/100},stroke:d.color,width:2.5,cap});
    }
    nodes.push({translate:expanded ? [9,6] : [6,6],scale:expanded ? 0.625 : 1,
        group:[{path,stroke:d.inactive ? "$muted" : "$text",width:1.15,cap:"round"}]});
    if (gap) nodes.push({translate:[10,0],scale:0.5,group:[{path:glyphs.bolt,fill:d.color}]});
    if (d.low && !expanded) {
        nodes.push({group:[
            {circle:[28.5,6,3.2],fill:d.color},
            {path:"M28.5 4.4 V6.3",stroke:"#17191C",width:0.95,cap:"round"},
            {circle:[28.5,7.7,0.5],fill:"#17191C"}
        ],loop:{kind:"pulse",period_ms:1400}});
    }
    return {translate:[x,y],scale:size/28,group:nodes};
}

function validSnapshot(data, now) {
    return data && data.schemaVersion === 1 && Array.isArray(data.devices) &&
        Number.isSafeInteger(data.updatedAt) && data.updatedAt > 0 && data.updatedAt <= now + 60000 &&
        data.devices.every(d => d && typeof d.id === "string" && d.id &&
            typeof d.name === "string" && typeof d.type === "string" &&
            (d.connection == null || typeof d.connection === "string") &&
            typeof d.connected === "boolean" && Number.isInteger(d.battery) &&
            d.battery >= -1 && d.battery <= 100);
}

function read(source, now) {
    if (!source || source.status === "unconfigured") return {error:"请授权读取 lumiisle.json", clear:true};
    if (source.status !== "ready") return {error:"无法读取 BatteryHub 快照"};
    try {
        const data = JSON.parse(source.text);
        if (!validSnapshot(data,now)) throw Error();
        return {data, error:now - data.updatedAt > 120000 ? "数据已过期" : ""};
    } catch (_) {
        return {error:"快照格式错误"};
    }
}

function describe(d, s, stale) {
    const limit = Number(s.threshold ?? 15);
    const threshold = s.follow !== "false" && Number.isInteger(d.lowBatteryThreshold)
        ? d.lowBatteryThreshold : limit;
    const power = (d.charging || d.full) && !d.sleeping && !d.pending && !stale && s.charge !== "false";
    const inactive = stale || d.sleeping || d.pending || d.battery < 0;
    const low = !inactive && !d.charging && !d.full && d.battery <= threshold;
    const color = inactive ? "$muted" : low ? "#FF5A5A" : power && d.full ? "#60CDFF" :
        !power && d.battery <= threshold * 2 ? "#EFA739" : "#21AD36";
    const name = d.name.replace(/[\x00-\x1f]/g, " ").trim() || "无线设备";
    return {...d, name, power, low, color, inactive, value:d.battery < 0 ? "--" : `${d.battery}%`};
}

function pinned(devices, s, size) {
    let list = devices.slice();
    if (s.mode === "low") list = list.filter(d => d.low);
    if (s.mode === "single") list = list.filter(d => s.device === "首台设备" || d.name === s.device.trim()).slice(0, 1);
    if (s.mode === "lowest") {
        list = list.filter(d => d.battery >= 0).sort((a,b) => a.battery - b.battery).slice(0,1);
    }
    if (!list.length) return null;
    const named = s.names === "true";
    const count = named || s.mode === "rotate" ? 1 : Math.max(1,Math.min(3,Number(s.count) || 3));
    const frames = [];
    for (let i = 0; i < Math.min(list.length,32); i += count) {
        const group = list.slice(i,i+count);
        const nodes = [];
        let width = 0;
        group.forEach(d => {
            const iconWidth = size * (d.low ? 32/28 : 1);
            nodes.push(ring(d,width,0,size));
            if (named) nodes.push(text(Array.from(d.name).slice(0,24).join(""),iconWidth+5,size/2+4,11,"$text",149-iconWidth));
            width += iconWidth + 6;
        });
        frames.push({width:named ? 156 : width-6, height:size, nodes});
    }
    return {canvas:frames.length === 1 ? frames[0] : frames};
}

const hour = 3600000;

// Keep one observation per five minutes. Gaps and changes of power source break the trend.
function sample(d, previous, at) {
    const points = Array.isArray(previous) ? previous.filter(p => Array.isArray(p) &&
        Number.isSafeInteger(p[0]) && p[0] >= at-12*hour && p[0] <= at &&
        Number.isInteger(p[1]) && p[1]>=0 && p[1]<=100).slice(-144) : [];
    const last = points[points.length-1];
    const plugged = d.charging || d.full ? 1 : 0;
    if (!d.inactive && (!last || at-last[0] >= 300000 || last[2] !== plugged)) {
        points.push([at,d.battery,plugged]);
    }
    d.points = points.slice();
    if (!d.inactive && last && at > last[0] && points[points.length-1] === last) {
        d.points.push([at,d.battery,plugged]);
    }
    d.state = d.sleeping ? "休眠" : d.pending ? "等待上报" : d.battery < 0 ? "电量未知" :
        d.full ? "已充满" : d.charging ? "充电中" : d.low ? "低电量" : "使用中";
    if (d.inactive || d.full) return points;
    let i = d.points.length-1;
    while (i > 0) {
        const a = d.points[i-1], b = d.points[i];
        if (a[2] !== plugged || b[0]-a[0] > 600000 || at-a[0] > 4*hour ||
            (plugged ? a[1]>b[1] : a[1]<b[1])) break;
        i--;
    }
    const first = d.points[i];
    const delta = d.battery-first[1];
    d.eta = (plugged ? "充满还需" : "剩余时间") + " · ";
    if (at-first[0] < hour/2 || Math.abs(delta)<2) {
        d.eta += "数据还不够";
    } else {
        const rate = delta*hour/(at-first[0]);
        d.hours = (plugged ? 100-d.battery : -d.battery)/rate;
        d.eta += d.hours < 1 ? `约 ${Math.round(d.hours*60)} 分钟` : `约 ${d.hours.toFixed(1)} 小时`;
        d.prediction = d.battery + rate*Math.min(12,d.hours);
    }
    return points;
}

function chart(d, at, stamp) {
    const nodes = [
        text(d.name,4,20,15,"$text",305),
        {rect:[326,1,58,26],r:6,fill:"$card",hit:{action:"back"},hover:{fill:"$track"}},
        text("返回",355,19,12,"$text",50,"center"),
        text(d.value,4,64,32,"$text",114),text(d.state,120,60,13,d.color,80),
        text(stamp,382,60,12,"$muted",175,"right"),
        text(d.eta || d.state,4,90,13,"$text",220),
        text(d.connection || "无线设备",383,90,12,"$muted",150,"right"),
        {rect:[5,103,376,6],r:3,fill:"$track"},
        text("电量历史",5,136,12,"$muted",155),
        text(d.hours == null ? "预测数据不足" : "预计电量",381,136,12,"$muted",155,"right")
    ];
    if (d.battery>0) nodes.push({rect:[5,103,3.76*d.battery,6],r:3,fill:d.color});
    for (const y of [150,173,196,219,242]) nodes.push({line:[6,y,380,y],stroke:"$track",width:1});
    nodes.push({line:[193,150,193,242],stroke:"$muted",width:1,dash:[2,4]});
    const y = level => 242-level*0.92;
    let segment = [];
    function flush() {
        if (segment.length>1) nodes.push({points:segment,stroke:d.color,width:2});
        segment = [];
    }
    d.points.forEach(([time,level],i) => {
        if (i && time-d.points[i-1][0]>600000) flush();
        segment.push([193+(time-at)*187/(12*hour),y(level)]);
    });
    flush();
    if (d.hours>0) nodes.push({line:[193,y(d.battery),193+187*Math.min(1,d.hours/12),y(d.prediction)],
        stroke:d.color,width:2,dash:[4,4]});
    if (d.battery>=0) nodes.push({circle:[193,y(d.battery),4],fill:d.color});
    nodes.push(text("12 小时前",5,264,11,"$muted",100),
        text("快照时间",193,264,11,"$muted",90,"center"),
        text("12 小时后",381,264,11,"$muted",100,"right"));
    return {height:275,nodes};
}

const pageSize = 4;

function details(list, title, note, stamp, page) {
    const pages = Math.ceil(list.length/pageSize);
    const nodes = [text(title,2,19,16,"$text",pages>1 ? 145 : 185),
        text(note,pages>1 ? 279 : 384,18,11,"$muted",pages>1 ? 126 : 190,"right")];
    if (!list.length) return {height:76,nodes:[...nodes,text("暂无设备读数",193,57,14,"$muted",340,"center")]};
    const rows = [];
    const start = page*pageSize;
    const devices = list.slice(start,start+pageSize);
    const cell = 387/pageSize;
    const size = 68;
    const height = 105;
    devices.forEach((d,i) => {
        const center = 193.5+(i-(devices.length-1)/2)*cell;
        const model = typeof d.model === "string" ? d.model.trim() : "";
        const split = d.name.match(/^(.+?)\s+(\(\d+\)|[A-Z]+\d+\s+[A-Z]+)$/);
        const subtitle = model || split?.[2];
        const info = [["device",d.name],["battery",`${d.value} · ${d.state}`],["connection",d.connection],
            ["timer",d.eta],["clock",stamp],["device",model]]
            .map(([icon,line]) => [icon,Array.from((line||"").replace(/[\x00-\x1f\x7f-\x9f]/g," ").trim()).slice(0,96).join("")])
            .filter(([,line]) => line);
        const lines = info.map(([,line])=>line);
        rows.push({rect:[center-cell/2+1,1,cell-2,height-2],r:8,fill:"#00000000",
            hit:{action:`device_${start+i}`},hover:{fill:"#80DFFF29",details_placement:"below",details:lines,details_icons:info.map(([icon])=>icon)}},
            ring(d,center-size/2,3,size,true),
            text(d.value,center,56,11,"$text",44,"center"),
            {...text(!model && split ? split[1] : lines[0],center,82,10.5,"$text",cell-8,"center"),lines:subtitle ? 1 : 2});
        if (subtitle) rows.push(text(subtitle,center,96,10,"$muted",cell-8,"center"));
    });
    nodes.push({group:rows,translate:[0,31]});
    if (pages > 1) {
        nodes.push(text(`${page+1}/${pages}`,337,18,12,"$text",40,"center"));
        for (const dir of [-1,1]) {
            const x = 337+dir*35;
            const target = page+dir;
            const enabled = target>=0 && target<pages;
            if (enabled) nodes.push({rect:[x-14,0,28,28],r:6,fill:"$card",
                hit:{action:`page_${target}`},hover:{fill:"$track"}});
            nodes.push({points:[[x-dir*2,9],[x+dir*3,14],[x-dir*2,19]],
                stroke:enabled ? "$text" : "$track",width:2,cap:"round"});
        }
    }
    return {height:height+31,nodes};
}

function action(input) {
    const index = /^device_(\d+)$/.exec(input.action.id);
    const selected = index ? input.storage?.visible?.[Number(index[1])] : null;
    const target = /^page_(\d+)$/.exec(input.action.id);
    const page = target ? Number(target[1]) : input.storage?.page;
    return refresh({...input,storage:{...input.storage,selected,page}});
}

function refresh({settings:s, source, storage = {}, now, tz, pinned_canvas_max_height, action:click}) {
    storage = storage || {};
    if (click && !source && storage.last) source = {status:"ready",text:JSON.stringify(storage.last)};
    const result = read(source,now);
    const data = result.data || (!result.clear && validSnapshot(storage.last,now) ? storage.last : null);
    const title = Array.from((s.title || "").trim() || "无线设备电量").slice(0,16).join("");
    const list = (data ? data.devices : []).filter(d => d.connected && (!d.sleeping || s.sleep !== "false"))
        .map(d => describe(d,s,!!result.error));
    if (s.order === "false") list.sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    const stamp = data ? new Date(data.updatedAt + (tz?.offset_minutes || 0)*60000).toISOString().slice(11,16) : "";
    const note = result.error || `${list.length} 台${data.truncated || list.length > 32 ? " · 部分显示" : ""}`;
    const visible = list.slice(0,32);
    const history = {};
    const at = data?.updatedAt || now;
    const updated = result.error ? `${result.error} ${stamp}` : `快照更新于 ${stamp}`;
    for (const d of visible) {
        const key = `id_${d.id}`;
        history[key] = sample(d,storage.history?.[key],at);
    }
    const selected = visible.find(d => d.id === storage.selected);
    const page = Number.isInteger(storage.page)
        ? Math.max(0,Math.min(storage.page,Math.ceil(visible.length/pageSize)-1)) : 0;
    const output = {
        status:{state:"idle",label:title},
        canvas:selected ? chart(selected,at,updated) : details(visible,title,`${note}  ${stamp}`,updated,page),
        pinned:result.error ? null : pinned(list,s,Math.min(28,pinned_canvas_max_height || 22)),
        storage:result.clear ? {} : {last:data,history,page,visible:visible.map(d=>d.id),selected:selected?.id,
            alerted:Array.isArray(storage.alerted) ? storage.alerted : []}
    };
    if (!result.error) {
        const alerted = output.storage.alerted;
        const fresh = list.filter(d => d.low && !alerted.includes(d.id));
        output.storage.alerted = data.devices.filter(d => !d.charging && !d.full &&
            (list.some(item => item.id === d.id && item.low) ||
             (alerted.includes(d.id) && (d.sleeping || d.pending || d.battery < 0)))).map(d => d.id);
        if (s.alerts !== "false" && fresh.length) {
            output.notice = {id:`low-${now}`,title:"无线设备电量不足",
                body:fresh.map(d => `${d.name} ${d.value}`).join("、")};
        }
    }
    return output;
}
