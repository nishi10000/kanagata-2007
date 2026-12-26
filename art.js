function scene(who=-1,late=true,mood=0){
const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('')
const person=(i,x,y,z)=>{
const chief=i===2,sen=i===1,coat=chief?'#729598':sen?'#32678a':'#3989ba'
return `<g transform="translate(${x} ${y}) scale(${z})" stroke="#182f40" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
<ellipse cy="111" rx="62" ry="10" stroke="none" fill="#183945" opacity=".4"/>
<path fill="#243e55" d="M-38 70v28q-21 16 2 16h28l8-27 8 27h30q19-1 0-17V70"/>
<path fill="${coat}" d="M-25 15Q-59 15-62 65l21 6 3 16h76l4-16 20-6Q60 15 25 15"/>
<path d="M-39 53v31h78V53M0 45v39M-32 56h22v12h-22zM11 56h21v12H11z" fill="none" stroke-width="2"/>
<path fill="#dceae6" d="M-24 31L0 55l24-24"/>
<path fill="#ffcf9e" d="M-58-24q-22-6-16 17 2 10 15 10Q-55 37 0 38 57 37 59 3q19 0 16-21-3-11-17-6V-62H-58Z"/>
<path d="M-61-15Q-87-89-4-88 80-91 60-15L48-35 34-29 28-46 6-32 9-48-20-31-17-44-46-35-54-12Z" fill="${chief?'#69777b':'#20384c'}"/>
<g fill="#f08769" stroke="none" opacity=".55"><ellipse cx="-39" cy="7" rx="10" ry="5"/><ellipse cx="39" cy="7" rx="10" ry="5"/></g>
${[-1,1].map(k=>`<g transform="scale(${k} 1)"><path d="M14 ${sen?-19:-23}l19 ${sen?-6:3}" stroke-width="5"/>${mood===1?'<path d="M15-3q8-12 16 0" fill="none"/>':'<ellipse cx="23" cy="-6" rx="5" ry="9" fill="#182f40" stroke="none"/>'}${chief?'<rect x="5" y="-18" width="39" height="25" rx="7" fill="none"/><path d="M0-9h5M45-9l15-5"/>':''}</g>`).join('')}
<path d="M-9 15q9 ${mood===2?-8:sen?0:9} 18 0" fill="none" stroke-width="3"/>
<path fill="${coat}" d="M-66-47Q-71-104-4-104 57-106 67-51L65-43Q0-64-66-41Z"/>
<path fill="#214766" d="M-65-48Q0-66 66-49L76-39Q67-32 38-39-16-47-65-41Z"/>
<path stroke="#f6eac9" stroke-width="6" d="M-1-85v19m-10-10H9"/>
<g transform="rotate(${chief?12:-9})"><rect x="-30" y="44" width="60" height="51" rx="3" fill="${chief?'#c89051':sen?'#294254':'#fff7dc'}"/>
${sen?'<path stroke="#efa737" d="M15 46v47"/>':'<path stroke="#77979b" stroke-width="2" fill="none" d="M-22 53h44v32h-44zM-15 60h19v16h-19zM11 60h6m-6 7h6"/>'}</g>
<circle cx="-36" cy="69" r="12" fill="#ffcf9e"/><circle cx="35" cy="67" r="12" fill="#ffcf9e"/>
${chief?'<g transform="translate(39 43) rotate(14)"><rect x="-11" y="-28" width="22" height="48" rx="4" fill="#344859"/><path stroke="#9cd4ca" stroke-width="12" d="M0-20v11"/></g>':''}
</g>`}
return `<svg viewBox="0 0 540 300" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${late?'#ff955d':'#72c7db'}"/><stop offset="1" stop-color="#ffefbe"/></linearGradient></defs>
<rect width="540" height="300" fill="#678f89"/><rect width="540" height="178" fill="url(#sky)"/>
<path fill="#fff5cb" d="M0 85h78q4-21 23-17 25-43 54-2l60 17H0M338 69h34q11-26 30-15 19-36 47-7l91 23Z"/>
<path fill="#a2816e" opacity=".6" d="M0 156V92h130v26l60-16v18l58-17v20h90V84h11v32h66V91h125v65"/>
<path stroke="#36545a" stroke-width="7" d="M0 90h540M0 144h540${repeat(10,i=>'M'+i*60+' 0v145')}"/>
<path stroke="#203d49" stroke-width="12" fill="#41616a" d="M0 0h540v24H0ZM0 46h540M0 0l74 45 72-45 70 45 70-45 70 45 70-45 70 45"/>
<path stroke="#ffbd4e" stroke-width="5" d="M0 32h540"/>
${[70,358].map(x=>`<path fill="#fff8d6" stroke="#23414e" stroke-width="4" d="M${x} 39h105l10 13H${x-10}Z"/>`).join('')}
<path fill="#46756e" d="M0 162h540v63H0"/><path stroke="#f6c764" stroke-width="6" d="M162 219 40 300M378 219l122 81"/>
${repeat(36,i=>`<path stroke="#375d5c" d="M${i*83%540} ${225+i*31%74}l6 -1"/>`)}
${[0,1].map(i=>`<g transform="translate(${i*540} 0) scale(${i?-1:1} 1)" stroke="#254653" stroke-width="4"><rect x="-8" y="71" width="123" height="166" fill="#849e97"/><rect x="-8" y="94" width="79" height="100" fill="#304f56"/><path fill="#bdd2bf" d="M3 96h50v38H39v26H21v-26H3M0 180h66v13H0"/><rect x="79" y="103" width="28" height="67" fill="#dae1c9"/><path d="M84 116h18m-18 8h18m-18 12h18"/><circle cx="93" cy="155" r="6" fill="#eb7148"/><path d="M4 209h50m-50 8h50"/></g>`).join('')}
<rect x="365" y="72" width="62" height="70" fill="#fff3cf"/><path stroke="#be7951" stroke-width="5" d="M371 83h50"/>${repeat(5,i=>`<path stroke="#789592" d="M370 ${94+i*9}h50"/>`)}
${who<0||who===3?person(1,128,158,.99)+person(2,412,158,.99)+person(0,270,158,1.18):person(who,270,158,1.21)}
</svg>`
}
