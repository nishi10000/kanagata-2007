const titles=['次の新人へ|To the next rookie','工場の外にも夏|Summer outside the gates','みんなで定時|Everyone off at five','現地の灯り|Lights at the plant','次の枠をください|One more slot','八時間の伝説|The eight-hour legend','段取りの達人|Master planner','まずは休もう|Rest comes first']
const effect={
 q:[7,0,-1,-2],rush:[0,0,3,-10],time:[0,0,2,-3],note:[2,0,0,-2],rest:[0,0,-1,18],cash:[0,10,0,-3],ally:[2,0,1,-3],buy:[3,-9,3,0],ot:[4,0,3,-14],mori:[0,0,-1,14],move:[0,-8,0,-4],deal:[0,-3,1,-3],review:[4,0,-1,-5],site:[0,0,3,0],backup:[2,-8,1,0],estimate:[0,2,0,0],teach:[2,0,0,0]}
function fresh(old){
 return {turn:0,v:[55,65,0,78],xp:Array(14).fill(0),bond:[0,0,0,0],flags:{},ot:0,site:0,records:0,late:0,log:[],seen:old?.seen||[],history:[],phase:'work',score:0,seed:Math.floor(Math.random()*12)}
}
const weekNo=s=>Math.min(11,Math.floor((s.turn-(['event','reply','week'].includes(s.phase)?1:0))/10))
const level=(s,i)=>Math.min(3,Math.floor(s.xp[i]/3))
const stage=s=>Math.floor(s.turn/5)-1
function adjust(s,d){s.v=s.v.map((n,i)=>Math.max(i===2?-20:0,Math.min(i===2?25:100,n+d[i])))}
function workDelta(s,i){
 let related=weeks[weekNo(s)].slice(1,4).includes(i)
 let d=[0,0,related?1:0,-5+level(s,i)]
 if([0,2,4,5,6,7,9].includes(i))d[0]=1+level(s,i)
 else if([3,10,12].includes(i))d[1]=2+level(s,i)
 else if(i!==13)d[2]++
 if(!related)d[3]-=2
 return d
}
function record(s,txt,before){
 let row={turn:s.turn,txt,d:s.v.map((v,i)=>v-before[i])}
 s.log.push(row)
}
function action(s,i){
 if(s.phase!=='work'||i<0||i>19||!Number.isInteger(i))return
 let before=s.v.slice(),txt
 if(i<14){
 if(s.v[3]<8)return
 adjust(s,workDelta(s,i))
 s.xp[i]++;if(i===13)s.records++
 txt=work[i]
 if(s.xp[i]%3===0&&s.xp[i]<=9)txt=pair(txt,skills[i],' Lv.'+level(s,i))
 }else if(i===14){
 adjust(s,[0,0,0,25]);txt='休憩室でひと息。冷たい麦茶がうまい。|A quiet break. Ice-cold barley tea.'
 }else if(i===19){
 if(s.v[3]<16)return
 s.ot+=2;adjust(s,[3,0,3,-15]);txt='残業 2h。蛍光灯だけが元気だ。|Overtime 2h. Only the lights have energy.'
 }else{
 let k=i-15,n=s.bond[k]++
 txt=pair(friends[k],visits[k][Math.min(n,3)])
 adjust(s,[[3,0,0,3],[0,2,1,0],[0,0,0,14],[4,0,0,2]][k])
 if(n<4)s.xp[[4,11,13,6][k]]++
 }
 s.turn++;record(s,txt,before)
 if(s.turn%5===0)s.phase='event'
 else if(s.turn%10===7)s.phase='bench'
}
function pair(a,b,suffix=''){return [0,1].map(i=>a.split('|')[i]+'　'+b.split('|')[i]+suffix).join('|')}
function readiness(s){return +!!s.flags.terms + +!!s.flags.ack + +!!s.flags.shop + +(s.bond[1]>=2) + level(s,12)}
function resolve(s,i){
 if(s.phase!=='event'||!episodes[stage(s)].options[i])return
 let [label,code,txt,flag]=episodes[stage(s)].options[i],before=s.v.slice(),f=s.flags
 if(flag)f[flag]=true
 adjust(s,effect[code])
 if(code==='ot')s.ot+=2
 if(code==='note')s.records++
 if(code==='mori')s.bond[2]++
 if(code==='ally')s.bond[weekNo(s)%4]++
 if(code==='deal')adjust(s,[0,0,Math.min(4,level(s,11)+s.bond[1]),0])
 if(code==='move'){
 f.success=readiness(s)>=3
 adjust(s,f.success?[6,0,6,0]:[-9,-6,-5,0])
 txt=pair(txt,f.success?'控えがそろい、翌朝から再開できた。|Complete files. Restarted next morning.':'確認待ちで再開が遅れた。|Missing confirmations delay the restart.')
 }
 if(code==='site')s.site+=f.list&&f.recheck?3:8
 if(code==='review')s.site+=f.path||level(s,9)>0?0:2
 if(code==='backup')s.site=Math.max(0,s.site-4)
 if(code==='estimate'){
 f.real=s.records>=3||s.bond[0]>=3||level(s,10)>=2
 txt=pair(txt,f.real?'係長「この内訳なら持っていける」|“I can take this breakdown upstairs.”':'裏付け不足で前回の数字に戻った。|Too little evidence. Back to the old figure.')
 }
 if(code==='teach')f.passed=s.records>=3||level(s,13)>=1
 if(stage(s)===22&&!f.real&&s.seen.length)txt=pair(txt,'平井「俺も昔、残った二時間を次の見積もりから引かれた」|Hirai: “They cut my two extra hours off the next estimate too.”')
 s.history.push(i)
 record(s,pair(label,txt),before)
 s.phase='reply'
}
function advance(s){
 if(s.phase==='reply'&&s.turn%10===0){
 let goal=target(s),met=s.v[2]>=goal
 if(!met){s.late++;adjust(s,[-3,-4,0,0])}
 s.summary={goal,met,actual:s.v[2]};s.phase='week'
 }else if(s.phase==='reply'||s.phase==='checked')s.phase='work'
 else if(s.phase==='week'){
 if(s.turn===120){
 let f=s.flags
 s.end=f.leave?1:s.v[3]<=15?7:s.site>=4?3:s.late>=4||s.v[0]<60||s.v[1]<20?4:f.real&&f.passed?0:f.home&&s.ot===0?2:f.real?6:5
 if(!s.seen.includes(s.end))s.seen.push(s.end)
 s.phase='end'
 }else{
 s.v[2]=Math.min(2,Math.max(0,s.v[2]-s.summary.goal))
 adjust(s,[-8,-4,0,12]);s.phase='work'
 }
 }
}
const target=s=>[6,7,7,8,8,8,8,9,9,10,9,8][Math.floor((s.turn-1)/10)]
const benchData=[
['旧版は B。最新版の C を選べ|Old revision B. Find revision C.',['A','C','B'],1,'rev'],
['途中で細くなるつなぎは？|Which carrier narrows?',['━━━━','━─━','━━━━'],1,'strip'],
['支給材 12、使用 9。残数は？|12 supplied, 9 used. Left?',['2','4','3'],2,'terms'],
['試作 6、予備 2。必要数は？|6 samples plus 2 spares. Total?',['8','6','4'],0,'sample'],
['改訂 D の受領返信は？|Find receipt for revision D.',['C ✓','D …','D ✓'],2,'ack'],
['水曜着、開梱に翌日丸一日。最短の次工程は？|Arrives Wed, unpack all Thu. Next full day?',['金|Fri','木|Thu','水|Wed'],0,'crate'],
['転写面。接触跡が最も少ないのは？|Transferred dye. Fewest contact marks?',['●●●','●○○','●●○'],1,'red'],
['担当も期限もある残件票は？|Which ticket has owner and date?',['— / 8','森 / 8|Mori / 8','森 / —|Mori / —'],1,'list'],
['基準100。ずれが一番大きいのは？|Target 100. Largest deviation?',['99','101','97'],2,'lot'],
['搬送記録。途中の確認が抜けたのは？|Which travel log lacks a middle check?',['✓ ? ✓','✓ ✓ ?','? ✓ ✓'],0,'path'],
['現地2人が各3時間。応援は何人時？|2 people × 3 hours. Labor hours?',['3','6','5'],1,'report'],
['通常8＋残業2＋応援2。合計人時は？|8 regular + 2 extra + 2 help. Total?',['10','8','12'],2,'estimate']]
function bench(s){
 let w=weekNo(s),[question,choices,answer,flag]=benchData[w],shift=(s.seed+w)%3
 return {question,choices:choices.slice(shift).concat(choices.slice(0,shift)),answer:(answer+3-shift)%3,hint:s.flags[flag]||s.bond[3]>=3||level(s,weeks[w][1])>=1}
}
function check(s,i){
 if(s.phase!=='bench'||!bench(s).choices[i])return
 const b=bench(s),ok=i===b.answer,before=s.v.slice()
 if(ok)s.score++
 adjust(s,ok?[4,0,2,0]:[-2,0,-1,0])
 s.xp[weeks[weekNo(s)][1]]++
 let right=b.choices[b.answer]
 record(s,pair(ok?'確認完了|Checked':'平井さんと再確認|Reviewed with Hirai',right.includes('|')?right:right+'|'+right),before)
 s.phase='checked'
}
