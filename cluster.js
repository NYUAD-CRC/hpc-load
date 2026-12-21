let accountChartSelection=null,chartDisplayMode='pie';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const C={single:'#60a5fa',multi:'#a78bfa',other:'#fbbf24',free:'#415069'};
const gib=m=>(m/1024).toLocaleString(undefined,{maximumFractionDigits:1});
const category=j=>j.state!=='RUNNING'?j.state:j.nodes===1?'Single-node':'Multinode';
const jobColor=j=>`hsl(${j.index*137.508%360},70%,65%)`;
const color=j=>$('mode').value==='job'?jobColor(j):j.state!=='RUNNING'?C.other:j.nodes===1?C.single:C.multi;
const compare=(a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true});
const tableSort={running:{key:'nodes',direction:-1},pending:{key:'waitSeconds',direction:-1}};
const numericSortKeys=new Set(['nodes','cpus','reqCPUs','reqGPUs','priority','waitSeconds','queueWaitSeconds','sinceStartSeconds','remainingSeconds']);
function compareSorted(a,b,state){
 const value=j=>state.key==='remainingSeconds'&&j.timeUnlimited?Infinity:j[state.key];
 const av=value(a),bv=value(b),missing=v=>v===null||v===undefined||v==='';
 if(missing(av)||missing(bv))return missing(av)===missing(bv)?compare(a.id,b.id):(missing(av)?1:-1);
 const difference=numericSortKeys.has(state.key)?(av===bv?0:av<bv?-1:1):compare(av,bv);
 return state.direction*difference||compare(a.id,b.id);
}
function updateSortHeaders(){
 document.querySelectorAll('.column-sort').forEach(button=>{
  const state=tableSort[button.dataset.sortTable==='pending-wait'?'pending':'running'];
  const selected=state.key===button.dataset.sortKey;
  button.parentElement.setAttribute('aria-sort',selected?(state.direction===1?'ascending':'descending'):'none');
  button.querySelector('.sort-arrow').textContent=selected?(state.direction===1?'↑':'↓'):'↕';
 });
}
let pinned=null,hovered=null,selectedNode=null,hoveredNode=null;
let nodeElements=[],segmentElements=[],groupElements=[];
const allNodes=D.nodes;
const originalSummary=D.summary;
const masterQuery=()=>$('master-user').value.trim().toLowerCase();
const matchesMaster=j=>!masterQuery()||[j.user,j.account].some(value=>String(value||'').toLowerCase().includes(masterQuery()));
const activeJob=()=>$('highlight').checked?(hovered!==null?hovered:pinned):null;
const telemetry=D.cpuMetrics||{},telemetryNow=telemetry.collectedEpoch||0;
const monitored=new Map((telemetry.nodes||[]).map(row=>[row[0],{up:row[1],cpu:row[2]}]));
const measured=new Map();
for(const row of telemetry.series||[]){
 const points=row[3]||[],last=points[points.length-1];
 if(!last||last[0]<telemetryNow-1200)continue;
 const window=points.filter(p=>p[0]>=telemetryNow-7200),cpuSamples=window.filter(p=>p[1]!==null);
 const cpu=cpuSamples.length>=9&&cpuSamples[cpuSamples.length-1][0]-cpuSamples[0][0]>=5400?100*cpuSamples.reduce((n,p)=>n+p[1],0)/cpuSamples.reduce((n,p)=>n+p[2],0):null;
 const memory=window.length>=9&&window[window.length-1][0]-window[0][0]>=5400&&last[5]!=null?100*last[5]/last[4]:null;
 measured.set(row[0]+'|'+row[1]+'|'+row[2],{cpu,memory,used:last[1],assigned:last[2],rss:last[3],limit:last[4],peakGiB:last[5],stamp:last[0]});
}
const telemetryFor=(node,job)=>measured.get(node+'|'+job.id+'|'+job.user);
const telemetryMode=()=>$('mode').value==='underuse';
const jobUseCache=new Map();
function jobUse(job){
 if(jobUseCache.has(job.index))return jobUseCache.get(job.index);
 const placements=job.placements||[],records=placements.map(p=>telemetryFor(p.node,job));
 const requested=job.requestedMemoryGiB==null?null:Number(job.requestedMemoryGiB),allocated=placements.reduce((n,p)=>n+(p.mem||0)/1024,0);
 const memoryEligible=requested!==null&&Number.isFinite(requested)&&requested>3.75*job.cpus;
 const cpuComplete=placements.length>0&&records.every(r=>r&&r.cpu!==null);
 const memoryComplete=placements.length>0&&records.every(r=>r&&r.peakGiB!==null)&&allocated>0;
 const cpu=cpuComplete?records.reduce((n,r,i)=>n+r.cpu*placements[i].cpus,0)/placements.reduce((n,p)=>n+p.cpus,0):null;
 const peak=memoryComplete?100*records.reduce((n,r)=>n+r.peakGiB,0)/allocated:null;
 const cpuLow=cpu!==null&&cpu<75,memoryLow=memoryEligible&&peak!==null&&peak<75;
 const complete=cpu!==null&&requested!==null&&(!memoryEligible||peak!==null);
 const status=job.state!=='RUNNING'||!placements.length?'unknown':cpuLow||memoryLow?'underused':complete?'adequate':'unknown';
 const reasons=[cpuLow?'CPU below 75%':null,memoryLow?'Memory peak below 75%':null].filter(Boolean);
 const result={status,reasons,cpu,peak,requested:requested!==null&&Number.isFinite(requested)?requested:null,allocated,memoryEligible,cpuComplete,memoryComplete,cpuLow,memoryLow};
 jobUseCache.set(job.index,result);return result;
}
const measuredColor=job=>({underused:'#e97569',adequate:'#55bf91',unknown:'#718094'})[jobUse(job).status];
function telemetryDetail(node,job){
 const record=job?telemetryFor(node,job):null,state=monitored.get(node),label=job?`Job ${job.id} on ${node}`:node;
 if(!job){
  if(!state)return `<div class="telemetry-detail"><b>${esc(label)}</b><p class="note">No CPU or memory telemetry for this node.</p></div>`;
  return `<div class="telemetry-detail"><b>Measured use</b><p class="note">${state.up?(state.cpu?'CPU and memory':'Memory only; CPU counter unavailable'):'Monitoring target unavailable'}. Select a job block for its measurements.</p></div>`;
 }
 const use=jobUse(job),value=v=>v===null?'Unavailable':v.toFixed(1)+'%';
 const status=use.status==='underused'?'Underutilized · '+use.reasons.join(' and '):use.status==='adequate'?'At or above thresholds':'Insufficient job-wide measurements';
 const summary=`<div class="telemetry-detail"><b>${esc(status)}</b><p>Job-wide 2h CPU: ${value(use.cpu)}<br>Requested memory: ${use.requested===null?'Unknown':use.requested.toFixed(1)+' GiB'} · ${use.memoryEligible?'above':'at or below'} 3.75 GiB/CPU threshold<br>Allocated memory: ${use.allocated.toFixed(1)} GiB<br>Job-wide peak / allocated memory: ${use.memoryEligible?value(use.peak):'Not assessed below request threshold'}</p></div>`;
 if(!state||!state.up||!record)return summary+`<p class="note">${!state?'No telemetry for '+esc(node):!state.up?'Monitoring target unavailable':'No recent matching cgroup sample on '+esc(node)}.</p>`;
 return summary+`<div class="telemetry-detail"><b>On ${esc(node)}</b><p>2h CPU average: ${value(record.cpu)}<br>Current CPU: ${record.used===null?'Unavailable':record.used.toFixed(1)+' / '+record.assigned+' cores'}<br>Memory peak charge: ${record.peakGiB===null?'Unavailable':record.peakGiB.toFixed(1)+' GiB'}<br>Current RSS: ${record.rss.toFixed(1)} / ${record.limit.toFixed(1)} GiB</p>${use.status==='underused'?`<button type="button" class="monitor-jump" data-monitor-job="${job.index}">View in underutilized tables</button>`:''}</div>`;
}
function wireUnderuseJump(){document.querySelectorAll('#panel .monitor-jump').forEach(button=>button.onclick=()=>{const index=Number(button.dataset.monitorJob);if($('underuse-search').value){$('underuse-search').value='';renderUnderuseTables()}const row=document.querySelector(`[data-underuse-job="${index}"]`);(row||$('underutilized-jobs')).scrollIntoView({behavior:'smooth',block:'center'})});}

function renderUnderuseTables(){
 const query=$('underuse-search').value.trim().toLowerCase();
 const jobs=D.jobs.filter(j=>j.state==='RUNNING'&&matchesMaster(j)&&jobInSelectedGroup(j)&&(!query||[j.id,j.user,j.account,j.qos].some(v=>String(v||'').toLowerCase().includes(query))));
 const cpu=jobs.filter(j=>jobUse(j).cpuLow).sort((a,b)=>b.cpus*(1-jobUse(b).cpu/100)-a.cpus*(1-jobUse(a).cpu/100)||compare(a.id,b.id));
 const memory=jobs.filter(j=>jobUse(j).memoryLow).sort((a,b)=>(jobUse(b).allocated*(1-jobUse(b).peak/100))-(jobUse(a).allocated*(1-jobUse(a).peak/100))||compare(a.id,b.id));
 const id=j=>`<button type="button" class="underuse-job" data-underuse-select="${j.index}" title="Select job ${esc(j.id)} in node map">${esc(j.id)}</button>`;
 const shared=j=>`<td>${id(j)}</td><td>${esc(j.user)}</td><td>${esc(j.account||'—')}</td>`;
 $('underuse-cpu-count').textContent=`${cpu.length} jobs`;
 $('underuse-memory-count').textContent=`${memory.length} jobs`;
 $('underuse-cpu-rows').innerHTML=cpu.map(j=>`<tr data-underuse-job="${j.index}">${shared(j)}<td>${j.cpus}</td><td class="underuse-value">${jobUse(j).cpu.toFixed(1)}%</td><td>${(j.cpus*(1-jobUse(j).cpu/100)).toFixed(1)}</td><td>${j.nodes}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">No CPU-underutilized jobs match.</td></tr>';
 $('underuse-memory-rows').innerHTML=memory.map(j=>{const u=jobUse(j);return `<tr data-underuse-job="${j.index}">${shared(j)}<td>${u.requested.toFixed(1)} GiB</td><td>${u.allocated.toFixed(1)} GiB</td><td>${(u.allocated*u.peak/100).toFixed(1)} GiB</td><td class="underuse-value">${u.peak.toFixed(1)}%</td><td>${j.nodes}</td></tr>`}).join('')||'<tr><td colspan="8" class="empty">No memory-underutilized jobs match.</td></tr>';
 document.querySelectorAll('.underuse-job').forEach(button=>{const index=Number(button.dataset.underuseSelect);button.onmouseenter=()=>{hovered=index;applyHighlight()};button.onmouseleave=()=>{hovered=null;applyHighlight()};button.onfocus=()=>{hovered=index;applyHighlight()};button.onblur=()=>{hovered=null;applyHighlight()};button.onclick=()=>pin(index)});
 document.querySelectorAll('tr[data-underuse-job]').forEach(row=>row.classList.toggle('pinned',pinned===Number(row.dataset.underuseJob)));
}


function renderMap(){
 const groups=[...new Set(D.nodes.map(n=>n.group))];
 const legend=telemetryMode()?[['#e97569','Underutilized'],['#55bf91','At or above thresholds'],['#718094','Insufficient measurements']]:$('mode').value==='category'?[[C.single,'Single-node job'],[C.multi,'Multinode job'],[C.other,'Completing / other']]:[['#a78bfa','One consistent color per job']];
 $('legend').innerHTML=legend.concat([[C.free,'Unallocated CPUs'],['#2dd4bf','Reserved RAM'],['#d98b96','Restricted state outline']]).map(([c,t])=>`<span><i class="swatch" style="background:${c}"></i>${t}</span>`).join('')+(telemetryMode()?'<span class="note">CPU &lt;75%, or peak memory &lt;75% when requested memory &gt;3.75 GiB per CPU. Requires measurements from every job node.</span>':'');
 $('map').innerHTML=groups.map(group=>`<section class="node-group" data-group="${esc(group)}"><h3>${esc(group)} <span class="note">${D.nodes.filter(n=>n.group===group).length} nodes</span></h3><div class="grid">`+D.nodes.filter(n=>n.group===group).map(n=>{
  const title=`${n.name} · ${n.state}\n${n.allocated}/${n.total} allocated CPUs; ${n.free} unallocated\n${gib(n.memAllocated)}/${gib(n.mem)} GiB reserved RAM${n.allocationDelta?'\nSnapshot difference: '+n.allocationDelta+' CPUs':''}`;
  return `<div role="button" tabindex="0" class="node ${n.blocked?'restricted':''}${telemetryMode()&&!monitored.has(n.name)?' telemetry-missing':''}${telemetryMode()&&monitored.get(n.name)?.cpu===false?' telemetry-memory-only':''}" data-node="${esc(n.name)}" title="${esc(title)}"><div class="node-name"><b>${esc(n.name)}${n.allocationDelta?'*':''}</b><small>${n.jobs.length}j</small></div><div class="bar">`+n.jobs.map(p=>{const j=D.jobs[p.job],use=jobUse(j);const detail=telemetryMode()?` · ${use.status==='underused'?use.reasons.join(' and '):use.status==='adequate'?'at or above thresholds':'insufficient job-wide measurements'}`:'';return `<span class="segment" data-job="${p.job}" title="${esc(j.id+' · '+j.user+' · '+p.cpus+'/'+n.total+' CPUs'+detail)}" style="width:${100*p.cpus/Math.max(1,n.total)}%;background:${telemetryMode()?measuredColor(j):color(j)}"></span>`}).join('')+`</div><div class="mem"><div style="width:${Math.max(0,Math.min(100,100*n.memAllocated/Math.max(1,n.mem)))}%"></div></div><div class="free-label">${n.allocated}/${n.total} · ${n.free} free</div></div>`;
 }).join('')+'</div></section>').join('');
 nodeElements=[...document.querySelectorAll('.node[data-node]')];
 segmentElements=[...document.querySelectorAll('.segment[data-job]')];
 groupElements=[...document.querySelectorAll('.node-group')];
 nodeElements.forEach(el=>{
  el.onmouseenter=()=>{hoveredNode=el.dataset.node;applyHighlight()};el.onmouseleave=()=>{hoveredNode=null;hovered=null;applyHighlight()};el.onclick=event=>{selectedNode=el.dataset.node;const segment=event.target.closest('[data-job]');if(segment)pin(+segment.dataset.job);else applyHighlight()};
  el.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();el.click()}};
 });
 segmentElements.forEach(el=>{el.onmouseenter=()=>{hovered=+el.dataset.job;applyHighlight()};el.onmouseleave=()=>{hovered=null;applyHighlight()};el.onfocus=()=>{hovered=+el.dataset.job;applyHighlight()};el.onblur=()=>{hovered=null;applyHighlight()}});
 applyHighlight();
}

function nodeMatchesSearch(n){
 const query=$('node-search').value.toLowerCase().trim();
 if(!query||n.name.toLowerCase().includes(query))return true;
 return n.jobs.some(p=>{
  const job=D.jobs[p.job];
  return job&&[job.user,job.id,job.internalId].some(value=>String(value??'').toLowerCase().includes(query));
 });
}

function nodeVisible(n,active){
 return active!==null||(($('group').value==='all'||n.group===$('group').value)&&(!$('partial').checked||n.partial)&&nodeMatchesSearch(n));
}

function applyHighlight(){
 const active=activeJob(),job=active===null?null:D.jobs[active];
 const cpuFilter=$('cpu-min').value!==''||$('cpu-max').value!=='';
 const eligible=new Set((cpuFilter?filteredJobs():D.jobs.filter(matchesMaster)).map(j=>j.index));
 const matchingJobs=job?(eligible.has(job.index)?[job]:[]):D.jobs.filter(j=>eligible.has(j.index));
 const matched=new Set(matchingJobs.flatMap(j=>j.placements.map(p=>p.node)));
 const filtering=active!==null||cpuFilter;
 const lookup=new Map(D.nodes.map(n=>[n.name,n]));
 nodeElements.forEach(el=>{const n=lookup.get(el.dataset.node);el.hidden=!nodeVisible(n,active);el.classList.toggle('is-muted',filtering&&!matched.has(n.name));el.classList.toggle('is-match',filtering&&matched.has(n.name));el.classList.toggle('selected',selectedNode===n.name)});
 segmentElements.forEach(el=>el.classList.toggle('is-muted',(active!==null&&+el.dataset.job!==active)||(cpuFilter&&!eligible.has(+el.dataset.job))));
 groupElements.forEach(el=>{el.hidden=![...el.querySelectorAll('.node')].some(n=>!n.hidden)});
 document.querySelectorAll('button.job-id').forEach(el=>el.setAttribute('aria-pressed',String(pinned===+el.dataset.job)));
 document.querySelectorAll('tr[data-job]').forEach(el=>el.classList.toggle('pinned',pinned===+el.dataset.job));
 document.querySelectorAll('tr[data-underuse-job]').forEach(el=>el.classList.toggle('pinned',pinned===+el.dataset.underuseJob));
 $('focus').textContent=job?`${hovered!==null?'Preview':'Pinned'}: ${job.id} · ${job.nodes} nodes · ${job.cpus} CPUs · all other nodes are gray`:$('highlight').checked?'Hover a job ID below to preview; click to pin its spread.':'Highlighting is off. Turn it on to preview or pin a job’s spread.';
 if(!job&&cpuFilter)$('focus').textContent=`CPU filter: ${eligible.size} matching jobs · ${matched.size} nodes · other nodes and jobs are gray`;
 renderPanel(job);
}

function pin(index){
 pinned=pinned===index?null:index;
 hovered=null;
 if(!$('highlight').checked)$('focus').textContent='Turn on highlighting to display the selection.';
 applyHighlight();
}

function renderPanel(job){
 if(job){
  $('panel').innerHTML=`<h2>${esc(job.id)}</h2><p>${esc(job.user)} · ${esc(job.name)}<br>${category(job)} · ${job.nodes} nodes · ${job.cpus} CPUs</p><h3>CPUs on each node</h3><div class="mini-spread">`+job.placements.map(p=>`<div class="mini-node">${esc(p.node)}<b>${p.cpus}/${p.total}</b></div>`).join('')+`</div><p class="note">${pinned===job.index?'Pinned selection. Clear it or click the ID again to release.':'Hover preview. Click the job ID to keep this spread selected.'}</p>${telemetryDetail(job.placements.find(p=>p.node===(hoveredNode||selectedNode))?.node||job.placements[0]?.node||'',job)}`;
  wireUnderuseJump();return;
 }
 const n=D.nodes.find(n=>n.name===(hoveredNode||selectedNode));
 if(!n){$('panel').innerHTML=`<h2>Explore the cluster</h2><p>${D.summary.partialNodes} partially allocated nodes<br>${D.summary.sharedNodes} nodes sharing multiple jobs<br>${D.summary.mixedTypeNodes} nodes hosting both job categories<br>${D.summary.memoryBlocked} nodes with free CPUs and no unallocated RAM</p><h3>Job spread</h3><p>The table below lists the exact CPU allocation on every node for each job. Hover to preview; click to pin. </p><p class="note">Click a node for its job list and CPU-ID grid.</p>`;return}
 const cells=Array.from({length:n.total},()=>[]);
 for(const p of n.jobs)for(const range of p.ids.split(',')){const a=range.split('-').map(Number);for(let i=a[0];i<=(a[1]??a[0]);i++)if(cells[i])cells[i].push(p.job)}
 $('panel').innerHTML=`<h2>${esc(n.name)}</h2><p>${esc(n.state)}<br>${n.allocated}/${n.total} CPUs allocated<br>${gib(n.memAllocated)}/${gib(n.mem)} GiB RAM reserved<br>${gib(n.memFree)} GiB unallocated RAM</p>${n.allocationDelta?`<p class="badge">Job details differ from CPUAlloc by ${n.allocationDelta} CPUs.</p>`:''}<h3>CPU IDs, left to right</h3><div class="cores">`+cells.map((js,i)=>`<div class="core" title="CPU ${i}: ${js.length?js.map(j=>esc(D.jobs[j].id)).join(', '):(masterQuery()?'other jobs or unallocated':'unallocated')}" style="background:${js.length?color(D.jobs[js[0]]):C.free}"></div>`).join('')+`</div><p class="note">Partitions: ${esc(n.partitions)}<br>Configured GRES: ${esc(n.gres)}</p>${telemetryDetail(n.name,null)}`+n.jobs.map(p=>{const j=D.jobs[p.job];return `<div class="job"><button class="panel-job" data-job="${p.job}">${esc(j.id)}</button> · ${esc(j.user)}<br>${p.cpus}/${n.total} CPUs here · ${gib(p.mem)} GiB<br>${j.nodes} total nodes</div>`}).join('');
 document.querySelectorAll('.panel-job').forEach(b=>b.onclick=()=>pin(+b.dataset.job));wireUnderuseJump();
}

function jobInSelectedGroup(job){
 const group=$('group').value;
 if(group==='all')return true;
 const nodes=new Set(D.nodes.filter(n=>n.group===group).map(n=>n.name));
 return job.placements.some(p=>nodes.has(p.node));
}

function jobInCpuRange(job){
 const min=$('cpu-min'),max=$('cpu-max');
 if(!min.validity.valid||!max.validity.valid)return false;
 const low=min.value===''?0:Number(min.value),high=max.value===''?Infinity:Number(max.value);
 return job.cpus>=low&&job.cpus<=high;
}

function filteredJobs(){
 const q=$('job-search').value.toLowerCase().trim(),type=$('job-type').value,sort=$('job-sort').value;
 return D.jobs.filter(j=>matchesMaster(j)&&matchesJobFields(j,'running')&&jobInSelectedGroup(j)&&jobInCpuRange(j)&&(type==='active'||j.state==='RUNNING')&&(type!=='multi'||j.nodes>1)&&(type!=='single'||j.nodes===1)&&(!q||[j.id,j.internalId,j.user,j.name,j.account,j.qos,...j.placements.map(p=>p.node)].some(v=>String(v??'').toLowerCase().includes(q)))).sort((a,b)=>compareSorted(a,b,tableSort.running));
}

function matchesJobFields(job,table){
 return (!accountChartSelection||(chartJobGroup(job)?.name===accountChartSelection.account&&(!accountChartSelection.user||job.user===accountChartSelection.user)))&&['account','qos'].every(key=>!$(table+'-'+key).value||String(job[key]||'')===$(table+'-'+key).value);
}
function compactAllocations(job){
 if(!job.placements.length)return '<span class="badge">Unavailable</span>';
 const p=job.placements[0];
 const full=job.placements.map(p=>`${p.node} ${p.cpus}/${p.total}`).join('; ');
 return `<div class="allocations" title="${esc(full)}"><span class="allocation">${esc(p.node)} <b>${p.cpus}/${p.total}</b></span>${job.placements.length>1?'<span class="allocation-overflow" aria-label="More nodes; select job ID for full allocation">+</span>':''}</div>`;
}
function renderTable(){
 hovered=null;
 const jobs=filteredJobs();
 $('table-count').textContent=`${jobs.length} jobs shown`;
 $('rows').innerHTML=jobs.map(j=>`<tr data-job="${j.index}"><td><button class="job-id" data-job="${j.index}" aria-pressed="${pinned===j.index}">${esc(j.id)}</button></td><td class="job-name"><b>${esc(j.user)}</b><br>${esc(j.name)}</td><td>${esc(j.account||'—')}</td><td>${esc(j.qos||'—')}</td><td>${esc(j.state)}<br><span class="note">${j.nodes===1?'Single-node':'Multinode'}</span></td><td class="numeric">${j.nodes}${j.placementNodes!==j.nodes?'*':''}</td><td class="numeric">${j.cpus}${j.placementCPUs!==j.cpus?'*':''}</td><td class="numeric" title="Submitted: ${esc(j.submittedAt||'Unavailable')} · Started: ${esc(j.startedAt||'Unavailable')}">${formatWait(j.queueWaitSeconds)}</td><td class="numeric" title="Started: ${esc(j.startedAt||'Unavailable')}">${formatWait(j.sinceStartSeconds)}</td><td class="numeric" title="Scheduled end: ${esc(j.endsAt||'Unavailable')}">${formatRemaining(j)}</td><td>${compactAllocations(j)}</td></tr>`).join('')||'<tr><td colspan="11" class="empty">No jobs match these filters.</td></tr>';
 document.querySelectorAll('button.job-id').forEach(b=>{
  b.onmouseenter=()=>{hovered=+b.dataset.job;applyHighlight()};
  b.onmouseleave=()=>{hovered=null;applyHighlight()};
  b.onfocus=()=>{hovered=+b.dataset.job;applyHighlight()};
  b.onblur=()=>{hovered=null;applyHighlight()};
  b.onclick=()=>pin(+b.dataset.job);
 });
 applyHighlight();
}

function csvText(jobs){
 const quote=x=>'"'+String(x).replace(/"/g,'""')+'"';
 return [['Job ID','Owner','Name','Account','QoS','State','Nodes','CPUs','Queue wait','Time since start','Time Remaining','Job CPUs / node capacity'],...jobs.map(j=>[j.id,j.user,j.name,j.account||'',j.qos||'',j.state,j.nodes,j.cpus,formatWait(j.queueWaitSeconds),formatWait(j.sinceStartSeconds),formatRemaining(j),j.placements.map(p=>`${p.node} ${p.cpus}/${p.total}`).join('; ')])].map(row=>row.map(quote).join(',')).join('\r\n');
}

function formatRemaining(job){return job.timeUnlimited?'Unlimited':formatWait(job.remainingSeconds)}

function formatWait(seconds){
 if(seconds===null||seconds===undefined)return 'Unavailable';
 let left=seconds,days=Math.floor(left/86400);left%=86400;
 let hours=Math.floor(left/3600);left%=3600;
 let minutes=Math.floor(left/60);
 let parts=[];
 if(days)parts.push(days+'d');
 if(hours||days)parts.push(hours+'h');
 parts.push(minutes+'m');
 return parts.join(' ');
}
function pendingReason(job){return String(job.reason||'Unknown').split(',')[0];}
let pendingPage=0;
const PENDING_PAGE_SIZE=250;
function renderPending(){
 const query=$('pending-search').value.toLowerCase().trim(),reason=$('pending-reason').value,gpu=$('pending-gpu').value;
 const pending=(D.pendingJobs||[]).filter(p=>matchesMaster(p)&&matchesJobFields(p,'pending')&&(gpu==='all'||(gpu==='gpu'?p.reqGPUs>0:p.reqGPUs===0))&&(reason==='all'||(reason==='priority-resources'?['Priority','Resources'].includes(pendingReason(p)):!['Priority','Resources'].includes(pendingReason(p))))&&(!query||[p.id,p.user,p.account,p.qos].some(value=>String(value??'').toLowerCase().includes(query)))).sort((a,b)=>compareSorted(a,b,tableSort.pending));
 pendingPage=Math.min(pendingPage,Math.max(0,Math.ceil(pending.length/PENDING_PAGE_SIZE)-1));
 const first=pendingPage*PENDING_PAGE_SIZE;
 $('pending-page-count').textContent=pending.length?`${(first+1).toLocaleString()}–${Math.min(first+PENDING_PAGE_SIZE,pending.length).toLocaleString()} of ${pending.length.toLocaleString()} jobs`: '0 jobs';
 $('pending-prev').disabled=pendingPage===0; $('pending-next').disabled=first+PENDING_PAGE_SIZE>=pending.length;
 $('pending-rows').innerHTML=pending.slice(first,first+PENDING_PAGE_SIZE).map(p=>'<tr><td>'+esc(p.id)+'</td><td>'+esc(p.user)+'</td><td>'+esc(p.account||'—')+'</td><td>'+esc(p.qos||'—')+'</td><td class="pending-name" title="'+esc(p.name)+'"><span>'+esc(Array.from(p.name||'').length>18?Array.from(p.name).slice(0,17).join('')+'+':p.name)+'</span></td><td class="numeric">'+esc(p.reqCPUs??'—')+'</td><td class="numeric">'+esc(p.reqGPUs??'—')+'</td><td class="numeric">'+esc(p.priority??'—')+'</td><td class="pending-reason-cell" title="'+esc(p.reason)+'"><span>'+esc(Array.from(p.reason||'').length>18?Array.from(p.reason).slice(0,17).join('')+'+':p.reason)+'</span></td><td class="numeric">'+formatWait(p.waitSeconds)+'</td><td title="Time from snapshot until Slurm estimated start; may change">'+esc(formatEstimatedStart(p))+'</td></tr>').join('')||'<tr><td colspan="11" class="empty">'+((query||masterQuery()||reason!=='all'||gpu!=='all')?'No pending jobs match these filters.':'No pending jobs at this snapshot.')+'</td></tr>';
}
$('pending-reason').innerHTML='<option value="all">All</option><option value="priority-resources">Priority / Resources</option><option value="other">Other</option>';
$('pending-reason').onchange=()=>{pendingPage=0;renderPending()};
$('pending-gpu').onchange=()=>{pendingPage=0;renderPending()};
$('pending-search').oninput=()=>{pendingPage=0;renderPending()};
$('pending-account').addEventListener('change',()=>{pendingPage=0;renderPending()});
$('pending-qos').addEventListener('change',()=>{pendingPage=0;renderPending()});
$('pending-prev').onclick=()=>{pendingPage=Math.max(0,pendingPage-1);renderPending()};
$('pending-next').onclick=()=>{pendingPage++;renderPending()};
renderPending();
$('stamp').textContent=`Snapshot ${D.started.replace('T',' ').replace(/\.\d+/,'')} · ${D.nodes.length} configured nodes${refreshSeconds?' · page reloads every '+refreshSeconds+' seconds':''}`;
function renderStats(){
 renderOODStats();
 $('stats').innerHTML=[[D.summary.running,'Running jobs'],[D.summary.single,'Single-node'],[D.summary.multi,'Multinode'],[D.summary.partialNodes,'Partially allocated nodes'],[D.summary.allocatedCPUs.toLocaleString()+' / '+D.summary.totalCPUs.toLocaleString(),masterQuery()?'Matching CPUs / capacity of matching nodes':'Allocated / configured CPUs']].map(([v,t])=>`<div class="stat"><b>${v}</b><span>${t}</span></div>`).join('');
}
renderStats();
$('group').innerHTML='<option value="all">All</option>'+[...new Set(D.nodes.map(n=>n.group))].map(g=>`<option value="${esc(g)}">${esc(g)}</option>`).join('');
$('validation-title').textContent=`Snapshot validation: ${D.summary.mismatches.length} node differences, ${D.warnings.length} detail notes`;
$('validation').innerHTML='<p>Collection: '+esc(D.started)+' to '+esc(D.ended)+'. Running-job counts exclude completing, suspended and configuring allocations. Heterogeneous-job components count as separate Slurm allocation records.</p>'+D.summary.mismatches.map(m=>`<p>${esc(m.node)}: job CPU details minus node CPUAlloc = ${m.delta}. Its bars show detailed job allocations.</p>`).join('')+D.warnings.map(w=>`<p>${esc(w)}</p>`).join('');
$('mode').onchange=()=>{hovered=null;hoveredNode=null;renderMap()};
$('group').onchange=()=>{hovered=null;if(pinned!==null&&!jobInSelectedGroup(D.jobs[pinned]))pinned=null;selectedNode=null;renderTable();renderUnderuseTables()};
for(const id of ['partial','highlight'])$(id).onchange=()=>{hovered=null;applyHighlight()};
$('node-search').oninput=applyHighlight;
$('underuse-search').oninput=renderUnderuseTables;
$('job-type').onchange=renderTable;
$('job-sort').onchange=()=>{const key=$('job-sort').value;tableSort.running={key,direction:numericSortKeys.has(key)?-1:1};updateSortHeaders();renderTable()};
$('job-search').oninput=renderTable;
for(const id of ['cpu-min','cpu-max'])$(id).oninput=()=>{
 const min=$('cpu-min'),max=$('cpu-max');
 $('cpu-error').textContent=(!min.validity.valid||!max.validity.valid)?'Use non-negative whole numbers.':(min.value!==''&&max.value!==''&&Number(min.value)>Number(max.value))?'Minimum exceeds maximum.':'';
 hovered=null;if(pinned!==null&&!jobInCpuRange(D.jobs[pinned]))pinned=null;renderTable();
};
$('clear').onclick=()=>{hovered=null;pinned=null;applyHighlight()};
$('reset').onclick=()=>{pendingPage=0;$('pending-chart-reason').value='all';accountChartSelection=null;setChartDisplayMode('pie');for(const table of ['running','pending'])for(const key of ['account','qos'])$(table+'-'+key).value='';tableSort.running={key:'nodes',direction:-1};tableSort.pending={key:'waitSeconds',direction:-1};updateSortHeaders();$('master-user').value='';applyMasterUser();$('pending-search').value='';$('pending-reason').value='all';$('pending-gpu').value='all';renderPending();$('cpu-min').value='';$('cpu-max').value='';$('cpu-error').textContent='';hovered=null;pinned=null;selectedNode=null;hoveredNode=null;$('mode').value='underuse';$('group').value='all';$('node-search').value='';$('partial').checked=false;$('highlight').checked=true;$('job-search').value='';$('job-type').value='all';$('job-sort').value='nodes';$('underuse-search').value='';renderMap();renderTable();renderUnderuseTables()};
document.addEventListener('keydown',event=>{if(event.key==='Escape')$('clear').click()});
$('download').onclick=()=>{const url=URL.createObjectURL(new Blob([csvText(filteredJobs())],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='slurm-job-allocations.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
renderMap();renderTable();renderUnderuseTables();
if(refreshSeconds>0)setTimeout(()=>location.reload(),refreshSeconds*1000);

// Edge drag handles also support keyboard resizing in 20px increments.
const resizeLayout=document.getElementById('map-layout'),resizeFrame=document.getElementById('map-frame');
function setMapDimension(axis,value){
 if(axis==='height'){
  resizeLayout.style.setProperty('--node-map-height',Math.max(180,Math.min(1400,value))+'px');
 }else{
  const mobile=window.innerWidth<=600;
  const maximum=Math.max(180,resizeLayout.clientWidth-(mobile?0:158));
  const width=Math.max(180,Math.min(maximum,value));
  resizeLayout.style.setProperty('--node-map-width',width+'px');
  resizeLayout.style.setProperty('--mobile-map-width',width+'px');
  resizeLayout.classList.add('width-adjusted');
 }
}
for(const [id,axis] of [['map-resize-right','width'],['map-resize-bottom','height']]){
 const handle=document.getElementById(id);let drag=null;
 handle.addEventListener('pointerdown',event=>{
  if(event.button!==0)return;
  const rect=resizeFrame.getBoundingClientRect();
  drag={pointer:event.pointerId,start:axis==='width'?event.clientX:event.clientY,size:rect[axis]};
  handle.setPointerCapture(event.pointerId);event.preventDefault();
 });
 handle.addEventListener('pointermove',event=>{if(drag&&event.pointerId===drag.pointer)setMapDimension(axis,drag.size+(axis==='width'?event.clientX:event.clientY)-drag.start)});
 for(const type of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(type,()=>{drag=null});
 handle.addEventListener('keydown',event=>{
  const negative=axis==='width'?'ArrowLeft':'ArrowUp',positive=axis==='width'?'ArrowRight':'ArrowDown';
  if(event.key===negative||event.key===positive){event.preventDefault();setMapDimension(axis,resizeFrame.getBoundingClientRect()[axis]+(event.key===positive?20:-20))}
 });
}
window.addEventListener('resize',()=>{if(resizeLayout.classList.contains('width-adjusted'))setMapDimension('width',parseFloat(resizeLayout.style.getPropertyValue('--node-map-width')))});
const resetWithMapSize=document.getElementById('reset').onclick;
document.getElementById('reset').onclick=()=>{resetWithMapSize();resizeLayout.style.removeProperty('--node-map-height');resizeLayout.style.removeProperty('--node-map-width');resizeLayout.style.removeProperty('--mobile-map-width');resizeLayout.classList.remove('width-adjusted')};

function applyMasterUser(){
 pendingPage=0;hovered=null;pinned=null;selectedNode=null;
 const query=masterQuery();
 D.nodes=query?allNodes.filter(n=>n.jobs.some(p=>matchesMaster(D.jobs[p.job]))).map(n=>({...n,jobs:n.jobs.filter(p=>matchesMaster(D.jobs[p.job]))})):allNodes;
 const running=D.jobs.filter(j=>matchesMaster(j)&&j.state==='RUNNING');
 D.summary=query?{...originalSummary,running:running.length,single:running.filter(j=>j.nodes===1).length,multi:running.filter(j=>j.nodes>1).length,
 partialNodes:D.nodes.filter(n=>n.partial).length,sharedNodes:D.nodes.filter(n=>n.jobs.length>1).length,
 mixedTypeNodes:D.nodes.filter(n=>n.jobs.some(p=>D.jobs[p.job].nodes===1)&&n.jobs.some(p=>D.jobs[p.job].nodes>1)).length,
 memoryBlocked:D.nodes.filter(n=>n.free>0&&n.memFree<=0).length,
 allocatedCPUs:D.nodes.reduce((sum,n)=>sum+n.jobs.reduce((a,p)=>a+p.cpus,0),0),totalCPUs:D.nodes.reduce((sum,n)=>sum+n.total,0)}:originalSummary;
 renderStats();renderMap();renderTable();renderUnderuseTables();renderPending();renderAccountChart();
 if(query){
  $('focus').textContent=`User/account filter: ${query} · ${running.length} running jobs · ${D.nodes.length} nodes. Node capacity/free values include all users.`;
  if(!D.nodes.length)$('map').innerHTML='<p class="empty">No allocated nodes match this user or account.</p>';
 }
}
$('master-user').oninput=applyMasterUser;
$('master-clear').onclick=()=>{$('master-user').value='';applyMasterUser()};

document.querySelectorAll('.column-sort').forEach(button=>button.addEventListener('click',()=>{
 const pending=button.dataset.sortTable==='pending-wait',name=pending?'pending':'running',key=button.dataset.sortKey;
 const previous=tableSort[name];
 tableSort[name]={key,direction:previous.key===key?-previous.direction:(numericSortKeys.has(key)?-1:1)};
 if(pending)renderPending();else{$('job-sort').value=key;renderTable()}
 updateSortHeaders();
}));
updateSortHeaders();



function formatEstimatedStart(job){
 if(!job.expectedStart)return 'Not estimated';
 const start=Date.parse(job.expectedStart),snapshot=Date.parse(D.ended||D.started);
 if(!Number.isFinite(start)||!Number.isFinite(snapshot))return 'Not estimated';
 const seconds=Math.ceil((start-snapshot)/1000);
 if(seconds<=0)return 'Estimate passed';
 if(seconds<60)return '<1m';
 return formatWait(seconds);
}



function loadColor(value){return value===null?'#94a3b8':value>=90?'#ef7474':value>=70?'#efbb66':'#51caa5';}
function resourceCards(){
 const fmt=v=>v===null||v===undefined?'—':Number(v).toLocaleString();
 const metric=(label,value,detail='')=>`<div><dt>${label}</dt><dd>${fmt(value)}${detail?`<small>${detail}</small>`:''}</dd></div>`;
 const cards=(D.clusterUsage||[]).map(r=>`<article class="resource-card" style="--load-color:${loadColor(r.usage)}"><div class="resource-card-top"><div><h2>${esc(r.name)}</h2><small>CPU allocation · compute</small></div><span class="resource-percent">${r.available&&r.usage!==null?r.usage+'%':'—'}</span></div><div class="resource-meter" aria-hidden="true"><span style="width:${r.usage||0}%"></span></div><dl>${metric('Total CPUs',r.available?r.total:null)}${metric('Allocated CPUs',r.available?r.allocated:null)}${metric('Idle nodes',r.available?r.idleNodes:null)}${metric('Idle CPUs',r.available?r.idleCPUs:null)}${metric('Large jobs · >64 CPUs',r.largeJobs,fmt(r.largeCPUs)+' CPUs')}${metric('Small jobs · ≤64 CPUs',r.smallJobs,fmt(r.smallCPUs)+' CPUs')}</dl><div class="resource-exceptions" title="numqueued CPULoad thresholds relative to allocated CPUs; unknown loads excluded"><span><b>${r.available?fmt(r.underloaded):'—'}</b> Underloaded nodes</span><span><b>${r.available?fmt(r.overloaded):'—'}</b> Overloaded nodes</span></div></article>`);
 const gpu=D.gpuSummary,groups=gpu?.groups||[],total=groups.reduce((n,g)=>n+g.total,0),used=groups.reduce((n,g)=>n+g.used,0),usage=total?Math.floor(used/total*100):null;
 cards.push(`<article class="resource-card" style="--load-color:${loadColor(usage)}"><div class="resource-card-top"><div><h2>GPUs</h2><small>Device allocation · condo</small></div><span class="resource-percent">${gpu?.available&&usage!==null?usage+'%':'—'}</span></div><div class="resource-meter" aria-hidden="true"><span style="width:${usage||0}%"></span></div><div class="gpu-total"><b>${gpu?.available?fmt(used):'—'}</b> allocated / <b>${gpu?.available?fmt(total):'—'}</b> total GPUs</div><table aria-label="GPU allocation by numqueued group"><thead><tr><th>Group</th><th>Total</th><th>Allocated</th><th>Idle</th><th>Usage</th></tr></thead><tbody>${groups.map(g=>`<tr><td><b>${esc(g.name)}</b></td><td>${gpu.available?fmt(g.total):'—'}</td><td>${gpu.available?fmt(g.used):'—'}</td><td>${gpu.available?fmt(g.idle):'—'}</td><td style="color:${loadColor(g.usage)};font-weight:750">${gpu.available&&g.usage!==null?g.usage+'%':'—'}</td></tr>`).join('')}</tbody></table><small>Idle = total − allocated; availability also depends on node state and policy.</small></article>`);
 $('cluster-usage').innerHTML=cards.join('');
}
resourceCards();

function setDashboardTheme(theme){
 document.documentElement.dataset.theme=theme;
 $('theme-toggle').textContent=theme==='light'?'Dark theme':'Light theme';
 $('theme-toggle').setAttribute('aria-pressed',String(theme==='light'));
}
setDashboardTheme(document.documentElement.dataset.theme==='light'?'light':'dark');
$('theme-toggle').addEventListener('click',()=>{
 const theme=document.documentElement.dataset.theme==='light'?'dark':'light';
 setDashboardTheme(theme);
 try{localStorage.setItem('slurm-dashboard-theme',theme);}catch(e){}
});

for(const table of ['running','pending']){
 const jobs=table==='running'?D.jobs:(D.pendingJobs||[]);
 for(const key of ['account','qos']){
  const select=$(table+'-'+key);
  const values=[...new Set(jobs.map(j=>j[key]).filter(Boolean))].sort(compare);
  select.innerHTML='<option value="">All</option>'+values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
  select.onchange=table==='running'?renderTable:renderPending;
 }
}

function chartJobGroup(job){
 const account=job.account||'Unknown',qos=job.qos||'';
 const condoAccount=account.startsWith('condo_');
 const condo=condoAccount?account.slice(6):(D.condoQos||[]).includes(qos)?qos:null;
 const mode=$('chart-groups').value;
 if((mode==='accounts'&&condo)||(mode==='condos'&&!condo))return null;
 return {name:condo?'Condo · '+condo:account};
}
function accountUsageRows(jobs){
 const accounts=new Map();
 for(const j of jobs){
  if(j.state!=='RUNNING')continue;
  const group=chartJobGroup(j);if(!group)continue;
  const name=group.name,user=j.user||'Unknown';
  if(!accounts.has(name))accounts.set(name,{name,cpus:0,jobs:0,users:new Map()});
  const a=accounts.get(name);a.cpus+=j.cpus;a.jobs++;
  if(!a.users.has(user))a.users.set(user,{name:user,cpus:0,jobs:0});
  const u=a.users.get(user);u.cpus+=j.cpus;u.jobs++;
 }
 return [...accounts.values()].sort((a,b)=>b.cpus-a.cpus||compare(a.name,b.name)).map(a=>({...a,users:[...a.users.values()].sort((a,b)=>b.cpus-a.cpus||compare(a.name,b.name))}));
}
function accountUserColor(user){
 if(!accountUserColor.colors){
  const users=[...new Set([...D.jobs,...(D.pendingJobs||[])].map(j=>j.user||'Unknown'))].sort();
  accountUserColor.colors=new Map(users.map((name,i)=>[name,`hsl(${(i*137.507764%360).toFixed(4)},${62+(i%3)*9}%,${48+(Math.floor(i/3)%3)*10}%)`]));
 }
 return accountUserColor.colors.get(user)||'#94a3b8';
}
let selectedFairshare=null;
function fairshareArc(start,end,inner,outer){
 const point=(angle,radius)=>{const radians=(angle-90)*Math.PI/180;return [170+radius*Math.cos(radians),170+radius*Math.sin(radians)];};
 const [a,b,c,d]=[point(start,outer),point(end,outer),point(end,inner),point(start,inner)];
 return `M${a[0]},${a[1]} A${outer},${outer} 0 ${end-start>180?1:0} 1 ${b[0]},${b[1]} L${c[0]},${c[1]} A${inner},${inner} 0 ${end-start>180?1:0} 0 ${d[0]},${d[1]} Z`;
}
function renderFairshare(){
 const data=D.fairshare||{},groups=data.groups||[],overview=data.overview;
 $('fairshare-time').textContent=data.collectedAt?'Slurm snapshot '+new Date(data.collectedAt).toLocaleString():'';
 if(!overview||!overview.children.length){$('fairshare-chart').innerHTML=`<p class="fairshare-empty">${esc(data.error||'NYUAD fairshare data unavailable.')}</p>`;$('fairshare-legend').innerHTML='';$('fairshare-detail').textContent='';return;}
 const colors={institute:'#43c4b4',engineering:'#f3a35f',science:'#a996eb',collaborator:'#74a9df',humanities:'#e7c873',socialscience:'#df86ae',stern:'#8fbf88',students:'#be9bd0'};
 const parentColor=name=>colors[name]||'#91a8bf',expanded=new Map(groups.map(group=>[group.name,group]));
 const childColor=(parent,index)=>{const hue={institute:171,engineering:27,science:259}[parent]||210;return `hsl(${hue},${62+(index%3)*8}%,${38+(index%5)*9}%)`;};
 const values=mode=>overview.children.map(row=>Math.max(0,Number(row[mode])||0)),sum=values=>values.reduce((a,b)=>a+b,0);
 const pie=(mode,title)=>{
  const parents=overview.children,amounts=values(mode),total=sum(amounts)||1;let angle=0,inner='',outer='';
  parents.forEach((parent,i)=>{
   const width=360*amounts[i]/total,start=angle,end=angle+width;angle=end;
   if(width<=0)return;
   inner+=`<path class="fairshare-slice" tabindex="0" role="button" data-parent="${esc(parent.name)}" data-mode="${mode}" d="${fairshareArc(start,end,47,91)}" fill="${parentColor(parent.name)}" aria-label="${esc(parent.name+' · '+parent[mode].toFixed(2)+'% '+title)}"/>`;
   const group=expanded.get(parent.name);
   if(!group||!group.children.length){outer+=`<path class="fairshare-slice fairshare-unsplit" tabindex="0" role="button" data-parent="${esc(parent.name)}" data-mode="${mode}" d="${fairshareArc(start,end,96,145)}" fill="${parentColor(parent.name)}" aria-label="${esc(parent.name+' · '+parent[mode].toFixed(2)+'% '+title)}"/>`;return;}
   const children=group.children,childTotal=sum(children.map(child=>Math.max(0,Number(child[mode])||0)))||1;let childAngle=start;
   children.forEach((child,j)=>{const part=width*Math.max(0,Number(child[mode])||0)/childTotal,childEnd=childAngle+part;if(part>0)outer+=`<path class="fairshare-slice" tabindex="0" role="button" data-parent="${esc(parent.name)}" data-child="${esc(child.name)}" data-mode="${mode}" d="${fairshareArc(childAngle,childEnd,96,145)}" fill="${childColor(parent.name,j)}" aria-label="${esc(parent.name+' / '+child.name+' · '+child[mode].toFixed(2)+'% of '+parent.name+' '+title)}"/>`;childAngle=childEnd;});
  });
  return `<div class="fairshare-pie-card"><h3>${title}</h3><p>${mode==='allocated'?'Slurm NormShares':'Slurm EffectvUsage'}</p><svg viewBox="0 0 340 340" role="group" aria-label="${title} of NYUAD accounts and selected subaccounts">${inner}${outer}<circle cx="170" cy="170" r="43" class="fairshare-center"/><text x="170" y="166" text-anchor="middle" class="fairshare-center-title">NYUAD</text><text x="170" y="186" text-anchor="middle" class="fairshare-center-sub">100% of peers</text></svg></div>`;
 };
 $('fairshare-chart').innerHTML=pie('allocated','Allocated share')+pie('used','Effective usage');
 $('fairshare-legend').innerHTML=overview.children.map(row=>`<span><i style="background:${parentColor(row.name)}"></i><b>${esc(row.name)}</b><small>${row.allocated.toFixed(1)}% allocated · ${row.used.toFixed(1)}% used</small></span>`).join('')+groups.map(group=>`<details class="fairshare-subaccounts"><summary>${esc(group.name)} · ${group.children.length} subaccounts</summary><div class="fairshare-subaccount-grid">${group.children.map((child,j)=>`<span><i style="background:${childColor(group.name,j)}"></i><b>${esc(child.name)}</b><small>${child.allocated.toFixed(1)}% · ${child.used.toFixed(1)}%</small></span>`).join('')}</div></details>`).join('');
 let tip=$('fairshare-tooltip');if(!tip){tip=document.createElement('div');tip.id='fairshare-tooltip';tip.className='chart-tip';tip.hidden=true;document.body.append(tip);}
 const detail=path=>{const parent=overview.children.find(row=>row.name===path.dataset.parent),group=expanded.get(parent.name),child=path.dataset.child&&group&&group.children.find(row=>row.name===path.dataset.child),row=child||parent,scope=child?'within '+parent.name:'among NYUAD accounts',gap=row.used-row.allocated;
  return `<strong>${esc(child?parent.name+' / '+child.name:parent.name)}</strong><span class="tip-user">${esc(scope)}</span><br>Allocated share <b>${row.allocated.toFixed(2)}%</b><br>Effective usage <b>${row.used.toFixed(2)}%</b><br>${Math.abs(gap).toFixed(2)} percentage points ${gap>0?'above':gap<0?'below':'at'} allocated share<br><small>Raw shares: ${esc(row.rawShares)} · Level fairshare: ${esc(row.levelFS||'—')}</small>`;};
 $('fairshare-chart').querySelectorAll('.fairshare-slice').forEach(path=>{
  const show=()=>{tip.innerHTML=detail(path);tip.hidden=false;const rect=path.getBoundingClientRect();tip.style.left=Math.max(8,Math.min(rect.right+10,window.innerWidth-tip.offsetWidth-12))+'px';tip.style.top=Math.max(8,Math.min(rect.top,window.innerHeight-tip.offsetHeight-12))+'px';};
  path.onmouseenter=show;path.onfocus=show;path.onmouseleave=()=>{tip.hidden=true;};path.onblur=()=>{tip.hidden=true;};
  path.onclick=()=>{selectedFairshare=[path.dataset.parent,path.dataset.child||''];$('fairshare-detail').innerHTML=detail(path);$('fairshare-chart').querySelectorAll('.fairshare-slice').forEach(slice=>slice.classList.toggle('is-selected',slice.dataset.parent===selectedFairshare[0]&&(slice.dataset.child||'')===selectedFairshare[1]));tip.hidden=true;};
  path.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();path.click();}};
 });
 $('fairshare-detail').textContent='Hover or select a slice. Inner ring: NYUAD accounts; outer ring: direct subaccounts of institute, engineering and science.';
}
renderFairshare();
function selectAccountUsage(account,user){
 accountChartSelection={account,user};
 // Clear table-local filters so the clicked account/user is visible in both tables.
 for(const table of ['running','pending'])for(const key of ['account','qos'])$(table+'-'+key).value='';
 $('job-search').value='';$('pending-search').value='';$('pending-reason').value='all';$('pending-gpu').value='all';
 $('job-type').value='all';$('group').value='all';$('cpu-min').value='';$('cpu-max').value='';
 renderTable();renderPending();renderAccountChart();
}
function renderAccountChart(){
 renderPendingAccountChart();
 renderGPUAccountChart();
 const rows=accountUsageRows(D.jobs.filter(matchesMaster));
 const max=Math.max(1,...rows.map(a=>a.cpus));
 $('account-chart-selection').textContent=accountChartSelection?`Tables filtered: ${accountChartSelection.account}${accountChartSelection.user?' / '+accountChartSelection.user:''}`:'';
 $('account-chart').innerHTML='<div class="account-chart-axis"><span>Group</span><div class="account-chart-ticks">'+[0,.25,.5,.75,1].map(f=>`<span>${Math.round(max*f).toLocaleString()}</span>`).join('')+'</div><span>CPUs</span></div>'+rows.map((a,i)=>`<div class="account-chart-row ${accountChartSelection?.account===a.name?'is-selected':''}"><button class="account-chart-label" data-account-row="${i}" title="${esc(a.name)}: ${a.cpus.toLocaleString()} allocated CPUs · ${a.jobs.toLocaleString()} jobs">${esc(a.name)}</button><div class="account-chart-track"><div class="account-chart-bar">${a.users.map((u,k)=>{const detail=`${a.name} / ${u.name}: ${u.cpus.toLocaleString()} CPUs · ${(u.cpus/a.cpus*100).toFixed(1)}% of group · ${u.jobs} running jobs`;return `<button type="button" class="account-chart-segment" data-account-row="${i}" data-user-row="${k}" aria-label="${esc(detail)}" title="${esc(detail)}" style="width:${u.cpus/max*100}%;background:${accountUserColor(u.name)}"></button>`}).join('')}</div></div><span class="account-chart-total">${a.cpus.toLocaleString()}</span><span class="account-chart-job-count" title="${a.jobs.toLocaleString()} jobs in ${esc(a.name)}">${a.jobs.toLocaleString()}j</span></div>`).join('')+(!rows.length?'<p class="empty">No running jobs match the user filter.</p>':'');
 polishAccountChart('account-chart',rows,'allocated');
 $('account-chart').querySelectorAll('[data-account-row]').forEach(button=>{
  const a=rows[Number(button.dataset.accountRow)],u=button.hasAttribute('data-user-row')?a.users[Number(button.dataset.userRow)]:null;
  button.onclick=()=>selectAccountUsage(a.name,u?u.name:null);
  for(const event of ['mouseenter','focus'])button.addEventListener(event,()=>{$('account-chart-detail').textContent=button.getAttribute('aria-label')||button.title;});
 });
}
$('account-chart-clear').onclick=()=>{accountChartSelection=null;renderTable();renderPending();renderAccountChart();};
renderAccountChart();

function matchesChartReason(job,reason){
 const priorityResources=['Priority','Resources'].includes(pendingReason(job));
 return reason==='all'||(reason==='priority-resources'?priorityResources:!priorityResources);
}
function renderPendingAccountChart(){
 renderPendingGPUAccountChart();
 const reason=$('pending-chart-reason').value;
 const jobs=(D.pendingJobs||[]).filter(j=>matchesMaster(j)&&matchesChartReason(j,reason));
 const unknown=jobs.filter(j=>!Number.isFinite(j.reqCPUs)).length;
 const rows=accountUsageRows(jobs.filter(j=>Number.isFinite(j.reqCPUs)).map(j=>({...j,state:'RUNNING',cpus:j.reqCPUs})));
 $('pending-account-chart-detail').textContent=unknown?`${unknown} jobs lack CPU request data.`:'Select a segment to filter jobs.';
 const max=Math.max(1,...rows.map(a=>a.cpus));
 $('pending-account-chart-selection').textContent=accountChartSelection?`Tables filtered: ${accountChartSelection.account}${accountChartSelection.user?' / '+accountChartSelection.user:''}`:'';
 $('pending-account-chart').innerHTML='<div class="account-chart-axis"><span>Group</span><div class="account-chart-ticks">'+[0,.25,.5,.75,1].map(f=>`<span>${Math.round(max*f).toLocaleString()}</span>`).join('')+'</div><span>CPUs</span></div>'+rows.map((a,i)=>`<div class="account-chart-row ${accountChartSelection?.account===a.name?'is-selected':''}"><button class="account-chart-label" data-account-row="${i}" title="${esc(a.name)}: ${a.cpus.toLocaleString()} requested CPUs · ${a.jobs.toLocaleString()} jobs">${esc(a.name)}</button><div class="account-chart-track"><div class="account-chart-bar">${a.users.map((u,k)=>{const detail=`${a.name} / ${u.name}: ${u.cpus.toLocaleString()} CPUs · ${(a.cpus?u.cpus/a.cpus*100:0).toFixed(1)}% of group · ${u.jobs} pending jobs`;return `<button type="button" class="account-chart-segment" data-account-row="${i}" data-user-row="${k}" aria-label="${esc(detail)}" title="${esc(detail)}" style="width:${u.cpus/max*100}%;background:${accountUserColor(u.name)}"></button>`}).join('')}</div></div><span class="account-chart-total">${a.cpus.toLocaleString()}</span><span class="account-chart-job-count" title="${a.jobs.toLocaleString()} jobs in ${esc(a.name)}">${a.jobs.toLocaleString()}j</span></div>`).join('')+(!rows.length?'<p class="empty">No pending jobs match these filters.</p>':'');
 polishAccountChart('pending-account-chart',rows,'requested');
 $('pending-account-chart').querySelectorAll('[data-account-row]').forEach(button=>{
  const a=rows[Number(button.dataset.accountRow)],u=button.hasAttribute('data-user-row')?a.users[Number(button.dataset.userRow)]:null;
  button.onclick=()=>{selectAccountUsage(a.name,u?u.name:null);$('pending-reason').value=reason;renderPending();};
  for(const event of ['mouseenter','focus'])button.addEventListener(event,()=>{$('pending-account-chart-detail').textContent=button.getAttribute('aria-label')||button.title;});
 });
}

$('pending-chart-reason').onchange=()=>{renderPendingAccountChart();};
$('pending-account-chart-clear').onclick=()=>{accountChartSelection=null;renderTable();renderPending();renderAccountChart();};

function accountGroupColor(name){
 if(!accountGroupColor.colors){
  const names=[...new Set([...D.jobs,...(D.pendingJobs||[])].map(job=>{
   const account=job.account||'Unknown',qos=job.qos||'';
   const condo=account.startsWith('condo_')?account.slice(6):(D.condoQos||[]).includes(qos)?qos:null;
   return condo?'Condo · '+condo:account;
  }))].sort(compare);
  accountGroupColor.colors=new Map(names.map((value,index)=>[value,`hsl(${(index*137.508+198)%360},${61+(index%3)*7}%,${48+(Math.floor(index/3)%3)*5}%)`]));
 }
 return accountGroupColor.colors.get(name)||'#829bb8';
}
function accountPieUserColor(group,index){
 const base=accountGroupColor(group);
 const match=/hsl\(([\d.]+),([\d.]+)%,([\d.]+)%\)/.exec(base);
 if(!match)return base;
 const hue=Number(match[1]),saturation=Number(match[2]),lightness=Number(match[3]);
 const shade=[-13,14,-4,24,-21,8,-9,19][index%8];
 const cycle=Math.floor(index/8),adjust=cycle%2?5:-5;
 return `hsl(${(hue+(cycle%3-1)*5+360)%360},${Math.min(86,Math.max(52,saturation+adjust))}%,${Math.min(78,Math.max(30,lightness+shade))}%)`;
}
function renderAccountPie(rows,metric,unit){
 const total=rows.reduce((sum,a)=>sum+a.cpus,0),jobs=rows.reduce((sum,a)=>sum+a.jobs,0);
 if(!rows.length||total<=0)return '<p class="chart-pie-empty">No matching jobs with a positive resource total.</p>';
 let angle=0,inner='',outer='';
 rows.forEach((a,i)=>{
  const start=angle,width=360*a.cpus/total,end=start+width,color=accountGroupColor(a.name);
  angle=end;if(width<=0)return;
  const selected=accountChartSelection?.account===a.name;
  const groupLabel=`${a.name}: ${a.cpus.toLocaleString()} ${metric} ${unit} · ${a.jobs.toLocaleString()} jobs · ${(a.cpus/total*100).toFixed(1)}% of chart`;
  inner+=`<path class="account-pie-slice account-pie-group-slice${selected?' is-selected':''}" tabindex="0" role="button" data-account-row="${i}" d="${fairshareArc(start,Math.min(end,start+359.999),61,103)}" fill="${color}" aria-label="${esc(groupLabel)}"/>`;
  let userAngle=start;
  a.users.forEach((u,k)=>{
   const userWidth=width*u.cpus/a.cpus,userEnd=userAngle+userWidth;
   if(userWidth>0){const label=`${a.name} / ${u.name}: ${u.cpus.toLocaleString()} ${metric} ${unit} · ${u.jobs.toLocaleString()} jobs · ${(u.cpus/a.cpus*100).toFixed(1)}% of group`;
    outer+=`<path class="account-pie-slice account-pie-user-slice${selected&&accountChartSelection.user===u.name?' is-selected':''}" tabindex="0" role="button" data-account-row="${i}" data-user-row="${k}" d="${fairshareArc(userAngle,Math.min(userEnd,userAngle+359.999),111,149)}" fill="${accountPieUserColor(a.name,k)}" aria-label="${esc(label)}"/>`;
   }userAngle=userEnd;
  });
 });
 const legend=rows.map((a,i)=>{const share=100*a.cpus/total,color=accountGroupColor(a.name);return `<button type="button" data-account-row="${i}" class="${accountChartSelection?.account===a.name?'is-selected':''}" aria-label="${esc(a.name+': '+a.cpus.toLocaleString()+' '+unit+' across '+a.jobs.toLocaleString()+' jobs, '+share.toFixed(1)+'% of chart')}" title="${esc(a.name+': '+a.jobs.toLocaleString()+' jobs')}"><i class="account-pie-swatch" style="background:${color}"></i><span class="account-pie-name">${esc(a.name)}</span><b>${a.cpus.toLocaleString()}</b><small>${share.toFixed(1)}% · ${a.jobs.toLocaleString()}j</small><span class="account-pie-meter"><span style="width:${share}%;background:${color}"></span></span></button>`}).join('');
 const totalText=total.toLocaleString(),fontSize=totalText.length>8?17:totalText.length>6?20:25;
 return `<div class="account-pie-figure"><svg viewBox="0 0 340 340" role="group" aria-label="${metric} ${unit} by account or condo, with users in the outer ring"><circle class="account-pie-halo" cx="170" cy="170" r="153"/>${inner}${outer}<circle class="account-pie-center" cx="170" cy="170" r="55"/><text class="account-pie-center-value" data-pie-center-value x="170" y="160" style="font-size:${fontSize}px">${totalText}</text><text class="account-pie-center-unit" data-pie-center-unit x="170" y="181">${unit}</text><text class="account-pie-center-jobs" data-pie-center-jobs x="170" y="201">${jobs.toLocaleString()} jobs</text></svg></div><div class="account-pie-legend" aria-label="Account and condo totals">${legend}</div>`;
}
function setChartDisplayMode(mode){
 chartDisplayMode=mode==='pie'?'pie':'bars';
 document.querySelectorAll('[data-chart-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.chartView===chartDisplayMode)));
 renderAccountChart();
}
document.querySelectorAll('[data-chart-view]').forEach(button=>button.onclick=()=>setChartDisplayMode(button.dataset.chartView));

function polishAccountChart(id,rows,metric,unit='CPUs'){
 const chart=$(id);
 chart.classList.remove('chart-pie');
 orientAllocatedChart(chart,id);
 const total=rows.reduce((sum,a)=>sum+a.cpus,0),totalJobs=rows.reduce((sum,a)=>sum+a.jobs,0),users=new Set(rows.flatMap(a=>a.users.map(u=>u.name)));
 let summary=$(id+'-summary');
 if(!summary){summary=document.createElement('div');summary.id=id+'-summary';summary.className='chart-summary';chart.parentElement.before(summary);}
 summary.innerHTML=`<span class="chart-summary-primary"><b>${total.toLocaleString()}</b> ${metric} ${unit}</span><span class="chart-summary-jobs"><b>${totalJobs.toLocaleString()}</b> jobs plotted</span><span><b>${rows.length}</b> groups</span><span><b>${users.size}</b> users</span>`;
 let tip=$('account-chart-tooltip');
 if(!tip){tip=document.createElement('div');tip.id='account-chart-tooltip';tip.className='chart-tip';tip.hidden=true;document.body.append(tip);}
 tip.hidden=true;
 if(chartDisplayMode==='pie'){
  chart.classList.remove('chart-vertical');chart.classList.add('chart-pie');
  chart.innerHTML=renderAccountPie(rows,metric,unit);
  const centerValue=chart.querySelector('[data-pie-center-value]'),centerUnit=chart.querySelector('[data-pie-center-unit]'),centerJobs=chart.querySelector('[data-pie-center-jobs]');
  const restore=()=>{if(!centerValue)return;centerValue.textContent=total.toLocaleString();centerValue.style.fontSize=(centerValue.textContent.length>8?17:centerValue.textContent.length>6?20:25)+'px';centerUnit.textContent=unit;centerJobs.textContent=totalJobs.toLocaleString()+' jobs';chart.querySelectorAll('.account-pie-slice').forEach(slice=>slice.classList.remove('is-dimmed'));};
  chart.querySelectorAll('.account-pie-slice,.account-pie-legend button').forEach(element=>{
   const a=rows[Number(element.dataset.accountRow)],u=element.hasAttribute('data-user-row')?a.users[Number(element.dataset.userRow)]:null;
   const show=event=>{
    const amount=u?u.cpus:a.cpus,count=u?u.jobs:a.jobs,share=u?100*u.cpus/a.cpus:100*a.cpus/Math.max(1,total);
    if(centerValue){const label=u?u.name:a.name,display=label.length>15?label.slice(0,14)+'…':label;centerValue.textContent=amount.toLocaleString();centerValue.style.fontSize=(centerValue.textContent.length>8?17:centerValue.textContent.length>6?20:25)+'px';centerUnit.textContent=display;centerJobs.textContent=count.toLocaleString()+' jobs';}
    chart.querySelectorAll('.account-pie-slice').forEach(slice=>slice.classList.toggle('is-dimmed',slice.dataset.accountRow!==element.dataset.accountRow));
    tip.innerHTML=`<strong>${esc(a.name)}</strong>${u?`<span class="tip-user">${esc(u.name)}</span>`:''}<br><b>${amount.toLocaleString()}</b> ${metric} ${unit}<br>${share.toFixed(1)}% of ${u?'group':'chart'} · ${count.toLocaleString()} jobs<br><small>Click to filter job tables</small>`;
    tip.hidden=false;const rect=element.getBoundingClientRect();
    const x=event.clientX||rect.left,y=event.clientY||rect.bottom;
    tip.style.left=Math.max(8,Math.min(x+14,window.innerWidth-tip.offsetWidth-12))+'px';
    tip.style.top=Math.max(8,Math.min(y+14,window.innerHeight-tip.offsetHeight-12))+'px';
    $(id+'-detail').textContent=element.getAttribute('aria-label')||element.title;
   };
   element.addEventListener('pointerenter',show);element.addEventListener('pointermove',show);element.addEventListener('focus',show);
   for(const event of ['pointerleave','blur','click'])element.addEventListener(event,()=>{tip.hidden=true;restore();});
   if(element.tagName.toLowerCase()==='path')element.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();element.click()}});
  });
  return;
 }
 chart.querySelectorAll('.account-chart-segment').forEach(button=>{
  const a=rows[+button.dataset.accountRow],u=a.users[+button.dataset.userRow];
  const description=button.title;button.removeAttribute('title');
  // In-bar names only where the segment has enough proportional width.
  if(!chart.classList.contains('chart-vertical')&&parseFloat(button.style.width)>=12)button.textContent=u.name;
  const show=event=>{
   tip.innerHTML=`<strong>${esc(a.name)}</strong><span class="tip-user">${esc(u.name)}</span><br><b>${u.cpus.toLocaleString()}</b> ${metric} ${unit}<br>${(a.cpus?u.cpus/a.cpus*100:0).toFixed(1)}% of group · ${u.jobs.toLocaleString()} jobs<br><small>Click to filter job tables</small>`;
   tip.hidden=false;
   const rect=button.getBoundingClientRect();
   const x=event.clientX||rect.left,y=event.clientY||rect.bottom;
   tip.style.left=Math.max(8,Math.min(x+14,window.innerWidth-tip.offsetWidth-12))+'px';
   tip.style.top=Math.max(8,Math.min(y+14,window.innerHeight-tip.offsetHeight-12))+'px';
   $(id+'-detail').textContent=description;
  };
  button.addEventListener('pointerenter',show);button.addEventListener('pointermove',show);button.addEventListener('focus',show);
  for(const event of ['pointerleave','blur','click'])button.addEventListener(event,()=>{tip.hidden=true;});
 });
 chart.querySelectorAll('.account-chart-label').forEach(button=>{
  const group=rows[Number(button.dataset.accountRow)];
  const show=event=>{
   const top=group.users.slice(0,3).map(u=>`<span class="tip-breakdown"><i style="background:${accountUserColor(u.name)}"></i>${esc(u.name)}<b>${u.cpus.toLocaleString()} ${unit}</b></span>`).join('');
   tip.innerHTML=`<strong>${esc(group.name)}</strong><span class="tip-user">${group.jobs.toLocaleString()} ${metric==='requested'?'pending':'running'} jobs · ${group.users.length} users</span><br><b>${group.cpus.toLocaleString()}</b> ${metric} ${unit}<div class="tip-breakdowns">${top}</div><small>Click to filter job tables</small>`;
   tip.hidden=false;const rect=button.getBoundingClientRect();
   const x=event.clientX||rect.left,y=event.clientY||rect.bottom;
   tip.style.left=Math.max(8,Math.min(x+14,window.innerWidth-tip.offsetWidth-12))+'px';
   tip.style.top=Math.max(8,Math.min(y+14,window.innerHeight-tip.offsetHeight-12))+'px';
  };
  button.addEventListener('pointerenter',show);button.addEventListener('pointermove',show);button.addEventListener('focus',show);
  for(const event of ['pointerleave','blur','click'])button.addEventListener(event,()=>{tip.hidden=true;});
 });
}

function renderGPUAccountChart(){

 const jobs=D.jobs.filter(j=>j.state==='RUNNING'&&matchesMaster(j));
 const unknown=jobs.filter(j=>!Number.isFinite(j.allocatedGPUs)).length;
 const rows=accountUsageRows(jobs.filter(j=>j.allocatedGPUs>0).map(j=>({...j,cpus:j.allocatedGPUs})));
 $('gpu-account-chart-detail').textContent=unknown?`${unknown} jobs lack GPU allocation data.`:'Select a segment to filter jobs.';
 const max=Math.max(1,...rows.map(a=>a.cpus));
 $('gpu-account-chart-selection').textContent=accountChartSelection?`Tables filtered: ${accountChartSelection.account}${accountChartSelection.user?' / '+accountChartSelection.user:''}`:'';
 $('gpu-account-chart').innerHTML='<div class="account-chart-axis"><span>Group</span><div class="account-chart-ticks">'+[0,.25,.5,.75,1].map(f=>`<span>${Math.round(max*f).toLocaleString()}</span>`).join('')+'</div><span>GPUs</span></div>'+rows.map((a,i)=>`<div class="account-chart-row ${accountChartSelection?.account===a.name?'is-selected':''}"><button class="account-chart-label" data-account-row="${i}" title="${esc(a.name)}: ${a.cpus.toLocaleString()} allocated GPUs · ${a.jobs.toLocaleString()} jobs">${esc(a.name)}</button><div class="account-chart-track"><div class="account-chart-bar">${a.users.map((u,k)=>{const detail=`${a.name} / ${u.name}: ${u.cpus.toLocaleString()} GPUs · ${(u.cpus/a.cpus*100).toFixed(1)}% of group · ${u.jobs} running jobs`;return `<button type="button" class="account-chart-segment" data-account-row="${i}" data-user-row="${k}" aria-label="${esc(detail)}" title="${esc(detail)}" style="width:${u.cpus/max*100}%;background:${accountUserColor(u.name)}"></button>`}).join('')}</div></div><span class="account-chart-total">${a.cpus.toLocaleString()}</span><span class="account-chart-job-count" title="${a.jobs.toLocaleString()} jobs in ${esc(a.name)}">${a.jobs.toLocaleString()}j</span></div>`).join('')+(!rows.length?'<p class="empty">No allocated GPUs found for the current user filter.</p>':'');
 polishAccountChart('gpu-account-chart',rows,'allocated','GPUs');
 $('gpu-account-chart').querySelectorAll('[data-account-row]').forEach(button=>{
  const a=rows[Number(button.dataset.accountRow)],u=button.hasAttribute('data-user-row')?a.users[Number(button.dataset.userRow)]:null;
  button.onclick=()=>selectAccountUsage(a.name,u?u.name:null);
  for(const event of ['mouseenter','focus'])button.addEventListener(event,()=>{$('gpu-account-chart-detail').textContent=button.getAttribute('aria-label')||button.title;});
 });
}

$('gpu-account-chart-clear').onclick=()=>{accountChartSelection=null;renderTable();renderPending();renderAccountChart();};

function orientAllocatedChart(chart,id){
 const vertical=true;
 chart.classList.toggle('chart-vertical',vertical);
 if(vertical)chart.querySelectorAll('.account-chart-segment').forEach(button=>{
  button.style.height=button.style.width;
 });
}


function renderPendingGPUAccountChart(){
 const reason=$('pending-chart-reason').value;
 const jobs=(D.pendingJobs||[]).filter(j=>matchesMaster(j)&&matchesChartReason(j,reason));
 const unknown=jobs.filter(j=>!Number.isFinite(j.reqGPUs)).length;
 const rows=accountUsageRows(jobs.filter(j=>Number.isFinite(j.reqGPUs)&&j.reqGPUs>0).map(j=>({...j,state:'RUNNING',cpus:j.reqGPUs})));
 $('pending-gpu-account-chart-detail').textContent=unknown?`${unknown} jobs lack GPU request data.`:'Select a segment to filter jobs.';
 const max=Math.max(1,...rows.map(a=>a.cpus));
 $('pending-gpu-account-chart-selection').textContent=accountChartSelection?`Tables filtered: ${accountChartSelection.account}${accountChartSelection.user?' / '+accountChartSelection.user:''}`:'';
 $('pending-gpu-account-chart').innerHTML='<div class="account-chart-axis"><span>Group</span><div class="account-chart-ticks">'+[0,.25,.5,.75,1].map(f=>`<span>${Math.round(max*f).toLocaleString()}</span>`).join('')+'</div><span>GPUs</span></div>'+rows.map((a,i)=>`<div class="account-chart-row ${accountChartSelection?.account===a.name?'is-selected':''}"><button class="account-chart-label" data-account-row="${i}" title="${esc(a.name)}: ${a.cpus.toLocaleString()} requested GPUs · ${a.jobs.toLocaleString()} jobs">${esc(a.name)}</button><div class="account-chart-track"><div class="account-chart-bar">${a.users.map((u,k)=>{const detail=`${a.name} / ${u.name}: ${u.cpus.toLocaleString()} GPUs · ${(a.cpus?u.cpus/a.cpus*100:0).toFixed(1)}% of group · ${u.jobs} pending jobs`;return `<button type="button" class="account-chart-segment" data-account-row="${i}" data-user-row="${k}" aria-label="${esc(detail)}" title="${esc(detail)}" style="width:${u.cpus/max*100}%;background:${accountUserColor(u.name)}"></button>`}).join('')}</div></div><span class="account-chart-total">${a.cpus.toLocaleString()}</span><span class="account-chart-job-count" title="${a.jobs.toLocaleString()} jobs in ${esc(a.name)}">${a.jobs.toLocaleString()}j</span></div>`).join('')+(!rows.length?'<p class="empty">No pending jobs match these filters.</p>':'');
 polishAccountChart('pending-gpu-account-chart',rows,'requested','GPUs');
 $('pending-gpu-account-chart').querySelectorAll('[data-account-row]').forEach(button=>{
  const a=rows[Number(button.dataset.accountRow)],u=button.hasAttribute('data-user-row')?a.users[Number(button.dataset.userRow)]:null;
  button.onclick=()=>{selectAccountUsage(a.name,u?u.name:null);$('pending-reason').value=reason;renderPending();};
  for(const event of ['mouseenter','focus'])button.addEventListener(event,()=>{$('pending-gpu-account-chart-detail').textContent=button.getAttribute('aria-label')||button.title;});
 });
}


$('pending-gpu-account-chart-clear').onclick=()=>{accountChartSelection=null;renderTable();renderPending();renderAccountChart();};



$('chart-groups').onchange=()=>{accountChartSelection=null;renderAccountChart();renderTable();renderPending();};


function smoothHistorySeries(points,index,windowSeconds){
 const values=points.map(p=>p[index]);
 if(!windowSeconds)return values;
 const half=windowSeconds/2;
 let start=0;
 while(start<points.length){
  if(points[start][index]===null){start++;continue;}
  let end=start;
  while(end<points.length&&points[end][index]!==null)end++;
  let left=start,right=start,sum=0;
  for(let k=start;k<end;k++){
   while(right<end&&points[right][0]<=points[k][0]+half)sum+=points[right++][index];
   while(left<right&&points[left][0]<points[k][0]-half)sum-=points[left++][index];
   values[k]=sum/(right-left);
  }
  start=end;
 }
 return values;
}

function renderHistory(){
 const all=D.utilizationHistory||[],range=$('history-range').value;
 const end=all.length?all[all.length-1][0]:Date.now()/1000;
 const points=range==='all'?all:all.filter(p=>p[0]>=end-Number(range)*3600);
 $('history-count').textContent=`${points.length.toLocaleString()} samples · ${all.length.toLocaleString()} stored`;
 for(const [id,series] of [['history-cluster',[[1,'Rome','#60a5fa'],[2,'Bergamo','#f3a65c'],[3,'All GPUs','#4dcbb4']]],['history-gpu',[[4,'V100','#b69bf5'],[5,'A100','#60a5fa'],[6,'H100','#f3a65c'],[7,'H200','#4dcbb4']]]]){
  if(!$(id+'-legend').children.length){
   $(id+'-legend').innerHTML=series.map(([i,label,color])=>`<label><input type="checkbox" data-series="${i}" checked><span class="swatch" style="background:${color}"></span>${label}</label>`).join('');
   $(id+'-legend').querySelectorAll('input').forEach(input=>input.onchange=renderHistory);
  }
  $(id+'-averages').innerHTML='';
  if(!points.length){$(id).innerHTML='<p class="empty">No history in this period.</p>';continue;}
  const min=points[0][0],max=points[points.length-1][0],span=Math.max(1,max-min);
  const smoothingWindow=(range!=='24'&&span>86400)?Math.min(86400,Math.max(7200,span/120)):0;
  const x=t=>max===min?292:48+(t-min)/span*488,y=v=>222-v*1.9;
  let svg='<svg viewBox="0 0 570 270" role="img" aria-label="Allocation percentage history"><text x="8" y="17">%</text>';
  for(const v of [0,25,50,75,100])svg+=`<line class="history-grid" x1="48" x2="536" y1="${y(v)}" y2="${y(v)}"/><text x="38" y="${y(v)+4}" text-anchor="end">${v}</text>`;
  const stamp=t=>new Date(t*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  svg+=`<text x="48" y="248">${esc(stamp(min))}</text><text x="536" y="266" text-anchor="end">${esc(stamp(max))}</text>`;
  for(const [i,label,color] of series){
   if(!$(id+'-legend').querySelector(`[data-series="${i}"]`).checked)continue;
   const average=historySampleAverage(points,i);
   if(average!==null){
    $(id+'-averages').innerHTML+=`<span class="history-average-chip" title="Arithmetic mean of available recorded samples in this period" style="--series-color:${color}"><i></i>${esc(label)} avg <b>${average.toFixed(1)}%</b></span>`;
   }
   let path='',previous=null;
   const values=smoothHistorySeries(points,i,smoothingWindow);
   for(let k=0;k<points.length;k++){
    const p=points[k];
    if(values[k]===null){previous=null;continue;}
    const current=[x(p[0]),y(values[k])];
    if(previous){
     const middle=(previous[0]+current[0])/2;
     path+=`C${middle},${previous[1]} ${middle},${current[1]} ${current[0]},${current[1]} `;
    }else path+=`M${current[0]},${current[1]} `;
    previous=current;
   }
   svg+=`<path d="${path}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>`;
  }
  svg+='<line class="history-cursor" x1="48" x2="48" y1="28" y2="222" visibility="hidden"/>';
  $(id).innerHTML=svg+'</svg><div class="history-tooltip" hidden></div>';
  bindHistoryHover($(id),points,series.filter(([i])=>$(id+'-legend').querySelector(`[data-series="${i}"]`).checked),x);

 }
}
$('history-range').onchange=renderHistory;
renderHistory();

function nearestHistoryIndex(points,t){
 let low=0,high=points.length-1;
 while(low<high){const mid=Math.floor((low+high)/2);if(points[mid][0]<t)low=mid+1;else high=mid;}
 return low>0&&t-points[low-1][0]<=points[low][0]-t?low-1:low;
}
function bindHistoryHover(host,points,series,x){
 const svg=host.querySelector('svg'),cursor=host.querySelector('.history-cursor'),tip=host.querySelector('.history-tooltip');
 host.tabIndex=0;host.setAttribute('role','group');host.setAttribute('aria-label','History chart. Use left and right arrow keys to inspect recorded samples.');
 tip.setAttribute('role','status');let selected=points.length-1;
 function show(index){
  selected=index;const p=points[index],px=x(p[0]);
  cursor.setAttribute('x1',px);cursor.setAttribute('x2',px);cursor.setAttribute('visibility','visible');
  tip.innerHTML=`<div class="history-tooltip-date">${esc(new Date(p[0]*1000).toLocaleString())}</div>`+series.map(([i,label,color])=>`<div class="history-tooltip-row"><span><i style="background:${color}"></i>${esc(label)}</span><b>${p[i]===null?'Unavailable':p[i].toLocaleString(undefined,{maximumFractionDigits:1})+'%'}</b></div>`).join('')+(!series.length?'<div class="note">Select a series above</div>':'');
  tip.hidden=false;
  const width=host.clientWidth,pos=px/570*width;
  tip.style.left=Math.max(4,Math.min(width-tip.offsetWidth-4,pos>width/2?pos-tip.offsetWidth-14:pos+14))+'px';
  tip.style.top='12px';
 }
 function hide(){tip.hidden=true;cursor.setAttribute('visibility','hidden');}
 svg.addEventListener('pointermove',event=>{
  const box=svg.getBoundingClientRect(),px=(event.clientX-box.left)/box.width*570;
  if(px<48||px>536){hide();return;}
  const t=points[0][0]+(px-48)/488*(points[points.length-1][0]-points[0][0]);
  show(nearestHistoryIndex(points,t));
 });
 host.onpointerleave=hide;host.onblur=hide;host.onfocus=()=>show(selected);
 host.onkeydown=event=>{
  if(event.key==='Escape'){hide();return;}
  if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();show(Math.max(0,Math.min(points.length-1,selected+(event.key==='ArrowRight'?1:-1))));}
 };
}

function historySampleAverage(points,index){
 const values=points.map(p=>p[index]).filter(Number.isFinite);
 return values.length?values.reduce((sum,v)=>sum+v,0)/values.length:null;
}
function oodJobCounts(running,pending){
 const counts={cpuRunning:0,gpuRunning:0,cpuPending:0,gpuPending:0,unknown:0};
 for(const [jobs,suffix,key] of [[running,'Running','allocatedGPUs'],[pending,'Pending','reqGPUs']]){
  for(const job of jobs){
   if(!String(job.name||'').includes('sys/dashboard')||(suffix==='Running'&&job.state!=='RUNNING'))continue;
   if(!Number.isFinite(job[key])){counts.unknown++;continue;}
   counts[(job[key]>0?'gpu':'cpu')+suffix]++;
  }
 }
 return counts;
}
function renderOODStats(){
 const c=oodJobCounts(D.jobs.filter(matchesMaster),(D.pendingJobs||[]).filter(matchesMaster));
 $('ood-stats').innerHTML=`<strong>Open OnDemand <small>jobs</small></strong><div class="ood-category"><span>CPU</span><span><b>${c.cpuRunning.toLocaleString()}</b> <small>running</small></span><span><b>${c.cpuPending.toLocaleString()}</b> <small>pending</small></span></div><div class="ood-category"><span>GPU</span><span><b>${c.gpuRunning.toLocaleString()}</b> <small>running</small></span><span><b>${c.gpuPending.toLocaleString()}</b> <small>pending</small></span></div><small>${masterQuery()?'Matches user/account search':'All users & accounts'}${c.unknown?' · '+c.unknown+' jobs with unknown GPU classification':''}</small>`;
 $('ood-stats').title='numqueued definition: job name contains sys/dashboard. Counts jobs, not CPU/GPU devices; array tasks count separately.';
}

let selectedWaitCell=null,selectedUtilDay=null;
function utilizationRGB(pct){
 const hue=120*(1-Math.max(0,Math.min(100,pct))/100),lightness=.46,saturation=.72;
 const amplitude=saturation*Math.min(lightness,1-lightness);
 const channel=n=>{const phase=(n+hue/30)%12;return Math.round(255*(lightness-amplitude*Math.max(-1,Math.min(phase-3,9-phase,1))))};
 return [channel(0),channel(8),channel(4)];
}
function utilizationColor(pct){return `rgb(${utilizationRGB(pct).join(',')})`;}
const UTILIZATION_GRADIENT=Array.from({length:21},(_,i)=>i*5);
function utilizationInk(pct){
 const luminance=utilizationRGB(pct).map(channel=>{const v=channel/255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;});
 return luminance[0]*0.2126+luminance[1]*0.7152+luminance[2]*0.0722>0.225?'#442413':'#fff';
}
function ensureWaitUtilPanel(){
 if($('wait-util-insights'))return;
 const queue=$('wait-insights'),stack=document.createElement('div'),util=document.createElement('aside');
 stack.className='wait-side-stack';util.id='wait-util-insights';util.className='wait-insights wait-util-insights';
 util.setAttribute('aria-label','CPU allocation summary and selected day');util.setAttribute('aria-live','polite');
 queue.parentNode.insertBefore(stack,queue);stack.append(queue,util);
}
function renderWaitHeatmaps(){
 ensureWaitUtilPanel();
 if($('wait-distribution'))$('wait-distribution').hidden=true;
 const data=D.queueWaitHistory||{},query=$('wait-search').value.trim().toLowerCase();
 let days=(data.days||[]).slice(-Number($('wait-days').value));
 if(data.groups)days=filteredWaitDays(data,days,query);
 $('wait-download').disabled=!days.length||!(data.cpuLabels||[]).length||!!(query&&!data.groups);
 $('wait-status').textContent=data.error||`${data.jobs.toLocaleString()} started jobs in ${data.first} – ${data.last} · accounting collected ${new Date(data.collectedAt).toLocaleString()} · CPU unknown: ${data.excluded.cpuUnknown}.`;
 if(query&&!data.groups){$('wait-heatmaps').innerHTML='<p class="empty">Run a live report to collect filterable accounting data.</p>';$('wait-insights').innerHTML='';$('wait-util-insights').innerHTML='';return;}
 if(query)$('wait-status').textContent+=' Filter: '+query;
 if(!days.length){$('wait-heatmaps').innerHTML='<p class="empty">No historical accounting data available.</p>';$('wait-insights').innerHTML='';$('wait-util-insights').innerHTML='';return;}
 const cell=(c,date,label,key,bucket)=>{
  if(c.median===null)return `<td class="wait-cell wait-missing" tabindex="0" data-day="${date}" data-kind="${key}" data-bucket="${bucket}" aria-label="${esc(date+' · '+label+' · No matching jobs; select for details')}">—</td>`;
  const t=Math.min(1,Math.log1p(c.median/60)/Math.log1p(1440)),light=97-72*t;
  const duration=c.median<60?'<1m':c.median<3600?Math.round(c.median/60)+'m':c.median<86400?(c.median/3600).toFixed(1)+'h':(c.median/86400).toFixed(1)+'d';
  return `<td class="wait-cell wait-value" tabindex="0" data-day="${date}" data-kind="${key}" data-bucket="${bucket}" aria-label="${esc(date+' · '+label+' · '+c.count+' jobs; select for details')}" style="background:hsl(213,70%,${light}%);color:${t>.56?'#fff':'#142237'}" title="${esc(date+' · '+label+' · Median queue wait: '+formatWait(c.median)+' · '+c.count+' jobs')}">${esc(duration)}</td>`;
 };
 const allocationByDay=new Map((D.dailyCpuAllocation||[]).map(row=>[row[0],row]));
 const allocationCell=date=>{const row=allocationByDay.get(date),pct=row&&row[1],detail=!row?'No allocation history recorded':pct===null?`Insufficient coverage: ${row[2]} of ${row[3]} hours`:`Combined average: ${pct.toFixed(1)}%\nRome average: ${row[4].toFixed(1)}%\nBergamo average: ${row[5].toFixed(1)}%\nLowest / highest snapshot: ${row[6].toFixed(1)}% / ${row[7].toFixed(1)}%\nCoverage: ${row[2]} of ${row[3]} hours (${Math.round(100*row[2]/row[3])}%)\nRecorded samples: ${row[8]}\nCluster-wide CPU allocation; independent of user/account filter`;
  if(pct===null||pct===undefined)return `<td class="wait-util-cell wait-missing" tabindex="0" data-day="${date}" aria-label="${esc(date+' · '+detail)}">—</td>`;
  return `<td class="wait-util-cell" tabindex="0" data-day="${date}" aria-label="${esc(date+' · '+detail.replaceAll('\n',' · '))}"><span class="wait-util-bar" style="background:${utilizationColor(pct)};color:${utilizationInk(pct)}">${pct.toFixed(1)}%</span></td>`;};
 const panels=['cpu'];
 $('wait-heatmaps').innerHTML=panels.map(key=>{
  const labels=data.cpuLabels,title='Effective CPUs (CPU or memory request)';
  return `<section class="wait-panel"><h3>${title}</h3><div class="wait-panel-scroll"><table class="wait-heatmap-table" aria-label="${title}: daily median queue wait"><thead><tr><th>Start day</th><th class="wait-util-head" title="Time-weighted daily average of Rome and Bergamo allocated CPUs divided by their CPU capacity; cluster-wide and independent of the user/account filter">Avg CPU allocated</th>${labels.map(label=>`<th>${esc(label)}</th>`).join('')}</tr></thead><tbody>${days.map(day=>{const date=new Date(day.date+'T12:00:00');return `<tr class="${date.getDay()===1?'week-start':''}"><td>${date.toLocaleDateString(undefined,{weekday:'short',day:'2-digit',month:'short'})}</td>${allocationCell(day.date)}${day[key].map((c,i)=>cell(c,day.date,labels[i]+' '+title,key,i)).join('')}</tr>`}).join('')}</tbody></table></div></section>`;
 }).join('');
 if(selectedWaitCell&&!days.some(d=>d.date===selectedWaitCell.date))selectedWaitCell=null;
 bindWaitDistributions(days,data);
 renderWaitInsights(days,data);
 renderWaitUtilInsights(days);
}
$('wait-days').onchange=renderWaitHeatmaps;
$('wait-search').oninput=renderWaitHeatmaps;
function downloadWaitHeatmap(){
 const data=D.queueWaitHistory||{},query=$('wait-search').value.trim().toLowerCase(),labels=data.cpuLabels||[];
 let days=(data.days||[]).slice(-Number($('wait-days').value));
 if(data.groups)days=filteredWaitDays(data,days,query);
 if(!days.length||!labels.length)return;
 const light=document.documentElement.dataset.theme==='light',bg=light?'#f7faff':'#101e31',fg=light?'#17304b':'#edf5ff',muted=light?'#52657e':'#a7bad2',empty=light?'#edf2f8':'#20324b';
 const W=1120,left=176,right=32,rowH=31,top=140,colW=(W-left-right)/(labels.length+1),H=top+days.length*rowH+108,allocationByDay=new Map((D.dailyCpuAllocation||[]).map(row=>[row[0],row]));
 let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${W*2}" height="${H*2}" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="wait-key"><stop offset="0" stop-color="hsl(213,70%,97%)"/><stop offset=".5" stop-color="hsl(213,70%,61%)"/><stop offset="1" stop-color="hsl(213,70%,25%)"/></linearGradient></defs><rect width="${W}" height="${H}" rx="15" fill="${bg}"/><text x="28" y="41" fill="${fg}" font-family="Arial,sans-serif" font-size="23" font-weight="700">Daily median queue wait</text><text x="28" y="65" fill="${muted}" font-family="Arial,sans-serif" font-size="12">Eligible → Start · Compute · ${esc(days[0].date)} – ${esc(days[days.length-1].date)} · ${query?'User / account: '+esc(query):'All users and accounts'}</text><text x="${left}" y="100" fill="${muted}" font-family="Arial,sans-serif" font-size="12">Effective CPUs (CPU or memory request)</text>`;
 svg+=`<defs><linearGradient id="util-key">${UTILIZATION_GRADIENT.map(pct=>`<stop offset="${pct}%" stop-color="${utilizationColor(pct)}"/>`).join('')}</linearGradient></defs>`;
 svg+=`<rect x="${left-4}" y="108" width="${W-left-right+8}" height="26" rx="5" fill="${light?'#e8f0fa':'#1a2c45'}"/>`;
 svg+=`<text x="${left+colW/2}" y="126" fill="${fg}" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="700">Avg CPU allocated</text>`;
 labels.forEach((label,i)=>{svg+=`<text x="${left+(i+1)*colW+colW/2}" y="126" fill="${fg}" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" font-weight="700">${esc(label)}</text>`;});
 for(let i=0;i<days.length;i++){
  const day=days[i],y=top+i*rowH,date=new Date(day.date+'T12:00:00'),dayLabel=date.toLocaleDateString(undefined,{weekday:'short',day:'2-digit',month:'short'});
  if(date.getDay()===1)svg+=`<line x1="28" x2="${W-right}" y1="${y-3}" y2="${y-3}" stroke="${light?'#a8bbd0':'#5f7896'}" stroke-width="1.4"/>`;
  svg+=`<text x="28" y="${y+20}" fill="${muted}" font-family="Arial,sans-serif" font-size="12">${esc(dayLabel)}</text>`;
  const allocation=allocationByDay.get(day.date),pct=allocation&&allocation[1],utilW=Math.min(70,colW-10),utilX=left+(colW-utilW)/2,utilFill=pct===null||pct===undefined?empty:utilizationColor(pct);
  svg+=`<rect x="${utilX}" y="${y+2}" width="${utilW}" height="${rowH-4}" rx="4" fill="${utilFill}"/><text x="${left+colW/2}" y="${y+20}" fill="${pct===null||pct===undefined?muted:utilizationInk(pct)}" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="700">${pct===null||pct===undefined?'—':pct.toFixed(1)+'%'}</text>`;
  labels.forEach((label,j)=>{const c=(day.cpu||[])[j],x=left+(j+1)*colW+2,median=c&&c.median,count=c&&c.count||0;
   const t=median===null||median===undefined?null:Math.min(1,Math.log1p(median/60)/Math.log1p(1440)),fill=t===null?empty:`hsl(213,70%,${97-72*t}%)`,ink=t!==null&&t>.56?'#fff':'#142237';
   const value=t===null?'—':median<60?'<1m':median<3600?Math.round(median/60)+'m':median<86400?(median/3600).toFixed(1)+'h':(median/86400).toFixed(1)+'d';
   svg+=`<rect x="${x}" y="${y+2}" width="${colW-4}" height="${rowH-4}" rx="4" fill="${fill}"/><text x="${x+(colW-4)/2}" y="${y+20}" fill="${t===null?muted:ink}" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="700">${esc(value)}</text>`;
   if(count)svg+=`<text x="${x+colW-10}" y="${y+11}" fill="${ink}" text-anchor="end" font-family="Arial,sans-serif" font-size="8" opacity=".7">${count}</text>`;
  });
 }
 const legendY=top+days.length*rowH+24;
 svg+=`<rect x="${left}" y="${legendY}" width="310" height="12" rx="6" fill="url(#wait-key)"/><text x="${left}" y="${legendY+30}" fill="${muted}" font-family="Arial,sans-serif" font-size="11">≤1 min</text><text x="${left+310}" y="${legendY+30}" text-anchor="end" fill="${muted}" font-family="Arial,sans-serif" font-size="11">24h+</text><rect x="${left+360}" y="${legendY}" width="310" height="12" rx="6" fill="url(#util-key)"/>${[0,25,50,75,100].map(pct=>`<text x="${left+360+310*pct/100}" y="${legendY+30}" text-anchor="${pct===0?'start':pct===100?'end':'middle'}" fill="${muted}" font-family="Arial,sans-serif" font-size="11">${pct}%</text>`).join('')}<text x="28" y="${H-18}" fill="${muted}" font-family="Arial,sans-serif" font-size="10">CPU allocation: continuous green → yellow → orange → red across the full 0–100% range.</text></svg>`;
 const imageURL=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'})),image=new Image();
 image.onload=()=>{URL.revokeObjectURL(imageURL);const canvas=document.createElement('canvas');canvas.width=W*2;canvas.height=H*2;canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);canvas.toBlob(blob=>{if(!blob){$('wait-status').textContent='Could not create the PNG download.';return;}const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='median-queue-wait-'+days.length+'d'+(query?'-'+query.replace(/[^a-z0-9_-]+/gi,'-').slice(0,32):'')+'.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');};
 image.onerror=()=>{URL.revokeObjectURL(imageURL);$('wait-status').textContent='Could not render the PNG download in this browser.';};image.src=imageURL;
}
$('wait-download').onclick=downloadWaitHeatmap;
renderWaitHeatmaps();

function histogramMedian(hist){
 const values=[...hist].sort((a,b)=>a[0]-b[0]),count=values.reduce((sum,p)=>sum+p[1],0);
 if(!count)return {median:null,count:0};
 const low=Math.floor((count-1)/2),high=Math.floor(count/2);let n=0,a,b;
 for(const [v,c] of values){if(n<=low&&n+c>low)a=v;if(n<=high&&n+c>high)b=v;n+=c;}
 return {median:(a+b)/2,count,histogram:values};
}
function filteredWaitDays(data,days,query){
 const map=new Map(days.map(d=>[d.date,{date:d.date,cpu:Array.from({length:6},()=>new Map())}]));
 for(const [date,user,account,records] of data.groups){
  if(!map.has(date)||![user,account].some(s=>s.toLowerCase().includes(query)))continue;
  const day=map.get(date);
  for(const [cpu,wait,count] of records)if(cpu>=0){const h=day.cpu[cpu];h.set(wait,(h.get(wait)||0)+count);}
 }
 return [...map.values()].map(d=>({date:d.date,cpu:d.cpu.map(histogramMedian)}));
}
function waitDiagnostic(data,date,bucket){
 if($('wait-search').value.trim())return null;
 return (data.diagnostics||[]).find(row=>row[0]===date&&row[1]===bucket)||null;
}
function waitDiagnosticHTML(row){
 if(!row)return '';
 const [, ,above,reasons,arrays,eligibleMedian,preEligibleMedian]=row,top=arrays[0],limitReasons=['JobArrayTaskLimit','QOSMaxJobsPerUserLimit'];
 const limits=reasons.reduce((sum,[reason,count])=>sum+(limitReasons.includes(reason)?count:0),0);
 if(!above)return `<div class="wait-cause"><h4>Why did longer waits occur?</h4><p class="wait-insight-sub">No jobs in this cell waited longer than its Eligible → Start median.</p>${preEligibleMedian!==null&&preEligibleMedian!==undefined?`<div class="wait-insight-row"><span>Median Submit → Eligible</span><b>${formatWait(preEligibleMedian)}</b></div>`:''}<div class="wait-insight-row"><span>Median Eligible → Start</span><b>${formatWait(eligibleMedian)}</b></div></div>`;
 return `<div class="wait-cause"><h4>Why did longer waits occur?</h4><p class="wait-insight-sub">${above.toLocaleString()} jobs waited longer than this day's Eligible → Start median. Saved reasons describe the last non-priority/resource blocker, not its duration.</p>${preEligibleMedian!==null&&preEligibleMedian!==undefined?`<div class="wait-insight-row"><span>Median Submit → Eligible</span><b>${formatWait(preEligibleMedian)}</b></div>`:''}<div class="wait-insight-row"><span>Median Eligible → Start</span><b>${formatWait(eligibleMedian)}</b></div><div class="wait-insight-row"><span>Array / per-user concurrency limits</span><b>${limits.toLocaleString()} <span class="wait-insight-sub">(${above?(100*limits/above).toFixed(1):0}%)</span></b></div>${top?`<div class="wait-insight-row"><span>Largest array <b>${esc(top[0])}</b></span><b>${top[1].toLocaleString()} <span class="wait-insight-sub">(${(100*top[1]/above).toFixed(1)}%)</span></b></div>`:''}<h4>Last recorded reasons</h4>${reasons.slice(0,4).map(([reason,count])=>`<div class="wait-insight-row"><span title="${esc(reason)}">${esc(reason)}</span><b>${count.toLocaleString()}</b></div>`).join('')}</div>`;
}

function waitDistributionStats(cell){
 const values=cell.histogram||[],bins=Array(6).fill(0),edges=[60,600,3600,21600,86400];
 let cumulative=0,p90=null;
 for(const [wait,count] of values){
  bins[edges.filter(edge=>wait>=edge).length]+=count;cumulative+=count;
  if(p90===null&&cumulative>=Math.ceil(cell.count*.9))p90=wait;
 }
 return {bins,p90,min:values.length?values[0][0]:null,max:values.length?values[values.length-1][0]:null};
}
function bindWaitDistributions(days,data){
 let tip=$('wait-distribution');
 if(!tip){tip=document.createElement('div');tip.id='wait-distribution';tip.className='wait-distribution';tip.setAttribute('role','tooltip');document.body.append(tip);}
 tip.hidden=true;
 const byDate=new Map(days.map(d=>[d.date,d]));
 const hide=()=>{tip.hidden=true;};
 $('wait-heatmaps').querySelectorAll('.wait-cell').forEach(cell=>{
  const info=byDate.get(cell.dataset.day)[cell.dataset.kind][Number(cell.dataset.bucket)];
 const label=data.cpuLabels[Number(cell.dataset.bucket)]+' effective CPUs';
  cell.removeAttribute('title');
  const show=()=>{
   const stats=waitDistributionStats(info),labels=['<1m','1–<10m','10–<60m','1–<6h','6–<24h','24h+'];
   if(!info.count){tip.innerHTML='<b>No matching jobs in this block.</b>';}
   else if(!info.histogram){tip.innerHTML='<b>Distribution unavailable in this snapshot.</b>';}
   else{
    const max=Math.max(1,...stats.bins);
    tip.innerHTML=`<strong>${esc(cell.dataset.day+' · '+label)}</strong><div class="wait-dist-note">${info.count.toLocaleString()} jobs · current user/account filter</div><div class="wait-dist-summary"><span>Median <b>${formatWait(info.median)}</b></span><span>90th percentile <b>${formatWait(stats.p90)}</b></span></div><div class="wait-dist-bars">${stats.bins.map((n,i)=>`<div><span>${n.toLocaleString()}</span><i style="height:${Math.max(n?2:0,n/max*72)}px"></i><small>${labels[i]}</small></div>`).join('')}</div><div class="wait-dist-note">Wait duration → · bar height = job count<br>Range: ${formatWait(stats.min)} – ${formatWait(stats.max)}</div>`;
   }
   const diagnostic=waitDiagnostic(data,cell.dataset.day,Number(cell.dataset.bucket));
   if(diagnostic){const top=diagnostic[4][0],reasons=diagnostic[3].slice(0,2).map(([name,count])=>`${esc(name)}: ${count}`).join(' · ');tip.innerHTML+=`<div class="wait-dist-note wait-cause-preview"><b>${diagnostic[2].toLocaleString()} above-median jobs</b><br>${reasons}${top?`<br>Largest array ${esc(top[0])}: ${top[1].toLocaleString()} jobs`:''}<br>Select the cell for details.</div>`;}
   tip.hidden=false;
   const box=cell.getBoundingClientRect(),gap=12,pad=8,w=tip.offsetWidth,h=tip.offsetHeight;
   const below=window.innerHeight-box.bottom-gap,above=box.top-gap;
   let left,top;
   if(below>=h){left=box.left;top=box.bottom+gap;}
   else if(above>=h){left=box.left;top=box.top-h-gap;}
   else if(window.innerWidth-box.right-gap>=w){left=box.right+gap;top=box.top;}
   else if(box.left-gap>=w){left=box.left-w-gap;top=box.top;}
   else{left=box.left;top=below>=above?box.bottom+gap:box.top-h-gap;}
   tip.style.left=Math.max(pad,Math.min(left,window.innerWidth-w-pad))+'px';
   tip.style.top=Math.max(pad,Math.min(top,window.innerHeight-h-pad))+'px';
   cell.setAttribute('aria-describedby','wait-distribution');
  };
  cell.onmouseenter=show;cell.onfocus=show;cell.onclick=()=>{selectedWaitCell={date:cell.dataset.day,bucket:Number(cell.dataset.bucket)};renderWaitInsights(days,data);hide();};cell.onmouseleave=hide;cell.onblur=hide;
  cell.onkeydown=event=>{if(event.key==='Escape')hide();if(event.key==='Enter'||event.key===' '){event.preventDefault();cell.click();}};
 });
 const allocationByDay=new Map((D.dailyCpuAllocation||[]).map(row=>[row[0],row]));
 $('wait-heatmaps').querySelectorAll('.wait-util-cell').forEach(cell=>{
  const show=()=>{
   const row=allocationByDay.get(cell.dataset.day),pct=row&&row[1];
   if(!row)tip.innerHTML=`<strong>${esc(cell.dataset.day)}</strong><div class="wait-dist-note">No CPU allocation history was recorded for this day.</div>`;
   else if(pct===null)tip.innerHTML=`<strong>${esc(cell.dataset.day)} · CPU allocation</strong><div class="wait-dist-note">Insufficient coverage: ${row[2]} of ${row[3]} hours. At least 75% is required for a daily average.</div>`;
   else tip.innerHTML=`<strong>${esc(cell.dataset.day)} · CPU allocation</strong><div class="wait-dist-summary"><span>Combined average<b>${pct.toFixed(1)}%</b></span><span>Recorded range<b>${row[6].toFixed(1)}–${row[7].toFixed(1)}%</b></span></div><div class="wait-dist-summary"><span>Rome average<b>${row[4].toFixed(1)}%</b></span><span>Bergamo average<b>${row[5].toFixed(1)}%</b></span></div><div class="wait-dist-note">${row[8]} samples · ${row[2]} of ${row[3]} hours covered (${Math.round(100*row[2]/row[3])}%). Combined average is weighted by CPU capacity and applies to the whole cluster.</div>`;
   tip.hidden=false;
   const box=cell.getBoundingClientRect(),gap=12,pad=8,w=tip.offsetWidth,h=tip.offsetHeight;
   let left=box.left,top=box.bottom+gap;
   if(top+h>window.innerHeight-pad)top=box.top-h-gap;
   if(top<pad&&box.right+gap+w<window.innerWidth-pad){left=box.right+gap;top=box.top;}
   tip.style.left=Math.max(pad,Math.min(left,window.innerWidth-w-pad))+'px';
   tip.style.top=Math.max(pad,Math.min(top,window.innerHeight-h-pad))+'px';
   cell.setAttribute('aria-describedby','wait-distribution');
  };
  cell.onmouseenter=show;cell.onfocus=show;cell.onclick=()=>{selectedUtilDay=cell.dataset.day;renderWaitUtilInsights(days);hide();};cell.onmouseleave=hide;cell.onblur=hide;
  cell.onkeydown=event=>{if(event.key==='Escape')hide();if(event.key==='Enter'||event.key===' '){event.preventDefault();cell.click();}};
 });
 $('wait-heatmaps').querySelectorAll('.wait-panel-scroll').forEach(panel=>panel.addEventListener('scroll',hide));
}

function renderWaitInsights(days,data){
 const query=$('wait-search').value.trim().toLowerCase(),labels=data.cpuLabels||[];
 const all=new Map(),byBucket=labels.map(()=>new Map()),totals=labels.map(()=>0);
 for(const day of days)day.cpu.forEach((cell,i)=>{totals[i]+=cell.count||0;for(const [wait,count] of cell.histogram||[]){all.set(wait,(all.get(wait)||0)+count);const bucket=byBucket[i];bucket.set(wait,(bucket.get(wait)||0)+count);}});
 const overall=histogramMedian(all),overallStats=waitDistributionStats(overall),period=days[0].date+' – '+days[days.length-1].date;
 let html=`<h3>Queue wait insights</h3><p class="wait-insight-sub">${esc(period)}${query?' · '+esc(query):' · all users/accounts'}</p><div class="wait-insight-grid"><div class="wait-insight-stat"><span>Jobs in CPU bins</span><strong>${overall.count.toLocaleString()}</strong></div><div class="wait-insight-stat"><span>Median wait</span><strong>${overall.count?formatWait(overall.median):'—'}</strong></div><div class="wait-insight-stat"><span>90th percentile</span><strong>${overall.count?formatWait(overallStats.p90):'—'}</strong></div><div class="wait-insight-stat"><span>Waited ≥1 hour</span><strong>${overall.count?(100*(overallStats.bins[3]+overallStats.bins[4]+overallStats.bins[5])/overall.count).toFixed(1)+'%':'—'}</strong></div></div>`;
 if(!selectedWaitCell){const latest=days[days.length-1],small=waitDiagnostic(data,latest.date,0);$('wait-insights').innerHTML=html+(small?`<div class="wait-insight-rule"></div><h4>Latest day · 1–8 CPUs</h4><p class="wait-insight-sub">Median ${formatWait(latest.cpu[0].median)} · ${latest.cpu[0].count.toLocaleString()} jobs</p>`+waitDiagnosticHTML(small):'')+'<div class="wait-insight-rule"></div><p class="wait-insight-sub">Select a heatmap block to inspect its wait distribution and recorded blockers.</p>';return;}
 const {date,bucket}=selectedWaitCell,day=days.find(d=>d.date===date),cell=day&&day.cpu[bucket];
 if(!cell){selectedWaitCell=null;$('wait-insights').innerHTML=html;return;}
 $('wait-heatmaps').querySelectorAll('.wait-cell').forEach(node=>node.classList.toggle('is-selected',node.dataset.day===date&&Number(node.dataset.bucket)===bucket));
 html+=`<div class="wait-insight-rule"></div><h3>${esc(new Date(date+'T12:00:00').toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric'}))}</h3><p class="wait-insight-sub">${esc(labels[bucket])} effective CPUs · ${cell.count.toLocaleString()} jobs</p>`;
 if(!cell.count){$('wait-insights').innerHTML=html+'<p>No jobs matched this day and CPU range.</p>';return;}
 const stats=waitDistributionStats(cell),typical=histogramMedian(byBucket[bucket]);
 html+=`<div class="wait-insight-grid"><div class="wait-insight-stat"><span>Median wait</span><strong>${formatWait(cell.median)}</strong></div><div class="wait-insight-stat"><span>90th percentile</span><strong>${formatWait(stats.p90)}</strong></div></div><p class="wait-insight-sub" style="margin-top:8px">Same CPU range across shown days: median ${formatWait(typical.median)}. Range here: ${formatWait(stats.min)} – ${formatWait(stats.max)}.</p>`;
 html+=waitDiagnosticHTML(waitDiagnostic(data,date,bucket));
 if(cell.histogram){const names=['<1m','1–<10m','10–<60m','1–<6h','6–<24h','24h+'],max=Math.max(1,...stats.bins);html+=`<h4>Wait distribution</h4><div class="wait-insight-bars" aria-label="Jobs by wait duration">${stats.bins.map((n,i)=>`<div title="${n} jobs waited ${names[i]}"><span>${n.toLocaleString()}</span><i style="height:${Math.max(n?2:0,n/max*75)}px"></i><small>${names[i]}</small></div>`).join('')}</div>`;}
 const users=new Map(),accounts=new Map();
 for(const [d,user,account,records] of data.groups||[]){if(d!==date||query&&![user,account].some(v=>v.toLowerCase().includes(query)))continue;for(const [cpu,wait,count] of records)if(cpu===bucket){users.set(user,(users.get(user)||0)+count);accounts.set(account,(accounts.get(account)||0)+count);}}
 const top=(map,title)=>{const entries=[...map].sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0]))).slice(0,4);return `<h4>${title}</h4>${entries.map(([name,count])=>`<div class="wait-insight-row"><span title="${esc(name)}">${esc(name||'Unknown')}</span><b>${count.toLocaleString()} <span class="wait-insight-sub">(${(100*count/cell.count).toFixed(1)}%)</span></b></div>`).join('')||'<p class="wait-insight-sub">Details unavailable in this snapshot.</p>'}`;};
 html+=top(accounts,'Accounts by job count')+top(users,'Users by job count');
 $('wait-insights').innerHTML=html;
}

function renderWaitUtilInsights(days){
 const byDay=new Map((D.dailyCpuAllocation||[]).map(row=>[row[0],row]));
 const rows=days.map(day=>byDay.get(day.date)).filter(Boolean),valid=rows.filter(row=>row[1]!==null);
 const totalHours=valid.reduce((sum,row)=>sum+row[2],0);
 const average=index=>totalHours?(valid.reduce((sum,row)=>sum+row[index]*row[2],0)/totalHours).toFixed(1)+'%':'—';
 const covered=rows.reduce((sum,row)=>sum+row[2],0),available=rows.reduce((sum,row)=>sum+row[3],0);
 let html=`<h3>CPU allocation insights</h3><p class="wait-insight-sub">${esc(days[0].date)} – ${esc(days[days.length-1].date)} · Rome + Bergamo · all users</p>`;
 if(!valid.length){$('wait-util-insights').innerHTML=html+'<p class="wait-insight-sub">No days have enough allocation history in this period.</p>';return;}
 const highest=valid.reduce((a,b)=>b[1]>a[1]?b:a),latest=valid[valid.length-1];
 html+=`<div class="wait-insight-grid"><div class="wait-insight-stat"><span>Average allocated</span><strong>${average(1)}</strong></div><div class="wait-insight-stat"><span>Latest day</span><strong>${latest[1].toFixed(1)}%</strong></div><div class="wait-insight-stat"><span>Rome average</span><strong>${average(4)}</strong></div><div class="wait-insight-stat"><span>Bergamo average</span><strong>${average(5)}</strong></div></div>`;
 html+=`<div class="wait-insight-rule"></div><div class="wait-insight-row"><span>Days above 90%</span><b>${valid.filter(row=>row[1]>90).length} / ${valid.length}</b></div><div class="wait-insight-row"><span>Highest daily average</span><b>${highest[1].toFixed(1)}%</b></div><p class="wait-insight-sub">${esc(highest[0])} · ${valid.length} days with sufficient data · ${available?Math.round(100*covered/available):0}% of recorded-period hours covered</p>`;
 html+=`<div class="wait-util-legend"><span>Continuous CPU allocation scale</span><div class="wait-util-gradient" style="background:linear-gradient(to right,${UTILIZATION_GRADIENT.map(pct=>`${utilizationColor(pct)} ${pct}%`).join(',')})"></div><div class="wait-util-ticks"><span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span></div></div>`;
 const selected=selectedUtilDay&&byDay.get(selectedUtilDay),shown=selected&&days.some(day=>day.date===selectedUtilDay);
 if(shown){
  $('wait-heatmaps').querySelectorAll('.wait-util-cell').forEach(cell=>cell.classList.toggle('is-selected',cell.dataset.day===selectedUtilDay));
  html+=`<div class="wait-insight-rule"></div><h4>${esc(selectedUtilDay)}</h4>`;
  if(selected[1]===null)html+='<p class="wait-insight-sub">This day has insufficient recorded coverage.</p>';
  else html+=`<div class="wait-insight-grid"><div class="wait-insight-stat"><span>Combined</span><strong>${selected[1].toFixed(1)}%</strong></div><div class="wait-insight-stat"><span>Rome</span><strong>${selected[4].toFixed(1)}%</strong></div><div class="wait-insight-stat"><span>Bergamo</span><strong>${selected[5].toFixed(1)}%</strong></div><div class="wait-insight-stat"><span>Range</span><strong>${selected[6].toFixed(0)}–${selected[7].toFixed(0)}%</strong></div></div><p class="wait-insight-sub">${selected[8]} samples · ${selected[2]} of ${selected[3]} hours covered</p>`;
 }else html+='<p class="wait-insight-sub">Select an allocation cell to inspect that day.</p>';
 $('wait-util-insights').innerHTML=html;
}

let backfillSelectedDay=null,backfillListOpen=false;
function renderBackfill(){
 const data=D.backfillHistory||{},groups=data.groups||[],query=$('backfill-search').value.trim().toLowerCase(),master=masterQuery(),partition=$('backfill-partition').value;
 $('backfill-status').textContent=[data.error,data.collectedAt?'Accounting refreshed '+data.collectedAt.replace('T',' '):''].filter(Boolean).join(' · ');
 if(!data.last){$('backfill-metrics').innerHTML='';$('backfill-bars').innerHTML='<p class="empty">No backfill accounting history available.</p>';$('backfill-detail').innerHTML='';$('backfill-daily-insights').innerHTML='<h3>Daily backfill insights</h3><p class="wait-insight-sub">No accounting history available.</p>';return;}
 const end=new Date(data.last+'T12:00:00'),days=[];
 for(let i=Number($('backfill-days').value)-1;i>=0;i--){const date=new Date(end);date.setDate(date.getDate()-i);days.push({date:[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-'),backfill:0,other:0,unknown:0,details:[],waits:new Map(),users:new Map(),accounts:new Map(),partitions:new Map()});}
 const byDate=new Map(days.map(d=>[d.date,d])),waits=new Map();
 for(const g of groups){const d=byDate.get(g.date);if(!d||partition&&g.partition!==partition)continue;
 const match=q=>!q||g.user.toLowerCase().includes(q)||g.account.toLowerCase().includes(q);if(!match(query)||!match(master))continue;
 for(const k of ['backfill','other','unknown'])d[k]+=g.counts[k]||0;
 for(const [w,n] of g.waits){waits.set(w,(waits.get(w)||0)+n);d.waits.set(w,(d.waits.get(w)||0)+n);}
 const bf=g.counts.backfill||0;for(const [map,key] of [[d.users,g.user],[d.accounts,g.account],[d.partitions,g.partition]])map.set(key,(map.get(key)||0)+bf);
 for(const r of g.details)d.details.push({start:r[0],id:r[1],cpus:r[2],wall:r[3],wait:r[4],user:g.user,account:g.account,partition:g.partition});
 }
 const sums=days.reduce((a,d)=>{for(const k of ['backfill','other','unknown'])a[k]+=d[k];return a;},{backfill:0,other:0,unknown:0}),total=sums.backfill+sums.other+sums.unknown;
 const median=histogramMedian(waits).median;
 $('backfill-metrics').innerHTML=[['Backfill starts',sums.backfill.toLocaleString()],['Share of all starts',total?(100*sums.backfill/total).toFixed(1)+'%':'—'],['Median backfill queue wait',formatWait(median)],['Unknown scheduler',sums.unknown.toLocaleString()]].map(([label,value])=>`<div><span class="note">${label}</span><strong>${value}</strong></div>`).join('');
 if(!byDate.has(backfillSelectedDay))backfillSelectedDay=days[days.length-1].date;
 const max=Math.max(1,...days.map(d=>d.backfill+d.other+d.unknown));
 $('backfill-bars').innerHTML=days.map(d=>{const n=d.backfill+d.other+d.unknown,label=`${d.date}: ${d.backfill} backfill, ${d.other} main/submit, ${d.unknown} unknown; ${n} total starts`;return `<button type="button" class="bf-day" data-day="${d.date}" aria-pressed="${d.date===backfillSelectedDay}" aria-label="${esc(label)}" title="${esc(label)}"><span class="note">${n.toLocaleString()}</span><span class="bf-track"><span class="bf-stack" style="height:${n/max*100}%">${['unknown','other','backfill'].map(k=>`<span class="bf-${k}" style="height:${n?d[k]/n*100:0}%"></span>`).join('')}</span></span><span class="bf-date">${d.date.slice(8)} ${new Date(d.date+'T12:00:00').toLocaleDateString(undefined,{month:'short'})}</span></button>`;}).join('');
 function detail(){const d=byDate.get(backfillSelectedDay),rows=d.details.sort((a,b)=>b.start.localeCompare(a.start)||b.id.localeCompare(a.id)).slice(0,100);
 $('backfill-bars').querySelectorAll('.bf-day').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.day===backfillSelectedDay)));
 renderBackfillDailyInsights(d,days,sums,median);
 $('backfill-detail').innerHTML=`<details class="bf-detail-disclosure" ${backfillListOpen?'open':''}><summary><span>Backfilled job records · ${esc(d.date)}</span><span class="bf-detail-count">${rows.length.toLocaleString()} recent records</span></summary><div class="bf-detail-body"><p class="note">Recent records: up to ${data.detailLimit||10} per user/account/partition per day; displaying ${rows.length} (maximum 100). Totals and median include all matching starts.</p><div class="bf-detail-table"><table><thead><tr><th>Job ID</th><th>User</th><th>Account</th><th>Partition</th><th>Requested CPUs</th><th>Requested walltime</th><th>Queue wait</th><th>Started</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.id)}</td><td>${esc(r.user)}</td><td>${esc(r.account)}</td><td>${esc(r.partition)}</td><td>${r.cpus<0?'—':r.cpus}</td><td>${r.wall<0?'—':formatWait(r.wall*60)}</td><td>${r.wait<0?'—':formatWait(r.wait)}</td><td>${esc(r.start.replace('T',' '))}</td></tr>`).join('')||'<tr><td colspan="8" class="empty">No matching backfill starts on this day.</td></tr>'}</tbody></table></div></div></details>`;
 $('backfill-detail').querySelector('details').ontoggle=event=>{backfillListOpen=event.currentTarget.open;};
 }
 $('backfill-bars').querySelectorAll('.bf-day').forEach(b=>b.onclick=()=>{backfillSelectedDay=b.dataset.day;detail();});detail();
}
function renderBackfillDailyInsights(day,days,sums,periodMedian){
 const total=day.backfill+day.other+day.unknown,overall=sums.backfill+sums.other+sums.unknown;
 const wait=histogramMedian(day.waits),stats=waitDistributionStats(wait);
 const peak=days.reduce((best,d)=>d.backfill>best.backfill?d:best,days[0]);
 const avg=sums.backfill/days.length;
 const metric=(label,value)=>`<div class="wait-insight-stat"><span>${label}</span><strong>${value}</strong></div>`;
 const top=(map,label)=>{const entries=[...map].filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0]))).slice(0,4);return `<h4>${label}</h4>${entries.map(([name,n])=>`<div class="wait-insight-row"><span title="${esc(name)}">${esc(name||'Unknown')}</span><b>${n.toLocaleString()} <span class="wait-insight-sub">(${(100*n/day.backfill).toFixed(1)}%)</span></b></div>`).join('')||'<p class="wait-insight-sub">No backfill starts.</p>'}`;};
 let html=`<h3>Daily backfill insights</h3><p class="wait-insight-sub">${esc(days[0].date)} – ${esc(days[days.length-1].date)}</p><div class="wait-insight-grid">${metric('Backfill starts',sums.backfill.toLocaleString())}${metric('Daily average',avg.toFixed(1))}${metric('Peak day',peak.backfill.toLocaleString())}${metric('Period median wait',formatWait(periodMedian))}</div><p class="wait-insight-sub">Peak: ${esc(peak.date)} · ${overall.toLocaleString()} total starts in period</p><div class="wait-insight-rule"></div><h3>${esc(new Date(day.date+'T12:00:00').toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric'}))}</h3><div class="wait-insight-grid">${metric('Backfill starts',day.backfill.toLocaleString())}${metric('Backfill share',total?(100*day.backfill/total).toFixed(1)+'%':'—')}${metric('Median queue wait',formatWait(wait.median))}${metric('90th percentile',formatWait(stats.p90))}</div><p class="wait-insight-sub">${day.other.toLocaleString()} main/submit · ${day.unknown.toLocaleString()} unknown · ${total.toLocaleString()} starts. ${day.backfill?`Backfill starts ${day.backfill>=avg?'above':'below'} the shown daily average.`:''}</p>`;
 if(wait.count){const names=['<1m','1–<10m','10–<60m','1–<6h','6–<24h','24h+'],max=Math.max(1,...stats.bins);html+=`<h4>Backfill queue waits</h4><div class="wait-insight-bars" aria-label="Backfill jobs by queue wait">${stats.bins.map((n,i)=>`<div title="${n} jobs waited ${names[i]}"><span>${n.toLocaleString()}</span><i style="height:${Math.max(n?2:0,n/max*75)}px"></i><small>${names[i]}</small></div>`).join('')}</div>`;}
 if(day.backfill)html+=top(day.accounts,'Accounts by backfill starts')+top(day.users,'Users by backfill starts')+top(day.partitions,'Partitions by backfill starts');
 $('backfill-daily-insights').innerHTML=html;
}
$('backfill-partition').innerHTML='<option value="">All partitions</option>'+[...new Set((D.backfillHistory?.groups||[]).map(g=>g.partition))].sort().map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('');
$('backfill-days').onchange=renderBackfill;$('backfill-search').oninput=renderBackfill;$('backfill-partition').onchange=renderBackfill;
$('master-user').addEventListener('input',renderBackfill);$('master-clear').addEventListener('click',renderBackfill);$('reset').addEventListener('click',renderBackfill);
renderBackfill();

window.__dashboardReady=true;

let backfillCounterSelectedTime=null;
function renderBackfillCounter(){
 const all=D.backfillCounterHistory||[],range=$('backfill-counter-range').value;
 const end=all.length?all[all.length-1][0]:Math.floor(Date.now()/1000);
 const points=range==='all'?all:all.filter(p=>p[0]>=end-Number(range)*3600);
 const host=$('backfill-counter-chart');
 const current=all.length?all[all.length-1]:null;
 $('backfill-counter-current').textContent=current?`${current[2].toLocaleString()} at latest sample`:'No samples yet';
 $('backfill-counter-status').textContent=[`${points.length.toLocaleString()} samples shown · ${all.length.toLocaleString()} recorded`,D.backfillCounterError||''].filter(Boolean).join(' · ');
 if(!points.length){host.innerHTML='<p class="empty">No backfill counter samples yet. Run the report live to start this history.</p>';$('backfill-counter-insights').innerHTML='<h3>Backfill insights</h3><p class="wait-insight-sub">No recorded samples yet.</p>';return;}
 if(!points.some(p=>p[0]===backfillCounterSelectedTime))backfillCounterSelectedTime=points[points.length-1][0];
 const W=900,H=280,left=52,right=18,top=24,bottom=42,plotW=W-left-right,plotH=H-top-bottom;
 const min=points.length===1?points[0][0]-3600:points[0][0],max=points[points.length-1][0],span=Math.max(1,max-min);
 const yMax=Math.max(1,Math.ceil(Math.max(...points.map(p=>p[2]))/1000)*1000);
 const x=t=>left+(t-min)/span*plotW,y=n=>top+plotH-n/yMax*plotH;
 let svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Backfilled jobs in each Slurm stats cycle over time"><title>Backfilled jobs since last Slurm stats cycle start</title>`;
 for(let i=0;i<=4;i++){const value=yMax*i/4,yy=y(value);svg+=`<line class="bf-counter-grid" x1="${left}" x2="${W-right}" y1="${yy}" y2="${yy}"/><text class="bf-counter-axis" x="${left-8}" y="${yy+4}" text-anchor="end">${value>=1000?(value/1000).toFixed(value%1000?1:0)+'k':Math.round(value)}</text>`;}
 const timeLabel=t=>new Date(t*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
 for(let i=0;i<=4;i++){const t=min+span*i/4,xx=left+plotW*i/4;svg+=`<line class="bf-counter-grid" x1="${xx}" x2="${xx}" y1="${top}" y2="${H-bottom}"/><text class="bf-counter-axis" x="${xx}" y="${H-12}" text-anchor="${i===0?'start':i===4?'end':'middle'}">${esc(timeLabel(t))}</text>`;}
 points.forEach((p,i)=>{const xx=x(p[0]),yy=y(p[2]);if(i&&p[1]!==points[i-1][1])svg+=`<line class="bf-counter-reset" x1="${xx}" x2="${xx}" y1="${top}" y2="${H-bottom}"/>`;svg+=`<line class="bf-counter-bar" x1="${xx}" x2="${xx}" y1="${H-bottom}" y2="${yy}"/><circle class="bf-counter-dot" cx="${xx}" cy="${yy}" r="2"/>`;});
 svg+=`<line class="bf-counter-crosshair" x1="${left}" x2="${left}" y1="${top}" y2="${H-bottom}" visibility="hidden"/><rect x="${left}" y="${top}" width="${plotW}" height="${plotH}" fill="transparent" data-counter-hit="true"/></svg>`;
 host.innerHTML=svg+'<div class="bf-counter-tooltip" role="status" hidden></div>';
 const chart=host.querySelector('svg'),hit=host.querySelector('[data-counter-hit]'),cursor=host.querySelector('.bf-counter-crosshair'),tip=host.querySelector('.bf-counter-tooltip');let selected=points.findIndex(p=>p[0]===backfillCounterSelectedTime);
 function renderInsights(i){
  const p=points[i],previous=all.slice(0,all.findIndex(item=>item[0]===p[0])).reverse().find(item=>item[1]===p[1]&&item[0]<p[0]);
  const interval=previous?p[0]-previous[0]:null,delta=previous&&p[2]>=previous[2]?p[2]-previous[2]:null;
  const pct=previous&&previous[2]>0&&delta!==null?(100*delta/previous[2]).toFixed(1)+'%':null;
  const stamp=t=>new Date(t*1000).toLocaleString();
  const metric=(name,value)=>`<div class="wait-insight-stat"><span>${name}</span><strong>${value}</strong></div>`;
  $('backfill-counter-insights').innerHTML=`<h3>Backfill insights</h3><p class="wait-insight-sub">${i===points.length-1?'Latest shown sample':'Selected sample'} · ${esc(stamp(p[0]))}</p><div class="wait-insight-grid">${metric('Jobs this stats cycle',p[2].toLocaleString())}${metric('Since previous sample',delta===null?'—':'+'+delta.toLocaleString())}${metric('Sampling interval',interval===null?'—':formatWait(interval))}${metric('Cycle elapsed',formatWait(Math.max(0,p[0]-p[1])))}</div><div class="wait-insight-rule"></div><div class="wait-insight-row"><span>Stats cycle started</span><b>${esc(stamp(p[1]))}</b></div><div class="wait-insight-row"><span>Previous sample</span><b>${previous?esc(stamp(previous[0])):'—'}</b></div><div class="wait-insight-row"><span>Previous count</span><b>${previous?previous[2].toLocaleString():'—'}</b></div>${pct?`<div class="wait-insight-row"><span>Growth since prior sample</span><b>${pct}</b></div>`:''}<p class="wait-insight-sub">Change is between report samples, not one scheduler pass. This counter has no per-pass detail.</p>`;
  host.querySelectorAll('.bf-counter-dot').forEach((dot,j)=>dot.classList.toggle('is-selected',j===i));
 }
 renderInsights(selected);
 function show(i){selected=i;const p=points[i],xx=x(p[0]);cursor.setAttribute('x1',xx);cursor.setAttribute('x2',xx);cursor.setAttribute('visibility','visible');tip.innerHTML=`<small>${esc(new Date(p[0]*1000).toLocaleString())}</small><b>${p[2].toLocaleString()} jobs</b><small>Stats cycle started ${esc(new Date(p[1]*1000).toLocaleString())}${i&&p[1]!==points[i-1][1]?' · new cycle':''}</small>`;tip.hidden=false;const px=xx/W*host.clientWidth;tip.style.left=Math.max(4,Math.min(host.clientWidth-tip.offsetWidth-4,px>host.clientWidth/2?px-tip.offsetWidth-10:px+10))+'px';tip.style.top='8px';}
 function hide(){tip.hidden=true;cursor.setAttribute('visibility','hidden');}
 function nearest(t){let lo=0,hi=points.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(points[mid][0]<t)lo=mid+1;else hi=mid;}return lo>0&&t-points[lo-1][0]<=points[lo][0]-t?lo-1:lo;}
 hit.addEventListener('pointermove',event=>{const r=chart.getBoundingClientRect(),px=(event.clientX-r.left)/r.width*W;show(nearest(min+(px-left)/plotW*span));});
 hit.addEventListener('pointerleave',hide);hit.addEventListener('click',event=>{const r=chart.getBoundingClientRect(),px=(event.clientX-r.left)/r.width*W;const i=nearest(min+(px-left)/plotW*span);backfillCounterSelectedTime=points[i][0];renderInsights(i);show(i);});
 host.tabIndex=0;host.setAttribute('aria-label','Backfill counter chart. Use left or right arrow keys to select samples.');host.onfocus=()=>show(selected);host.onblur=hide;host.onkeydown=event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();selected=Math.max(0,Math.min(points.length-1,selected+(event.key==='ArrowRight'?1:-1)));backfillCounterSelectedTime=points[selected][0];renderInsights(selected);show(selected);}else if(event.key==='Escape')hide();};
}
$('backfill-counter-range').onchange=renderBackfillCounter;
renderBackfillCounter();

function renderDiagnostics(){
 const pending=(D.pendingJobs||[]).filter(matchesMaster),running=(D.jobs||[]).filter(matchesMaster);
 const cards=[];
 const add=(level,title,value,description,items=[])=>cards.push({level,title,value,description,items});
 const fmt=n=>n.toLocaleString();
 const plain=pending.filter(j=>!String(j.id).includes('_'));
 const groups=new Map();
 for(const j of plain){const key=[j.user,j.account,j.qos,j.name,j.reqCPUs,j.reqGPUs,j.reqMem].join('|');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(j);}
 const candidates=[];
 for(const jobs of groups.values()){
  const timed=jobs.map(j=>({job:j,time:Date.parse(j.submittedAt||'')})).filter(x=>Number.isFinite(x.time)).sort((a,b)=>a.time-b.time);
  let start=0,best={count:0,first:0,last:0,ids:[]},bestStart=0,bestEnd=-1;
  for(let end=0;end<timed.length;end++){while(timed[end].time-timed[start].time>15*60000)start++;const count=end-start+1;if(count>best.count){best.count=count;bestStart=start;bestEnd=end;}}
  if(bestEnd>=0){best.first=timed[bestStart].time;best.last=timed[bestEnd].time;best.ids=timed.slice(bestStart,bestEnd+1).map(x=>x.job.id);}
  if(best.count>=25)candidates.push({jobs,best});
 }
 candidates.sort((a,b)=>b.best.count-a.best.count);
 add(candidates.length?'review':'ok','Possible array candidates',fmt(candidates.reduce((n,g)=>n+g.best.count,0))+' jobs',`${candidates.length} groups of ≥25 separate pending jobs with matching requests in 15 minutes. Review scripts and dependencies before recommending an array.`,candidates.slice(0,8).map(g=>`${g.jobs[0].user} · ${g.jobs[0].name} · ${fmt(g.best.count)} jobs · ${g.best.ids.slice(0,4).join(', ')}${g.best.count>4?'…':''}`));
 const buckets=new Map();
 for(const j of plain){const time=Date.parse(j.submittedAt||'');if(!Number.isFinite(time))continue;const bucket=Math.floor(time/(15*60000)),key=j.user+'|'+bucket;if(!buckets.has(key))buckets.set(key,{user:j.user,count:0,time:bucket*15*60000});buckets.get(key).count++;}
 const bursts=[...buckets.values()].filter(x=>x.count>=25).sort((a,b)=>b.count-a.count);
 add(bursts.length?'review':'ok','Submission bursts',bursts.length?fmt(bursts[0].count)+' jobs / 15 min':'None detected','Counts separate jobs still pending at this snapshot; completed or started submissions are absent.',bursts.slice(0,8).map(x=>`${x.user} · ${fmt(x.count)} jobs · ${new Date(x.time).toLocaleString()}`));
 const reasonCounts=new Map(),arrayCounts=new Map(),userCounts=new Map(),accountCounts=new Map();
 for(const j of pending){const reason=pendingReason(j);reasonCounts.set(reason,(reasonCounts.get(reason)||0)+1);userCounts.set(j.user,(userCounts.get(j.user)||0)+1);accountCounts.set(j.account,(accountCounts.get(j.account)||0)+1);const match=String(j.id).match(/^(\d+)_/);if(match)arrayCounts.set(match[1],(arrayCounts.get(match[1])||0)+1);}
 const ranked=map=>[...map].sort((a,b)=>b[1]-a[1]);
 const topArray=ranked(arrayCounts)[0],topUser=ranked(userCounts)[0];
 add(pending.length?'review':'ok','Queue bottlenecks',fmt(pending.length)+' pending',`Largest reason: ${ranked(reasonCounts)[0]?.[0]||'—'}. Largest user: ${topUser?topUser[0]+' ('+fmt(topUser[1])+')':'—'}.`,[
  ...ranked(reasonCounts).slice(0,4).map(([name,n])=>`Reason ${name}: ${fmt(n)}`),
  ...ranked(accountCounts).slice(0,2).map(([name,n])=>`Account ${name||'Unknown'}: ${fmt(n)}`),
  ...(topArray?[`Largest array ${topArray[0]}: ${fmt(topArray[1])} pending tasks`]:[])]);
 const limits=new Map();for(const j of pending){const reason=pendingReason(j);if(/Limit|Dependency|Reservation|Hold|Invalid|Licenses/i.test(reason))limits.set(reason,(limits.get(reason)||0)+1);}
 const limitRows=[...limits].sort((a,b)=>b[1]-a[1]);
 add(limitRows.length?'review':'ok','Queue constraints',fmt(limitRows.reduce((n,row)=>n+row[1],0))+' jobs','Pending jobs whose current Slurm reason indicates a policy, dependency, hold or reservation constraint.',limitRows.slice(0,8).map(([reason,count])=>`${reason}: ${fmt(count)} jobs`));
 const aged=pending.filter(j=>Number.isFinite(j.waitSeconds)&&j.waitSeconds>=24*3600).sort((a,b)=>b.waitSeconds-a.waitSeconds);
 add(aged.length?'review':'ok','Long pending waits',fmt(aged.length)+' jobs','Eligible or submitted at least 24 hours ago; review the current reason and requested resources.',aged.slice(0,8).map(j=>`${j.id} · ${j.user} · ${formatWait(j.waitSeconds)} · ${pendingReason(j)}`));
 const blocked=(D.nodes||[]).filter(n=>n.blocked);
 add(blocked.length?'review':'ok','Restricted nodes',fmt(blocked.length)+' nodes','Nodes marked down, drained, reserved, failed or otherwise restricted in the Slurm snapshot.',blocked.slice(0,15).map(n=>`${n.name} · ${n.state}`));
 const gpu=D.gpuMetrics||{},allocation=gpu.allocations||{},samples=new Map((gpu.snapshot||[]).map(r=>[r[0]+'|'+Number(r[1]),r]));
 const missing=[],quiet=[];for(const [node,info] of Object.entries(allocation)){for(const index of Array.isArray(info[1])?info[1]:[]){const row=samples.get(node+'|'+Number(index));if(!row||row[4]===null||row[4]===undefined)missing.push(`${node} GPU ${index}`);else if(row[4]<20)quiet.push(`${node} GPU ${index} · ${row[4]}%`);}}
 add(missing.length?'data':'ok','GPU telemetry gaps',fmt(missing.length)+' allocated GPUs','Allocated devices without a usable utilization sample. These are data gaps, not zero activity.',missing.slice(0,15));
 add(quiet.length?'data':'ok','Quiet allocated GPUs',fmt(quiet.length)+' GPUs','Allocated GPUs below 20% utilization in one sample. Sustained inactivity requires a history window.',quiet.slice(0,15));
 const outcomes=D.diagnostics||{},failures=(outcomes.states||[]).reduce((n,row)=>n+row[1],0);
 if(outcomes.error&&!outcomes.states)add('data','Recent job failures','Unavailable',outcomes.error);
 else add(failures?'review':'ok','Recent job failures',fmt(failures)+' / 24h',`${fmt(outcomes.total||0)} jobs with an end time were examined. Counts include failed, timed out, out-of-memory, node-failed and boot-failed jobs.${outcomes.error?' '+outcomes.error:''}`,[...(outcomes.states||[]).map(([name,n])=>`${name}: ${fmt(n)}`),...(outcomes.users||[]).slice(0,3).map(([name,n])=>`${name}: ${fmt(n)} affected jobs`),...(outcomes.examples||[]).slice(0,5).map(row=>`Job ${row[0]} · ${row[1]} · ${row[3]}`)]);
 add('data','Controller pressure','Not measured','RPC rates and scheduler cycle times are not collected in this report. Submission patterns above cannot establish controller impact.');
 const history=D.diagnosticHistory||[],metricKeys={'Possible array candidates':'arrayCandidates','Submission bursts':'submissionBurst','Queue bottlenecks':'pending','Queue constraints':'queueConstraints','Long pending waits':'longWaits','Restricted nodes':'restrictedNodes','GPU telemetry gaps':'gpuGaps','Quiet allocated GPUs':'quietGPUs','Recent job failures':'failures24h'};
 const sparkline=key=>{if(!key||history.length<2)return '<span class="diagnostic-trend-note">Trend starts after the next report run</span>';
  const points=history.filter(row=>Number.isFinite(row.metrics?.[key]));if(points.length<2)return '<span class="diagnostic-trend-note">Trend unavailable</span>';
  const first=points[0].t,last=points[points.length-1].t,span=Math.max(1,last-first),high=Math.max(1,...points.map(row=>row.metrics[key]));
  const coords=points.map(row=>`${((row.t-first)/span*200).toFixed(1)},${(41-row.metrics[key]/high*36).toFixed(1)}`).join(' ');
  const delta=points[points.length-1].metrics[key]-points[0].metrics[key];
  return `<div class="diagnostic-trend"><svg viewBox="0 0 200 46" preserveAspectRatio="none" role="img" aria-label="${esc(key)} cluster-wide trend over ${Math.round(span/3600)} hours"><polyline points="${coords}"/></svg><small>Cluster-wide · 72h · ${delta>0?'+':''}${delta.toLocaleString()} since first sample</small></div>`;
 };
 const last=history.length?history[history.length-1].t:null;
 $('diagnostics-count').textContent=`${cards.filter(c=>c.level==='review').length} review signals · ${cards.filter(c=>c.level==='data').length} monitoring notes · ${history.length} samples / 72h${last?' · latest '+new Date(last*1000).toLocaleString():''}`;
 $('diagnostics-grid').innerHTML=cards.map(c=>`<article class="diagnostic-card" data-level="${c.level}"><h3>${esc(c.title)}</h3><strong>${esc(c.value)}</strong><p>${esc(c.description)}</p>${sparkline(metricKeys[c.title])}${c.items.length?`<details><summary>See ${c.items.length} examples</summary><ul>${c.items.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></details>`:''}</article>`).join('');
}
$('master-user').addEventListener('input',renderDiagnostics);
$('master-clear').addEventListener('click',renderDiagnostics);
renderDiagnostics();
if(!refreshSeconds&&/^https?:$/.test(location.protocol))setInterval(()=>{if(!document.hidden){const url=new URL(location.href);url.searchParams.set('snapshot',Date.now());location.replace(url.href);}},300000);

function setupDashboardTOC(){
 const toc=$('dashboard-toc'),toggle=$('toc-toggle'),links=[...toc.querySelectorAll('.toc-link')].filter(link=>document.getElementById(link.hash.slice(1)));
 const close=()=>{toc.classList.remove('is-open');toggle.setAttribute('aria-expanded','false');};
 toggle.onclick=()=>{const open=toc.classList.toggle('is-open');toggle.setAttribute('aria-expanded',String(open));};
 links.forEach(link=>link.addEventListener('click',()=>{links.forEach(item=>item.removeAttribute('aria-current'));link.setAttribute('aria-current','location');close();}));
 let scheduled=false;
 const update=()=>{scheduled=false;const cutoff=window.innerHeight*.32;let active=links[0];for(const link of links){const target=document.getElementById(link.hash.slice(1));if(target.getBoundingClientRect().top<=cutoff)active=link;}
  links.forEach(link=>{if(link===active)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');});};
 const queue=()=>{if(!scheduled){scheduled=true;requestAnimationFrame(update);}};
 window.addEventListener('scroll',queue,{passive:true});window.addEventListener('resize',queue);update();
}
window.addEventListener('load',setupDashboardTOC);

