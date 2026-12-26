const assert=require('node:assert/strict'),fs=require('node:fs')
eval(['story','engine'].map(f=>fs.readFileSync(f+'.js','utf8')).join('\n')+`
let counts=[0,0,0,0]
function run(path,old){
 let s=start(old)
 for(const c of path){
 while(s.stage==='talk')talk(s)
 choose(s,'ABC'.indexOf(c))
 let saved=JSON.stringify(s)
 s=JSON.parse(saved);choose(s,0);assert.equal(JSON.stringify(s),saved)
 assert(s.scores.every(v=>v>=0&&v<=100))
 next(s)
 }
 return s
}
for(let i=0;i<243;i++){
 const s=run(i.toString(3).padStart(5,'0').replace(/./g,c=>'ABC'[c]))
 assert.equal(s.history.length,5);assert.equal(s.stage,'end');counts[s.end]++
}
console.log(counts)
assert.deepEqual(counts,[58,102,16,67])
;['CCCCC','ABAAA','ABACA','CBBAB'].forEach((p,i)=>assert.equal(run(p).end,i))
assert.deepEqual(run('BB').scores,[45,55,40,60])
assert(!run('AB').rework)
let done=run('ABACA')
assert.equal(done.history[4].d[2],5)
let replay=run('ABB',done)
assert(replay.book&&!replay.flags.skill&&lines(replay).length===7)
assert.equal(run('ABBCA',done).history[4].d[2],-5)
`)
