/* Per-job CPU and memory cgroup history from the dedicated cn026 pilot. */
(()=>{
const get=id=>document.getElementById(id),data=D.cpuMetrics||{},series=data.series||[];
const safe=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=value=>Number(value).toLocaleString(undefined,{maximumFractionDigits:1});
const clock=t=>new Date(t*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const scopeEl=get('cpu-memory-scope'),searchEl=get('cpu-memory-search'),periodEl=get('cpu-memory-period');
let pinnedMapSelection=null,hoveredMapSelection=null;
if(!scopeEl)return;
function matching(){
 const query=searchEl.value.trim().toLowerCase();
 const scope=scopeEl.value==='all'&&query?(/^\d+(?:_\d+)?$/.test(query)?'job':'user'):scopeEl.value;
 return series.filter(row=>!query||scope==='job'?(!query||String(row[1]).toLowerCase()===query):String(row[2]).toLowerCase().includes(query));
}
function summarize(rows,cutoff){
 const byTime=new Map();
 for(const row of rows)for(const p of row[3]){
  if(p[0]<cutoff)continue;
  let x=byTime.get(p[0]);if(!x){x={t:p[0],cpu:0,cpus:0,rss:0,limit:0,jobs:new Set(),nodes:new Set()};byTime.set(p[0],x);}
  if(p[1]!==null){x.cpu+=p[1];x.cpus+=p[2];}x.rss+=p[3];x.limit+=p[4];x.jobs.add(row[1]);x.nodes.add(row[0]);
 }
 return [...byTime.values()].sort((a,b)=>a.t-b.t);
}
function chart(host,points,kind,start,end){
 points=points.filter(p=>kind==='cpu'?p.cpus>0:p.limit>0);
 if(!points.length){host.innerHTML='<p class="empty">No complete samples for this selection.</p>';return;}
 const W=560,H=190,left=36,right=10,top=12,bottom=31,plotW=W-left-right,plotH=H-top-bottom;
 const span=Math.max(1,end-start),x=t=>left+(t-start)/span*plotW,y=v=>top+plotH-Math.min(100,Math.max(0,v))*plotH/100;
 const ratio=p=>kind==='cpu'?100*p.cpu/p.cpus:100*p.rss/p.limit;
 let grid='';for(let n=0;n<=100;n+=25)grid+=`<line class="gridline" x1="${left}" x2="${W-right}" y1="${y(n)}" y2="${y(n)}"/><text class="axis" x="${left-5}" y="${y(n)+3}" text-anchor="end">${n}</text>`;
 let path='',last=null;for(const p of points){path+=(last!==null&&p.t-last<=data.stepSeconds*1.8?'L':'M')+x(p.t).toFixed(1)+' '+y(ratio(p)).toFixed(1);last=p.t;}
 host.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${kind==='cpu'?'CPU':'Memory'} utilization from ${safe(clock(start))} to ${safe(clock(end))}"><rect class="plot-bg" x="${left}" y="${top}" width="${plotW}" height="${plotH}" rx="5"/>${grid}<path class="usage-line ${kind==='cpu'?'cpu-line':'mem-line'}" d="${path}"/><line class="cursor" x1="0" x2="0" y1="${top}" y2="${H-bottom}" visibility="hidden"/><rect class="hit" x="${left}" y="${top}" width="${plotW}" height="${plotH}"/><text class="axis" x="${left}" y="${H-5}">${safe(clock(start))}</text><text class="axis" x="${W-right}" y="${H-5}" text-anchor="end">${safe(clock(end))}</text></svg>`;
 const svg=host.querySelector('svg'),hit=svg.querySelector('.hit'),cursor=svg.querySelector('.cursor');
 function nearest(time){let lo=0,hi=points.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(points[mid].t<time)lo=mid+1;else hi=mid;}return lo>0&&time-points[lo-1].t<=points[lo].t-time?lo-1:lo;}
 function show(index){const p=points[index],xx=x(p.t);cursor.setAttribute('x1',xx);cursor.setAttribute('x2',xx);cursor.setAttribute('visibility','visible');get('cpu-memory-detail').textContent=`${clock(p.t)} · CPU ${p.cpus?fmt(p.cpu)+' / '+fmt(p.cpus)+' cores ('+fmt(100*p.cpu/p.cpus)+'%)':'unavailable'} · RSS ${fmt(p.rss)} / ${fmt(p.limit)} GiB (${fmt(100*p.rss/p.limit)}%) · ${p.jobs.size} jobs on ${p.nodes.size} reporting nodes`;}
 hit.addEventListener('pointermove',event=>{const box=svg.getBoundingClientRect(),px=(event.clientX-box.left)/box.width*W;show(nearest(start+(px-left)/plotW*span));});
 hit.addEventListener('pointerleave',()=>cursor.setAttribute('visibility','hidden'));
 host.tabIndex=0;host.onfocus=()=>show(points.length-1);host.onkeydown=event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();const current=Number(host.dataset.point||points.length-1),next=Math.max(0,Math.min(points.length-1,current+(event.key==='ArrowRight'?1:-1)));host.dataset.point=String(next);show(next);}};
}
function renderNodeUseMap(rows,now){
 const mode=get('cpu-node-map-metric').value,lowOnly=get('cpu-node-map-low').checked;
 const nodeInfo=new Map((D.nodes||[]).map(node=>[node.name,node]));
 const health=new Map((data.nodes||[]).map(([node,up,cpu])=>[node,{up,cpu}]));
 const byNode=new Map([...health.keys()].map(node=>[node,[]])),records=new Map();
 for(const row of rows){
  const points=row[3],last=points[points.length-1];if(!last||last[0]<now-900)continue;
  const window=points.filter(p=>p[0]>=now-7200),cpuSamples=window.filter(p=>p[1]!==null);
  const enoughCPU=cpuSamples.length>=9&&cpuSamples[cpuSamples.length-1][0]-cpuSamples[0][0]>=5400;
  const enoughMemory=window.length>=9&&window[window.length-1][0]-window[0][0]>=5400;
  const cpu=enoughCPU?100*cpuSamples.reduce((n,p)=>n+p[1],0)/cpuSamples.reduce((n,p)=>n+p[2],0):null;
  const peak=enoughMemory&&last[5]!==null&&last[5]!==undefined?100*last[5]/last[4]:null;
  const pct=mode==='cpu'?cpu:peak,low=pct!==null&&pct<(mode==='cpu'?70:75);
  const level=pct===null?'unknown':low?'low':pct<90?'mid':'high';
  const record={key:row[0]+'|'+row[1]+'|'+row[2],node:row[0],id:row[1],user:row[2],cpus:last[2],used:last[1],rss:last[3],limit:last[4],peakCharge:last[5],cpu,peak,pct,low,level,samples:window.length};
  if(!byNode.has(row[0]))byNode.set(row[0],[]);
  byNode.get(row[0]).push(record);records.set(record.key,record);
 }
 let lowTotal=0;
 const map=get('cpu-node-map');
 map.innerHTML=[...byNode].sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true})).map(([node,jobs])=>{
  jobs.sort((a,b)=>b.cpus-a.cpus||a.id.localeCompare(b.id));
  const total=nodeInfo.get(node)?.total||jobs.reduce((n,j)=>n+j.cpus,0)||1;
  const low=jobs.filter(j=>j.low);lowTotal+=low.length;
  const segments=jobs.map(job=>{
   const width=Math.max(.5,Math.min(100,100*job.cpus/total));
   const title=`${node} · job ${job.id} (${job.user}) · ${fmt(job.cpus)} assigned CPUs · 2h CPU ${job.cpu===null?'unavailable':fmt(job.cpu)+'%'} · memory peak ${job.peak===null?'unavailable':fmt(job.peak)+'% of limit'}`;
   return `<button type="button" class="cpu-node-segment is-${job.level}${lowOnly&&!job.low?' is-muted':''}" style="width:${width}%" data-cpu-map-key="${safe(job.key)}" title="${safe(title)}" aria-label="${safe(title)}"></button>`;
  }).join('');
  const state=health.get(node)||{up:false,cpu:false};
  return `<div class="cpu-node-card${state.up?'':' is-unavailable'}" data-cpu-map-node="${safe(node)}" tabindex="0" aria-label="${safe(node)}: ${jobs.length} measured jobs, ${low.length} low-use allocations${state.up?'':' — telemetry unavailable'}"><div class="cpu-node-card-head"><b>${safe(node)}</b><span>${jobs.length}j</span></div><div class="cpu-node-bar">${segments}</div><small class="note">${state.up?(state.cpu===false?'memory only':low.length+' low'):'no data'}</small></div>`;
 }).join('');
 get('cpu-node-map-count').textContent=`${byNode.size} monitored nodes · ${lowTotal} low-use job/node allocations · ${mode==='cpu'?'below 70% 2h CPU':'below 75% memory peak'}`;
 function detailRow(label,value){return `<div class="cpu-map-detail-row"><span>${safe(label)}</span><b>${safe(value)}</b></div>`;}
 function panel(){
  const selection=hoveredMapSelection||pinnedMapSelection,host=get('cpu-node-map-panel');
  if(!selection){
   const reporting=[...health.values()].filter(x=>x.up).length,memoryOnly=[...health.values()].filter(x=>x.up&&x.cpu===false).length;
   host.innerHTML=`<h3>Utilization map</h3><p class="cpu-map-detail-note">Hover a job block to preview it. Select a block to pin details here.</p>${detailRow('Monitored nodes',byNode.size)}${detailRow('Reporting now',reporting)}${detailRow('Memory only',memoryOnly)}${detailRow('Measured jobs',records.size)}${detailRow('Low-use allocations',lowTotal)}<p class="cpu-map-detail-note">The gray remainder of each node bar is unmeasured capacity, not confirmed idle CPUs.</p>`;
  }else if(selection.key&&records.has(selection.key)){
   const job=records.get(selection.key),spread=[...records.values()].filter(x=>x.id===job.id&&x.user===job.user),cpuRows=spread.filter(x=>x.cpu!==null);
   const cpu=cpuRows.length?cpuRows.reduce((sum,x)=>sum+x.cpu*x.cpus,0)/cpuRows.reduce((sum,x)=>sum+x.cpus,0):null;
   const memoryRows=spread.filter(x=>x.peak!==null),memory=memoryRows.length?100*memoryRows.reduce((sum,x)=>sum+x.peakCharge,0)/memoryRows.reduce((sum,x)=>sum+x.limit,0):null;
   host.innerHTML=`<h3>Job ${safe(job.id)}</h3><p class="cpu-map-detail-note">${safe(job.user)} · ${safe(job.node)}${hoveredMapSelection?' · preview':' · selected'}</p>${detailRow('Assigned on node',fmt(job.cpus)+' CPUs')}${detailRow('Current CPU',job.used===null?'Unavailable':fmt(job.used)+' cores')}${detailRow('2h CPU average',job.cpu===null?'Insufficient data':fmt(job.cpu)+'%')}${detailRow('Current memory RSS',fmt(job.rss)+' / '+fmt(job.limit)+' GiB')}${detailRow('Memory peak charge',job.peak===null?'Insufficient data':fmt(job.peak)+'% of limit')}${detailRow('Job across reporting nodes',spread.length+' nodes')}${spread.length>1?detailRow('Combined CPU average',cpu===null?'Unavailable':fmt(cpu)+'%')+detailRow('Combined memory peak',memory===null?'Unavailable':fmt(memory)+'%'):''}<p class="cpu-map-detail-note">CPU and memory values cover reporting nodes only. Memory peak charge includes cache; the history chart below uses RSS.</p><button type="button" class="cpu-map-history-button" data-cpu-map-history="${safe(job.id)}">View job history</button><button type="button" data-cpu-map-clear="true">Clear selection</button>`;
  }else{
   const node=selection.node,jobs=byNode.get(node)||[],state=health.get(node)||{up:false,cpu:false};
   host.innerHTML=`<h3>${safe(node)}</h3><p class="cpu-map-detail-note">${state.up?'Reporting':'Telemetry unavailable'}${state.cpu===false?' · CPU counter unavailable':''}${hoveredMapSelection?' · preview':' · selected'}</p>${detailRow('Measured jobs',jobs.length)}${detailRow('Low-use allocations',jobs.filter(x=>x.low).length)}${detailRow('Node CPU capacity',nodeInfo.get(node)?.total?fmt(nodeInfo.get(node).total)+' CPUs':'Unknown')}<div class="cpu-map-detail-jobs">${jobs.slice(0,30).map(job=>`<button type="button" data-cpu-map-select="${safe(job.key)}">${safe(job.id)} · ${safe(job.user)} · ${job.pct===null?'no '+mode+' reading':fmt(job.pct)+'% '+mode}</button>`).join('')||'<p>No current matching jobs with complete memory samples.</p>'}</div>${pinnedMapSelection?'<button type="button" data-cpu-map-clear="true">Clear selection</button>':''}`;
  }
  host.querySelector('[data-cpu-map-history]')?.addEventListener('click',event=>{scopeEl.value='job';searchEl.value=event.currentTarget.dataset.cpuMapHistory;render();get('cpu-memory-history').scrollIntoView({behavior:'smooth',block:'start'});});
  host.querySelector('[data-cpu-map-clear]')?.addEventListener('click',()=>{pinnedMapSelection=null;hoveredMapSelection=null;panel();});
  host.querySelectorAll('[data-cpu-map-select]').forEach(button=>button.onclick=()=>{pinnedMapSelection={node, key:button.dataset.cpuMapSelect};hoveredMapSelection=null;panel();});
  map.querySelectorAll('.cpu-node-card').forEach(card=>card.classList.toggle('is-selected',selection&&card.dataset.cpuMapNode===selection.node));
  map.querySelectorAll('.cpu-node-segment').forEach(segment=>segment.classList.toggle('is-selected',selection&&segment.dataset.cpuMapKey===selection.key));
 }
 map.querySelectorAll('.cpu-node-card').forEach(card=>{
  const node=card.dataset.cpuMapNode;
  card.onmouseenter=()=>{hoveredMapSelection={node};panel();};
  card.onmouseleave=()=>{hoveredMapSelection=null;panel();};
  card.onfocus=()=>{hoveredMapSelection={node};panel();};
  card.onclick=()=>{pinnedMapSelection={node};hoveredMapSelection=null;panel();};
  card.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();card.click();}};
 });
 map.querySelectorAll('.cpu-node-segment').forEach(button=>{
  const key=button.dataset.cpuMapKey,node=records.get(key)?.node;
  button.onmouseenter=()=>{hoveredMapSelection={node,key};panel();};
  button.onfocus=()=>{hoveredMapSelection={node,key};panel();};
  button.onmouseleave=()=>{hoveredMapSelection=null;panel();};
  button.onclick=event=>{event.stopPropagation();pinnedMapSelection={node,key};hoveredMapSelection=null;panel();};
 });
 if(pinnedMapSelection&&pinnedMapSelection.key&&!records.has(pinnedMapSelection.key))pinnedMapSelection=null;
 panel();
}
function render(){
 const now=data.collectedEpoch||Math.floor(Date.now()/1000),hours=Number(periodEl.value),cutoff=now-hours*3600,rows=matching(),points=summarize(rows,cutoff);
 const scope=scopeEl.value,query=searchEl.value.trim();
 const health=data.nodes||[],healthy=health.filter(row=>row[1]).map(row=>row[0]);
 get('cpu-memory-coverage').textContent=health.length?`${health.length} monitored nodes · ${healthy.length} reporting · ${health.filter(row=>row[1]&&row[2]===false).length} memory only${health.some(row=>!row[1])?' · unavailable: '+health.filter(row=>!row[1]).map(row=>row[0]).join(', '):''}`:'No node health information';
 get('cpu-memory-status').textContent=[data.error||'',data.collectedAt?'Sampled '+data.collectedAt.replace('T',' ').slice(0,19):'',`${rows.length} job/node series · ${points.length} complete time samples`,`${healthy.length}/${health.length} nodes reporting`].filter(Boolean).join(' · ');
 renderNodeUseMap(rows,now);
 if(!points.length){get('cpu-memory-summary').innerHTML='';get('cpu-memory-cpu-chart').innerHTML='<p class="empty">No CPU data for this selection.</p>';get('cpu-memory-mem-chart').innerHTML='<p class="empty">No memory data for this selection.</p>';get('cpu-memory-detail').textContent=series.length?'Try a different user, job ID or period.':'CPU and memory telemetry has not been collected yet.';get('cpu-memory-rows').innerHTML='<tr><td colspan="5" class="empty">No current monitored jobs match.</td></tr>';return;}
 const cpuPoints=points.filter(p=>p.cpus>0),avg=kind=>{const source=kind==='cpu'?cpuPoints:points;return source.length?source.reduce((sum,p)=>sum+(kind==='cpu'?100*p.cpu/p.cpus:100*p.rss/p.limit),0)/source.length:null;};
 const latest=points[points.length-1],latestCPU=cpuPoints[cpuPoints.length-1],start=(scope==='job'||(scope==='all'&&/^\d+(?:_\d+)?$/.test(query)))?points[0].t:cutoff,end=now;
 get('cpu-memory-summary').innerHTML=`<span>Mean CPU <b>${avg('cpu')===null?'—':fmt(avg('cpu'))+'%'}</b></span><span>Mean memory RSS <b>${fmt(avg('mem'))}%</b></span><span>Latest CPU headroom <b>${latestCPU?fmt(Math.max(0,latestCPU.cpus-latestCPU.cpu))+' cores':'—'}</b></span><span>Latest memory headroom <b>${fmt(Math.max(0,latest.limit-latest.rss))} GiB</b></span><span>${new Set(rows.map(r=>r[1])).size} jobs in selection</span>`;
 chart(get('cpu-memory-cpu-chart'),points,'cpu',start,end);chart(get('cpu-memory-mem-chart'),points,'mem',start,end);
 get('cpu-memory-detail').textContent='Hover either chart, or focus it and use arrow keys, to inspect used and assigned resources.';
 const current=new Map();for(const row of rows){const p=row[3][row[3].length-1];if(!p||p[0]<now-900)continue;const key=row[1]+'|'+row[2];let item=current.get(key);if(!item){item={id:row[1],user:row[2],nodes:[],cpu:0,cpus:0,assigned:0,rss:0,limit:0};current.set(key,item);}item.nodes.push(row[0]);if(p[1]!==null){item.cpu+=p[1];item.cpus+=p[2];}item.assigned+=p[2];item.rss+=p[3];item.limit+=p[4];}
 const jobs=[...current.values()].sort((a,b)=>(a.cpus?a.cpu/a.cpus:Infinity)-(b.cpus?b.cpu/b.cpus:Infinity)).slice(0,100);
 get('cpu-memory-rows').innerHTML=jobs.map(j=>`<tr><td><button type="button" class="job-id" data-cpu-job="${safe(j.id)}">${safe(j.id)}</button></td><td>${safe(j.user)}</td><td>${safe(j.nodes.join(', '))}</td><td>${j.cpus?fmt(j.cpu)+' / '+fmt(j.cpus)+' cores ('+fmt(100*j.cpu/j.cpus)+'%)':'unavailable · '+fmt(j.assigned)+' assigned cores'}</td><td>${fmt(j.rss)} / ${fmt(j.limit)} GiB (${fmt(100*j.rss/j.limit)}%)</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No current monitored jobs match.</td></tr>';
 get('cpu-memory-rows').querySelectorAll('[data-cpu-job]').forEach(button=>button.onclick=()=>{scopeEl.value='job';searchEl.value=button.dataset.cpuJob;render();get('cpu-memory-history').scrollIntoView({behavior:'smooth',block:'start'});});
}
const suggestions=[...new Set(series.flatMap(row=>[row[1],row[2]]))].sort();
get('cpu-memory-suggestions').innerHTML=suggestions.slice(0,2000).map(v=>`<option value="${safe(v)}"></option>`).join('');
scopeEl.onchange=render;searchEl.oninput=render;periodEl.onchange=render;get('cpu-node-map-metric').onchange=render;get('cpu-node-map-low').onchange=render;
try{render();}catch(error){get('cpu-memory-status').textContent='CPU and memory chart error: '+String(error);}
})();
