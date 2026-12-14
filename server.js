const http=require('http'),fs=require('fs'),path=require('path'),{WebSocketServer}=require('ws');
const srv=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(fs.readFileSync(path.join(__dirname,'index.html')))});
const wss=new WebSocketServer({server:srv});
const TN=['bleue','orange'],R={},RK=['9','10','J','Q','K','A'],PT={A:4,K:3,Q:2,J:1},SU=['♠','♥','♦','♣'];
const allSuits=a=>SU.every(s=>a.some(c=>c.slice(-1)==s));
const team=i=>i%2,rk=c=>RK.indexOf(c.slice(0,-1)),su=c=>c.slice(-1),pt=c=>PT[c.slice(0,-1)]||0;
const sortH=h=>h.sort((a,b)=>SU.indexOf(su(a))-SU.indexOf(su(b))||rk(b)-rk(a));
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};

function newRound(r){
  const n=r.players.length;
  r.deck=shuffle(SU.flatMap(s=>RK.map(k=>k+s)));
  Object.assign(r,{phase:'cut',trump:null,trick:[],tt:[0,0],pts:[0,0],turnNo:1,turned:null,lock:false,bidder:null,turn:null,taker:null,last:null,tp:false,says:{},seen:[],claim:null,reveal:null,idle:-1,turnedList:[],rev:(r.rev||0)+1});
  r.players.forEach(p=>p.hand=[]);
  r.msg=r.players[(r.dealer+n-1)%n].name+' peut couper le jeu.';
}
function deal(r,cut,pre=''){
  const n=r.players.length;
  r.deck=r.deck.slice(cut).concat(r.deck.slice(0,cut));
  r.deck.forEach((c,j)=>r.players[(r.dealer+1+j)%n].hand.push(c));
  if(r.forced){
    const F=(r.dealer+1)%n,h=r.players[F].hand;r.fvis=h.slice(0,4);r.fhid=h.slice(4);r.turned=null;r.turnNo=1;r.says={};
    r.players.forEach(p=>sortH(p.hand));r.phase='forced';r.bidder=null;
    r.msg=pre+' '+r.players[F].name+' voit ses 4 premières cartes et choisit l\'atout en la jouant.';return;
  }
  r.cands=[...r.players[r.dealer].hand].reverse();
  r.says={};r.turned=r.cands[0];r.turnedList=[r.turned];r.turnNo=1;r.players.forEach(p=>sortH(p.hand));
  r.phase='bid';r.bidder=(r.dealer+1)%n;r.passes=0;
  r.msg=pre+' Carte retournée du donneur ('+r.players[r.dealer].name+') : '+r.turned+'. '+r.players[r.bidder].name+' : « je vais » ou « je passe » ?';
}
function winner(r){
  const ls=su(r.trick[0].c),v=c=>(su(c)==r.trump?100:su(c)==ls?0:-100)+rk(c);let b=null;
  r.trick.forEach(t=>{if(!b||v(t.c)>v(b.c))b=t});return b.p;
}
function endTrick(r){
  const w=winner(r),t=team(w);
  r.pts[t]+=r.trick.reduce((s,x)=>s+pt(x.c),0);r.tt[t]++;
  r.last={t:r.trick.slice(),w};r.trick=[];r.turn=w;r.lock=false;r.msg=r.players[w].name+' remporte le pli.';
  r.rev=(r.rev||0)+1;
  if(!r.players[0].hand.length)return finishRound(r);
  send(r);tick(r);
}
function finishRound(r){
    const tk=team(r.taker),mine=r.pts[tk],mult=r.double?2:1;let win=-1;
    r.double=false;
    if(mine>20)win=tk;
    else if(mine==20){r.cou[tk]++;r.double=true;r.msg='20-20 ! Couille pour l\'équipe '+TN[tk]+', pas de points, la prochaine manche sera doublée.'}
    else{r.cou[tk]++;win=1-tk}
    if(win>=0){
      const g=(Math.min(r.turnNo,2)+(r.tt[1-win]==0?1:0))*mult;r.score[win]+=g;
      r.msg=(win==tk?'L\'équipe '+TN[win]+' réussit son coup':'Couille pour l\'équipe '+TN[tk]+' !')+' ('+r.pts[tk]+' pts) : équipe '+TN[win]+' marque '+g+' point(s)'+(mult>1?' (doublé)':'')+'.';
    }
    r.phase=r.score[0]>=7+r.cou[0]||r.score[1]>=7+r.cou[1]?'over':'roundEnd';
  send(r);tick(r);
}
function send(r){
  const n=r.players.length;
  if(r.phase!='lobby')watch(r);
  const mk=(i,p)=>({
    me:i,ver:7,code:r.code,phase:r.phase,size:r.size,names:r.players.map(x=>x.name),ai:r.players.map(x=>!!x.ai),counts:r.players.map(x=>x.hand.length),hand:(r.phase=='bid'&&i==r.dealer)?[]:(r.phase=='forced'&&i==(r.dealer+1)%n)?r.fvis:p.hand,fh:(r.phase=='forced'&&i==(r.dealer+1)%n)?r.fhid.length:0,canH:(r.phase=='forced'&&i==(r.dealer+1)%n)&&allSuits(r.fvis),forced:!!r.forced,blind:r.phase=='bid'&&i==r.dealer,
    draw:r.draw||null,host:r.host==p.token||!r.players.some(x=>x.token==r.host&&x.ws),taker:r.taker,says:r.says||{},tp:!!r.tp,dealer:r.dealer,cutter:(r.dealer+n-1)%n,bidder:r.bidder,turned:r.turned,trump:r.trump,turn:r.turn,trick:r.trick||[],last:r.last,
    score:r.score,cou:r.cou,dbl:r.double,tt:r.tt,pts:['roundEnd','over'].includes(r.phase)?r.pts:null,msg:r.msg,turnNo:r.turnNo,chat:r.chat,claim:r.claim||null,reveal:r.reveal||null,idle:r.idle,tl:r.turnedList||[],canClaim:i==r.turn&&canClaim(r,i),asks:(p.token&&r.host==p.token)?(r.asks||[]):[]});
  r.players.forEach((p,i)=>{if(p.ws&&p.ws.readyState==1)p.ws.send(JSON.stringify(mk(i,p)))});
  (r.specs||[]).forEach(sp=>{if(sp.ws.readyState==1)sp.ws.send(JSON.stringify({...mk(-1,{hand:[]}),me:0,spec:true,host:false,asks:[],ask:(r.asks||[]).some(a=>a.tok==sp.token)}))});
  pushLists();
}
// ---------- 6 joueurs : même couleur deux fois -> tous les jeux visibles 15 s ----------
const INS=['Poule mouillée !','Trouillard du dimanche !','Même mamie y allait !','Pétochard !','Couyon !','Lâche comme un lapin !','Tu as peur de ton ombre ?','Cœur de beurre !','Quelle chochotte !','Tu as raté ta vocation !'];
function revealRedeal(r,note){
  const n=r.players.length,s=su(r.turned),shame=[];
  r.phase='reveal';r.reveal=r.players.map(p=>p.hand.slice());r.says={};
  r.players.forEach((p,i)=>{if(p.hand.filter(c=>su(c)==s).length>=2){r.says[i]=INS[Math.floor(Math.random()*INS.length)];shame.push(p.name)}});
  r.msg=note+'Même couleur deux fois : tous les jeux sont visibles 15 secondes.'+(shame.length?' Ils avaient de quoi y aller : '+shame.join(', ')+' !':'');
  setTimeout(()=>{r.dealer=(r.dealer+1)%n;newRound(r);r.msg='Nouvelle donne.';send(r);tick(r)},15000);
}
// ---------- Taper ses cartes ----------
const ALL=SU.flatMap(s=>RK.map(k=>k+s));
function canClaim(r,i){ // vrai si toutes les cartes restantes de i sont imbattables
  if(r.phase!='play'||r.lock||r.turn!=i||r.trick.length)return false;
  const h=r.players[i].hand;if(!h.length)return false;
  const T=r.trump,U=ALL.filter(c=>!h.includes(c)&&!r.seen.includes(c)),Ut=U.filter(c=>su(c)==T),Mt=h.filter(c=>su(c)==T);
  if(Ut.length&&!Mt.length)return false;
  if(Mt.some(c=>Ut.some(u=>rk(u)>rk(c))))return false;
  const nt=h.filter(c=>su(c)!=T);
  if(nt.length&&Mt.length<Ut.length)return false;
  return nt.every(c=>!U.some(u=>su(u)==su(c)&&rk(u)>rk(c)));
}
// ---------- IA ----------
function aiMove(r,i){
  const h=r.players[i].hand,n=r.players.length;
  if(r.phase=='cut')return{t:'cut',n:Math.floor(Math.random()*4)*3};
  if(r.phase=='forced'){
    const v=r.fvis,cnt=s=>v.filter(c=>su(c)==s).length,sc=c=>cnt(su(c))*10+rk(c);
    const best=v.slice().sort((a,b)=>sc(b)-sc(a))[0];
    if(allSuits(v))return rk(best)>=3?{t:'force',c:best}:{t:'force',h:Math.floor(Math.random()*2)};
    return{t:'force',c:best};
  }
  if(r.phase=='bid'){
    if(i==r.dealer){ // à l'aveugle : seule la carte retournée est connue
      const p=[.12,.12,.2,.28,.45,.55][rk(r.turned)]+.1*(r.turnNo-1);
      return{t:'bid',go:Math.random()<p};
    }
    const s=su(r.turned),m=h.filter(c=>su(c)==s),mate=(i-r.dealer)%2==0;
    const str=m.length*2+m.reduce((x,c)=>x+pt(c),0)+(mate?1:-1)*pt(r.turned)*.5;
    return{t:'bid',go:str>=(r.turnNo==1?9:r.turnNo==2?7:5)*h.length/6};
  }
  const T=r.trump,ls=r.trick.length?su(r.trick[0].c):null,hasT=h.filter(c=>su(c)==T);
  let L=h;if(ls&&h.some(c=>su(c)==ls))L=h.filter(c=>su(c)==ls||su(c)==T);
  const v=c=>(su(c)==T?100:su(c)==ls?0:-100)+rk(c);
  const low=a=>a.slice().sort((x,y)=>(su(x)==T)-(su(y)==T)||pt(x)-pt(y)||rk(x)-rk(y))[0];
  const hi=a=>a.slice().sort((x,y)=>rk(y)-rk(x))[0];
  const mine=team(i)==team(r.taker);
  if(!r.trick.length&&canClaim(r,i))return{t:'claim'};
  if(!r.trick.length){ // entame
    const out=6-r.seen.filter(c=>su(c)==T).length-hasT.length,nt=h.filter(c=>su(c)!=T);
    if(hasT.length&&out>0&&(mine?(hasT.length>=2||rk(hi(hasT))>=4):hasT.length>=3))return{t:'play',c:hi(hasT)}; // « toucher »
    if(nt.length){const top=hi(nt);return{t:'play',c:rk(top)>=4?top:low(nt)}}
    return{t:'play',c:hi(hasT)};
  }
  let best=r.trick[0];r.trick.forEach(t=>{if(v(t.c)>v(best.c))best=t});
  const tv=r.trick.reduce((s,t)=>s+pt(t.c),0),last=r.trick.length==n-1;
  if(team(best.p)==team(i)){
    if(last){const nt=L.filter(c=>su(c)!=T).sort((x,y)=>pt(y)-pt(x));if(nt.length&&pt(nt[0])>0)return{t:'play',c:nt[0]}}
    return{t:'play',c:low(L)};
  }
  const win=L.filter(c=>v(c)>v(best.c));
  if(win.length){const c=low(win),cut=su(c)==T&&ls!=T;if(!cut||tv>=2||(last&&tv>=1))return{t:'play',c}} // ne coupe que si le pli vaut le coup
  return{t:'play',c:low(L)};
}
function actor(r){const n=r.players.length;return r.phase=='cut'?(r.dealer+n-1)%n:r.phase=='bid'?r.bidder:r.phase=='forced'?(r.dealer+1)%n:r.phase=='play'&&!r.lock?r.turn:-1}
function watch(r){ // 40 s sans jouer : le chef de table peut remplacer le joueur par une IA
  if(r.wrev===r.rev)return;r.wrev=r.rev;clearTimeout(r.wt);r.idle=-1;
  const w=actor(r);if(w>=0&&!r.players[w].ai)r.wt=setTimeout(()=>{r.idle=w;send(r)},40000);
}
function tick(r){
  if(r.busy||r.phase=='lobby')return;
  const who=actor(r);if(who<0||!r.players[who].ai)return;
  r.busy=true;
  setTimeout(()=>{r.busy=false;if(r.phase!='lobby'&&r.players[who].ai&&actor(r)==who)act(r,who,aiMove(r,who))},r.phase=='bid'?3000:r.phase=='forced'?2500:1000);
}
// ---------- Tirage aux as ----------
const isHost=(r,i)=>r.players[i].token==r.host||!r.players.some(x=>x.token==r.host&&x.ws);
function startDraw(r){
  const n=r.players.length,need=n/2,host=Math.max(0,r.players.findIndex(p=>p.token&&p.token==r.host));
  const full=()=>shuffle(SU.flatMap(s=>RK.map(k=>k+s)));
  let deck=full(),cur=(host+1)%n;const have=new Set(),order=[],seq=[];
  while(order.length<need){
    if(!have.has(cur)){if(!deck.length)deck=full();const c=deck.pop();seq.push({p:cur,c});if(c.slice(0,-1)=='A'){have.add(cur);order.push(cur)}}
    cur=(cur+1)%n;
  }
  r.phase='draw';r.draw={cards:[],team:[]};r.msg='Tirage aux as : les premiers à recevoir un as forment l\'équipe bleue…';send(r);
  seq.forEach((s,i)=>setTimeout(()=>{
    const ace=s.c.slice(0,-1)=='A';r.draw.cards.push(s);if(ace)r.draw.team.push(s.p);
    r.msg=r.players[s.p].name+(ace?' reçoit un as !':' : pas d\'as.');send(r);
  },900*(i+1)));
  setTimeout(()=>{
    const B=r.players.map((_,i)=>i).filter(i=>!have.has(i)),np=[];
    for(let i=0;i<need;i++)np.push(r.players[order[i]],r.players[B[i]]);
    const hp=r.players[host];r.players=np;r.dealer=np.indexOf(hp);
    r.score=[0,0];r.cou=[0,0];r.double=false;r.draw=null;newRound(r);
    r.msg='Nouvelles équipes ! '+r.msg;send(r);tick(r);
  },900*(seq.length+1)+2500);
}
// ---------- Actions ----------
function act(r,me,m){
  const n=r.players.length,name=r.players[me].name;
  if(r.phase=='lobby'){
    if(me!=0)return;
    if(m.t=='size'&&(m.n==4||m.n==6)&&n<=m.n){r.size=m.n;if(m.n!=4)r.forced=false}
    else if(m.t=='mode'&&r.size==4)r.forced=!!m.forced;
    else if(m.t=='addai'&&n<r.size)r.players.push({ai:1,name:'IA '+(++r.aiN),hand:[]});
    else if(m.t=='rm'&&r.players[m.i]&&r.players[m.i].ai)r.players.splice(m.i,1);
    else if(m.t=='aces'&&n==r.size){startDraw(r);return}
    else if(m.t=='start'&&n==r.size)newRound(r);
  }
  else if(m.t=='cut'&&r.phase=='cut'&&me==(r.dealer+n-1)%n){
    const k=Math.max(0,Math.min(23,+m.n||0));deal(r,k,k?name+' coupe.':name+' ne coupe pas.');
  }
  else if(m.t=='flip'&&r.phase=='cut'&&me==(r.dealer+n-1)%n)deal(r,0,name+' retourne la 1re carte du paquet.');
  else if(m.t=='bid'&&r.phase=='bid'&&me==r.bidder){
    if(m.go){r.says={[me]:'Je vais !'};r.trump=su(r.turned);r.taker=me;r.phase='play';r.turn=(r.dealer+1)%n;r.msg=name+' va ! Atout : '+r.trump+'. '+r.players[r.turn].name+' entame.'}
    else{
      r.bidder=(r.bidder+1)%n;r.passes++;r.msg=name+' passe.';r.says[me]='Je passe';
      if(r.passes==n){
        let note='';
        for(;;){
          if(r.turnNo>=(n==6?2:3)){r.dealer=(r.dealer+1)%n;newRound(r);r.msg=note+'Plus de carte à retourner : nouvelle donne.';break}
          r.says={};r.turnNo++;r.turned=r.cands[r.turnNo-1];
          const same=r.turnedList.some(c=>su(c)==su(r.turned));r.turnedList.push(r.turned);
          if(same&&n==6){revealRedeal(r,note);break}
          if(!same){r.passes=0;r.bidder=(r.dealer+1)%n;r.msg=note+'Nouvelle carte retournée du donneur ('+r.turned+').';break}
          note+=r.turned+' : même couleur qu\'une carte précédente, personne ne peut y aller. ';
        }
      }
    }
  }
  else if(m.t=='play'&&r.phase=='play'&&me==r.turn&&!r.lock){
    const p=r.players[me],c=m.c;if(!p.hand.includes(c))return;
    if(r.trick.length){const ls=su(r.trick[0].c);if(p.hand.some(x=>su(x)==ls)&&su(c)!=ls&&su(c)!=r.trump)return}
    p.hand.splice(p.hand.indexOf(c),1);if(c==r.turned)r.tp=true;r.says={};r.seen.push(c);r.trick.push({p:me,c});
    if(r.trick.length==n){r.lock=true;send(r);setTimeout(()=>endTrick(r),1800);return}
    r.turn=(me+1)%n;r.msg='';
  }
  else if((m.t=='force'||m.t=='play')&&r.phase=='forced'&&me==(r.dealer+1)%n){
    let c;
    if(m.h!=null){if(!allSuits(r.fvis))return;c=r.fhid[+m.h]}else{c=m.c;if(!r.fvis.includes(c))return}
    if(!c)return;
    const p=r.players[me];p.hand.splice(p.hand.indexOf(c),1);r.seen.push(c);
    r.trump=su(c);r.taker=me;r.phase='play';r.trick=[{p:me,c}];r.turn=(me+1)%n;r.says={};
    r.msg=name+' joue '+c+(m.h!=null?' (carte cachée)':'')+' : atout '+r.trump+'.';
  }
  else if(m.t=='claim'&&canClaim(r,me)){
    r.lock=true;r.claim={p:me,cards:[...r.players[me].hand]};r.msg=name+' tape ses cartes : il gagne tous les plis restants !';
    setTimeout(()=>{
      const t=team(me),k=r.claim.cards.length;
      r.players.forEach(x=>{r.pts[t]+=x.hand.reduce((a,c)=>a+pt(c),0);x.hand=[]});r.tt[t]+=k;
      r.claim=null;r.lock=false;r.rev=(r.rev||0)+1;finishRound(r);
    },7000);
  }
  else if(m.t=='accept'&&isHost(r,me)){
    const a=(r.asks||[]).find(x=>x.tok==m.tok),sp=a&&(r.specs||[]).find(x=>x.token==a.tok),p=a&&r.players[a.i];
    if(!sp||!p||!p.ai)return;
    Object.assign(p,{ai:0,name:sp.name,token:sp.token,ws:sp.ws,left:false});sp.ws.spec=false;sp.ws.p=p;
    r.specs=r.specs.filter(x=>x!==sp);r.asks=r.asks.filter(x=>x.i!=a.i&&x.tok!=a.tok);r.msg=sp.name+' remplace une IA.';
  }
  else if(m.t=='deny'&&isHost(r,me)){r.asks=(r.asks||[]).filter(x=>x.tok!=m.tok)}
  else if(m.t=='replace'&&isHost(r,me)&&r.idle==m.i&&m.i!=me&&r.players[m.i]&&!r.players[m.i].ai){
    const p=r.players[m.i],w=p.ws;
    if(w){const sp={token:p.token,name:p.name,ws:w};(r.specs=r.specs||[]).push(sp);w.p=sp;w.spec=true}
    Object.assign(p,{ai:1,name:'IA '+(++r.aiN),token:null,ws:null});r.idle=-1;r.msg='Un joueur est remplacé par une IA.';
  }
  else if(m.t=='revenge'&&r.phase=='over'){r.score=[0,0];r.cou=[0,0];r.double=false;r.dealer=(r.dealer+1)%n;newRound(r)}
  else if(m.t=='aces'&&r.phase=='over'&&isHost(r,me)){startDraw(r);return}
  else if(m.t=='next'&&(r.phase=='roundEnd'||r.phase=='over')){
    if(r.phase=='over'){r.score=[0,0];r.cou=[0,0];r.double=false}
    r.dealer=(r.dealer+1)%n;newRound(r);
  }
  else return;
  r.rev=(r.rev||0)+1;
  send(r);tick(r);
}
const alive=r=>r.players.some(p=>p.ws);
const listFor=ws=>Object.values(R).filter(r=>alive(r)||r.players.some(p=>p.token&&p.token==ws.token)).map(r=>({code:r.code,names:r.players.map(p=>p.name),ai:r.players.map(p=>!!p.ai),size:r.size,phase:r.phase,score:r.score,
  open:r.phase=='lobby'&&r.players.length<r.size,mine:r.players.some(p=>p.token&&p.token==ws.token)}));
function pushLists(){wss.clients.forEach(w=>{if(w.name&&!w.room&&w.readyState==1)w.send(JSON.stringify({list:listFor(w)}))})}
function enter(ws,r){
  let p=r.players.find(x=>x.token&&x.token==ws.token);
  if(!p){
    if(r.phase!='lobby'||r.players.length>=r.size){r.specs=r.specs||[];let sp=r.specs.find(x=>x.token==ws.token);if(!sp){sp={token:ws.token,name:ws.name,ws};r.specs.push(sp)}else sp.ws=ws;ws.room=r;ws.p=sp;ws.spec=true;send(r);return true}
    p={token:ws.token,name:ws.name,hand:[]};r.players.push(p);
  }
  ws.spec=false;p.left=false;p.ws=ws;ws.room=r;ws.p=p;r.dead=0;send(r);return true;
}
function drop(ws){ // le joueur quitte la table
  const r=ws.room,p=ws.p;if(!r)return;ws.room=null;ws.p=null;
  if(ws.spec){ws.spec=false;r.specs=(r.specs||[]).filter(x=>x!==p);r.asks=(r.asks||[]).filter(a=>a.tok!=p.token);send(r);return}
  if(r.phase=='lobby'){r.players.splice(r.players.indexOf(p),1);{const h=r.players.find(x=>!x.ai);if(h&&p.token==r.host)r.host=h.token}if(!r.players.some(x=>!x.ai))delete R[r.code];else send(r)}
  else{p.ws=null;p.left=true;if(!alive(r))r.dead=Date.now();send(r)}
}
wss.on('connection',ws=>{
  ws.on('close',()=>{
    const r=ws.room;if(!r)return;
    if(r.phase=='lobby'||ws.spec)drop(ws);else{if(ws.p&&ws.p.ws===ws)ws.p.ws=null;if(!alive(r))r.dead=Date.now();pushLists()}
  });
  ws.on('message',d=>{
    let m;try{m=JSON.parse(d)}catch{return}
    if(m.t=='hello'){
      if(!m.token)return;ws.token=String(m.token);ws.name=String(m.name||'Joueur').slice(0,16);
      const r=Object.values(R).find(r=>r.players.some(p=>p.token==ws.token&&!p.left));
      if(r&&enter(ws,r))return;
      return ws.send(JSON.stringify({list:listFor(ws)}));
    }
    if(!ws.name)return;
    if(m.t=='create'&&!ws.room){
      let code;do{code=Math.random().toString(36).slice(2,6).toUpperCase()}while(R[code]);
      R[code]={code,host:ws.token,players:[],size:4,aiN:0,phase:'lobby',score:[0,0],cou:[0,0],double:false,dealer:0,chat:[]};
      enter(ws,R[code]);return;
    }
    if(m.t=='join'&&!ws.room){if(R[m.room])enter(ws,R[m.room]);return}
    const r=ws.room;if(!r)return;
    if(ws.spec){
      if(m.t=='leave'){drop(ws);ws.send(JSON.stringify({left:1,list:listFor(ws)}));pushLists()}
      else if(m.t=='chat'){r.chat.push({n:ws.p.name+' 👁',x:String(m.x).slice(0,200)});r.chat=r.chat.slice(-50);send(r)}
      else if(m.t=='ask'&&r.players[m.i]&&r.players[m.i].ai){r.asks=(r.asks||[]).filter(a=>a.tok!=ws.p.token);r.asks.push({tok:ws.p.token,name:ws.p.name,i:m.i});send(r)}
      return;
    }
    if(m.t=='leave'){drop(ws);ws.send(JSON.stringify({left:1,list:listFor(ws)}));pushLists();return}
    if(m.t=='rtc'){const q=r.players[m.to];if(q&&q.ws)q.ws.send(JSON.stringify({rtc:{from:r.players.indexOf(ws.p),d:m.d}}));return}
    if(m.t=='chat'){r.chat.push({n:ws.p.name,x:String(m.x).slice(0,200)});r.chat=r.chat.slice(-50);return send(r)}
    act(r,r.players.indexOf(ws.p),m);
  });
});
setInterval(()=>{for(const c in R){const r=R[c];if(!alive(r)&&r.dead&&Date.now()-r.dead>5*60000)delete R[c]}},60000);
srv.listen(process.env.PORT||3000,()=>console.log('Couyon en ligne prêt'));
