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
    if(k<joinedKey()){S.joined=k;save();if(ST.open)refresh();}
  }catch(e){JOIN_TRIED=false;}
}

// ----- the numbers -----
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

  const top=Object.keys(per).map(id=>per[id]).sort((a,b)=>b.n-a.n||a.title.localeCompare(b.title)).slice(0,3);
  const parts=['morning','afternoon','evening','any'].filter(p=>tod[p][1]>=5)
    .map(p=>({p,rate:Math.round(tod[p][0]/tod[p][1]*100),done:tod[p][0]}))
    .sort((a,b)=>b.rate-a.rate||b.done-a.done);
  const timed=parts.filter(x=>x.p!=='any');
  const bestPart=timed[0]||null;
  const wd=weekday.indexOf(Math.max.apply(null,weekday));
  const focus=Object.keys(S.focusLog).filter(inYear).reduce((a,k)=>a+(S.focusLog[k]||0),0);
  const joined=joinedKey();

  const st={year,joined,checkins,active:activeDays.length,bestDay,best,bestEnd,freezes,comebacks,bestMonth,top,bestPart,tod,cats,focus,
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

// ----- slides -----
const pill=(big,small,cls)=>'<div class="wr-pill'+(cls?' '+cls:'')+(String(big).length>7?' long':'')+'"><b>'+esc(big)+'</b>'+(small?' <span>'+esc(small)+'</span>':'')+'</div>';
const SKY='<svg class="wr-const" viewBox="0 0 300 200" aria-hidden="true"><path d="M20 60L62 38L98 70L140 52M170 130L205 96L252 108L282 70M60 150L96 122L128 158L60 150"/><g><circle cx="20" cy="60" r="3"/><circle cx="62" cy="38" r="4"/><circle cx="98" cy="70" r="3"/><circle cx="140" cy="52" r="3.5"/><circle cx="170" cy="130" r="3"/><circle cx="205" cy="96" r="4"/><circle cx="252" cy="108" r="3"/><circle cx="282" cy="70" r="3.5"/><circle cx="60" cy="150" r="3"/><circle cx="96" cy="122" r="3.5"/><circle cx="128" cy="158" r="3"/></g></svg>';
const head=t=>'<h2 class="wr-h">'+esc(t)+'</h2>';
const mid=h=>'<div class="wr-mid">'+h+'</div>';
const foot=t=>'<p class="wr-foot">'+esc(t)+'</p>';
const label=t=>'<p class="wr-lbl">'+esc(t)+'</p>';
function glyph(name){return '<div class="wr-glyph">'+ico(name)+'</div>';}

function slides(s){
  const nm=(S.name||'').trim().split(/\s+/)[0];
  const list=[];
  const add=(sky,html)=>list.push({sky,html});

  add('dawn',head((nm?nm+', your ':'Your ')+s.year+' with DNY')+mid(glyph('leaf')+label('A look back at the days you showed up.'))+foot('Tap to begin.'));

  const since=Math.max(1,daysBetween(s.joined,TODAY_KEY)+1);
  add('morning',head(+s.joined.slice(0,4)===s.year?'Your DNY story started this year':'You have grown with DNY for a while')
    +mid(label('You joined on')+pill(dayMonth(s.joined),s.joined.slice(0,4),'big'))
    +foot('That is '+num(since)+' '+plural(since,'day')+' since your first step.'));

  add('noon',head('You kept showing up')
    +mid(label('You checked in')+pill(num(s.checkins),plural(s.checkins,'time'),'top')+pill(num(s.active),'active '+plural(s.active,'day'),'bottom'))
    +foot(s.weekday?s.weekday+' was your busiest day of the week.':'Your next check in starts the count.'));

  if(s.bestDay)add('sunset',head('One day stood out')
    +mid(label('Your best day was')+pill(dayMonth(s.bestDay.k),'','big')+label('You completed '+s.bestDay.n+' '+plural(s.bestDay.n,'habit')+'.'))
    +foot('You can have more days like this.'));

  const f=s.freezes.length;
  add('dusk',head('Your streak told a story')
    +mid(label('Your longest streak was')+pill(num(s.best),plural(s.best,'day'),'big')
      +(f?label('Streak freezes saved you')+pill(num(f),plural(f,'time')):''))
    +foot(f?'The last save was on '+dayMonth(s.freezes[f-1])+'.':'You used no streak freezes this year.'));

  if(s.top.length)add('evening',head('The habits you kept coming back to')
    +mid(s.top.map((h,i)=>'<div class="wr-row"><i>'+(i+1)+'</i><span>'+esc(h.title)+'</span><em>'+num(h.n)+'×</em></div>').join(''))
    +foot('Your anchors for '+s.year+'.'));

  if(s.bestMonth){
    const part=s.bestPart?{morning:'Morning',afternoon:'Afternoon',evening:'Evening'}[s.bestPart.p]:'';
    add('twilight',head('Your strongest season')
      +mid(label('Your best month was')+pill(s.bestMonth.name,'','big')+label('Average daily score of '+s.bestMonth.avg+'%.')
        +(part?label('Your strongest part of the day')+pill(part,s.bestPart.rate+'% done'):''))
      +foot(s.focus?'You also spent '+fmtMins(s.focus)+' in focus sessions.':'Small steps made this month.'));
  }

  add('night',head('Your DNY personality')+mid(glyph(s.persona.ic)+'<div class="wr-name">'+esc(s.persona.name)+'</div>'+label(s.persona.why)));

  add('night',mid(SKY)+'<div class="wr-end">'+head('Your journey continues')
    +'<p class="wr-lbl">Keep your steps small and steady. '+(s.year+1)+' is yours to build.</p></div>');

  add('deep','<div class="wr-share"><canvas id="wr-canvas" width="1080" height="1500" role="img" aria-label="Your year summary card"></canvas></div>'
    +'<div class="wr-actions">'
    +(s.top.length?'<button class="wr-opt" data-wr="names" role="switch" aria-checked="'+ST.names+'"><span>Show my top habits on the card</span><i></i></button>':'')
    +'<button class="wr-btn" data-wr="share">Share</button><button class="wr-btn ghost" data-wr="close">Finish</button></div>');
  return list;
}

// ----- share card -----
const ST={open:false,i:0,list:[],s:null,names:false,blob:null,ver:0};

function rounded(c,x,y,w,h,r){
  c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();
}
function box(c,x,y,w,h){rounded(c,x,y,w,h,44);c.fillStyle='rgba(255,255,255,.09)';c.fill();c.strokeStyle='rgba(255,255,255,.30)';c.lineWidth=2;c.stroke();}
function fit(c,text,max,size,weight,family){
  let z=size;
  do{c.font=weight+' '+z+'px '+family;if(c.measureText(text).width<=max)break;z-=2;}while(z>22);
  if(c.measureText(text).width>max){while(text.length>1&&c.measureText(text+'…').width>max)text=text.slice(0,-1);text+='…';}
  return text;
}
function write(c,text,x,y,max,size,weight,serif,color){
  const fam=serif?"Lora, Georgia, serif":"Inter, system-ui, sans-serif";
  const t=fit(c,text,max,size,weight,fam);
  c.fillStyle=color||'#FFFFFF';c.fillText(t,x,y);
}
function drawCard(){
  const cv=$('wr-canvas');
  if(!cv)return;
  const c=cv.getContext('2d'),s=ST.s,W=1080;
  const named=ST.names&&s.top.length;
  const H=named?1500:1180;
  cv.width=W;cv.height=H;
  const g=c.createLinearGradient(0,0,0,H);
  g.addColorStop(0,'#0B1424');g.addColorStop(.55,'#15332F');g.addColorStop(1,'#2F6B55');
  c.fillStyle=g;c.fillRect(0,0,W,H);
  c.fillStyle='rgba(255,255,255,.7)';
  for(let i=0;i<70;i++){const x=(i*397)%W,y=(i*229)%Math.round(H*.6);c.beginPath();c.arc(x,y,i%7===0?3:1.4,0,7);c.fill();}
  c.textAlign='center';c.textBaseline='middle';
  write(c,'My '+s.year+' with DNY',540,100,940,60,'700',true);
  box(c,80,180,920,210);
  write(c,s.persona.name,540,262,860,58,'600',true);
  write(c,'My habit personality',540,336,860,32,'400',false,'#BFD9CD');
  const tiles=[[num(s.checkins),'Check ins'],[num(s.active),'Active days'],[num(s.best),'Longest streak'],[num(s.freezes.length),'Freeze saves']];
  tiles.forEach((t,i)=>{
    const x=80+(i%2)*475,y=420+Math.floor(i/2)*265;
    box(c,x,y,445,235);
    write(c,t[0],x+222,y+95,390,82,'700',true);
    write(c,t[1],x+222,y+172,390,32,'400',false,'#BFD9CD');
  });
  if(named){
    box(c,80,960,920,390);
    write(c,'My top habits',540,1020,860,32,'400',false,'#BFD9CD');
    s.top.forEach((h,i)=>write(c,h.title,540,1105+i*90,840,46,'600',false));
  }
  write(c,'DNY',540,H-95,300,56,'700',true,'#9ED8BF');
  write(c,'dnyapp.vercel.app',540,H-45,500,28,'400',false,'#BFD9CD');
  // The picture is prepared now, because iPhone only opens the share sheet straight after a tap.
  const ver=++ST.ver;ST.blob=null;
  cv.toBlob(b=>{if(ver===ST.ver)ST.blob=b;},'image/png');
}
function download(b,name){
  const u=URL.createObjectURL(b),a=document.createElement('a');
  a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(u),4000);
}
async function shareCard(){
  if(!ST.blob){toast('Your card is still loading. Tap Share again.');return;}
  const name='dny-wrapped-'+ST.s.year+'.png';
  try{
    const file=new File([ST.blob],name,{type:'image/png'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file]});return;}
  }catch(e){if(e&&e.name==='AbortError')return;}
  download(ST.blob,name);
  toast('Card saved to your downloads.');
}

// ----- viewer -----
const root=document.createElement('div');
root.className='overlay';root.id='wr';
root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Your year with DNY');
root.innerHTML='<div class="wr-stars" aria-hidden="true"></div><div class="wr-top"><div class="wr-bars" id="wr-bars"></div><button class="wr-x" data-wr="close" aria-label="Close"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div><div class="wr-stage" id="wr-stage" aria-live="polite"></div>';
document.body.appendChild(root);

function show(i){
  ST.i=Math.max(0,Math.min(ST.list.length-1,i));
  const sl=ST.list[ST.i];
  root.dataset.sky=sl.sky;
  $('wr-bars').innerHTML=ST.list.map((x,n)=>'<i'+(n<=ST.i?' class="on"':'')+'></i>').join('');
  const stage=$('wr-stage');
  stage.innerHTML='<div class="wr-slide">'+sl.html+'</div>';
  if(ST.i===ST.list.length-1){
    drawCard();
    if(document.fonts&&document.fonts.load)Promise.all([document.fonts.load('700 60px Lora'),document.fonts.load('400 32px Inter')]).then(drawCard).catch(()=>{});
  }
}
function refresh(){ST.s=stats(ST.s.year);ST.list=slides(ST.s);show(ST.i);}
function open(){
  const y=season(TODAY_KEY);
  if(!y)return;
  recordToday();
  ST.s=stats(y);
  if(!ST.s.checkins){toast('Tick your first habit to unlock your wrapped.');return;}
  ST.open=true;ST.names=false;ST.list=slides(ST.s);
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
  else if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)){swiped=true;show(ST.i+(dx<0?1:-1));}
},{passive:true});
root.addEventListener('click',e=>{
  if(swiped){swiped=false;return;}
  const b=e.target.closest('[data-wr]');
  if(b){
    const a=b.dataset.wr;
    if(a==='close')close();
    else if(a==='share')shareCard();
    else if(a==='names'){ST.names=!ST.names;b.setAttribute('aria-checked',String(ST.names));drawCard();}
    return;
  }
  if(ST.i===ST.list.length-1)return;
  show(ST.i+(e.clientX<window.innerWidth*0.3?-1:1));
});
document.addEventListener('keydown',e=>{
  if(!ST.open)return;
  if(e.key==='Escape')close();
  else if(e.key==='ArrowRight')show(ST.i+1);
  else if(e.key==='ArrowLeft')show(ST.i-1);
});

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
