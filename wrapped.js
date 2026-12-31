// ===== DNY WRAPPED =====
// A story recap of the year. It opens from a card on Today, from 15 December to 31 January.
// Everything is worked out on the phone from the saved daily records.
// To test outside those dates, open the app with ?wrapped=1 at the end of the address.
(function(){
'use strict';

let PREVIEW=false;
try{PREVIEW=new URLSearchParams(location.search).get('wrapped')==='1';}catch(e){}

// The year on show, or 0 when the wrapped is closed for the season.
function season(key){
  const y=+key.slice(0,4),m=+key.slice(5,7),d=+key.slice(8,10);
  if(m===12&&d>=15)return y;
  if(m===1)return y-1;
  if(PREVIEW)return y;
  return 0;
}

const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const WEEKDAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function longDate(k){const d=parseKey(k);return d.getDate()+' '+MONTHS[d.getMonth()]+' '+d.getFullYear();}
function dayMonth(k){const d=parseKey(k);return d.getDate()+' '+MONTHS[d.getMonth()];}
function num(n){return n.toLocaleString('en-GB');}
function plural(n,one,many){return n===1?one:(many||one+'s');}

// ----- when the person joined -----
function firstRecord(){
  return Object.keys(S.history).concat(Object.keys(S.hlog)).filter(k=>DATE_RE.test(k)).sort()[0]||TODAY_KEY;
}
function joinedKey(){
  const f=firstRecord();
  return S.joined&&S.joined<f?S.joined:f;
}
// The account creation date is the most exact answer for people who sign in.
let JOIN_TRIED=false;
async function fetchJoined(){
  if(JOIN_TRIED||!getAuth()||!navigator.onLine)return;
  JOIN_TRIED=true;
  try{
    const a=await validAuth();
    if(!a)return;
    const r=await sbFetch('/auth/v1/user',{headers:{Authorization:'Bearer '+a.access_token}});
    const t=r.ok&&r.json&&r.json.created_at;
    if(!t){JOIN_TRIED=false;return;}
    const k=dateStr(new Date(t));
    if(k<joinedKey()){S.joined=k;save();renderSummary();if(ST.open)refresh();}
  }catch(e){JOIN_TRIED=false;}
}

// ----- the numbers -----
// One habit across the year: check ins, completion, first month, best month and longest run.
function habitYear(id,historyKeys,logKeys){
  const h=S.habits.find(x=>x.id===id);
  const days=Array.from(new Set(historyKeys.concat(logKeys))).sort();
  let n=0,due=0,run=0,best=0,first='';
  const m=[0,0,0,0,0,0,0,0,0,0,0,0];
  days.forEach(k=>{
    let v=S.hlog[k]?S.hlog[k][id]:undefined;
    if(!S.hlog[k]&&S.history[k]===0&&!isOffDay(k)&&k!==TODAY_KEY&&activeHabits(k).some(x=>x.id===id))v=0;
    if(v===undefined||v===3||(v===0&&k===TODAY_KEY))return;
    due++;
    if(v===1||v===2){n++;run++;if(run>best)best=run;if(!first)first=k;m[+k.slice(5,7)-1]++;}
    else if(!isRest(k))run=0;
  });
  const bm=m.indexOf(Math.max.apply(null,m));
  return {title:h.title,cat:h.cat,n,rate:due?Math.round(n/due*100):0,run:best,
    first:first?MONTHS[+first.slice(5,7)-1]:'',month:MONTHS[bm],monthN:m[bm]};
}

function stats(year){
  const from=year+'-01-01',to=year+'-12-31';
  const inYear=k=>k>=from&&k<=to&&k<=TODAY_KEY;
  const logKeys=Object.keys(S.hlog).filter(inYear).sort();
  let checkins=0;
  const per={},tod={morning:[0,0],afternoon:[0,0],any:[0,0],evening:[0,0]},cats={},activeDays=[];
  let bestDay=null;
  const weekday=[0,0,0,0,0,0,0];
  logKeys.forEach(k=>{
    let n=0;
    Object.keys(S.hlog[k]||{}).forEach(id=>{
      const v=S.hlog[k][id];
      if(v===3)return;
      const ok=v===1||v===2;
      const h=S.habits.find(x=>x.id===id);
      if(ok)n++;
      if(!h)return;
      // A habit not yet ticked today is not a miss.
      if(!ok&&k===TODAY_KEY)return;
      if(tod[h.time]){tod[h.time][1]++;if(ok)tod[h.time][0]++;}
      if(ok){
        (per[id]||(per[id]={title:h.title,n:0})).n++;
        cats[h.cat]=(cats[h.cat]||0)+1;
      }
    });
    if(n){
      checkins+=n;activeDays.push(k);weekday[parseKey(k).getDay()]+=n;
      const sc=S.history[k]||0;
      if(!bestDay||n>bestDay.n||(n===bestDay.n&&sc>bestDay.score))bestDay={k,n,score:sc};
    }
  });

  // Streaks inside the year, plus the number of times the person came back after a break.
  const keys=Object.keys(S.history).filter(inYear).sort();
  // A missed day with no habit record still counts against each part of the day, like the reports do.
  keys.forEach(k=>{
    if(S.hlog[k]||S.history[k]!==0||isOffDay(k)||k===TODAY_KEY)return;
    activeHabits(k).forEach(h=>{if(tod[h.time])tod[h.time][1]++;});
  });
  let run=0,prev=null,best=0,bestEnd=null,comebacks=0,broke=false;
  keys.forEach(k=>{
    if(S.history[k]>0){
      const joinedUp=prev&&bridged(prev,k);
      if(prev&&(!joinedUp||broke))comebacks++;
      run=(joinedUp&&!broke)?run+1:1;
      broke=false;prev=k;
      if(run>best){best=run;bestEnd=k;}
    }else if(!frozenDay(k)&&!isRest(k)&&k!==TODAY_KEY){broke=true;}
  });
  const freezes=Object.keys(S.frozen).filter(k=>inYear(k)&&frozenDay(k)).sort();

  const months=MONTHS.map((name,i)=>{
    const mk=keys.filter(k=>+k.slice(5,7)===i+1&&!(k===TODAY_KEY&&!S.history[k]));
    return {name,days:mk.length,avg:mk.length?Math.round(mk.reduce((a,k)=>a+S.history[k],0)/mk.length):0};
  });
  const pool=months.filter(m=>m.days>=7);
  const bestMonth=(pool.length?pool:months.filter(m=>m.days>0)).slice().sort((a,b)=>b.avg-a.avg||b.days-a.days)[0]||null;

  const ranked=Object.keys(per).map(id=>habitYear(id,keys,logKeys)).sort((a,b)=>b.n-a.n||b.rate-a.rate||a.title.localeCompare(b.title));
  const top=ranked.slice(0,3);
  // Only areas with at least one check in show.
  const areas=Object.keys(CATS).map(c=>({c,name:CATS[c],n:cats[c]||0})).filter(a=>a.n).sort((a,b)=>b.n-a.n);
  const parts=['morning','afternoon','evening','any'].filter(p=>tod[p][1]>=5)
    .map(p=>({p,rate:Math.round(tod[p][0]/tod[p][1]*100),done:tod[p][0]}))
    .sort((a,b)=>b.rate-a.rate||b.done-a.done);
  const timed=parts.filter(x=>x.p!=='any');
  const bestPart=timed[0]||null;
  const wd=weekday.indexOf(Math.max.apply(null,weekday));
  const focus=Object.keys(S.focusLog).filter(inYear).reduce((a,k)=>a+(S.focusLog[k]||0),0);
  const joined=joinedKey();

  const st={year,joined,areas,habitCount:ranked.length,checkins,active:activeDays.length,bestDay,best,bestEnd,freezes,comebacks,bestMonth,top,bestPart,tod,cats,focus,
    weekday:checkins?WEEKDAYS[wd]:''};
  st.persona=persona(st);
  return st;
}

// The first rule that fits wins. Each reason quotes the number behind it.
function persona(s){
  const total=s.checkins||1;
  if(s.active<14)return {ic:'leaf',name:'The Fresh Starter',why:'You began with '+s.active+' active '+plural(s.active,'day')+'. Every long streak starts here.'};
  if(s.best>=30)return {ic:'flame',name:'The Streak Keeper',why:'You held a streak for '+s.best+' days.'};
  if(s.comebacks>=4)return {ic:'swap',name:'The Comeback Keeper',why:'You broke off and returned '+s.comebacks+' times. You kept coming back.'};
  const c=Object.keys(s.cats).sort((a,b)=>s.cats[b]-s.cats[a])[0];
  if(c&&s.cats[c]/total>=0.45){
    const share=Math.round(s.cats[c]/total*100);
    const P={faith:['moon','The Faithful Heart'],mind:['book','The Mind Builder'],body:['bolt','The Body Mover'],mental:['leaf','The Calm Keeper'],life:['checkc','The Order Keeper']}[c];
    if(P)return {ic:P[0],name:P[1],why:share+'% of your check ins went to '+CATS[c]+'.'};
  }
  const m=s.tod.morning[0]/total,e=s.tod.evening[0]/total;
  if(m>=0.4&&m>=e)return {ic:'star',name:'The Early Riser',why:Math.round(m*100)+'% of your check ins were morning habits.'};
  if(e>=0.4)return {ic:'moon',name:'The Night Closer',why:Math.round(e*100)+'% of your check ins were evening habits.'};
  return {ic:'hourglass',name:'The Steady Builder',why:'You showed up on '+s.active+' days with a balanced mix of habits.'};
}

// ----- skies -----
// The story screens sit under DNY's own skies, from sunrise to a starry night.
// They are painted on the phone, so they work offline and the share pictures use the same ones.
const SKIES={
  dawn:{stops:['#BFC0E4','#E9C9DC','#FBDFC4','#FFE9C2','#F5C8BE','#BDBFE2'],cloud:'#FFF3DC',shade:'#EFB4B4',amt:.85},
  morning:{stops:['#9CC0F2','#C2D8F6','#EDDDE0','#FCDDC2','#E4CCDD','#B3C2EA'],cloud:'#FFF4E8',shade:'#F0BFB6',amt:.85},
  noon:{stops:['#76A9F0','#9AC6FA','#C9E3FC','#D3ECF9','#A6D0F4','#8DB6EE'],cloud:'#FFFFFF',shade:'#B9D3F2',amt:.95},
  sunset:{stops:['#C5B0E6','#F2BEDD','#FFCDB4','#FFE0B4','#E9B6D2','#AAB0E4'],cloud:'#FFE6DA',shade:'#E59CC0',amt:.75},
  rose:{stops:['#EE8FCB','#FF9FB9','#FFBE9C','#FFCB93','#E796BB','#A28FD2'],cloud:'#FFD7B4',shade:'#D878B4',amt:.65},
  twilight:{stops:['#24244F','#3D3A78','#6C528E','#8C6191','#5A4880','#2E2B60'],cloud:'#E9A8B4',shade:'#4B3C7E',amt:.5,dark:true,stars:70},
  night:{stops:['#0C0F28','#181A4C','#2A2362','#4A3072','#241F52','#14163A'],cloud:'#8E62AE',shade:'#231D55',amt:.55,dark:true,stars:240,figures:true},
  deep:{stops:['#090C20','#121538','#1B1B47','#1D1C48','#151739','#0E102A'],cloud:'#4A4490',shade:'#17173E',amt:.35,dark:true,stars:200}
};
function seeded(n){let a=n;return ()=>{a=(a*1664525+1013904223)>>>0;return a/4294967296;};}
const NOISE=(()=>{const r=seeded(7),t=new Float32Array(65536);for(let i=0;i<t.length;i++)t[i]=r();return t;})();
function noise(x,y){
  const xi=Math.floor(x),yi=Math.floor(y);let u=x-xi,v=y-yi;u=u*u*(3-2*u);v=v*v*(3-2*v);
  const at=(i,j)=>NOISE[((j&255)<<8)|(i&255)];
  const a=at(xi,yi),b=at(xi+1,yi),c=at(xi,yi+1),d=at(xi+1,yi+1);
  return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;
}
function fbm(x,y){let s=0,a=.5;for(let i=0;i<5;i++){s+=a*noise(x,y);x=x*2.03+17;y=y*2.03+9;a*=.5;}return s;}
const rgbOf=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
function clouds(k,W,H,seed){
  const w=270,h=Math.max(1,Math.round(270*H/W));
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;
  const c=cv.getContext('2d'),img=c.createImageData(w,h),hi=rgbOf(k.cloud),lo=rgbOf(k.shade);
  for(let y=0;y<h;y++){
    // Cloud banks gather in the middle and near the foot, and the top stays clear for the heading.
    const t=y/h,bank=Math.min(1,.2+.8*Math.exp(-Math.pow((t-.55)/.2,2))+.85*Math.exp(-Math.pow((t-.9)/.17,2)));
    for(let x=0;x<w;x++){
      const nx=x/w*3.4+seed,ny=y/w*6.2+seed*3;
      const warp=fbm(nx*.9+5,ny*.7);
      const n=fbm(nx+warp*1.3,ny+warp);
      let d=Math.max(0,Math.min(1,(n-.42)/.28));d=d*d*(3-2*d);
      const light=Math.max(0,Math.min(1,.5+(n-fbm(nx+warp*1.3,ny+warp+.35))*3.2));
      const p=(y*w+x)*4;
      for(let j=0;j<3;j++)img.data[p+j]=lo[j]+(hi[j]-lo[j])*light;
      img.data[p+3]=255*d*bank*k.amt;
    }
  }
  c.putImageData(img,0,0);
  return cv;
}
// DNY's own star figures: a leaf, a tick and a rising line.
const FIGURES=[
  {p:[[.17,.30],[.24,.23],[.36,.21],[.41,.27],[.34,.33],[.23,.34],[.17,.30],[.31,.26],[.11,.36]],l:[[0,1],[1,2],[2,3],[3,4],[4,5],[5,0],[6,7],[6,8]]},
  {p:[[.62,.17],[.70,.23],[.89,.10]],l:[[0,1],[1,2]]},
  {p:[[.55,.47],[.65,.43],[.73,.46],[.82,.38],[.93,.35]],l:[[0,1],[1,2],[2,3],[3,4]]}
];
function paintSky(c,W,H,name){
  const k=SKIES[name],u=W/390;
  const g=c.createLinearGradient(0,0,0,H);
  k.stops.forEach((s,i)=>g.addColorStop(i/(k.stops.length-1),s));
  c.fillStyle=g;c.fillRect(0,0,W,H);
  c.save();
  const seed=Object.keys(SKIES).indexOf(name)*2.7+1;
  if(k.stars){
    const r=seeded(31+Math.round(seed*10));
    for(let i=0;i<k.stars;i++){
      const x=r()*W,y=Math.pow(r(),1.5)*H*.8,z=r();
      c.globalAlpha=.25+r()*.65;c.fillStyle='#FFFFFF';
      c.beginPath();c.arc(x,y,(z>.96?1.9:z>.7?1:.6)*u,0,7);c.fill();
    }
  }
  c.globalAlpha=1;c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
  c.drawImage(clouds(k,W,H,seed),0,0,W,H);
  if(k.figures){
    FIGURES.forEach(f=>{
      c.strokeStyle='rgba(205,225,255,.34)';c.lineWidth=u;
      f.l.forEach(l=>{c.beginPath();c.moveTo(f.p[l[0]][0]*W,f.p[l[0]][1]*H);c.lineTo(f.p[l[1]][0]*W,f.p[l[1]][1]*H);c.stroke();});
      f.p.forEach((p,i)=>{
        const x=p[0]*W,y=p[1]*H,R=(i%3?7:10)*u,glow=c.createRadialGradient(x,y,0,x,y,R);
        glow.addColorStop(0,'rgba(255,255,255,.9)');glow.addColorStop(.28,'rgba(190,215,255,.45)');glow.addColorStop(1,'rgba(190,215,255,0)');
        c.fillStyle=glow;c.beginPath();c.arc(x,y,R,0,7);c.fill();
      });
    });
  }
  c.restore();
}
function showSky(name){
  const cv=$('wr-sky');
  if(!name){delete root.dataset.sky;cv.dataset.now='';return;}
  root.dataset.sky=name;root.dataset.ink=SKIES[name].dark?'light':'dark';
  const W=390,H=Math.round(W*(root.clientHeight||844)/(root.clientWidth||390)),key=name+H;
  if(cv.dataset.now===key)return;
  cv.dataset.now=key;cv.width=W*2;cv.height=H*2;
  paintSky(cv.getContext('2d'),W*2,H*2,name);
  cv.style.animation='none';void cv.offsetWidth;cv.style.animation='';
}

// ----- slides -----
const pill=(big,small)=>'<div class="wr-pill'+(String(big).length>7?' long':'')+'"><b>'+esc(big)+'</b>'+(small?' <span>'+esc(small)+'</span>':'')+'</div>';
const head=t=>'<h2 class="wr-h">'+esc(t)+'</h2>';
const mid=h=>'<div class="wr-mid">'+h+'</div>';
const foot=t=>'<p class="wr-foot">'+esc(t)+'</p>';
const label=t=>'<p class="wr-lbl">'+esc(t)+'</p>';
const shareBtn='<button class="wr-btn light" data-wr="share">Share</button>';
// DNY's ring, the same shape as the daily score on Today.
function ring(pct,inner,cls){
  const r=45,len=2*Math.PI*r;
  return '<div class="wr-ring '+(cls||'')+'"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="t" cx="50" cy="50" r="'+r+'"/><circle class="f" cx="50" cy="50" r="'+r+'" stroke-dasharray="'+len.toFixed(1)+'" stroke-dashoffset="'+(len*(1-pct/100)).toFixed(1)+'"/></svg><div>'+inner+'</div></div>';
}
const times=n=>num(n)+' '+plural(n,'time');
function glyph(name){return '<div class="wr-glyph">'+ico(name)+'</div>';}
const CAT_IC={faith:'moon',mind:'book',body:'bolt',mental:'leaf',life:'checkc'};
function rows(list){
  return '<ol class="wr-list">'+list.map((r,i)=>'<li><i>'+(i+1)+'</i>'+(r.ic?'<u class="c-'+r.cat+'">'+ico(r.ic)+'</u>':'')+'<span><b>'+esc(r.t)+'</b><small>'+esc(r.s)+'</small></span></li>').join('')+'</ol>';
}
function habitLine(h,rank){
  if(rank===1)return 'You first did this in '+h.first+' and went on to check it '+times(h.n)+'.';
  if(rank===2)return 'You kept this one close. Your longest run was '+h.run+' '+plural(h.run,'day')+'.';
  return 'You did this most in '+h.month+', '+times(h.monthN)+'.';
}

function slides(s){
  const nm=(S.name||'').trim().split(/\s+/)[0];
  const list=[];
  const add=(tone,html,extra)=>list.push(Object.assign({tone,html},extra));

  add('mint',mid('<div class="wr-logo">DNY</div>'+ring(100,ico('leaf'),'art open')+'<h2 class="wr-hero">'+(nm?esc(nm)+', your':'Your')+' '+s.year+'</h2>'+label('A calm look back at the habits you built.'))+foot('Tap to begin.'),{sky:'dawn'});

  const since=Math.max(1,daysBetween(s.joined,TODAY_KEY)+1);
  add('blue',head(+s.joined.slice(0,4)===s.year?'Your DNY story started this year':'You have grown with DNY for a while')
    +mid(label('You joined on')+pill(dayMonth(s.joined),s.joined.slice(0,4)))
    +foot('That is '+num(since)+' '+plural(since,'day')+' since your first step.'),{sky:'morning'});

  add('mint',mid('<p class="wr-kicker">You showed up</p>'+ring(100,'<div class="wr-giant'+(s.checkins>=1000?' long':'')+'">'+num(s.checkins)+'</div><p class="wr-sub">'+plural(s.checkins,'check in','check ins')+'</p>','big')
      +label('Across '+num(s.active)+' active '+plural(s.active,'day')+'.'))
    +foot(s.weekday?s.weekday+' was your busiest day of the week.':'Your next check in starts the count.')+shareBtn,
    {sky:'noon',share:()=>({name:'check-ins',kicker:'My '+s.year+' with DNY',giant:num(s.checkins),title:plural(s.checkins,'check in','check ins'),sub:'Across '+num(s.active)+' active '+plural(s.active,'day')})});

  if(s.bestDay)add('gold',head('One day stood out')
    +mid(label('Your best day was')+pill(dayMonth(s.bestDay.k),'')+label('You completed '+s.bestDay.n+' '+plural(s.bestDay.n,'habit')+'.'))
    +foot('You can have more days like this.'),{sky:'sunset'});

  const f=s.freezes.length;
  add('coral',head('Your streak told a story')
    +mid(label('Your longest streak was')+pill(num(s.best),plural(s.best,'day'))
      +(f?label('Streak freezes saved you')+pill(num(f),plural(f,'time')):''))
    +foot(f?'The last save was on '+dayMonth(s.freezes[f-1])+'.':'You used no streak freezes this year.'),{sky:'rose'});

  if(s.top.length){
    add('blue',head('Your habit areas')+mid(rows(s.areas.map(a=>({t:a.name,s:times(a.n),ic:CAT_IC[a.c],cat:a.c}))))
      +foot(s.areas[0].name+' led your year.'));

    add('coral',mid('<h2 class="wr-hero small">'+'You worked on '+s.habitCount+' '+plural(s.habitCount,'habit')+'</h2>'
      +label(s.habitCount<2?'This one stayed with you.':s.top[0].n===s.top[1].n?'Your top two tied on check ins. Completion rate sets the order.':'One of them led the way. Here are your top ones.'))+foot('Tap to continue.'));

    for(let r=Math.min(3,s.top.length);r>=1;r--){
      const h=s.top[r-1];
      add(['gold','lilac','mint'][r-1],mid(ring(h.rate,ico(CAT_IC[h.cat]),'art c-'+h.cat)+'<p class="wr-note">'+h.rate+'% completion</p>'
        +'<p class="wr-rank">'+(r===1?'Your top habit':'#'+r)+'</p><div class="wr-name">'+esc(h.title)+'</div><p class="wr-sub">'+esc(CATS[h.cat])+'</p>'+label(habitLine(h,r)))
        +(r===1?shareBtn:''),
        r===1?{share:()=>({name:'top-habit',kicker:'My top habit of '+s.year,icon:h.cat,pct:h.rate,title:h.title,sub:'Checked in '+times(h.n)})}:null);
    }

    add('coral',head('Your top habits')+mid(rows(s.top.map(h=>({t:h.title,s:times(h.n),ic:CAT_IC[h.cat],cat:h.cat}))))+shareBtn,
      {share:()=>({name:'top-habits',kicker:'My '+s.year+' with DNY',title:'My top habits',rows:s.top.map(h=>[h.title,times(h.n)])})});

    add('lilac','<div class="wr-pack-slide" id="wr-pack"></div>',{pack:true,share:()=>{
      if(!ST.opened)return null;
      const i=s.top.length-1-ST.card,h=s.top[i];
      return {name:'habit-card',kicker:'My '+s.year+' habit card, number '+(i+1),icon:h.cat,pct:h.rate,title:h.title,sub:CATS[h.cat],
        rows:[['Check ins',num(h.n)],['Completion',h.rate+'%'],['First done',h.first]]};
    }});
  }

  if(s.bestMonth){
    const part=s.bestPart?{morning:'Morning',afternoon:'Afternoon',evening:'Evening'}[s.bestPart.p]:'';
    add('blue',head('Your strongest season')
      +mid(label('Your best month was')+pill(s.bestMonth.name,'')+label('Average daily score of '+s.bestMonth.avg+'%.')
        +(part?label('Your strongest part of the day')+pill(part,s.bestPart.rate+'% done'):''))
      +foot(s.focus?'You also spent '+fmtMins(s.focus)+' in focus sessions.':'Small steps made this month.'),{sky:'twilight'});
  }

  add('mint',head('Your DNY personality')+mid(glyph(s.persona.ic)+'<div class="wr-name">'+esc(s.persona.name)+'</div>'+label(s.persona.why)),{sky:'night'});

  add('lilac','<div class="wr-mid low"><h2 class="wr-hero small">Your journey continues</h2>'+label('Keep your steps small and steady. '+(s.year+1)+' is yours to build.')+'</div>',{sky:'night'});

  add('mint','<div class="wr-share"><canvas id="wr-canvas" width="1080" height="1550" role="img" aria-label="Your year summary card"></canvas></div>'
    +'<div class="wr-actions"><button class="wr-btn light" data-wr="share">Share</button><button class="wr-btn ghost" data-wr="close">Finish</button></div>',
    {sky:'deep',final:true,share:()=>({})});
  return list;
}

// ----- habit card pack -----
function renderPack(){
  const el=$('wr-pack');
  if(!el)return;
  const s=ST.s,total=s.top.length;
  if(!ST.opened){
    el.innerHTML='<button class="wr-pack" data-wr="rip" aria-label="Open your habit cards"><em>DNY</em>'+ring(100,ico('leaf'),'seal')+'<b>Your top '+total+' '+plural(total,'habit')+'</b><small>'+s.year+' keepsake cards</small></button>'
      +'<p class="wr-hint">Swipe or tap to open</p>';
    return;
  }
  const i=total-1-ST.card,h=s.top[i],last=ST.card===total-1;
  const cell=(k,v)=>'<span><small>'+k+'</small><b>'+esc(String(v))+'</b></span>';
  el.innerHTML='<p class="wr-rank big">Number '+(i+1)+'</p>'
    +'<div class="wr-deck'+(i>0?' more':'')+'"><button class="wr-hc c-'+h.cat+(ST.flip?' flip':'')+'" data-wr="flip" aria-label="Flip card">'
    +(ST.flip
      ?'<strong>'+esc(h.title)+'</strong><div class="wr-hc-back">'+cell('Best month',h.month)+cell('Check ins that month',h.monthN)+cell('Longest run',h.run+' '+plural(h.run,'day'))+cell('Area',CATS[h.cat])+'</div>'
      :ring(h.rate,ico(CAT_IC[h.cat]),'mini')+'<strong>'+esc(h.title)+'</strong><div class="wr-hc-front">'+cell('Check ins',num(h.n))+cell('Completion',h.rate+'%')+cell('First done',h.first.slice(0,3))+'</div>')
    +'<i>DNY '+s.year+'</i></button></div>'
    +'<p class="wr-hint">Tap to flip. '+(last?'This is your number one.':'Swipe left for the next card.')+'</p>'
    +'<div class="wr-actions">'+(last?'':'<button class="wr-btn ghost" data-wr="card-next">Next card</button>')+shareBtn+'</div>';
}
function openPack(){ST.opened=true;ST.card=0;ST.flip=false;renderPack();prepare();}
// Moves through the deck. At either end it moves to the next or previous slide.
function turn(d){
  const c=ST.card+d;
  if(!ST.opened){if(d>0)openPack();else show(ST.i-1);return;}
  if(c<0||c>=ST.s.top.length){show(ST.i+d);return;}
  ST.card=c;ST.flip=false;renderPack();prepare();
}

// ----- share pictures -----
const ST={open:false,i:0,list:[],s:null,blob:null,file:'',paint:'',ver:0,opened:false,card:0,flip:false};
const TONE_VAR={mint:'--accent',blue:'--c-mind',gold:'--gold',lilac:'--c-mental',coral:'--c-life'};
// The pictures use the same colours as the app, in Light or Dark mode.
function css(n){return getComputedStyle(document.documentElement).getPropertyValue(n).trim();}
function theme(){
  if(ST.paint){
    const dark=!!SKIES[ST.paint].dark;
    return dark?{dark,sky:true,t1:'#FFFFFF',t2:'#DCD8F2',accent:'#9EE0C2'}:{dark,sky:true,t1:'#241E2C',t2:'#3F3549',accent:'#1F5C47'};
  }
  const t={bg:css('--bg'),card:css('--s1'),t1:css('--t1'),t2:css('--t2'),accent:css('--accent')};
  const n=parseInt(t.bg.slice(1),16);
  t.dark=((n>>16)+((n>>8)&255)+(n&255))<384;
  return t;
}
const SERIF="Lora, Georgia, serif",SANS="Inter, system-ui, sans-serif";
function rounded(c,x,y,w,h,r){
  c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();
}
function box(c,x,y,w,h){
  const t=theme();
  if(t.sky){
    rounded(c,x,y,w,h,56);c.fillStyle=t.dark?'rgba(255,255,255,.07)':'rgba(255,255,255,.4)';c.fill();
    c.strokeStyle=t.dark?'rgba(255,255,255,.3)':'rgba(255,255,255,.85)';c.lineWidth=2;c.stroke();
    return;
  }
  // A flat soft shadow. A blurred one makes the picture slow to prepare.
  rounded(c,x,y+8,w,h,40);c.fillStyle=t.dark?'rgba(0,0,0,.18)':'rgba(40,60,50,.05)';c.fill();
  rounded(c,x,y,w,h,40);c.fillStyle=t.dark?'rgba(32,52,43,.82)':'rgba(255,255,255,.8)';c.fill();
  rounded(c,x,y,w,h,40);c.strokeStyle=t.dark?'rgba(255,255,255,.13)':'rgba(255,255,255,.95)';c.lineWidth=2;c.stroke();
}
function fit(c,text,max,size,weight,fam){
  let z=size;
  do{c.font=weight+' '+z+'px '+fam;if(c.measureText(text).width<=max)break;z-=2;}while(z>24);
  if(c.measureText(text).width>max){while(text.length>1&&c.measureText(text+'…').width>max)text=text.slice(0,-1);text+='…';}
  return text;
}
function write(c,text,x,y,max,size,weight,color,serif){
  const t=fit(c,text,max,size,weight,serif?SERIF:SANS);
  c.fillStyle=color||theme().t1;c.fillText(t,x,y);
}
// The app background: warm ground with soft green, gold and blue glows.
function ground(c,W,H){
  const t=theme();
  if(t.sky){paintSky(c,W,H,ST.paint);return;}
  c.fillStyle=t.bg;c.fillRect(0,0,W,H);
  const glow=(x,y,r,rgb,a)=>{const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,'rgba('+rgb+','+a+')');g.addColorStop(1,'rgba('+rgb+',0)');c.fillStyle=g;c.fillRect(0,0,W,H);};
  const k=t.dark?.6:1;
  glow(W*.1,0,W*.9,'111,195,160',.42*k);glow(W*1.05,H*.3,W*.7,'214,176,102',.32*k);glow(0,H*.78,W*.75,'127,178,214',.32*k);
}
function drawRing(c,x,y,r,pct,color,width){
  c.lineWidth=width;c.lineCap='round';
  const t=theme();
  c.strokeStyle=t.dark?'rgba(255,255,255,.14)':t.sky?'rgba(255,255,255,.6)':'rgba(30,43,37,.09)';
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.stroke();
  if(pct>0){c.strokeStyle=color;c.beginPath();c.arc(x,y,r,-Math.PI/2,-Math.PI/2+Math.PI*2*pct/100);c.stroke();}
}
function iconPath(c,cat,x,y,size,color){
  c.save();c.translate(x-size/2,y-size/2);c.scale(size/24,size/24);c.strokeStyle=color;c.lineWidth=1.6;c.lineCap='round';c.lineJoin='round';
  const d=new DOMParser().parseFromString(ico(CAT_IC[cat]),'text/html');
  d.querySelectorAll('path').forEach(p=>c.stroke(new Path2D(p.getAttribute('d'))));
  d.querySelectorAll('polyline').forEach(p=>c.stroke(new Path2D('M'+p.getAttribute('points'))));
  c.restore();
}
function brand(c,H){
  write(c,'DNY',540,H-150,300,72,'700',theme().accent,true);
  write(c,'dnyapp.vercel.app',540,H-86,500,30,'400',theme().t2);
}
function drawStory(c,o,tone){
  const W=1080,H=1920,t=theme(),col=t.sky?t.accent:css(TONE_VAR[tone]);
  ground(c,W,H);
  write(c,o.kicker,540,230,940,44,'600',t.t2);
  let y=520;
  if(o.giant){
    box(c,90,400,900,1100);
    drawRing(c,540,820,300,100,t.accent,34);
    write(c,o.giant,540,820,480,210,'700',t.t1,true);
    write(c,o.title,540,1240,820,76,'700',t.t1,true);
    write(c,o.sub,540,1350,820,42,'400',t.t2);
  }else{
    if(o.icon){drawRing(c,540,560,190,o.pct,css('--c-'+o.icon),24);iconPath(c,o.icon,540,560,180,css('--c-'+o.icon));y=880;}
    write(c,o.title,540,y,940,84,'700',t.t1,true);
    if(o.sub){write(c,o.sub,540,y+96,940,40,'600',col);y+=96;}
    y+=100;
    (o.rows||[]).forEach(r=>{
      box(c,90,y,900,116);
      c.textAlign='left';write(c,r[0],140,y+59,520,42,'600');
      c.textAlign='right';write(c,r[1],940,y+59,300,42,'700',col,true);
      c.textAlign='center';y+=138;
    });
  }
  brand(c,H);
}
function drawFinal(c){
  const s=ST.s,H=s.top.length?1550:1200,t=theme();
  c.canvas.height=H;c.textAlign='center';c.textBaseline='middle';
  ground(c,1080,H);
  write(c,'My '+s.year+' with DNY',540,105,940,60,'700',t.t1,true);
  box(c,80,190,920,210);
  write(c,s.persona.name,540,272,860,56,'700',t.accent,true);
  write(c,'My habit personality',540,346,860,32,'400',t.t2);
  [[num(s.checkins),'Check ins'],[num(s.active),'Active days'],[num(s.best),'Longest streak'],[num(s.freezes.length),'Freeze saves']].forEach((v,i)=>{
    const x=80+(i%2)*475,y=430+Math.floor(i/2)*265;
    box(c,x,y,445,235);
    write(c,v[0],x+222,y+95,390,80,'700',t.t1,true);
    write(c,v[1],x+222,y+172,390,32,'400',t.t2);
  });
  if(s.top.length){
    box(c,80,970,920,390);
    write(c,'My top habits',540,1030,860,32,'400',t.t2);
    s.top.slice(0,3).forEach((h,i)=>write(c,h.title,540,1115+i*90,840,46,'600'));
  }
  brand(c,H+20);
}
// The picture is prepared before the tap, because iPhone only opens the share sheet straight after a tap.
function prepare(){
  const sl=ST.list[ST.i],ver=++ST.ver;
  ST.blob=null;
  const o=sl.share&&sl.share();
  if(!o)return;
  const paint=()=>{
    if(ver!==ST.ver)return;
    let cv=sl.final?$('wr-canvas'):document.createElement('canvas');
    if(!cv)return;
    cv.width=1080;cv.height=sl.final?1550:1920;
    const c=cv.getContext('2d');
    c.textAlign='center';c.textBaseline='middle';
    ST.paint=sl.sky||'';
    if(sl.final)drawFinal(c);else drawStory(c,o,sl.tone);
    ST.paint='';
    ST.file='dny-'+(o.name||'wrapped')+'-'+ST.s.year+'.png';
    cv.toBlob(b=>{if(ver===ST.ver)ST.blob=b;},'image/png');
  };
  paint();
  const need=['700 60px Lora','600 32px Inter','400 32px Inter'];
  // Paint again only when a font was still loading the first time.
  if(document.fonts&&document.fonts.load&&!need.every(f=>document.fonts.check(f)))Promise.all(need.map(f=>document.fonts.load(f))).then(paint).catch(()=>{});
}
function download(b,name){
  const u=URL.createObjectURL(b),a=document.createElement('a');
  a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(u),4000);
}
async function shareCard(){
  if(!ST.blob){toast('Your picture is still loading. Tap Share again.');return;}
  const name=ST.file;
  try{
    const file=new File([ST.blob],name,{type:'image/png'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file]});return;}
  }catch(e){if(e&&e.name==='AbortError')return;}
  download(ST.blob,name);
  toast('Picture saved to your downloads.');
}

// ----- viewer -----
const root=document.createElement('div');
root.className='overlay';root.id='wr';
root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Your year with DNY');
root.innerHTML='<canvas id="wr-sky" aria-hidden="true"></canvas><div class="wr-top"><div class="wr-bars" id="wr-bars"></div><button class="wr-x" data-wr="close" aria-label="Close"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div><div class="wr-stage" id="wr-stage" aria-live="polite"></div>';
document.body.appendChild(root);

function show(i){
  ST.i=Math.max(0,Math.min(ST.list.length-1,i));
  const sl=ST.list[ST.i];
  root.dataset.tone=sl.tone;
  showSky(sl.sky);
  $('wr-bars').innerHTML=ST.list.map((x,n)=>'<i'+(n<=ST.i?' class="on"':'')+'></i>').join('');
  $('wr-stage').innerHTML='<div class="wr-slide">'+sl.html+'</div>';
  if(sl.pack){ST.opened=false;ST.card=0;ST.flip=false;renderPack();}
  prepare();
}
function refresh(){ST.s=stats(ST.s.year);ST.list=slides(ST.s);show(ST.i);}
function open(){
  const y=season(TODAY_KEY);
  if(!y)return;
  recordToday();
  ST.s=stats(y);
  if(!ST.s.checkins){toast('Tick your first habit to unlock your wrapped.');return;}
  ST.open=true;ST.list=slides(ST.s);
  root.classList.add('show');
  document.documentElement.classList.add('wr-on');
  show(0);
  fetchJoined();
}
function close(){
  ST.open=false;
  root.classList.remove('show');
  document.documentElement.classList.remove('wr-on');
}

let sx=0,sy=0,swiped=false;
root.addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY;swiped=false;},{passive:true});
root.addEventListener('touchend',e=>{
  const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;
  if(dy>90&&dy>Math.abs(dx)*1.3){swiped=true;close();}
  else if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)){
    swiped=true;
    const d=dx<0?1:-1;
    // The closed pack rips open with a swipe either way.
    if(ST.list[ST.i].pack){if(!ST.opened)openPack();else turn(d);}else show(ST.i+d);
  }
},{passive:true});
root.addEventListener('click',e=>{
  if(swiped){swiped=false;return;}
  const b=e.target.closest('[data-wr]');
  if(b){
    const a=b.dataset.wr;
    if(a==='close')close();
    else if(a==='share')shareCard();
    else if(a==='rip')openPack();
    else if(a==='flip'){ST.flip=!ST.flip;renderPack();}
    else if(a==='card-next')turn(1);
    return;
  }
  if(ST.i===ST.list.length-1)return;
  const d=e.clientX<window.innerWidth*0.3?-1:1;
  // Once the pack is open, a tap beside the card moves through the deck.
  if(ST.list[ST.i].pack&&ST.opened)turn(d);else show(ST.i+d);
});
document.addEventListener('keydown',e=>{
  if(!ST.open)return;
  if(e.key==='Escape')close();
  else if(e.key==='ArrowRight')show(ST.i+1);
  else if(e.key==='ArrowLeft')show(ST.i-1);
});

window.addEventListener('resize',()=>{if(ST.open)showSky(ST.list[ST.i].sky);});

// The You tab shows the same join date.
window.dnyJoinedKey=joinedKey;
window.dnyFetchJoined=fetchJoined;
if(started)renderSummary();

// ----- card on Today -----
const slot=document.createElement('div');
slot.id='wr-entry';
const anchor=$('missed-y');
anchor.parentNode.insertBefore(slot,anchor);
function renderEntry(){
  const y=season(TODAY_KEY);
  const has=y&&Object.keys(S.hlog).some(k=>k.startsWith(y+'-')&&Object.values(S.hlog[k]||{}).some(v=>v===1||v===2));
  slot.innerHTML=has?'<button class="wr-card"><span class="wr-card-ic">'+ico('star')+'</span><span><b>Your '+y+' wrapped is here</b><small>See the story of your year</small></span><em>›</em></button>':'';
}
slot.addEventListener('click',e=>{if(e.target.closest('.wr-card'))open();});

const baseRender=window.renderToday;
window.renderToday=function(){baseRender.apply(this,arguments);renderEntry();};
if(started)renderEntry();
})();
