
// DCGM samples are GPU measurements. Slurm user/job views use node activity
// during matching job runs; they do not claim per-job GPU attribution.
const gpuData=D.gpuMetrics||{},gpuSnapshot=gpuData.snapshot||[],gpuHistory=gpuData.history||[];
let selectedHistoryGPU=null;
function gpuModelName(name){return (name||'Unknown').replace(/^NVIDIA\s+/,'');}
function gpuTime(epoch){return new Date(epoch*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});}
function gpuClass(value){return value<10?'gpu-low':value<40?'gpu-some':value<80?'gpu-mid':'gpu-high';}
function gpuAllocation(row){
 const info=(gpuData.allocations||{})[row[0]];
 if(!info||!Array.isArray(info[1]))return 'unknown';
 return info[1].includes(Number(row[1]))?'allocated':'idle';
}
function renderGPUActivity(){
 const allocation=gpuData.allocations||{};
 const snapshotByKey=new Map(gpuSnapshot.map(row=>[row[0]+'|'+row[1],row]));
 const displayRows=gpuSnapshot.slice();
 for(const [host,info] of Object.entries(allocation))for(let index=0;index<(info[2]||0);index++){
  if(!snapshotByKey.has(host+'|'+index))displayRows.push([host,String(index),'missing-'+index,'Unknown',null,null,null]);
 }
 displayRows.sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true})||Number(a[1])-Number(b[1]));
 const models=[...new Set(gpuSnapshot.map(row=>row[3]||'Unknown'))].sort();
 if(!$('gpu-model').options.length||$('gpu-model').options.length===1)$('gpu-model').innerHTML='<option value="">All models</option>'+models.map(model=>`<option value="${esc(model)}">${esc(gpuModelName(model))}</option>`).join('');
 if(!$('gpu-activity-filter').querySelector('[value="allocated-low"]'))$('gpu-activity-filter').innerHTML='<option value="all">All GPUs</option><option value="allocated-low">Allocated · below 20%</option><option value="allocated">Allocated GPUs</option><option value="idle">Idle GPUs</option><option value="active">Active · ≥10%</option><option value="low">Low · &lt;10%</option><option value="missing">Missing telemetry</option>';
 const model=$('gpu-model').value,activity=$('gpu-activity-filter').value;
 const filtered=displayRows.filter(row=>(!model||(row[3]||'Unknown')===model)&&(activity==='all'||(activity==='active'?row[4]!==null&&row[4]>=10:activity==='low'?row[4]!==null&&row[4]<10:activity==='missing'?row[4]===null:activity==='allocated-low'?gpuAllocation(row)==='allocated'&&row[4]!==null&&row[4]<20:gpuAllocation(row)===activity)));
 const active=gpuSnapshot.filter(row=>row[4]>=10).length,low=gpuSnapshot.length-active;
 const mean=gpuSnapshot.length?gpuSnapshot.reduce((sum,row)=>sum+row[4],0)/gpuSnapshot.length:null;
 const allocated=displayRows.filter(row=>gpuAllocation(row)==='allocated').length,quiet=displayRows.filter(row=>gpuAllocation(row)==='allocated'&&row[4]!==null&&row[4]<20).length,missing=displayRows.filter(row=>row[4]===null).length;
 $('gpu-summary').innerHTML=`<div><span>Reporting GPUs</span><strong>${gpuSnapshot.length.toLocaleString()}</strong></div><div><span>Allocated GPUs</span><strong>${allocated.toLocaleString()}</strong></div><div><span>Allocated · below 20%</span><strong>${quiet.toLocaleString()}</strong></div><div><span>Missing telemetry</span><strong>${missing.toLocaleString()}</strong></div><div><span>Mean utilization</span><strong>${mean===null?'—':mean.toFixed(1)+'%'}</strong></div>`;
 const byModel=new Map();for(const row of gpuSnapshot){const key=gpuModelName(row[3]);if(!byModel.has(key))byModel.set(key,{total:0,allocated:0,quiet:0});const m=byModel.get(key);m.total++;if(gpuAllocation(row)==='allocated'){m.allocated++;if(row[4]<20)m.quiet++;}}
 let cards=$('gpu-model-cards');if(!cards){cards=document.createElement('div');cards.id='gpu-model-cards';cards.className='gpu-model-cards';$('gpu-summary').after(cards);}
 cards.innerHTML=[...byModel].sort((a,b)=>a[0].localeCompare(b[0])).map(([name,m])=>`<div class="gpu-model-card"><strong>${esc(name)}</strong><span>${m.allocated} allocated / ${m.total} reporting · ${m.quiet} quiet</span></div>`).join('');
 $('gpu-snapshot-time').textContent=gpuData.error||gpuSnapshot.length?`${gpuData.error||'Sampled'} ${gpuData.collectedAt?new Date(gpuData.collectedAt).toLocaleString():''}`:'No GPU telemetry in this report';
 const byNode=new Map();for(const row of filtered){if(!byNode.has(row[0]))byNode.set(row[0],[]);byNode.get(row[0]).push(row);}
 $('gpu-activity-grid').innerHTML=[...byNode].map(([node,rows])=>`<div class="gpu-node-row"><span class="gpu-node-name">${esc(node)}</span><span class="gpu-node-model" title="${esc(rows.map(r=>gpuModelName(r[3])).join(', '))}">${esc(gpuModelName(rows[0][3]))}</span><span class="gpu-tiles">${rows.map(row=>{const state=gpuAllocation(row),label=row[4]===null?'—':row[4]+'%',detail=node+' · GPU '+row[1]+' · '+state+' · '+(row[4]===null?'telemetry missing':row[4]+'% utilization')+' · '+(row[5]===null?'memory unavailable':row[5]+' MiB memory used');return `<button type="button" class="gpu-tile ${row[4]===null?'is-missing':gpuClass(row[4])} is-${state}" data-gpu-key="${esc(row[0]+'|'+row[2])}" title="${esc(detail)}" aria-label="${esc(detail)}">${label}</button>`;}).join('')}</span></div>`).join('')||'<p class="empty">No GPUs match this filter.</p>';
 $('gpu-activity-grid').querySelectorAll('[data-gpu-key]').forEach(button=>button.onclick=()=>{
  const row=displayRows.find(r=>r[0]+'|'+r[2]===button.dataset.gpuKey);if(!row)return;
  selectedHistoryGPU=button.dataset.gpuKey;$('gpu-history-scope').value='gpu';$('gpu-history-search').value=row[0]+' GPU '+row[1];
  $('gpu-activity-detail').textContent=`${row[0]} · ${gpuModelName(row[3])} · GPU ${row[1]} · ${gpuAllocation(row)} · ${row[4]===null?'telemetry missing':row[4]+'% utilization'} · ${row[5]===null?'memory unavailable':row[5].toLocaleString()+' MiB memory used'}`;
  renderGPUHistory();$('gpu-history').scrollIntoView({behavior:'smooth',block:'start'});
 });
}
$('gpu-model').onchange=renderGPUActivity;$('gpu-activity-filter').onchange=renderGPUActivity;

function gpuAccountingJobs(){
 const byId=new Map();for(const row of gpuData.jobs||[])byId.set(String(row[0]),row);
 for(const job of D.jobs||[]){if(!(job.allocatedGPUs>0)||byId.has(String(job.id)))continue;
  const started=Date.parse(job.startedAt||'')/1000,nodes=[...new Set((job.placements||[]).map(p=>p.node))];
  if(Number.isFinite(started)&&nodes.length)byId.set(String(job.id),[String(job.id),job.user,started,gpuData.collectedEpoch||Date.now()/1000,nodes]);
 }
 return [...byId.values()];
}
function gpuHistoryOptions(){
 const scope=$('gpu-history-scope').value,jobs=gpuAccountingJobs();let options=[];
 if(scope==='node')options=[...new Set(gpuSnapshot.map(r=>r[0]))].sort();
 if(scope==='gpu')options=gpuSnapshot.map(r=>`${r[0]} GPU ${r[1]}`);
 if(scope==='user')options=[...new Set(jobs.map(r=>r[1]))].sort();
 if(scope==='job')options=jobs.map(r=>String(r[0]));
 $('gpu-history-suggestions').innerHTML=options.slice(0,2000).map(v=>`<option value="${esc(v)}"></option>`).join('');
}
function gpuHistorySearchScope(scope,query){
 if(scope!=='all'||!query)return scope;
 if(gpuSnapshot.some(r=>(r[0]+' GPU '+r[1]).toLowerCase()===query||r[2].toLowerCase()===query))return 'gpu';
 if([...new Set(gpuHistory.map(r=>r[0]))].some(host=>host.toLowerCase().includes(query)))return 'node';
 if(/^\d+$/.test(query)||gpuAccountingJobs().some(j=>String(j[0]).toLowerCase()===query))return 'job';
 return 'user';
}
function gpuHistoryPath(samples,x,y){
 let path='',previous=null;
 for(const [time,value] of samples){const current=[x(time),y(value)];if(previous&&time-previous.time<7200){const middle=(previous.x+current[0])/2;path+=` C${middle},${previous.y} ${middle},${current[1]} ${current[0]},${current[1]}`;}else path+=` M${current[0]},${current[1]}`;previous={time,x:current[0],y:current[1]};}
 return path;
}
function gpuJobWindow(jobs,history){
 if(!jobs.length||!history.length)return null;
 const bounds=history.filter(row=>row[2].length).map(row=>[row[2][0][0],row[2][row[2].length-1][0]]);
 if(!bounds.length)return null;
 return [Math.max(Math.min(...bounds.map(row=>row[0])),Math.min(...jobs.map(job=>job[2]))),
         Math.min(Math.max(...bounds.map(row=>row[1])),Math.max(...jobs.map(job=>job[3]))+3600)];
}
function renderGPUHistory(){
 const chosenScope=$('gpu-history-scope').value,query=$('gpu-history-search').value.trim().toLowerCase(),scope=gpuHistorySearchScope(chosenScope,query),hours=Number($('gpu-history-period').value),individual=$('gpu-history-lines').value==='individual';
 let end=gpuData.collectedEpoch||Math.floor(Date.now()/1000),start=end-hours*3600;
 const jobs=gpuAccountingJobs();let selectedJobs=[];
 if(scope==='user'&&query)selectedJobs=jobs.filter(j=>String(j[1]).toLowerCase().includes(query));
 if(scope==='job'&&query){selectedJobs=jobs.filter(j=>String(j[0]).toLowerCase()===query);if(!selectedJobs.length)selectedJobs=jobs.filter(j=>String(j[0]).toLowerCase().includes(query));}
 const jobWindow=scope==='job'&&query?gpuJobWindow(selectedJobs,gpuHistory):null;
 $('gpu-history-period').disabled=scope==='job'&&!!query;
 if(jobWindow){start=jobWindow[0];end=jobWindow[1];}
 let matchedGPU=null;
 if(scope==='gpu'&&query){matchedGPU=gpuSnapshot.find(r=>r[0]+'|'+r[2]===selectedHistoryGPU)||gpuSnapshot.find(r=>(r[0]+' GPU '+r[1]).toLowerCase()===query)||gpuSnapshot.find(r=>(r[0]+' GPU '+r[1]).toLowerCase().includes(query)||r[2].toLowerCase().includes(query));if(!matchedGPU){const old=gpuHistory.find(r=>r[0]+'|'+r[1]===selectedHistoryGPU||r[1].toLowerCase()===query);if(old)matchedGPU=[old[0],null,old[1]];}}
 const selectedNodes=scope==='node'&&query?new Set(gpuHistory.map(r=>r[0]).filter(n=>n.toLowerCase().includes(query))):null;
 const mappedJobs=selectedJobs.filter(job=>(gpuData.assignments||{})[String(job[0])]?.length);
 const activeDevices=new Map(),byTime=new Map(),seriesRows=[];
 function jobDevicesAt(t){if(!activeDevices.has(t)){const devices=new Set();for(const job of mappedJobs)if(job[2]<=t&&job[3]>=t-3600)for(const [node,uuid] of gpuData.assignments[String(job[0])])devices.add(node+'|'+uuid);activeDevices.set(t,devices);}return activeDevices.get(t);}
 for(const [host,uuid,points] of gpuHistory){
  if(scope==='node'&&selectedNodes&&!selectedNodes.has(host))continue;
  if(scope==='gpu'&&query&&(!matchedGPU||host!==matchedGPU[0]||uuid!==matchedGPU[2]))continue;
  const samples=[];
  for(const [t,value] of points){if(t<start||t>end)continue;
   if((scope==='user'||scope==='job')&&query&&!jobDevicesAt(t).has(host+'|'+uuid))continue;
   if(!byTime.has(t))byTime.set(t,[0,0]);const cell=byTime.get(t);cell[0]+=value;cell[1]++;
   if(individual)samples.push([t,value]);
  }
  if(individual&&samples.length){const current=gpuSnapshot.find(r=>r[0]===host&&r[2]===uuid);seriesRows.push({host,uuid,label:current?host+' GPU '+current[1]:host+' · '+uuid.slice(0,8),samples,mean:samples.reduce((sum,p)=>sum+p[1],0)/samples.length});}
 }
 const points=[...byTime].sort((a,b)=>a[0]-b[0]).map(([t,[sum,count]])=>[t,sum/count,count]);
 let status=!query?'Mean measured activity across reporting GPUs.':scope==='user'||scope==='job'?'Hourly telemetry from GPUs assigned to matching jobs.':scope==='gpu'?'Measured activity of the selected GPU.':scope==='node'?'Mean measured activity across GPUs on matching nodes.':'Mean measured activity across reporting GPUs.';
 if(scope==='job'&&query)status+=selectedJobs.length?` Job run: ${gpuTime(Math.min(...selectedJobs.map(j=>j[2])))}–${gpuTime(Math.max(...selectedJobs.map(j=>j[3])))}; showing available overlapping hourly samples.`:' No matching GPU job found in retained accounting history.';
 if((scope==='user'||scope==='job')&&query&&selectedJobs.length&&mappedJobs.length<selectedJobs.length)status+=` Exact GPU device mapping available for ${mappedJobs.length} of ${selectedJobs.length} matching jobs; jobs without a mapping are excluded.`;
 if((scope==='user'||scope==='job')&&gpuData.accountingError)status+=' '+gpuData.accountingError;
 if(individual)status+=' Individual GPU lines; select a legend item to focus on one device.';
 if(gpuData.error)status+=' '+gpuData.error;
 $('gpu-history-status').textContent=status;
 const average=points.length?points.reduce((sum,p)=>sum+p[1],0)/points.length:null,peak=points.length?Math.max(...points.map(p=>p[1])):null;
 $('gpu-history-summary').innerHTML=`<span>Average <b>${average===null?'—':average.toFixed(1)+'%'}</b></span><span>Peak <b>${peak===null?'—':peak.toFixed(1)+'%'}</b></span><span>${points.length.toLocaleString()} hourly samples</span>${query&&(scope==='user'||scope==='job')?`<span>${mappedJobs.length.toLocaleString()} mapped GPU jobs</span>`:''}`;
 $('gpu-history-download').disabled=!points.length;
 if(!points.length){$('gpu-history-legend').innerHTML='';$('gpu-history-chart').innerHTML='<p class="empty">'+((scope==='job'||scope==='user')&&query&&!mappedJobs.length&&selectedJobs.length?'Exact GPU device assignments were not recorded for these jobs.':'No hourly GPU samples match this selection and period.')+'</p>';$('gpu-history-detail').textContent=scope==='job'?'Earlier jobs may lack saved device IDs; this chart does not substitute activity from other GPUs on the node.':scope==='user'?'Only jobs with known GPU device assignments are plotted.':'';return;}
 const palette=['#6bbaf7','#f9a66a','#87d48b','#d6a4f0','#f0d56e','#60d3c5','#f080a9','#a7bcf5','#cae280','#e7a7aa','#9fcefa','#e0bd87'];
 const shown=individual?seriesRows.sort((a,b)=>b.mean-a.mean||a.label.localeCompare(b.label)).slice(0,12):[];
 $('gpu-history-legend').innerHTML=individual?shown.map((row,i)=>`<button type="button" data-series="${i}" title="${esc(row.label)} · ${row.mean.toFixed(1)}% average"><i style="background:${palette[i]}"></i>${esc(row.label)}</button>`).join('')+(seriesRows.length>shown.length?`<span class="gpu-history-legend-note">Showing the 12 most active of ${seriesRows.length} GPUs. Search a node to see its devices.</span>`:''):'';
 $('gpu-history-legend').querySelectorAll('[data-series]').forEach(button=>button.onclick=()=>{const row=shown[Number(button.dataset.series)];selectedHistoryGPU=row.host+'|'+row.uuid;$('gpu-history-scope').value='gpu';$('gpu-history-search').value=row.label;renderGPUHistory();});
 const W=700,H=240,left=43,right=12,top=16,bottom=34,min=start,span=Math.max(1,end-start),x=t=>left+(t-min)/span*(W-left-right),y=v=>H-bottom-v/100*(H-top-bottom);
 let svg=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${individual?'Individual GPU':'Mean GPU'} utilization history"><title>GPU utilization history</title><defs><linearGradient id="gpu-history-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#66c5fa" stop-opacity=".26"/><stop offset="100%" stop-color="#66c5fa" stop-opacity="0"/></linearGradient></defs><rect class="plot-bg" x="${left}" y="${top}" width="${W-left-right}" height="${H-top-bottom}" rx="6"/>`;
 for(const v of [0,25,50,75,100])svg+=`<line class="grid" x1="${left}" x2="${W-right}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${left-7}" y="${y(v)+4}" text-anchor="end">${v}</text>`;
 for(let i=0;i<=4;i++){const tick=start+(end-start)*i/4,xx=x(tick);svg+=`<line class="vertical-grid" x1="${xx}" x2="${xx}" y1="${top}" y2="${H-bottom}"/><text class="axis" x="${xx}" y="${H-8}" text-anchor="${i===0?'start':i===4?'end':'middle'}">${esc(gpuTime(tick))}</text>`;}
 if(individual)shown.forEach((row,i)=>{svg+=`<path class="gpu-series" stroke="${palette[i]}" d="${gpuHistoryPath(row.samples,x,y)}"/>`;if(row.samples.length===1)svg+=`<circle cx="${x(row.samples[0][0])}" cy="${y(row.samples[0][1])}" r="4" fill="${palette[i]}"/>`;});
 else{const line=gpuHistoryPath(points,x,y);if(points.length>1)svg+=`<path class="area" d="${line} L${x(points[points.length-1][0])},${H-bottom} L${x(points[0][0])},${H-bottom} Z"/>`;svg+=`<path class="line" d="${line}"/>`;if(points.length===1)svg+=`<circle class="gpu-single-sample" cx="${x(points[0][0])}" cy="${y(points[0][1])}" r="5"/>`;}
 svg+=`<line class="cursor" x1="${left}" x2="${left}" y1="${top}" y2="${H-bottom}" visibility="hidden"/><rect class="hit" x="${left}" y="${top}" width="${W-left-right}" height="${H-top-bottom}"/></svg>`;
 $('gpu-history-chart').innerHTML=svg;
 const host=$('gpu-history-chart'),chart=host.querySelector('svg'),cursor=host.querySelector('.cursor');
 const show=(i,targetY=null)=>{const p=points[i],xx=x(p[0]);cursor.setAttribute('x1',xx);cursor.setAttribute('x2',xx);cursor.setAttribute('visibility','visible');let detail=`${gpuTime(p[0])} · ${p[1].toFixed(1)}% mean utilization · ${p[2]} GPUs reporting`;if(individual){let nearest=null;for(const row of shown){const sample=row.samples.find(s=>s[0]===p[0]);if(!sample)continue;const distance=targetY===null?0:Math.abs(y(sample[1])-targetY);if(!nearest||distance<nearest.distance)nearest={label:row.label,value:sample[1],distance};}if(nearest)detail=`${gpuTime(p[0])} · ${nearest.label}: ${nearest.value.toFixed(1)}% utilization`;}$('gpu-history-detail').textContent=detail;};
 chart.querySelector('.hit').onpointermove=event=>{const box=chart.getBoundingClientRect(),t=min+((event.clientX-box.left)/box.width*W-left)/(W-left-right)*span;let lo=0,hi=points.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(points[mid][0]<t)lo=mid+1;else hi=mid;}const i=lo>0&&t-points[lo-1][0]<=points[lo][0]-t?lo-1:lo;show(i,(event.clientY-box.top)/box.height*H);};
 chart.onpointerleave=()=>cursor.setAttribute('visibility','hidden');host.tabIndex=0;host.onfocus=()=>show(points.length-1);host.onkeydown=event=>{if(event.key==='Escape')cursor.setAttribute('visibility','hidden');};
 $('gpu-history-detail').textContent='Hover or focus the chart to inspect an hourly sample.';
}
function downloadGPUHistory(){
 const source=$('gpu-history-chart').querySelector('svg');if(!source)return;
 const light=document.documentElement.dataset.theme==='light',bg=light?'#f7faff':'#101e31',fg=light?'#17304b':'#edf5ff',muted=light?'#52657e':'#a7bad2';
 const clone=source.cloneNode(true);clone.setAttribute('width','700');clone.setAttribute('height','240');clone.removeAttribute('role');clone.removeAttribute('aria-label');
 clone.querySelector('.cursor')?.remove();clone.querySelector('.hit')?.remove();
 const legend=[...$('gpu-history-legend').querySelectorAll('button')];
 const legendRows=Math.ceil(legend.length/3),height=324+legendRows*20;
 const legendSVG=legend.map((button,i)=>{const xx=24+(i%3)*225,yy=316+Math.floor(i/3)*20,color=button.querySelector('i').style.backgroundColor;return `<circle cx="${xx+5}" cy="${yy-4}" r="5" fill="${esc(color)}"/><text x="${xx+16}" y="${yy}" fill="${muted}" font-size="10">${esc(button.textContent.trim())}</text>`;}).join('');
 const query=$('gpu-history-search').value.trim(),scope=$('gpu-history-scope').selectedOptions[0].textContent,mode=$('gpu-history-lines').selectedOptions[0].textContent;
 const subtitle=[query?scope+': '+query:'All reporting GPUs',mode,$('gpu-history-period').disabled?'Job run':$('gpu-history-period').selectedOptions[0].textContent].join(' · ');
 const stylesheet=`.plot-bg{fill:${light?'#f1f6fc':'#102036'}}.grid{stroke:${muted};opacity:.22;stroke-dasharray:3 5}.vertical-grid{stroke:${muted};opacity:.13;stroke-dasharray:3 5}.axis{fill:${muted};font:11px Arial,sans-serif}.line{fill:none;stroke:${light?'#2377c0':'#71c7ff'};stroke-width:2.8;stroke-linecap:round;stroke-linejoin:round}.area{fill:url(#gpu-history-area)}.gpu-series{fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}.gpu-single-sample{fill:${light?'#2377c0':'#71c7ff'};stroke:${bg};stroke-width:1.5}`;
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="${height*2}" viewBox="0 0 700 ${height}"><rect width="700" height="${height}" rx="14" fill="${bg}"/><style>${stylesheet}</style><text x="24" y="34" fill="${fg}" font-family="Arial,sans-serif" font-size="20" font-weight="700">GPU utilization history</text><text x="24" y="54" fill="${muted}" font-family="Arial,sans-serif" font-size="11">${esc(subtitle)}</text><g transform="translate(0 64)">${new XMLSerializer().serializeToString(clone)}</g>${legendSVG}<text x="24" y="${height-14}" fill="${muted}" font-family="Arial,sans-serif" font-size="10">Hourly GPU telemetry · ${esc(gpuData.collectedAt||'snapshot')}</text></svg>`;
 const objectURL=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'})),img=new Image();
 img.onload=()=>{URL.revokeObjectURL(objectURL);const canvas=document.createElement('canvas');canvas.width=1400;canvas.height=height*2;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,canvas.width,canvas.height);canvas.toBlob(blob=>{if(!blob){$('gpu-history-detail').textContent='Could not create the PNG download.';return;}const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='gpu-utilization-history'+(query?'-'+query.replace(/[^a-z0-9_-]+/gi,'-').slice(0,32):'')+'.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');};
 img.onerror=()=>{URL.revokeObjectURL(objectURL);$('gpu-history-detail').textContent='Could not render the PNG download in this browser.';};img.src=objectURL;
}
$('gpu-history-download').onclick=downloadGPUHistory;
$('gpu-history-scope').onchange=()=>{selectedHistoryGPU=null;$('gpu-history-search').value='';gpuHistoryOptions();renderGPUHistory();};
$('gpu-history-search').oninput=()=>{selectedHistoryGPU=null;renderGPUHistory();};
$('gpu-history-period').onchange=renderGPUHistory;
$('gpu-history-lines').onchange=renderGPUHistory;
 $('gpu-history-scope').options[0].textContent='Auto / all GPUs';
 $('gpu-history-search').placeholder='Search node, GPU, user or job ID';
try{renderGPUActivity();gpuHistoryOptions();renderGPUHistory();}
catch(error){$('gpu-history-status').textContent='GPU chart error: '+String(error);$('gpu-history-chart').innerHTML='<p class="empty">GPU history could not be drawn from this snapshot.</p>';}
