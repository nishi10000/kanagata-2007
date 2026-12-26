const assert=require('node:assert/strict'),fs=require('node:fs')
eval(['summer-story','summer-engine'].map(x=>fs.readFileSync(x+'.js','utf8')).join('\n')+`
let counts=Array(8).fill(0),moves=new Set()
for(let r=0;r<240;r++){
 let s=fresh(),plays=r%8
 for(let j=0;j<250&&s.phase!=='end';j++){
  if(r<8)s=JSON.parse(JSON.stringify(s))
  if(s.phase==='work'){
   let i=weeks[weekNo(s)][1+s.turn%3]
   if(plays===4)i=14
   if(plays===7&&s.turn>114)i=s.v[3]>=16?19:i
   if(s.v[3]<8||s.v[3]<24&&plays!==7)i=14
   if(r>=16&&j%4===0)i=14+(j+r)%5
   action(s,i)
  }else if(s.phase==='bench')check(s,bench(s).answer)
  else if(s.phase==='event'){
   let k=stage(s),i=r<8?0:(r*7+k*k+j)%3
   if(k===20)i=plays===3?1:2
   if(k===21)i=0
   if(k===22)i=plays===5?2:0
   if(k===23)i=plays===1?1:[2,6].includes(plays)?2:0
   if(k===16&&plays===6)i=2
   if(k===17&&plays===6)i=2
   if(k===14&&r>8)i=0
   if(k===15&&plays===3)i=1
   if(k===7&&plays===6)i=1
   if(k===3&&plays===6)i=0
   if(k===19&&plays===6)i=2
   if(k===23&&plays===5)i=0
   if(k===22&&plays===7)i=0
   resolve(s,i)
   if(k===14&&s.flags.moved)moves.add(s.flags.success)
  }else advance(s)
  assert(s.v.every((v,i)=>Number.isFinite(v)&&v<=100&&v>=(i===2?-20:0)))
 }
 if(r<8)console.log(plays,s.end,s.v,s.late,s.site)
 assert.equal(s.turn,120);assert.equal(s.phase,'end');assert.equal(s.history.length,24);assert.equal(s.score,12)
 counts[s.end]++
}
console.log(counts,moves);assert(counts.every(Boolean));assert.equal(moves.size,2)
`)
