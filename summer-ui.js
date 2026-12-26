const $=q=>document.querySelector(q),key='kanagata-summer-1'
let s,en=location.search.includes('en'),tab='work',memory=false,block=0
try{s=JSON.parse(localStorage.getItem(key))}catch{memory=true}
const t=x=>x.includes('|')?x.split('|')[+en]:x
const B=(a,l,extra='',c='',disabled=false)=>`<button data-a="${a}" class="${c}" ${disabled?'disabled':''}>${t(l)}${extra?'<span>'+extra+'</span>':''}</button>`
const labels=['品質|Quality','予算|Budget','進捗|Work','余力|Energy']
function dif(d){return d.map((n,i)=>n?`<b class="${n>0?'plus':'minus'}">${'QC▶H'[i]}${n>0?'+':''}${n}</b>`:'').filter(Boolean).join(' ')}
const save=()=>{try{localStorage.setItem(key,JSON.stringify(s))}catch{memory=true}}
const row=r=>`<div class="last">${t(r.txt)} <div>${dif(r.d)}</div></div>`
const rule='週の目標まで ▶ を進めよう。金曜に不足すると品質−3、予算−4。夏の目標は品質60以上、予算20以上、遅れ3週以内。|Fill ▶ by Friday or lose 3 quality and 4 budget. Finish with quality ≥60, budget ≥20 and at most 3 late weeks.'
const how='黄ボタンは今週の仕事。3経験で1レベル、最大3。上達すると疲れにくくなる。週の最初の技能を育てると木曜の確認でヒントが出る。|Gold jobs advance this week’s work. Every 3 XP earns a level up to 3, reducing fatigue. Train the first skill for a Thursday hint.'
function hud(w){
 let goal=target({turn:w*10+1}),n=s.turn-w*10
 return `<div class="pad"><div class="row"><h2>${w+1}/12　${t(weeks[w][0])}</h2><b>${s.turn}/120</b></div><div class="stats">${labels.map((l,i)=>`<div>${t(l)}<br><strong>${'QC▶H'[i]} ${s.v[i]}${i===2?'/'+goal:''}</strong><b><i style="width:${Math.min(100,Math.max(0,s.v[i]*(i===2?100/goal:1)))}%"></i></b></div>`).join('')}</div></div>`
}
function jobs(w){
 let ids=weeks[w].slice(1,4)
 let day=(en?['Mon','Tue','Wed','Thu','Fri']:[...'月火水木金'].map(x=>x+'曜'))[Math.floor(s.turn%10/2)]
 let html=`<div class="banner"><div class="row"><b>${day}　${s.turn%2?'PM':'AM'}</b><span>${t('残業|OT')} ${s.ot}h　${t('記録|Logs')} ${s.records}</span></div>${t(weeks[w][4])}</div>`
 if(s.log.length)html+=row(s.log.at(-1))
 else html+='<div class="last">'+t(rule)+'</div>'
 html+='<nav>'+['現場|Work','交流|Meet','技能|Skills','手帳|Book'].map((x,i)=>B(['work','meet','skills','book'][i],x,'',tab===['work','meet','skills','book'][i]?'on':'')).join('')+'</nav>'
 const job=i=>B(i,tab==='skills'?skills[i]:work[i],`Lv.${level(s,i)} ${level(s,i)<3?s.xp[i]%3+'/3':'★'}<br>`+dif(workDelta(s,i)),ids.includes(i)?'gold':'',s.v[3]<8)
 if(tab==='work')html+='<div class="grid">'+ids.map(job).join('')+B(14,'休憩する|Rest',dif([0,0,0,25]))+'</div>'+B(19,'残業する ＋2h|Stay late +2h',dif([3,0,3,-15]),'',s.v[3]<16)
 if(tab==='skills')html+=t(how)+'<div class="grid">'+skills.map((_,i)=>job(i)).join('')+'</div>'
 if(tab==='meet')html+=t('半日を一緒に過ごす。4回目まで個別の会話と経験＋1。|Spend half a day together. Story and +1 XP on the first four visits.')+'<div class="grid">'+friends.map((f,i)=>B(15+i,f,'♥ '+s.bond[i]+' · '+t(skills[[4,11,13,6][i]])+'<br>'+dif([[3,0,0,3],[0,2,1,0],[0,0,0,14],[4,0,0,2]][i]))).join('')+'</div>'
 if(tab==='book')html+=account()+'<div class="sheet">'+s.log.slice().reverse().map(r=>'<b>#'+r.turn+'</b>'+row(r)).join('')+'</div>'+B('reset','最初からやり直す|Restart summer')
 return html+'<details><summary>'+t('遊び方・目標|How to play')+'</summary>'+t(rule)+'<hr>'+t(how)+'<hr>'+t('記録3件で実工数を見積もりに反映できる。外注管理や係長との交流で移管に備えよう。新工程ごとに未確認分で品質−8、材料費で予算−4。週末は余力＋12、進捗の余りは最大2持越し。自動保存。|Keep 3 logs to prove hours. Supplier skills and the chief help a die move. New work costs 8 quality and 4 budget. Weekends restore 12 energy and carry up to 2 spare progress. Autosave.')+'</details>'
}
function account(){return `<div class="paper">${t('遅れ|Late weeks')} ${s.late}　${t('確認|Checks')} ${s.score}/12<br>${t('自分の残業|My overtime')} ${s.ot}h<br>${t('現地に残った作業|Work left on site')} ${s.site}h<br>${t('記録|Records')} ${s.records}　${t('既読結末|Endings')} ${s.seen.length}/8</div>`}
function ending(){
 let f=s.flags
 return `<div class="pad"><b>END 0${s.end+1} / 08</b><h2>${t(titles[s.end])}</h2><p>${t([
 '翌朝、新人が途中の帯を残していた。「切ったら分からなくなるから」俺が言うより早かった。|The rookie saved the strip. “Once we cut it, we lose the evidence.” Beat me to it.',
 '森に履歴書を見せた。「お前、仕上げも外注も書けるじゃん」夏の仕事に初めて自分の名前をつけた。|Mori reads my résumé. “You can put fitting AND purchasing on here.” I finally put my name to the summer.',
 '門の外で平井さんが振り向いた。「定時って、みんなで帰るとちょっと怖いな」|Hirai looks back at the gate. “Leaving on time together feels almost illegal.”',
 '出荷の判子は乾いた。現地から届く紙だけが、まだ温かい。俺は次の工程表に現地の一行を足した。|The shipping stamp is dry. The site fax is still warm. I add their line to the next schedule.',
 'やり残しを机に広げた。平井さんが椅子を寄せる。「次はどこから見ようか」|I spread the open items out. Hirai pulls up a chair. “Where shall we start?”',
 '来週の工程表には八時間とある。手帳を閉じたら、本当にそれだけに見えた。|Next week says eight hours. Close my notebook and it almost looks true.',
 '係長「見積もり、通ったぞ」一番うれしかったのは、応援の人の名前が残ったことだ。|The estimate went through. Best part? The helpers’ names stayed on it.',
 '「今日は寝ろ。起きてもまだ夏だ」平井さんに明日の引継ぎを渡した。|“Get some sleep. It’ll still be summer tomorrow.” I hand Hirai tomorrow’s notes.'
 ][s.end])}</p>${account()}<div class="card">${t('次の見積もり|Next estimate')} · ${t(f.real?'実工数を反映|Actuals included':'従来のまま|Unchanged')}<br>${t(f.moved?(f.success?'移管後すぐに再開|Move · quick restart':'移管後に遅延|Move · delayed'):(f.help?'応援派遣|Backup sent':'日程再協議|Dates renegotiated'))}<br>${t(f.festival?'森と祭りに行った。|Festival with Mori.':s.bond[2]>=4?'森とまた会う約束をした。|Promised to see Mori again.':'夏祭りは終わった。|The festival is over.')}</div>
 <details><summary>${t('技能と結末一覧|Skills and endings')}</summary>${skills.map((x,i)=>t(x)+' Lv.'+level(s,i)).join(' / ')}<hr>${titles.map((x,i)=>s.seen.includes(i)?'✓ '+t(x):'□ ???').join('<br>')}</details>
 ${B('reset','次の夏へ　▶|Another summer　▶','','gold')}${B('back','タイトルへ|Title')}</div>`
}
function render(){
 document.documentElement.lang=en?'en':'ja'
 $('#home').textContent=t('‹ タイトルへ|‹ Title')
 $('#lang').textContent=en?'日本語':'English'
 $('aside').textContent=memory?t('保存不可。再読み込みで失われます。|No storage. Reload will lose progress.'):''
 let html=''
 if(!s)html=scene()+`<div class="pad"><h2>${t('長編　ひと夏の工程表|The Summer Schedule')}</h2><p>${t('2007年、新人の俺に渡されたのはプログレの工程表と、海外で作るインナーの型の予定表。どっちも俺の夏休みと重なっていた。|2007. My first summer. One progressive die, one overseas inner panel die. Both schedules overlap my vacation.')}</p><div class="paper">${t('12週 × 平日5日 × 午前・午後。半日ごとに仕事、交流、休憩を選ぶ。全8結末。自動保存。登場人物と出来事は創作です。|12 weeks, 120 half-days. Work, socialize or rest. Eight endings. Autosaves. Fictional characters and events.')}</div>${B('begin','出勤する　▶|Clock in　▶','','gold')}</div>`
 else{
 let w=weekNo(s),p=s.phase
 html=hud(w)
 if(p==='end')html+=scene(-1,true,1)+ending()
 else{
 if(p==='event'||p==='reply')html+='<div class="smallart">'+scene(episodes[stage(s)].who,true,p==='reply'?1:0)+'</div>'
 html+='<div class="pad">'
 if(p==='work'){
 if(tab==='work')html+='<div class="line '+(w>=4?'separate':'')+'" aria-hidden="true"><div class="dies"><i></i><i></i><i></i><div class="feed"></div></div><b>'+(w<4?'A · PRG':'B · TRF')+'</b></div>'
 html+=jobs(w)
 }
 if(p==='event'){
 let e=episodes[stage(s)]
 html+='<h2>'+t(e.title)+'</h2><div class="panel"><b class="speaker">'+t(['俺|Me','平井さん|Hirai','係長|Chief'][e.who])+'</b><br>'+t(e.body)+'</div>'
 let echo=echoes[stage(s)]
 if(echo&&(stage(s)!==15||s.flags.moved))html+='<div class="last">'+t(echo[s.flags[echo[0]]?1:2])+'</div>'
 if(stage(s)===14)html+=t('移管準備|Move readiness')+' '+readiness(s)+'/3 · '+t('発注控え・外注技能・係長の協力|Paperwork, supplier skill and chief')
 html+=e.options.map(([l,c],i)=>B('e'+i,l,dif(effect[c])+(c==='ot'?' +2h':''))).join('')
 }
 if(p==='bench'){
 let b=bench(s)
 html+='<div class="terminal">CHECK '+(w+1)+' / 12<hr>'+t(b.question)+'<div class="row">'+b.choices.map((x,i)=>B('c'+i,x,'',b.hint&&i===b.answer?'gold':'')).join('')+'</div>'+t(b.hint?'経験と記録から候補を表示中|Your notes highlight the answer':'正解で品質＋4、進捗＋2|Correct · Q+4 ▶+2')+'</div>'
 }
 if(p==='reply'||p==='checked')html+=row(s.log.at(-1))+B('next','進む　▶|Next　▶','','gold')
 if(p==='week')html+='<h2>'+t('週報|Weekly report')+' · '+t(s.summary.met?'達成|Met':'遅れ Q−3 C−4|Late Q−3 C−4')+'</h2>'+account()+(s.turn<120?t("次週の準備　Q−8 C−4 H＋12|Next week · Q−8 C−4 H+12"):"")+B('next',s.turn===120?'夏の結末を見る|See ending':'翌週へ　▶|Next week　▶','','gold')
 html+='</div>'
 }
 }
 $('section').innerHTML=html
}
document.addEventListener('click',e=>{
 let b=e.target.closest('button')
 if(!b||b.disabled)return
 let a=b.id||b.dataset.a
 if(a==='home'||a==='back'){location.href='index.html'+(en?'?en':'?ja');return}
 if(a==='lang'){en=!en;history.replaceState(null,'','summer.html'+(en?'?en':''));render();return}
 if(performance.now()<block)return
 if(['work','skills','meet','book'].includes(a))tab=a
 else{
 if(a==='reset'&&s.phase!=='end'&&!confirm(t('今の夏の進行を消しますか？|Erase this run?')))return
 if(a==='begin'||a==='reset')s=fresh(s)
 else if(a==='next')advance(s)
 else if(a[0]==='e')resolve(s,+a[1])
 else if(a[0]==='c')check(s,+a[1])
 else action(s,+a)
 tab='work';save()
 block=performance.now()+(s.phase==='work'?130:330)
 }
 render();window.scrollTo(0,0)
})
render()
