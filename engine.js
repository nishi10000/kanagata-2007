function start(old={}) {
 return {version:2,seen:old.seen||[],book:!!old.book,day:0,index:0,stage:'talk',scores:[50,60,45,65],r:0,history:[],flags:{checked:false,skill:false,record:false}}
}
function change(s,d){s.scores=s.scores.map((v,i)=>Math.max(0,Math.min(100,v+d[i])))}
function lines(s){
 const a=days[s.day].lines.slice()
 if(s.rework&&s.day===2)a.unshift('0月曜に配った紙が、加工済みの鉄になって帰ってきた。|Monday’s paper came back as machined steel.')
 if(s.day===3&&s.seen.length)a.unshift('1（回想）昔、俺が二時間残って間に合わせた。次の見積りで、きっちり二時間削られた。|(Flashback) Once I stayed two hours to finish on time. They shaved exactly two hours off the next estimate.')
 return a
}
function talk(s){if(s.stage==='talk'&&++s.index>=lines(s).length)s.stage='choose'}
function choose(s,i){
 if(s.stage!=='choose')return
 const o=days[s.day].options[i],d=o.delta.slice()
 if(o.condition&&s.flags[o.condition])d[2]+=10
 const before=s.scores.slice()
 change(s,d)
 if(o.flag)s.flags[o.flag]=true
 s.r+=o.r
 s.history.push({i,d:s.scores.map((v,k)=>v-before[k])})
 s.stage='result'
}
function missing(s){return [0,1,2].filter(i=>s.scores[i]<[60,30,40][i])}
function next(s){
 if(s.stage!=='result')return
 if(s.day===4){
 s.end=s.scores[3]<=20?0:missing(s).length?1:s.flags.skill&&s.flags.record?2:3
 if(!s.seen.includes(s.end))s.seen.push(s.end)
 s.book ||= s.flags.skill
 s.stage='end'
 }else{
 s.day++;s.index=0;s.stage='talk'
 if(s.day===2&&!s.flags.checked){change(s,[0,-10,-15,0]);s.rework=true}
 }
}
