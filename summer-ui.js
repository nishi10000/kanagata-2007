const $=q=>document.querySelector(q),key='kanagata-summer-1'
let s,en=location.search.includes('en'),tab='work',memory=false,block=0
try{s=JSON.parse(localStorage.getItem(key))}catch{memory=true}
const t=x=>x.includes('|')?x.split('|')[+en]:x
const B=(a,l,extra='',c='',disabled=false)=>`<button data-a="${a}" class="${c}" ${disabled?'disabled':''}>${t(l)}${extra?'<span>'+extra+'</span>':''}</button>`
const labels=['品質|Quality','予算|Budget','進捗|Work','体力|Energy']
function dif(d){return d.map((n,i)=>n?`<b class="${n>0?'plus':'minus'}">${t(['品質|Q','予算|Cost','進捗|Work','体力|HP'][i])}${n>0?'+':''}${n}</b>`:'').filter(Boolean).join(' ')}
const save=()=>{try{localStorage.setItem(key,JSON.stringify(s))}catch{memory=true}}
const row=r=>`<div class="last">${t(r.txt)} <div>${dif(r.d)}</div></div>`
const rule='毎週の進捗目標を達成しよう。金曜に不足すると品質−3、予算−4。夏の目標は品質60以上、予算20以上、遅れ3週以内。|Meet your progress target by Friday or lose 3 quality and 4 budget. Finish with quality ≥60, budget ≥20 and at most 3 late weeks.'
const how='今週の作業は「仕事」から。3経験で1レベル、最大3。上達すると疲れにくくなる。週の最初の技能を育てると木曜の確認でヒントが出る。|Work commands advance this week’s work. Every 3 XP earns a level up to 3, reducing fatigue. Train the first skill for a Thursday hint.'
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
 $('section').className=s?.phase||'intro';$('section').innerHTML=html
}
document.addEventListener('click',e=>{
 let b=e.target.closest('button')
 if(!b||b.disabled)return
 let a=b.id||b.dataset.a
 if(a==='home'||a==='back'){location.href='index.html'+(en?'?en':'?ja');return}
 if(a==='lang'){en=!en;history.replaceState(null,'','summer.html'+(en?'?en':''));render();return}
 if(performance.now()<block&&!menuIds.includes(a))return
 if(menuIds.includes(a))tab=a
 else if(a==='prev'||a==='more')skillPage=(skillPage+(a==='more'?1:4))%5
 else if(a==='goal')showGoal=!showGoal
 else{
 if(a==='reset'&&s.phase!=='end'&&!confirm(t('今の夏の進行を消しますか？|Erase this run?')))return
 if(a==='begin'||a==='reset')s=fresh(s)
 else if(a==='next')advance(s)
 else if(a[0]==='e')resolve(s,+a[1])
 else if(a[0]==='c')check(s,+a[1])
 else action(s,+a)
 tab='work';showGoal=false;save()
 block=performance.now()+(s.phase==='work'?210:350)
 }
 render();window.scrollTo(0,0)
})
render()
