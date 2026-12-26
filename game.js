let s,en=false,page='title',memory=false,lock=0
const $=q=>document.querySelector(q),key='kanagata-2007-v2'
try{let data=JSON.parse(localStorage.getItem(key));if(data?.s?.version===2)s=data.s;en=!!data?.en;localStorage.setItem(key,JSON.stringify({s,en}))}catch{memory=true}
if(location.search.includes('en'))en=true
else if(location.search.includes('ja'))en=false
const t=str=>str.split('|')[+en],btn=(act,str,cls='',disabled=false)=>`<button data-act="${act}" class="${cls}" ${disabled?'disabled':''}>${t(str)}</button>`
function save(){try{localStorage.setItem(key,JSON.stringify({s,en}))}catch{memory=true}}
const week=()=>en?['Mon','Tue','Wed','Thu','Fri']:[...'月火水木金'].map(x=>x+'曜')
function render(){
document.documentElement.lang=en?'en':'ja'
$('#lang').textContent=en?'日本語':'English'
$('#home').textContent=page==='title'?t('⚙ 金型青春録　2007|⚙ Mold Shop  2007'):t('‹ タイトルへ|‹ Title')
$('aside').textContent=memory?t('保存できません。この画面を閉じると進行が失われます。|Storage unavailable. Progress lasts until reload.'):''
let html='',active=s&&s.stage!=='end',labels=en?['Quality','Budget','Time','Energy']:['品質','予算','日程','余力']
const section=$('section')
section.className=''
if(page==='title'){
html=`<div class="cover"><h1>${t('金型青春録|Mold Shop Summer')}</h1><div class="sub">${t('2007年、工場の夏|Summer of 2007')}</div></div>${scene()}<div class="pad"><div class="quote">${t('「納期は守りました」<br>「で、お前は何時に帰ったの？」|“We shipped on time.”<br>“So when did you get home?”')}</div>${btn('summer','長編　ひと夏の工程表　▶|The Summer Schedule　▶','gold')}<p class="fine">${t('12週間・120手・8結末・自動保存|12 weeks · 120 turns · 8 endings · Autosave')}</p><hr>${btn('start','短編　5日間の出勤|Short story · Five days')}<div class="row">${btn('resume','続きから|Continue','',!active)}${btn('book','手帳|Notebook')}</div><p class="fine">${t('全5日間 ・ 結末 4種 ・ フィクション|5 days · 4 endings · Fiction')}</p></div>`
}else if(page==='book'){
html=`<div class="pad"><h2>${t('俺の手帳|My notebook')}</h2><div class="paper">${s?.book||s?.flags.skill?t(tip):t('コツはまだ書かれていない。|No tips yet.')}</div>${endings.map((e,i)=>'<div>'+(s?.seen.includes(i)?'✓ '+t(e):'□　？？？')+'</div>').join('')}${s?.stage==='end'?btn('resume','前回の週報|Last report'):''}${btn('home','戻る|Back')}</div>`
}else if(s.stage==='end'){
let m=missing(s)
html=`<div class="pad"><h2>${t('金曜日　引き渡し報告|Friday · Delivery report')}</h2><div class="reports"><div class="card"><strong>${t('会社の週報|Company')}</strong>${[0,1,2].map(i=>labels[i]+' '+s.scores[i]+' / '+[60,30,40][i]).join('<br>')}<br><b class="stamp">${m.length?t('未達|Missed'):t('合格|Passed')}</b></div><div class="paper"><strong>${t('俺の手帳|Notebook')}</strong>${labels[3]} ${s.scores[3]}<br>${t('残業|OT')} ${s.r}h<br>${s.history.map(x=>'ABC'[x.i]).join(' · ')}</div></div>
${m.length?t('不足項目　|Below target · ')+m.map(i=>labels[i]).join(' / '):''}
<h2>${t(endings[s.end])}</h2><p>${t(['手帳の来週欄も埋まっている。|Next week’s pages are already full.','平井さんが隣に椅子を持ってくる。「どこからやる？」|Hirai pulls up a chair beside me. “Where do we start?”','測定の基準と実際にかかった時間を書いた紙を、次の新人の机に置いた。|I leave a sheet on the next rookie’s desk. The reference face, and how long the work really took.',s.r?'係長「短縮できた分、来週も同じ日程で」|Chief: “You saved time. Same schedule next week.”':'定時で帰った理由を書く欄がある。|There’s a box asking why I went home on time.'][s.end])}</p>
<div class="paper">${t('今週のコツ　|This week’s tip · ')}${s.flags.skill?t(tip):'—'}</div>${btn('start','再出勤　▶|Clock in again　▶','gold')}${btn('book','手帳|Notebook')}</div>`
}else{
let day=days[s.day],result=s.stage==='result',choice=s.stage==='choose',last=s.history.at(-1),o=result&&day.options[last.i],line=lines(s)[s.index],who=result?o.speaker:choice?0:+line[0]
section.className=choice||result?'compact':''
html=`<div class="pad"><h2>${week()[s.day]}　${t(day.title)}</h2><div class="stats">${s.scores.map((v,i)=>`<div>${labels[i]}<br>${'QCDH'[i]} ${v}<b><i style="width:${v}%"></i></b></div>`).join('')}</div></div>${scene(who,s.day===3||!!o.r,result?o.r?2:1:0)}<div class="pad">`
if(choice)html+=t('俺　どうする？|What should I do?')+day.options.map((x,i)=>btn(i,['',''].map((_,j)=>'ABC'[i]+'　'+x.label.split('|')[j]+'<span>'+x.hint.split('|')[j]+'</span>').join('|'),'choice')).join('')
else{
const speech=`<div class="speaker">${t(names[who])}</div>${t(result?o.body:line.slice(1))}`
if(result){
if(o.flag==='record')html+=t('平井さんが黙って手帳を置いた。前のページにも、その前にも、同じ品番と時刻が並んでいる。|Hirai quietly sets down his notebook. Page after page of the same part number and timestamps.')
html+=`<div class="card">${speech}</div><div>${t(o.label)} · ${t(o.hint)}<br>${last.d.map((v,i)=>v?`<b class="${v>0?'plus':'minus'}">${'QCDH'[i]} ${v>0?'+':''}${v}</b>`:'').filter(Boolean).join('　')}<br>${t('残業累計|Total overtime')} ${s.r}h (+${o.r}h)</div>`
if(o.flag==='skill')html+=t(tip)
if(o.condition&&s.flags.skill)html+=t('測定のコツで D +10（反映済み）|Skill bonus D +10 included')
html+=btn('next',s.day===4?'週報を見る|View report':'翌日へ　▶|Next day　▶','gold')
}else{
if(s.day===2&&s.rework&&!s.index)html+=t('旧図面の手戻り|Rework from old drawing')+'　C −10　D −15'
html+='<button data-act="talk" class="talk">'+speech+'<div style="text-align:right">'+(s.index+1)+' / '+lines(s).length+'　▶</div></button>'
}
}
html+='</div>'
}
section.innerHTML=html
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return
 const a=b.id||b.dataset.act
 if(a==='summer'){location.href='summer.html'+(en?'?en':'');return}
 if(a==='lang')en=!en
 else if(a==='home')page='title'
 else if(a==='book')page='book'
 else if(a==='resume')page='game'
 else if(a==='start'){
 if(s&&s.stage!=='end'&&!confirm(t('今週の進行を消して月曜から始めますか？|Replace this week and start on Monday?')))return
 s=start(s);page='game'
 }else if(a==='talk')talk(s)
 else if(a==='next')next(s)
 else if(performance.now()>=lock)choose(s,+a)
 else return
 if(s?.stage==='choose')lock=performance.now()+400
 save();render();window.scrollTo(0,0)
})
render()
