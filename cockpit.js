const icons=[
'<path d="M5 26a15 15 0 0 1 30 0" fill="#ffb421"/><path d="M16 21V7h8v14M3 26h34v6H3z" fill="#ffe460"/><path d="M11 15l-2 6" stroke="white"/>',
'<circle cx="27" cy="14" r="7" fill="#ffc16d"/><path d="M17 32q0-14 11-12 9 0 9 12Z" fill="#ffa849"/><circle cx="14" cy="15" r="8" fill="#ffdda5"/><path d="M2 34q0-13 12-13t12 13Z" fill="#4bceff"/>',
'<path d="M28 17h5q9 8-5 12M5 16h24v8q0 10-12 10T5 24Z" fill="#fffbe5"/><path d="M12 12q5-3 0-7m9 7q5-3 0-7" stroke="white"/>',
'<path d="M4 34V23h7v11zm12 0V17h7v17zm12 0V10h7v24z" fill="#ffec72"/><path d="M5 17L21 5m-8 0h8v8" stroke="white"/>',
'<path d="M7 5h26v31H7z" fill="#fff8d9"/><path d="M4 12h6M4 20h6M4 28h6M15 13h12M15 20h12M15 27h7"/>'
]
const menuIds=['work','meet','rest','skills','book']
function menu(){
 return '<nav>'+menuIds.map((id,i)=>`<button data-a="${id}" aria-pressed="${id===tab}"><svg aria-hidden="true" viewBox="0 0 40 40" fill="none" stroke="#153662" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">${icons[i]}</svg>${t(['仕事|Work','交流|Meet','休養|Rest','育成|Train','手帳|Log'][i])}</button>`).join('')+'</nav>'
}
const daysOfWeek=['月|Mon','火|Tue','水|Wed','木|Thu','金|Fri']
const gauge=(v,max=100)=>`<div class="meter"><i style="width:${Math.max(0,Math.min(100,100*v/max))}%"></i></div>`
function hud(w){
 const goal=target({turn:w*10+1}),time=Math.min(9,Math.max(0,s.turn-w*10-(s.phase==='work'?0:1)))
 return `<div class="status"><div class="calendar"><strong>${t('第|W')}${w+1}${t('週|')}</strong><span>${t(daysOfWeek[time>>1])}${t('曜 | ')}${time%2?'PM':'AM'}</span></div>
 <div class="energy ${s.v[3]<25?'low':''}"><div><strong>${t('体力|Energy')} ${s.v[3]}</strong><span>${t('残業|OT')} ${s.ot}h</span></div>${gauge(s.v[3])}</div></div>
 <div class="rates">${[0,1,2].map(i=>`<div>${t(labels[i])} <b>${s.v[i]}${i===2?'/'+goal:''}</b>${gauge(s.v[i],i===2?goal:100)}</div>`).join('')}</div>`
}
let skillPage=0,showGoal=false
function jobs(w){
 const ids=weeks[w].slice(1,4),n=s.turn%10,remain=target({turn:w*10+1})-s.v[2]
 const last=s.log.at(-1)
 let mood=s.v[3]<25?2:remain<=0||s.v[3]>70?1:0
 let hint=remain<=0?'今週の目標達成！|Weekly goal met!':en?remain+' to go · '+(10-n)+' turns':'あと'+remain+'進めよう！ 残り'+(10-n)+'手'
 let speech=showGoal||!last?t(weeks[w][4]):t(last.txt)
 if(!showGoal&&last&&n===0)speech=t(weeks[w][4])
 let html=`<div class="floor">${scene(0,!!(n%2),mood).replace('translate(270 158)','translate(133 158)')}
 <button class="balloon" data-a="goal" aria-live="polite"><strong>${t(weeks[w][0])} <b>↻</b></strong><span>${speech}</span>${last&&n&&!showGoal?'<div>'+dif(last.d)+'</div>':''}</button></div>
 <div class="objective"><b>${hint}</b><span>${s.turn}/120</span></div>${menu()}`
 const job=i=>{
 let rank=level(s,i)
 return `<button class="job" data-a="${i}" ${s.v[3]<8?'disabled':''}><span class="rank">Lv.${rank}<em>${[0,1,2].map(k=>'<i class="'+(rank===3||s.xp[i]%3>k?'lit':'')+'"></i>').join('')}</em></span><span class="task">${t(tab==='skills'?skills[i]:work[i])}<span>${dif(workDelta(s,i))}</span></span><span class="gain">${t(skills[i])+'<br>'+(rank===3?'MAX':'XP +1')}</span></button>`
 }
 let panel=''
 if(tab==='work'){
 panel=ids.map(job).join('')
 if(s.v[3]<8)panel=B('rest','体力不足！ 休養へ|Low energy! Rest first','','gold')+panel
 }
 if(tab==='rest')panel=B(14,'麦茶を飲んで休む|Tea break',dif([0,0,0,Math.min(25,100-s.v[3])])||t('体力満タン|Full energy'),'recover')+B(19,'残業する ＋2h|Overtime +2h',dif([3,0,3,-15]),'',s.v[3]<16)+'<div class="tip">'+t('どちらも半日使う。残業は手帳に記録。|Both take half a day. Overtime goes in your log.')+'</div>'
 if(tab==='meet')panel='<div class="grid">'+friends.map((f,i)=>B(15+i,f,'♥ '+s.bond[i]+' '+(s.bond[i]<4?t(skills[[4,11,13,6][i]])+' +1':'✓')+'<br>'+dif([[3,0,0,3],[0,2,1,0],[0,0,0,14],[4,0,0,2]][i]))).join('')+'</div>'
 if(tab==='skills'){
 panel='<div class="pages">'+B('prev','◀')+t('半日で育成|Train · ½ day')+' '+(skillPage+1)+'/5'+B('more','▶')+'</div>'+skills.slice(skillPage*3,skillPage*3+3).map((_,i)=>job(skillPage*3+i)).join('')
 }
 if(tab==='book')panel='<div class="sheet">'+account()+'<p>'+t(rule)+'</p><hr>'+t(how)+'<hr>'+t('実績の記録3件で見積もりを交渉。外注管理、発注控え、係長との交流で移管に備えよう。|Keep 3 logs to negotiate. Supplier skills, records and the chief help a die move.')+'<hr>'+s.log.slice().reverse().map(r=>'<b>#'+r.turn+'</b>'+row(r)).join('')+B('reset','最初からやり直す|Restart summer')+'</div>'
 let next=n<5?5-n:n<7?7-n:10-n
 const milestone=n<5?episodes[2*w].title:n<7?'技術チェック|Skill check':episodes[2*w+1].title
 return html+'<div class="commands">'+panel+'</div><div class="upcoming"><b>'+t('あと|In ')+next+t('手| turns')+'</b>　'+t(milestone)+'</div>'
}
