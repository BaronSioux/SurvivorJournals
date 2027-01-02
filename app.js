"use strict";
const $=id=>document.getElementById(id);
const make=(tag,props={},...kids)=>{const {data,aria,...p}=props,e=Object.assign(document.createElement(tag),p);
  for(const k in data)e.dataset[k]=data[k];for(const k in aria)e.setAttribute("aria-"+k,aria[k]);e.append(...kids.filter(Boolean));return e};
const btn=(text,onclick,cls="btn",more={})=>make("button",{type:"button",className:cls,textContent:text,onclick,...more});
const API=(window.JOURNAL_API||"").replace(/\/+$/,""),SITE=location.href.split("#")[0];
const keep=(k,v)=>{try{v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch{}},kept=k=>{try{return localStorage.getItem(k)}catch{return null}};
// Photos are either on this device (local/...) or on the server (p/...). Nothing else is ever loaded.
const place_=p=>files[p]?.url||(/^p\/[a-z0-9]{8,40}$/.test(p)&&API?`${API}/${p}`:"");
const phone=matchMedia("(max-width:820px)"),calm=matchMedia("(prefers-reduced-motion:reduce)");
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
let S,book=null,viewing=null,editing=false,dirty=false,busy=false,at=0,sec="food",spreads=[];
const files={}; // photos: path -> {url,blob,to}

const SECTIONS=[
 ["barter","Barter & Trade","M4 14h22l-6-6M28 22H6l6 6"],
 ["medical","Medical","M12 4h8v8h8v8h-8v8h-8v-8H4v-8h8z"],
 ["food","Food & Water","M16 3c6 8 9 12 9 17a9 9 0 01-18 0c0-5 3-9 9-17zM12 20c0 3 2 5 5 5"],
 ["gear","Clothing & Gear","M11 4L3 10l3 6 4-2v14h12V14l4 2 3-6-8-6c-2 4-8 4-10 0z"],
 ["tech","Electronics","M5 11h22v16H5zM10 11L22 3M9 16h7v6H9zM21 17h2M21 22h2"]];
const USE={food:"eat / drink one",medical:"use one"},DID={food:"Had",medical:"Used"};
const TABS=[["me","Me"],["loadout","Loadout"],["injuries","Injuries"],["lore","Lore"],["events","Events"],["people","People"],["bag","Bag"],["map","Map"],["photos","Photos"]];

/* ---- saving state, undo, messages ---- */
let keepT,pushT,stuck=false;
const mark=(t,bad)=>{$("save").textContent=t;$("save").className=bad?"bad":""};
function changed(){ // kept on this device almost instantly; a shared journal is sent a moment later
  if(!book)return;dirty=true;book.t=Date.now();mark("saving...");clearTimeout(keepT);keepT=setTimeout(persist,150);
  if(book.id){clearTimeout(pushT);pushT=setTimeout(push,1200)}
}
let toastT;
function say(text,undo,label="undo"){
  $("toast").replaceChildren(text,...(undo?[btn(label,undo,"")]:[]));$("toast").hidden=false;
  clearTimeout(toastT);toastT=setTimeout(()=>$("toast").hidden=true,undo?8000:4500);
}
function act(text,change){ // any removal or use can be undone
  const before=JSON.stringify(S);change();changed();redraw();
  say(text,()=>{S=JSON.parse(before);changed();redraw();cover();say("Put back.")});
}

/* ---- pieces ---- */
function text(o,k,hint){
  if(!editing)return make("div",{className:"text",textContent:o[k]});
  const t=make("textarea",{value:o[k],placeholder:hint||"write here...",oninput:()=>{o[k]=t.value;grow();changed()}});
  t.setAttribute("aria-label",hint||"text");
  const grow=()=>{if(!CSS.supports("field-sizing:content")){t.style.height="auto";t.style.height=t.scrollHeight+"px"}};
  requestAnimationFrame(grow);return t;
}
function picture(path,alt){
  const i=make("img",{src:place_(path),alt:alt||"photo",decoding:"sync"});
  i.onerror=()=>{i.alt="photo missing"};
  if(files[path]?.fresh){i.classList.add("develop");setTimeout(()=>files[path].fresh=false,2500)}
  i.onclick=()=>{$("zoom").firstElementChild.src=i.src;$("zoom").showModal()};
  return i;
}
/* ages every uploaded photo: evened exposure, faded film colours, grain, light leak, creases, scratches, dust */
function ageIt(c){
  const w=c.width,h=c.height,x=c.getContext("2d"),R=Math.random,im=x.getImageData(0,0,w,h),d=im.data,u=Math.max(w,h)/1000;
  let sum=0,n=0;for(let i=0;i<d.length;i+=64){sum+=d[i]*.3+d[i+1]*.59+d[i+2]*.11;n++}
  const mean=Math.min(.9,Math.max(.02,sum/n/255)),lift=Math.min(1.1,Math.max(.6,Math.log(.4)/Math.log(mean))); // opens up dark shots without blowing out bright ones
  const lut=Float32Array.from({length:256},(_,v)=>Math.pow(v/255,lift)*255);
  for(let y=0,i=0;y<h;y++)for(let q=0;q<w;q++,i+=4){
    const dx=q/w-.5,dy=y/h-.5,v=1-Math.min(.5,Math.pow((dx*dx+dy*dy)*2,1.5)*.55),g=(R()+R()-1)*7;
    let r=lut[d[i]],e=lut[d[i+1]],b=lut[d[i+2]];const l=r*.3+e*.59+b*.11;
    r=l+(r-l)*.72;e=l+(e-l)*.72;b=l+(b-l)*.66;
    const t=Math.min(1,l/255),f=k=>{k=Math.min(1,Math.max(0,k/255));return (k*k*(3-2*k)*.55+k*.45)*255};
    d[i]=(f(r)*(.9+t*.1)+17+t*13)*v+g;d[i+1]=(f(e)*.93+18+t*3)*v+g;d[i+2]=(f(b)*.8+24-t*10)*v+g;
  }
  x.putImageData(im,0,0);
  const side=R()<.5?0:w,ly=h*R(),leak=x.createRadialGradient(side,ly,0,side,ly,w*.42);
  leak.addColorStop(0,"rgba(255,120,40,.5)");leak.addColorStop(.45,"rgba(220,60,20,.18)");leak.addColorStop(1,"rgba(0,0,0,0)");
  x.globalCompositeOperation="screen";x.fillStyle=leak;x.fillRect(0,0,w,h);x.globalCompositeOperation="source-over";x.lineCap="round";
  const crack=(ax,ay,bx,by,wide,a)=>{const p=[];for(let i=0;i<=26;i++)p.push([ax+(bx-ax)*i/26+(R()-.5)*5*u,ay+(by-ay)*i/26+(R()-.5)*5*u]);
    for(const [o,col,lw] of [[2*u,`rgba(20,12,5,${a*.6})`,wide*1.7],[0,`rgba(240,228,200,${a})`,wide]]){x.strokeStyle=col;for(let i=0;i<26;i++){if(R()<.16)continue;x.lineWidth=lw*u*(.4+R());x.beginPath();x.moveTo(p[i][0]+o,p[i][1]+o);x.lineTo(p[i+1][0]+o,p[i+1][1]+o);x.stroke()}}};
  const k=.13+R()*.12; // dog-eared corner, plus a fold kept away from the middle where faces are
  R()<.5?crack(0,h*k,w*k,0,2.2,.7):crack(w,h*k,w*(1-k),0,2.2,.7);
  const fy=R()<.5?h*(.07+R()*.1):h*(.8+R()*.1);crack(0,fy,w,fy+(R()-.5)*h*.06,1,.26);
  for(let i=0;i<8;i++){const a=R()*6.3,l=(20+R()*120)*u,sx=R()*w,sy=R()*h;x.strokeStyle=`rgba(245,235,210,${.1+R()*.25})`;x.lineWidth=(.4+R()*.8)*u;x.beginPath();x.moveTo(sx,sy);x.quadraticCurveTo(sx+Math.cos(a)*l/2+R()*8,sy+Math.sin(a)*l/2,sx+Math.cos(a)*l,sy+Math.sin(a)*l);x.stroke()}
  for(let i=0;i<45;i++){x.fillStyle=R()<.65?`rgba(245,235,210,${R()*.5})`:`rgba(25,15,8,${R()*.5})`;x.beginPath();x.arc(R()*w,R()*h,(.5+R()*R()*3)*u,0,7);x.fill()}
  for(let i=0;i<420;i++){const e=R()*4|0,q=R(),z=(.4+R()**4*2)*u;x.fillStyle=`rgba(226,212,178,${.25+R()*.55})`;x.beginPath();x.arc(e<2?q*w:e===2?0:w,e<2?(e?h:0):q*h,z,0,7);x.fill()}
}
const MAXPHOTO=380000,photoCount=()=>new Set(JSON.stringify(S).match(/"(?:p|local)\/[a-z0-9]+"/g)||[]).size;
function picker(label,multiple,done,cls="btn own"){
  const f=make("input",{type:"file",accept:"image/*",multiple});
  f.onchange=async()=>{
    for(const file of f.files)try{
      const b=await createImageBitmap(file),k=Math.min(1,1000/Math.max(b.width,b.height)),c=make("canvas",{width:b.width*k,height:b.height*k});
      c.getContext("2d").drawImage(b,0,0,c.width,c.height);ageIt(c);
      let q=.82,blob;do{blob=await new Promise(r=>c.toBlob(r,"image/webp",q));if(blob.type!=="image/webp")blob=await new Promise(r=>c.toBlob(r,"image/jpeg",q));q-=.15}while(blob.size>MAXPHOTO&&q>.2);
      if(photoCount()>=40){say("A journal can hold 40 photos. Peel one off first.");break}
      const path="local/"+uid();files[path]={url:URL.createObjectURL(blob),blob,fresh:true};done(path);
    }catch{say("Couldn't read "+file.name)}
    changed();redraw();
  };
  return make("label",{className:cls},label,f);
}
/* one pop-up form for everything that gets added or edited */
function ask(title,fields,done,remove){
  const box=$("form"),els={};
  const rows=fields.map(([k,label,val,type])=>{
    if(type?.swatches)return make("label",{},label,els[k]=swatches(val));
    const e=type?.list?make("input",{value:val}):type==="long"?make("textarea",{value:val}):Array.isArray(type)?make("select",{},...type.map(o=>make("option",{value:o[0],textContent:o[1]}))):make("input",{type:type||"text",value:val});
    if(Array.isArray(type))e.value=val;if(type?.list){e.setAttribute("list","opts-"+k);return els[k]=e,make("label",{},label,e,make("datalist",{id:"opts-"+k},...type.list.map(value=>make("option",{value}))))}if(type==="number"){e.min=0;e.step="any"}
    els[k]=e;return make("label",{},label,e);
  });
  const ok=()=>{const v=Object.fromEntries(Object.entries(els).map(([k,e])=>[k,e.value.trim()]));
    if(!v[fields[0][0]]&&!fields[0][4]){els[fields[0][0]].focus();return}box.close();done(v);changed()};
  box.onkeydown=e=>{if(e.key==="Enter"&&e.target.tagName==="INPUT"){e.preventDefault();ok()}};
  box.replaceChildren(make("h3",{textContent:title}),...rows,make("div",{className:"acts"},btn("done",ok),btn("cancel",()=>box.close()),
    remove&&btn("throw away",()=>{box.close();remove()},"link")));
  box.showModal();els[fields[0][0]].focus();
}
const COVERS=["brown","black","green","red","navy","grey","sand"];
function swatches(val){
  const box=make("div",{className:"swatches",value:val});
  box.append(...COVERS.map(c=>{const b=btn("",()=>{box.value=c;document.body.dataset.cover=c;[...box.children].forEach(x=>x.ariaPressed=x===b)},"");b.ariaPressed=c===val;b.append(Object.assign(make("i"),{}),c);b.firstChild.dataset.cover=c;return b}));return box;
}
function coverForm(){
  ask("The cover",[["label","Name on the label",S.label,"text",true],["sub","Small line under it",S.sub],["cover","Leather",S.cover,{swatches:true}]],v=>{S.label=v.label.slice(0,40);S.sub=v.sub.slice(0,60);S.cover=v.cover;cover()});
  $("form").addEventListener("close",cover,{once:true});
}

/* ---- pages: every spread is a [left, right] pair of node lists ---- */
function hd(k,tag="h1"){ // a page header the owner can reword; empty puts the normal one back
  const now=S.heads[k]||k;if(!editing)return make(tag,{textContent:now});
  return make(tag,{className:"hd"},make("input",{value:now,placeholder:k,maxLength:40,ariaLabel:`Header: ${k}`,title:"Click to rename",oninput:e=>{const v=e.target.value.trim();if(v&&v!==k)S.heads[k]=v;else delete S.heads[k];changed()},onblur:e=>{if(!e.target.value.trim())e.target.value=k}}));
}
/* ---- theme song: YouTube on the little TV, SoundCloud and Spotify in the radio. Nothing loads until someone presses play. ---- */
function songOf(v){ // only these three sites, and only the video or track itself, are ever put on the page
  v=String(v??"").slice(0,2000).replace(/spotify:(track|playlist|album):(?=\w{22}\b)/,"https://open.spotify.com/$1/");
  const m=v.match(/(?:https?:\/\/)?(?:[\w-]+\.)*(?:youtube(?:-nocookie)?\.com|youtu\.be|soundcloud\.com|open\.spotify\.com)\/[^\s"'<>]+/i);if(!m)return null;
  let u;try{u=new URL(/^https?:/i.test(m[0])?m[0]:"https://"+m[0])}catch{return null}
  const host=u.hostname.replace(/^(www|m|music)\./,""),p=u.pathname.split("/").filter(Boolean);
  if(host==="open.spotify.com"){const i=p.findIndex(x=>/^(track|playlist|album)$/.test(x)),t=p[i+1]||"";return i>=0&&i<2&&/^[A-Za-z0-9]{22}$/.test(t)?{on:"radio",id:p[i]+"/"+t,spotify:true,link:`https://open.spotify.com/${p[i]}/${t}`}:null}
  if(host==="soundcloud.com"){
    const set=p[1]==="sets",n=set?3:2,ok=p.slice(0,n+1).every(x=>/^[\w-]{1,200}$/.test(x));
    if(!ok||p.length<n||/^(discover|search|you|stream|charts|feed|upload|settings|messages|pages|terms-of-use)$/.test(p[0])||(!set&&/^(tracks|likes|reposts|albums|popular-tracks|followers|following|comments)$/.test(p[1])))return null;
    return {on:"radio",link:"https://soundcloud.com/"+p.slice(0,/^s-\w+$/.test(p[n]||"")?n+1:n).join("/")};
  }
  const id=host==="youtu.be"?p[0]:/^youtube(-nocookie)?\.com$/.test(host)?(p[0]==="watch"?u.searchParams.get("v"):/^(shorts|embed|live|v)$/.test(p[0])?p[1]:""):"";
  return /^[\w-]{11}$/.test(id||"")?{on:"tv",id,link:"https://www.youtube.com/watch?v="+id}:null;
}
const player=(src,title)=>make("iframe",{src,title,allow:"autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture",allowFullscreen:true,referrerPolicy:"strict-origin-when-cross-origin"});
const desk=matchMedia("(min-width:1021px) and (hover:hover) and (pointer:fine)");
let radio="",kind="",tuned=0; // what's playing. Its player sits above the book, so turning a page doesn't cut it off
function airOn(g){
  airOff();radio=g.link;kind=g.on;const tv=kind==="tv";
  $("air").replaceChildren(tv?player(`https://www.youtube-nocookie.com/embed/${g.id}?autoplay=1&playsinline=1&rel=0`,"YouTube player")
    :g.spotify?player(`https://open.spotify.com/embed/${g.id}?utm_source=generator`,"Spotify player")
    :player("https://w.soundcloud.com/player/?url="+encodeURIComponent(g.link)+"&auto_play=true&visual=false&show_comments=false&show_reposts=false&show_teaser=false&hide_related=true&buying=false&sharing=false&download=false&color=%23862817","SoundCloud player"));
  $("air").deep=g.spotify?152:166;$("soundBtn").classList.add("on");$("radioOff").textContent=`turn the ${tv?"TV":"radio"} off`;$("radioOff").hidden=false;follow();
}
function airOff(){
  cancelAnimationFrame(tuned);if(!radio)return;radio=kind="";const a=$("air");a.replaceChildren();a.className="";a.at="";a.inert=true;$("mini").hidden=true;$("soundBtn").classList.remove("on");$("radioOff").hidden=true;
  for(const s of new Set([...$("leaves").querySelectorAll(".set"),...spreads.flatMap(p=>p.x.flat()).filter(n=>n?.classList?.contains("set"))]))s.reset();
}
function follow(){ // keeps the player in the drawn set's window. On other pages the radio is tucked away and the TV moves to the corner, still in view
  tuned=requestAnimationFrame(follow);const a=$("air"),f=a.firstChild,tv=kind==="tv",h=!finish&&!document.body.classList.contains("closed")&&$("leaves").querySelector(".set .hole");
  let r=h&&h.getBoundingClientRect(),c=h&&h.closest(".in").getBoundingClientRect(),seen=!!r&&r.width>0&&Math.min(r.bottom,c.bottom)-Math.max(r.top,c.top)>(tv?r.height*.6:4);
  const mini=tv&&!seen;if(mini&&!desk.matches)return airOff();
  if($("mini").hidden===mini){$("mini").hidden=!mini;if(mini)miniTo()}
  a.classList.toggle("mini",mini);if(mini){r=$("mini").querySelector(".hole").getBoundingClientRect();c=r}
  const show=seen||mini;if(a.classList.contains("seen")!==show||a.inert===show){a.classList.toggle("seen",show);a.inert=!show}
  if(!show)return;const k=tv?1:r.height/a.deep,css=`left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;clip-path:inset(${Math.max(0,c.top-r.top)}px 0 ${Math.max(0,r.bottom-c.bottom)}px 0 round 7px)`;
  if(a.at!==css){a.at=css;a.style.cssText=css;f.style.cssText=`width:${r.width/k}px;height:${r.height/k}px;transform:scale(${k})`}
}
let miniAt=null; // where the small TV was last dragged to
function miniTo(x,y){
  const m=$("mini"),w=m.offsetWidth,h=m.offsetHeight;if(x!==undefined)miniAt=[x,y];const [l,t]=miniAt||[innerWidth,innerHeight-50-h];
  m.style.left=Math.max(6,Math.min(l,innerWidth-w-10))+"px";m.style.top=Math.max(6,Math.min(t,innerHeight-h-6))+"px";
}
$("mini").onpointerdown=e=>{if(e.target.closest("button"))return;e.preventDefault();const m=$("mini"),r=m.getBoundingClientRect(),dx=e.clientX-r.left,dy=e.clientY-r.top;m.setPointerCapture(e.pointerId);
  $("air").style.pointerEvents="none";m.onpointermove=q=>miniTo(q.clientX-dx,q.clientY-dy);m.onpointerup=m.onpointercancel=()=>{m.onpointermove=m.onpointerup=m.onpointercancel=null}};
$("miniOff").onclick=airOff;
addEventListener("resize",()=>$("mini").hidden||miniTo());
const tvOff=()=>{for(const s of $("leaves").querySelectorAll(".set.tv.playing"))if(s.querySelector("iframe"))s.reset()}; // phones: the TV plays right on the page, and stops with it
function songForm(problem,was){
  ask("My song",[["link",problem||"Paste a YouTube, SoundCloud or Spotify link",was??S.song]],v=>{
    const s=songOf(v.link);
    if(!s)return songForm(/on\.soundcloud\.com|spotify\.link/i.test(v.link)?"That's a short link. Open it in a browser, then copy the long one from the top:":"That's not a link to a YouTube, SoundCloud or Spotify song. Try another:",v.link);
    airOff();S.song=s.link;redraw()},S.song&&(()=>act("Song removed.",()=>{airOff();S.song=""})));
  $("form").querySelector("label").after(make("ul",{className:"notes"},...["YouTube: some songs are blocked on other sites and show up blank, so press play to test yours. It can show ads unless you have an adblocker. On phones it stops when you flip the page.",
    "SoundCloud: keeps playing when you flip pages.","Spotify playlists work too. Make the playlist public first, and it plays one song after another.","Spotify: people who aren't logged in to Spotify only hear a 30 second preview. Needs a second press on the player to start."].map(t=>make("li",{textContent:t}))));
}
function songSpot(){
  const g=songOf(S.song);if(!g)return editing?[hd("My song","h2"),btn("+ add a song",()=>songForm(),"btn addsong")]:[];
  const hole=make("div",{className:"hole"}),set=make("div",{className:"set "+g.on},make("div",{className:"frame"}),hole);
  const play=btn("",()=>{airOff();
    if(g.on==="tv"&&!desk.matches){set.classList.add("playing");hole.replaceChildren(player(`https://www.youtube-nocookie.com/embed/${g.id}?autoplay=1&playsinline=1&rel=0`,"YouTube player"))}
    else{airOn(g);set.tune()}},"playbtn",{ariaLabel:"Play my song"});
  set.reset=()=>{set.classList.remove("playing");hole.replaceChildren(play)};
  set.tune=()=>{set.classList.add("playing");hole.replaceChildren(make("span",{className:"tuning",textContent:"tuning in..."}))};
  if(radio===g.link)set.tune();else set.reset();
  return [hd("My song","h2"),set,g.on==="tv"&&make("p",{className:"notv"},"Blank screen? ",make("a",{href:g.link,target:"_blank",rel:"noopener noreferrer",textContent:"Open it on YouTube ↗"})),editing&&btn("change song",()=>songForm(),"link addsong")];
}
/* core stats, counted the way ATF9 does it: everything starts at 8, 15 is the most, and the higher you go the more a point costs */
const STATS=["Strength","Dexterity","Constitution","Intelligence","Wisdom","Charisma"],COST=[0,1,2,3,4,5,7,9],POINTS=27,spent=()=>S.stats.reduce((a,v)=>a+COST[v-8],0);
// seven little boxes drawn by hand, no two alike; spending points shades them in with the pen
const statBox=(r,c)=>{const j=(n,k=1.1)=>Math.round(Math.sin(r*31+c*17+n*7.3)*k*10)/10;let z=`M${5+j(1)} ${9+j(2)}`;for(let y=0;y<8;y++)z+=`L${y%2?5+j(y):27+j(y+9)} ${7+y*2.7+j(y+20,.8)}`;
  return pict("0 0 32 32",`<path class="edge" d="M${4+j(3)} ${4+j(4)}Q16 ${3+j(5)} ${28+j(6)} ${4+j(7)}Q${29+j(8,1)} 16 ${28+j(9)} ${28+j(10)}Q16 ${29+j(11,1)} ${4+j(12)} ${28+j(13)}Q${3+j(14,1)} 16 ${4+j(3)} ${3+j(15)}"/><path class="scrib" d="${z}"/>`,"sbox")};
function statPage(){
  const left=make("b",{className:"points"}),tally=()=>{const n=spent();left.textContent=editing?`${POINTS-n} of ${POINTS} points left`:`${n} of ${POINTS} points used`;left.classList.toggle("done",n===POINTS)};
  const rows=STATS.map((name,i)=>{
    const val=make("b"),mod=make("small"),boxes=COST.slice(1).map((_,c)=>statBox(i,c)),now=()=>{const v=S.stats[i],m=Math.floor((v-10)/2);val.textContent=v;mod.textContent=(m<0?"−":"+")+Math.abs(m);boxes.forEach((b,c)=>b.classList.toggle("on",c<v-8))};
    const bar=editing&&make("input",{type:"range",min:8,max:15,step:1,value:S.stats[i],ariaLabel:S.heads[name]||name});
    if(bar)bar.oninput=()=>{const free=POINTS-spent()+COST[S.stats[i]-8];let v=+bar.value;while(COST[v-8]>free)v--;bar.value=v;if(v!==S.stats[i]){S.stats[i]=v;changed()}now();tally()};
    now();return make("div",{className:"stat"},hd(name,"h3"),make("div",{className:"boxes"},...boxes,bar),make("div",{className:"sval"},val,mod))});
  tally();return [make("div",{className:"head"},hd("Core stats"),left),...rows,editing&&make("p",{className:"fine",textContent:"Tap or drag across the boxes. The last two cost double."})];
}
const TRAITS=[["good","Positive traits",2,"positive"],["bad","Negative traits",2,"negative"],["mid","Neutral traits",3,"neutral"]];
function traitPage(){
  const form=(k,word,x)=>ask(x?"Change trait":`New ${word} trait`,[["name","Trait",x?.name||""],["note","What it means (optional)",x?.note||"","long"]],v=>{if(x)Object.assign(x,v);else S.traits.push({id:uid(),k,...v});redraw()},x&&(()=>act("Trait removed.",()=>S.traits.splice(S.traits.indexOf(x),1))));
  return [hd("Traits"),...TRAITS.flatMap(([k,title,max,word])=>{const own=S.traits.filter(x=>x.k===k);if(!own.length&&!editing)return [];
    return [make("div",{className:"traithead "+k},hd(title,"h3"),editing&&make("small",{textContent:`${own.length} of ${max}`})),
      ...own.map(x=>make("div",{className:"trait "+k},make("div",{},make("b",{className:"nm",textContent:x.name}),x.note&&make("span",{className:"sub",textContent:x.note})),editing&&btn("change",()=>form(k,word,x),"link",{ariaLabel:"Change "+x.name}))),
      editing&&own.length<max&&btn(`+ add ${word} trait`,()=>form(k,word),"link")]}),
    ...(editing||S.moral?[make("div",{className:"traithead"},hd("Moral alignment","h3")),editing?make("input",{className:"moral",value:S.moral,maxLength:120,placeholder:"write whatever fits...",ariaLabel:"Moral alignment",oninput:e=>{S.moral=e.target.value;changed()}}):make("p",{className:"moral",textContent:S.moral})]:[])];
}
function mePages(){
  const photo=make("figure",{className:"snap"},S.main?picture(S.main,S.fields[0].v):make("div",{className:"empty",textContent:"no photo yet"}));
  const rows=S.fields.map(f=>make("div",{},
    make("dt",{},editing?make("input",{value:f.k,ariaLabel:"Label",oninput:e=>{f.k=e.target.value;changed()}}):f.k),
    make("dd",{},editing?make("input",{value:f.v,placeholder:"...",ariaLabel:f.k,oninput:e=>{f.v=e.target.value;changed();cover()}}):f.v||"..."),
    editing&&f!==S.fields[0]&&btn("×",()=>act("Line removed.",()=>S.fields.splice(S.fields.indexOf(f),1)),"link",{ariaLabel:"Remove "+f.k})));
  return [[[hd("Who I am","h1"),photo,picker(S.main?"change photo":"tape in a photo",false,p=>S.main=p,"link own"),make("dl",{className:"fields"},...rows),
     editing&&btn("+ add a line",()=>{S.fields.push({k:"New line",v:""});changed();redraw()},"link")],
    [hd("About me","h1"),text(S,"about","a little about myself..."),hd("If you find this book","h2"),text(S,"found","bring it back to..."),...songSpot()]],
    ...(editing||spent()||S.traits.length||S.moral?[[statPage(),traitPage()]]:[])];
}
const STATES=[["Fresh","Fresh"],["Healing","Healing"],["Scar","Scar"],["Permanent","Permanent"]];
function injuryPages(){
  const form=h=>ask(h?"Change injury":"New injury",[["t","What's hurt?",h?.t||""],["how","How did it happen?",h?.how||"","long"],["d","When?",h?.d??S.today],["state","How is it now?",h?.state||"Fresh",STATES]],
    v=>{if(h)Object.assign(h,v);else S.injuries.unshift({id:uid(),...v});redraw()},h&&(()=>act("Injury removed.",()=>S.injuries.splice(S.injuries.indexOf(h),1))));
  const list=(hs,none)=>hs.length?make("ul",{className:"list"},...hs.map(h=>make("li",{className:"ev hurt"},make("b",{textContent:h.t}),make("span",{className:"tag t-"+h.state.toLowerCase(),textContent:h.state}),
    (h.d||h.how)&&make("small",{textContent:[h.d,h.how].filter(Boolean).join(": ")}),editing&&make("div",{className:"acts2"},btn("change",()=>form(h),"link"))))):make("p",{className:"faint",textContent:none});
  const open=S.injuries.filter(h=>/Fresh|Healing/.test(h.state)),old=S.injuries.filter(h=>!/Fresh|Healing/.test(h.state));
  return [[[make("div",{className:"head"},hd("Injuries","h1"),editing&&btn("+ add injury",()=>form())),list(open,"Nothing bleeding, for now.")],
    [hd("Old scars","h1"),list(old,"No scars yet.")]]];
}
const TRUST=["Trust with my life","Friend","Not sure yet","Don't trust","Shoot on sight","Dead"].map(t=>[t,t]);
function peoplePages(){
  const form=q=>ask(q?"Change person":"Someone new",[["name","Name",q?.name||""],["trust","Do I trust them?",q?.trust||"Not sure yet",TRUST],["met","Where or when we met",q?.met||""],["debt","Who owes who? (optional)",q?.debt||""],["note","What I think of them",q?.note||"","long"]],
    v=>{if(q)Object.assign(q,v);else S.people.unshift({id:uid(),src:"",...v});redraw()},q&&(()=>act(q.name+" removed.",()=>S.people.splice(S.people.indexOf(q),1))));
  return pair(chunk(S.people,2).map((c,i)=>[make("div",{className:"head"},hd("People","h1"),!i&&editing&&btn("+ new person",()=>form())),
    ...(c.length?c.map(q=>make("article",{className:"who"},
      make("div",{},make("figure",{className:"snap"},q.src?picture(q.src,q.name):make("div",{className:"empty",textContent:"no photo"})),picker(q.src?"change photo":"tape in photo",false,x=>q.src=x,"link own")),
      make("div",{className:"ev"},make("h2",{textContent:q.name}),make("span",{className:"stamp k"+TRUST.findIndex(t=>t[0]===q.trust),textContent:q.trust}),
        q.met&&make("small",{textContent:"Met: "+q.met}),q.debt&&make("small",{textContent:"Debts: "+q.debt}),q.note&&make("div",{className:"text",textContent:q.note}),editing&&btn("change",()=>form(q),"link")))):[make("p",{className:"faint",textContent:"Nobody in here yet."})])]));
}
/* ---- loadout ---- */
const SLOT=[["main","Main gun"],["secondary","Secondary"],["tertiary","Tertiary"],["extra","Extra gun"]];
const CAL=["5.56x45mm","7.62x39mm","7.62x51mm","5.45x39mm",".308 Win",".30-06",".22 LR","9mm",".45 ACP",".357 Magnum",".44 Magnum","12 gauge","20 gauge"];
const CONDS=[["","not set"],["Pristine","Pristine"],["Good","Good"],["Worn","Worn"],["Poor","Poor"]];
const cond=o=>o.cond?make("span",{className:"cond c-"+o.cond.toLowerCase(),textContent:o.cond}):null;
const whole=(v,lo,hi)=>Math.min(hi,Math.max(lo,Math.round(+v)||0));
const key=t=>(t||"ammo").toLowerCase().replace(/\s+/g,"").slice(0,60),loose=g=>S.ammo[key(g.ammo)]||0; // guns of one calibre share their extra rounds
const setLoose=(g,n)=>{S.ammo[key(g.ammo)]=Math.min(99999,Math.max(0,n))};
const pict=(box,html,cls)=>{const s=sv("svg",{viewBox:box,class:cls,"aria-hidden":"true"});s.innerHTML=html;return s};
const BRASS='<defs><linearGradient id="br" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#f0cf7c"/><stop offset=".5" stop-color="#b98a35"/><stop offset="1" stop-color="#6e4c17"/></linearGradient><linearGradient id="st"><stop stop-color="#55524b"/><stop offset=".3" stop-color="#34322d"/><stop offset="1" stop-color="#191815"/></linearGradient></defs>';
function magPic(n,cap,pistol){ // one row of brass per few rounds; long rifle mags curve, handgun mags are straight and slim
  const rows=Math.min(cap,pistol?11:14),lit=n?Math.max(1,Math.round(n/cap*rows)):0,curve=!pistol&&cap>=18?9:0,H=86,step=(H-14)/rows,x=y=>pistol?y*.07:curve*(y/H)**2;
  let o=BRASS+(pistol?'<path d="M9 2H32L38 86H15z" fill="url(#st)" stroke="#0e0d0b" stroke-width="2"/><path d="M12 86H41V94H12z" fill="#2b2925" stroke="#0e0d0b" stroke-width="2"/>'
    :`<path d="M4 2H35Q${35+curve*.15} 50 ${35+curve} ${H+4}L${3+curve} ${H+7}Q${4+curve*.15} 50 4 2z" fill="url(#st)" stroke="#0e0d0b" stroke-width="2"/>`);
  for(let i=0;i<rows;i++){const y=6+i*step,on=i>=rows-lit,q=x(y),h=Math.min(step*.78,7);
    o+=`<path d="${pistol?`M${13+q} ${y}h8q7 0 7 ${h/2}q0 ${h/2} -7 ${h/2}h-8z`:`M${9+q} ${y}h13l8 ${h/2}l-8 ${h/2}h-13z`}" fill="${on?"url(#br)":"#0d0c0a"}" ${on?'stroke="#4a3410" stroke-width=".5"':""}/>`}
  return pict("0 0 48 98",o,"magpic");
}
function roundsPic(n,cap){
  const c=Math.min(cap,24),lit=n?Math.max(1,Math.round(n/cap*c)):0;let o=BRASS;
  for(let i=0;i<c;i++){const x=(i%12)*13+2,y=(i/12|0)*36+2;o+=`<path d="M${x} ${y+32}v-20q1-9 5-11q4 2 5 11v20z" fill="${i<lit?"url(#br)":"none"}" stroke="${i<lit?"#4a3410":"#2a201566"}" stroke-width="1.3" ${i<lit?"":'stroke-dasharray="3 2"'}/>`}
  return pict(`0 0 ${Math.min(c,12)*13+2} ${Math.ceil(c/12)*36}`,o,"rounds");
}
function loaderPic(n,cap){ // speedloader seen from above
  const c=Math.min(cap,10);let o=BRASS+'<circle cx="25" cy="25" r="23" fill="url(#st)" stroke="#0e0d0b" stroke-width="2"/>';
  for(let i=0;i<c;i++){const a=i/c*6.283-1.57,x=25+Math.cos(a)*14.5,y=25+Math.sin(a)*14.5,on=i<Math.ceil(n/cap*c);o+=`<circle cx="${x}" cy="${y}" r="${c>6?4.6:6}" fill="${on?"url(#br)":"#0d0c0a"}" stroke="#4a3410"/>${on?`<circle cx="${x}" cy="${y}" r="2" fill="#8a6122"/>`:""}`}
  return pict("0 0 50 50",o+'<circle cx="25" cy="25" r="5" fill="#77725f"/>',"loaderpic");
}
const FEED=[["mag","Rifle magazines"],["pmag","Handgun magazines"],["speed","Revolver with speedloaders"],["hand","By hand, one at a time"]];
const SMALL=/9 ?mm|9x1|\.45|\.44|\.357|\.38|\.40|\.22|\.50 ?ae|10 ?mm|\.32|7\.62x25/i,spareWord=g=>g.feed==="speed"?"speedloader":"magazine";
const feedGuess=g=>/revolver|magnum|\.44|\.357/i.test(g.name+" "+g.ammo)?"speed":/gauge|shotgun/i.test(g.name+" "+g.ammo)?"hand":SMALL.test(g.ammo)?"pmag":"mag";
function resize(g,cap){const n=whole(cap,1,300),over=g.mags.reduce((a,m)=>a+Math.max(0,m-n),0);g.mags=g.mags.map(m=>Math.min(m,n));g.cap=n;if(over)setLoose(g,loose(g)+over)} // rounds that no longer fit become extra rounds
function gunForm(g,slot){
  ask(g?"Change gun":"New gun",[["name","Gun",g?.name||""],["slot","Carried as",g?.slot||slot,SLOT],["cond","Condition",g?.cond||"",CONDS],["ammo","Ammunition type",g?.ammo||"",{list:CAL}],["feed","How it loads",g?.feed||"mag",FEED],["cap","Max rounds in each magazine, or the cylinder (0 hides all this)",g?g.cap:30,"number"],["count","Spare magazines or speedloaders",g?g.spare:3,"number"],["note","Scope, attachments, notes (optional)",g?.note||""]],v=>{
    const count=v.feed==="hand"?0:whole(v.count,0,30),cap=whole(v.cap,0,300);delete v.count;delete v.cap;
    const was=g?.slot,sit=v.slot!=="extra"&&S.guns.find(o=>o!==g&&o.slot===v.slot);if(sit)sit.slot=was||"extra"; // trade places
    if(!g||!g.mags.length||!cap){if(!g){g={id:uid(),src:""};S.guns.push(g)}Object.assign(g,v,{cap,at:0,mags:cap?Array(count+1).fill(cap):[]})}
    else{
      const spill=[];if(v.feed!==g.feed){const now=g.mags[g.at]||0;g.mags.splice(g.at,1);g.mags.unshift(now);g.at=0}
      while(g.mags.length>count+1){let i=g.mags.length-1;if(i===g.at)i--;spill.push(...g.mags.splice(i,1));if(i<g.at)g.at--}
      Object.assign(g,v);if(spill.length)setLoose(g,loose(g)+spill.reduce((a,b)=>a+b,0));
      while(g.mags.length<count+1)g.mags.push(0);resize(g,cap)}
    g.spare=Math.max(0,g.mags.length-1);redraw()},g&&(()=>act("Dropped "+g.name+".",()=>S.guns.splice(S.guns.indexOf(g),1))));
  const f=$("form"),sel=f.querySelectorAll("select")[2],am=f.querySelector("input[list]");if(!g)am.onchange=()=>{sel.value=feedGuess({name:"",ammo:am.value})};
}
function casing(e,n){
  if(calm.matches||!e.clientX)return;
  for(let i=0;i<n;i++){const c=make("i",{className:"casing"});c.style.left=e.clientX+"px";c.style.top=e.clientY+"px";body.append(c);const X=50+Math.random()*90,Y=60+Math.random()*50;
    c.animate([{transform:"rotate(0)"},{transform:`translate(${X*.6}px,${-Y}px) rotate(400deg)`,offset:.4,easing:"ease-in"},{transform:`translate(${X}px,140px) rotate(950deg)`,opacity:0}],{duration:620,delay:i*70,fill:"both",easing:"ease-out"}).onfinish=()=>c.remove()}
}
const shots={},SHOT_LEVEL=.2,shotFile=g=>g.feed==="speed"||g.feed==="pmag"||SMALL.test(g.ammo)?"sounds/pistol.mp3":"sounds/rifle.mp3";
const loadShot=u=>shots[u]??=fetch(u).then(r=>{if(!r.ok)throw 0;return r.arrayBuffer()}).then(b=>ac.decodeAudioData(b)).catch(e=>{delete shots[u];throw e});
async function bang(g,k){
  if(!sound())return;try{const b=await loadShot(shotFile(g));for(let i=0;i<k;i++){const s=ac.createBufferSource(),v=ac.createGain();s.buffer=b;v.gain.value=SHOT_LEVEL;s.connect(v).connect(bus);s.start(ac.currentTime+i*.11)}}catch{}
}
function gunCard(g){
  const armed=g.mags.length>0,now=g.mags[g.at]??0,total=g.mags.reduce((a,b)=>a+b,0)+loose(g),hand=g.feed==="hand",speed=g.feed==="speed",type=g.ammo||"ammo",word=spareWord(g);
  const fire=(e,n)=>{if(!now){say(`*click* ${g.name} is empty.`);return}const k=Math.min(n,now);g.mags[g.at]-=k;bang(g,k);if(!speed)casing(e,k);
    if(!calm.matches)$("book").animate([{translate:"0 0"},{translate:`${4*k}px -3px`},{translate:"-2px 1px"},{translate:"0 0"}],130+k*60);changed();redraw()};
  const reload=()=>{
    if(now>=g.cap)return say("Already full.");let b=-1;g.mags.forEach((m,i)=>{if(i!==g.at&&m>(g.mags[b]??0))b=i});
    if(speed&&b>=0&&g.mags[b]>now){setLoose(g,loose(g)+now);g.mags[g.at]=g.mags[b];g.mags[b]=0;changed();redraw();return}
    if(!hand&&!speed){if(b<0||g.mags[b]<=now)return say("No fuller magazine left. Fill them first.");g.at=b;changed();redraw();return}
    const k=Math.min(g.cap-now,loose(g));if(!k)return say(`No extra ${type} left.`);g.mags[g.at]+=k;setLoose(g,loose(g)-k);changed();redraw()};
  const fillMags=()=>{let l=loose(g);const skip=i=>speed&&i===g.at;if(!l)return say(`No extra ${type} to fill them with. Tap "extra rounds" to add some.`);if(g.mags.every((m,i)=>skip(i)||m>=g.cap))return say("They're all full.");
    act("Filled from your extra rounds.",()=>{g.mags=g.mags.map((m,i)=>{if(skip(i))return m;const k=Math.min(g.cap-m,l);l-=k;return m+k});setLoose(g,l)})};
  const magForm=i=>ask(word[0].toUpperCase()+word.slice(1),[["n",`Rounds in it (holds ${g.cap})`,g.mags[i],"number"]],v=>{g.mags[i]=whole(v.n,0,g.cap);redraw()},i!==g.at&&(()=>act(word[0].toUpperCase()+word.slice(1)+" dropped.",()=>{g.mags.splice(i,1);if(g.at>i)g.at--;g.spare=g.mags.length-1})));
  const looseForm=()=>ask("Extra rounds",[["n",`Loose ${type}, shared by every gun that uses it`,loose(g),"number"]],v=>{setLoose(g,whole(v.n,0,99999));redraw()});
  const spare=(m,i)=>{const e=make(editing?"button":"div",{className:"mag"+(i===g.at?" loaded":"")},speed?loaderPic(m,g.cap):magPic(m,g.cap,g.feed==="pmag"),make("span",{textContent:String(m)}));e.setAttribute("aria-label",`${word}, ${m} rounds`+(i===g.at?", loaded":""));if(editing){e.type="button";e.onclick=()=>magForm(i)}else e.setAttribute("role","img");return e};
  if(ac&&armed)loadShot(shotFile(g)).catch(()=>{}); // ready before the first shot
  return make("article",{className:"gun"},
    make("div",{className:"head"},make("h2",{textContent:SLOT.find(s=>s[0]===g.slot)[1]}),make("div",{className:"marks"},cond(g),g.ammo&&make("span",{className:"cal",textContent:g.ammo}))),
    make("div",{className:"gunrow"},g.src&&make("figure",{className:"snap"},picture(g.src,g.name)),
      make("div",{className:"gunmain"},make("b",{className:"gname",textContent:g.name}),armed&&make("div",{className:"count"+(now?now<=g.cap*.25?" low":"":" out")},make("b",{textContent:String(now)}),` / ${g.cap}`),armed&&make("small",{className:"gnote",textContent:`${total} rounds in total`}),g.note&&make("small",{className:"gnote",textContent:g.note}))),
    armed&&(speed||hand)&&roundsPic(now,g.cap),
    armed&&!hand&&make("div",{className:"mags"},...g.mags.map((m,i)=>speed&&i===g.at?null:spare(m,i)),editing&&g.mags.length<31&&btn(speed?"+ speedloader":"+ mag",()=>{g.mags.push(0);g.spare=g.mags.length-1;changed();redraw()},"link")),
    editing&&armed&&make("div",{className:"acts2"},btn("fire",e=>fire(e,1),"btn sm"),g.feed==="mag"&&btn("burst ×3",e=>fire(e,3),"btn sm"),btn("reload",reload,"btn sm"),!hand&&btn(speed?"fill loaders":"fill mags",fillMags,"btn sm")),
    make("div",{className:"acts2 under"},armed&&(editing?btn(`extra rounds: ${loose(g)}`,looseForm,"link"):make("span",{textContent:`extra rounds: ${loose(g)}`})),editing&&btn(armed?"change gun":"change gun / add magazines",()=>gunForm(g),"link"),picker(g.src?"change photo":"tape in photo",false,x=>g.src=x,"link own")));
}
function loadoutPages(){
  const slot=k=>{const g=S.guns.find(g=>g.slot===k);return g?gunCard(g):make("article",{className:"gun none"},make("h2",{textContent:SLOT.find(s=>s[0]===k)[1]}),editing?btn("+ add "+SLOT.find(s=>s[0]===k)[1].toLowerCase(),()=>gunForm(null,k)):make("p",{className:"faint",textContent:"Nothing carried here."}))};
  const wear=(k,label)=>{const w=S.wear[k];return make("article",{className:"wear"},make("h2",{textContent:label}),w.src&&make("figure",{className:"snap"},picture(w.src,w.name||label)),make("b",{className:"gname",textContent:w.name||"..."}),cond(w),w.note&&make("small",{className:"gnote",textContent:w.note}),
    editing&&make("div",{className:"acts2"},btn("change",()=>ask(label,[["name","What is it?",w.name],["cond","Condition",w.cond||"",CONDS],["note","Details (optional)",w.note,"long"]],v=>{Object.assign(w,v);redraw()}),"link"),picker(w.src?"change photo":"tape in photo",false,x=>w.src=x,"link own")))};
  const extra=S.guns.filter(g=>g.slot==="extra"),title=(t,more)=>make("div",{className:"head"},hd(t),more);
  const pages=[[title("Loadout"),slot("main"),make("div",{className:"wears"},wear("pack","Main backpack"),wear("clothes","Main clothes"))],[title("Sidearms"),slot("secondary"),slot("tertiary")]];
  if(extra.length||editing)chunk(extra,2).forEach((c,i)=>pages.push([title("Extra guns",!i&&editing&&btn("+ extra gun",()=>gunForm(null,"extra"))),...(c.length?c.map(gunCard):[make("p",{className:"faint",textContent:"No extra guns."})])]));
  return pair(pages);
}
function pair(list){if(phone.matches)return list.map(x=>[x,[]]);const out=[];for(let i=0;i<list.length;i+=2)out.push([list[i],list[i+1]||[]]);return out}
const chunk=(a,n)=>{const o=[];for(let i=0;i<a.length;i+=n)o.push(a.slice(i,i+n));return o.length?o:[[]]};
function lorePages(){
  const list=S.lore.map(l=>[
    editing?make("h1",{},make("input",{value:l.title,placeholder:"page title",ariaLabel:"Page title",style:"width:100%",oninput:e=>{l.title=e.target.value;changed()}})):make("h1",{textContent:l.title}),
    text(l,"text","write this part of the story..."),
    editing&&btn("tear out this page",()=>act("Page torn out.",()=>S.lore.splice(S.lore.indexOf(l),1)),"link")]);
  if(editing)list.push([make("h1",{textContent:"Empty page"}),btn("+ start a new page here",()=>{S.lore.push({id:uid(),title:"",text:""});changed();redraw()})]);
  return pair(list.length?list:[[make("h1",{textContent:"Lore"})]]);
}
function eventPages(){
  const form=e=>ask(e?"Change entry":"New entry",[["t","What happened?",e?.t||"","long"],["d","When? (day or date)",e?.d??S.today],["n","Side note (optional)",e?.n||""]],
    v=>{if(e)Object.assign(e,v);else S.events.unshift({id:uid(),...v});changed();if(!e)go("events");redraw()},e&&(()=>act("Entry torn out.",()=>S.events.splice(S.events.indexOf(e),1))));
  return pair(chunk(S.events,4).map((c,i)=>[make("div",{className:"head"},hd(i?"Events":"What happened"),!i&&editing&&btn("+ new entry",()=>form())),
    c.length?make("ol",{className:"list"},...c.map(e=>make("li",{className:"ev"},e.d&&make("time",{textContent:e.d}),make("div",{className:"text",textContent:e.t}),e.n&&make("small",{textContent:"note: "+e.n}),editing&&btn("change",()=>form(e),"link")))):make("p",{className:"faint",textContent:"Nothing written yet."})]));
}
function photoPages(){
  return pair(chunk(S.photos,2).map((c,i)=>[make("div",{className:"head"},hd(i?"Photos":"Worth keeping"),!i&&picker("+ tape in photos",true,p=>S.photos.unshift({id:uid(),src:p,cap:""}))),
    ...(c.length?c.map(p=>make("figure",{className:"snap"},picture(p.src,p.cap),make("figcaption",{},text(p,"cap","what's the story?"),editing&&btn("peel off",()=>act("Photo peeled off.",()=>S.photos.splice(S.photos.indexOf(p),1)),"link")))):[make("p",{className:"faint",textContent:"Photos of good days and big feats go here."})])]));
}
const money=n=>`H$ ${(+n).toLocaleString("en-US",{maximumFractionDigits:2})}`;
function logUse(t){S.log.unshift({id:uid(),d:S.today,t})}
function itemForm(it){
  ask(it?"Change item":"New item",[["name","Name",it?.name||""],["sec","Section",it?.sec||sec,SECTIONS],["cond","Condition",it?.cond||"",CONDS],["qty","How many",it?.qty??1,"number"],["val","Worth each, in Hydrodollars (optional)",it?.val||"","number"],["note","Note (optional)",it?.note||""]],
    v=>{v.qty=whole(v.qty,1,99999);v.val=Math.max(0,+v.val||0);if(it)Object.assign(it,v);else S.items.push({id:uid(),...v});sec=v.sec;redraw()},
    it&&(()=>act("Threw away "+it.name+".",()=>S.items.splice(S.items.indexOf(it),1))));
}
function bagPages(){
  const amount=make("input",{type:"number",min:0,placeholder:"amount",ariaLabel:"Hydrodollar amount"});
  const cash=sign=>{const n=Math.abs(+amount.value);if(!n){amount.focus();return}
    if(sign<0&&n>S.money){say("You only have "+money(S.money)+".");return}
    act((sign>0?"Got ":"Spent ")+money(n)+".",()=>S.money=Math.min(1e9,Math.round((S.money+sign*n)*100)/100),"coins")};
  const wallet=make("div",{className:"cash"},make("b",{textContent:money(S.money)}),make("span",{textContent:"Hydrodollars"}),editing&&make("div",{className:"cashin"},amount,btn("+ got",()=>cash(1)),btn("− spent",()=>cash(-1))));
  const nav=make("div",{className:"secs"},...SECTIONS.map(([id,name,d])=>{
    const b=btn("",()=>{sec=id;redraw()},"",{data:{sec:id},aria:{current:id===sec}});
    b.innerHTML=`<svg viewBox="0 0 32 32" aria-hidden="true"><path d="${d}"/></svg>`;
    b.append(make("span",{textContent:name}),make("span",{textContent:S.items.filter(i=>i.sec===id).length}));return b}));
  const mine=S.items.filter(i=>i.sec===sec);
  const items=[make("div",{className:"head"},make("h1",{textContent:SECTIONS.find(s=>s[0]===sec)[1]}),editing&&btn("+ add item",()=>itemForm())),
    mine.length?make("ul",{className:"list"},...mine.map(row)):make("p",{className:"faint",textContent:"Nothing in this pocket."}),
    editing&&mine.length&&make("p",{className:"faint",style:"font-size:16px",textContent:"Tap a name to change it. Drag ⠿ onto a section to move it there."})];
  const what=make("input",{placeholder:"what did you eat, drink or use?",ariaLabel:"What was used"});
  const day=make("input",{className:"day",value:S.today,placeholder:"Day 1",ariaLabel:"Day",oninput:e=>{S.today=e.target.value;changed()}});
  const add=()=>{const t=what.value.trim();if(!t){what.focus();return}logUse(t);changed();redraw()};
  what.onkeydown=e=>{if(e.key==="Enter")add()};
  const log=[hd("Eaten, drunk & used","h2"),editing&&make("div",{className:"logadd"},day,what,btn("log",add)),
    S.log.length?make("ul",{className:"list log"},...S.log.map(l=>make("li",{},make("time",{textContent:l.d}),make("span",{textContent:l.t}),editing&&btn("×",()=>act("Log line removed.",()=>S.log.splice(S.log.indexOf(l),1)),"link",{ariaLabel:"Remove log line"})))):make("p",{className:"faint",textContent:"Nothing logged yet."})];
  const guide=make("a",{className:"btn",href:"https://docs.google.com/document/d/1gn6DViWfp3SRnaVt49yTt535231EqaMaZlEe5xI4UwM/edit?usp=sharing",target:"_blank",rel:"noopener noreferrer",textContent:"scavenging guide ↗"});
  const left=[make("div",{className:"head"},hd("My bag","h1"),guide),wallet,nav];
  return phone.matches?[[left,[...items,...log]]]:[[[...left,...log],items]];
}
function row(it){
  const step=n=>{if(it.qty+n<1){act("Out of "+it.name+".",()=>S.items.splice(S.items.indexOf(it),1));return}it.qty+=n;changed();redraw()};
  const use=()=>act(`Logged: ${DID[sec]} ${it.name}.`,()=>{logUse(`${DID[sec]} 1 ${it.name}`);if(--it.qty<1)S.items.splice(S.items.indexOf(it),1)},sec==="medical"?"bandage":/water|drink|bottle|juice|soda|cola|tea|coffee|milk|beer|canteen|whisk|vodka/i.test(it.name)?"drink":"eat");
  const sub=[it.val?money(it.val)+" each":"",it.note].filter(Boolean).join(". ");
  const grip=make("span",{className:"grip own",textContent:"⠿",title:"Drag to another section"});grip.onpointerdown=e=>drag(e,it,grip);
  return make("li",{className:"item"},editing?grip:make("span"),editing?btn(it.name,()=>itemForm(it),"nm"):make("span",{className:"nm",textContent:it.name}),
    make("div",{className:"qty"},cond(it),editing&&btn("−",()=>step(-1),"",{ariaLabel:"One less "+it.name}),make("b",{textContent:"×"+it.qty}),editing&&btn("+",()=>step(1),"",{ariaLabel:"One more "+it.name})),
    sub&&make("div",{className:"sub",textContent:sub}),editing&&USE[sec]&&make("div",{className:"acts2"},btn(USE[sec],use)));
}
function drag(e,it,el){
  e.preventDefault();const g=make("div",{className:"ghost",textContent:it.name});let over=null;document.body.append(g);el.setPointerCapture(e.pointerId);
  const move=m=>{g.style.transform=`translate(${m.clientX+10}px,${m.clientY-46}px) rotate(-3deg)`;
    const hit=document.elementFromPoint(m.clientX,m.clientY)?.closest("[data-sec]")||null;
    if(hit!==over){over?.classList.remove("over");hit?.classList.add("over");over=hit}};
  move(e);el.onpointermove=move;
  el.onpointerup=el.onpointercancel=u=>{g.remove();el.onpointermove=el.onpointerup=el.onpointercancel=null;const to=over?.dataset.sec;over?.classList.remove("over");
    if(u.type==="pointerup"&&to&&to!==it.sec)act(`Moved ${it.name}.`,()=>it.sec=to,"drop")};
}

/* ---- the book ---- */
function build(){
  const makers={me:mePages,loadout:loadoutPages,injuries:injuryPages,lore:lorePages,events:eventPages,people:peoplePages,bag:bagPages,map:mapPages,photos:photoPages};
  spreads=TABS.flatMap(([id,name])=>{const p=makers[id]();return p.map((x,i)=>({id,name,i,n:p.length,x}))});
  at=Math.min(at,spreads.length-1);
}
const sheet=(side,nodes)=>make("div",{className:"pg "+side},make("div",{className:"in"},...nodes));
function sheets(){ // phone: both halves become one sheet
  const [l,r]=spreads[at].x;return phone.matches?[null,sheet("R",[...l,...r])]:[sheet("L",l),sheet("R",r)];
}
let L=null,R=null,finish=null;
function place(){$("leaves").replaceChildren(...[L,R].filter(Boolean));status();if(spreads[at]?.id==="map")mapPaint()}
function status(){
  const s=spreads[at];[...$("tabs").children].forEach((b,i)=>TABS[i]&&b.setAttribute("aria-current",TABS[i][0]===s.id));
  $("where").textContent=phone.matches?`${s.i+1}/${s.n}`:s.n>1?`${s.name} ${s.i+1} of ${s.n}`:s.name;$("prev").disabled=at===0;$("next").disabled=at===spreads.length-1}
function redraw(){ // same page, fresh contents
  if(radio&&radio!==songOf(S.song)?.link)airOff();
  finish?.();const tops=[L,R].map(p=>p?.firstChild.scrollTop||0),id=spreads[at]?.id,i=spreads[at]?.i||0;build();
  if(id){const same=spreads.map((s,n)=>n).filter(n=>spreads[n].id===id);at=same[Math.min(i,same.length-1)]}
  [L,R]=sheets();place();[L,R].forEach((p,n)=>{if(p)p.firstChild.scrollTop=tops[n]});
}
function swing(front,back,under,forward,ms,after,extra=[]){
  const shade=()=>make("div",{className:"shade"}),f=make("div",{className:"face"},front),b=make("div",{className:"face back"},...[back].flat()),sf=shade(),sb=shade();f.append(sf);b.append(sb);
  const leaf=make("div",{className:"leaf"},f,b),cr=make("div",{className:"cast cr"}),cl=make("div",{className:"cast cl"});
  const scrolls=[front,...under].filter(p=>p?.classList?.contains("pg")).map(p=>[p.firstChild,p.firstChild.scrollTop]);
  $("leaves").replaceChildren(...under.filter(Boolean),cr,cl,leaf);scrolls.forEach(([e,t])=>e.scrollTop=t);
  const k=[{transform:"perspective(2400px) rotateY(0deg)"},{transform:"perspective(2400px) rotateY(-38deg) skewY(-2.5deg)",offset:.28},{transform:"perspective(2400px) rotateY(-96deg) skewY(-4deg)",offset:.55},{transform:"perspective(2400px) rotateY(-150deg) skewY(-1.5deg)",offset:.8},{transform:"perspective(2400px) rotateY(-180deg)"}];
  const o={duration:calm.matches?1:ms,easing:"cubic-bezier(.45,.05,.3,1)",fill:"both",direction:forward?"normal":"reverse"};
  const anims=[leaf.animate(k,o),sf.animate({opacity:[0,.75,.9]},o),sb.animate({opacity:[.9,.75,0]},o),cr.animate({opacity:[.75,.3,0]},o),cl.animate({opacity:[0,.3,.75]},o),...extra.map(([e,kf])=>e.animate(kf,o))];
  let over=false;const end=()=>{if(over)return;over=true;finish=null;anims.forEach(a=>a.cancel());after()};
  finish=end;anims[0].onfinish=end;
}
function turnTo(n){
  if(!S||n<0||n>=spreads.length)return;finish?.();if(n===at)return;tvOff();
  pageSound();const fwd=n>at,oL=L,oR=R;at=n;if(spreads[n].id==="map")mapPaint();const [nL,nR]=sheets();L=nL;R=nR;
  const blank=()=>make("div",{className:"pg L"});
  const old=document.activeElement;if(old&&$("leaves").contains(old))old.blur();
  status();
  if(fwd)swing(oR,nL||blank(),[oL,nR],true,760,place);else swing(nR,oL||blank(),[nL,oR],false,760,place);
}
function go(id){const n=spreads.findIndex(s=>s.id===id);turnTo(n)}
const turn=d=>turnTo(at+d);
TABS.forEach(([id,name])=>$("tabs").append(btn(name,()=>go(id),"")));
$("tabs").append(btn("close",()=>shut(),"shut"));
$("prev").onclick=()=>turn(-1);$("next").onclick=()=>turn(1);
addEventListener("keydown",e=>{if(document.body.classList.contains("closed")||document.querySelector("dialog[open]")||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;if(e.key==="ArrowRight")turn(1);if(e.key==="ArrowLeft")turn(-1)});
let sx=null,sy;
$("stage").addEventListener("touchstart",e=>{sx=e.touches.length>1||e.target.closest("input,textarea,.grip,#cover,.mapwrap")?null:e.touches[0].clientX;sy=e.touches[0].clientY},{passive:true});
$("stage").addEventListener("touchend",e=>{if(sx===null)return;const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;if(Math.abs(dx)>60&&Math.abs(dx)>2*Math.abs(dy))turn(dx<0?1:-1)},{passive:true});
phone.addEventListener("change",()=>S&&redraw());

const coverEl=$("cover"),body=document.body;
const liner=()=>make("div",{className:"liner"});
const slide=()=>phone.matches?[]:[[$("book"),{transform:["translateX(-25%)","translateX(0)"]}]];
function cover(){
  const n=S.fields[0]?.v||"";$("coverName").textContent=S.label||n||"My Journal";$("coverSub").textContent=S.sub;body.dataset.cover=S.cover;penLook();stickers();
  document.title=body.classList.contains("home")?"Survivor Journals":(S.label||(n?n+"'s journal":"Survivor's journal"));
}
coverEl.onclick=()=>{
  if(!S||finish||sticking||!body.classList.contains("closed"))return;coverEl.classList.add("undone");pageSound();
  setTimeout(()=>{body.classList.remove("closed");const bl=document.querySelector(".bl");bl.style.visibility="hidden";
    swing(coverEl,L?[liner(),L]:[liner()],[R],true,1150,()=>{bl.style.visibility="";$("book").append(coverEl);place()},slide())},calm.matches?0:300);
};
coverEl.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();coverEl.click()}};
function shut(){
  pageSound();tvOff();airOff();
  finish?.();const bl=document.querySelector(".bl");bl.style.visibility="hidden";$("soundbox").hidden=true;
  swing(coverEl,L?[liner(),L]:[liner()],[R],false,950,()=>{bl.style.visibility="";$("book").append(coverEl);body.classList.add("closed");coverEl.classList.remove("undone");place()},slide());
}
$("zoom").onclick=()=>$("zoom").close();

/* ---- the Wendover map: one picture shared by both pages, with pins and pen marks on top ---- */
const MAPW=1929,MAPH=1450,SVGNS="http://www.w3.org/2000/svg";
const PINS=[ // id, name, colour, and a little drawing in a 24 by 24 box
  ["base","Base","#4f6b35","M4 12L12 5L20 12M6.5 10.5V19H17.5V10.5M10.5 19V14H13.5V19"],
  ["outpost","Outpost","#34587a","M7 20V4M7 5H18L15 8.5L18 12H7"],
  ["danger","Danger zone","#9a2718","M12 4C7.5 4 5 7.2 5 11C5 13.3 6.1 14.6 7.5 15.4V18.5H16.5V15.4C17.9 14.6 19 13.3 19 11C19 7.2 16.5 4 12 4M9.2 10.6V11.4M14.8 10.6V11.4M10.7 18.5V16.3M13.3 18.5V16.3"],
  ["scavenged","Scavenged","#6a665a","M5 6H19V19H5ZM8 9L16 16M16 9L8 16"],
  ["loot","Good loot","#a87a12","M4.5 9.5H19.5V19H4.5ZM4.5 9.5L7 5.5H17L19.5 9.5M12 9.5V13M9.7 13H14.3"],
  ["trader","Trader","#b0561c","M12 4.5A7.5 7.5 0 1 0 12 19.5A7.5 7.5 0 1 0 12 4.5M14.6 9.3C13.5 8.1 10 8.2 10 10.2C10 12.4 14.4 11.5 14.4 13.8C14.4 15.8 10.7 16 9.4 14.6M12 7V17"],
  ["water","Water","#2f7f9c","M12 4C15 8.3 17.5 11 17.5 14.2A5.5 5.5 0 0 1 6.5 14.2C6.5 11 9 8.3 12 4M9.3 14.6C9.5 16 10.4 16.9 11.7 17.1"],
  ["camp","Camp","#6e4a26","M12 5L3.5 19H20.5ZM12 5L10.6 3M12 5L13.4 3M12 11L9 19M12 11L15 19"],
  ["died","Died / almost died","#1b1815","M6.5 6.5L17.5 17.5M17.5 6.5L6.5 17.5"],
  ["custom","Your own pin","",""]];
const SHAPES=[["dot","Dot","M12 8.5A3.5 3.5 0 1 0 12 15.5A3.5 3.5 0 1 0 12 8.5M12 10.5V13.5"],["star","Star","M12 4.5L14.2 9.6L19.7 10.1L15.5 13.7L16.8 19.1L12 16.2L7.2 19.1L8.5 13.7L4.3 10.1L9.8 9.6Z"],["cross","X","M7 7L17 17M17 7L7 17"],["ring","Circle","M12 5.5A6.5 6.5 0 1 0 12 18.5A6.5 6.5 0 1 0 12 5.5"],["what","Question mark","M8.3 9C8.3 4.4 15.7 4.6 15.7 9C15.7 12 12 11.8 12 14.8M12 18V18.4"],["heart","Heart","M12 18.5C7 14.7 4.7 12.2 4.7 9.3C4.7 5.6 9.9 4.7 12 8.5C14.1 4.7 19.3 5.6 19.3 9.3C19.3 12.2 17 14.7 12 18.5"]];
const PINCOLS=[["#9a2718","Red"],["#b0561c","Orange"],["#a87a12","Yellow"],["#4f6b35","Green"],["#2f7f9c","Blue"],["#34407a","Navy"],["#75407a","Purple"],["#1b1815","Black"]];
const HICOLS=["#f4d325","#e8452c","#4fae2c","#2f8fd8","#f08a1c"],PENCOLS=["#1d2940","#9a2718","#2f5a2a","#15110d","#f4ecd6"],COLNAMES={hi:["yellow","red","green","blue","orange"],pen:["ink blue","red","green","black","white"]};
const MAXPINS=80,MAXINK=150,MAXPTS=140;
let mv=null,mapTool="move",mapCol={hi:0,pen:0},pinKind=null,only=null,showInk=true,showNames=true,keyOpen=null,mapPast=[],mapViews=[],mapBars=[],mapLive=null;
const sv=(tag,at={},...kids)=>{const e=document.createElementNS(SVGNS,tag);for(const k in at)e.setAttribute(k,at[k]);e.append(...kids.filter(Boolean));return e};
const r1=n=>Math.round(n*10)/10;
function mapGeo(){ // the size of the map area in pixels, across one page or both
  const b=$("book"),w=phone.matches?b.clientWidth-11:b.clientWidth/2-11,h=b.clientHeight-18;return {half:w,w:phone.matches?w:w*2,h:Math.max(h,80)};
}
const mapFit=()=>{const g=mapGeo();return {cover:Math.max(g.w/MAPW,g.h/MAPH),whole:Math.min(g.w/MAPW,g.h/MAPH)}};
function mapClamp(){
  const g=mapGeo(),f=mapFit();mv??={x:phone.matches?1000:MAPW/2,y:730,z:f.cover};mv.z=Math.min(6*Math.max(f.cover,.5),Math.max(f.whole,mv.z));
  const hw=g.w/mv.z/2,hh=g.h/mv.z/2;mv.x=hw*2>=MAPW?MAPW/2:Math.min(MAPW-hw,Math.max(hw,mv.x));mv.y=hh*2>=MAPH?MAPH/2:Math.min(MAPH-hh,Math.max(hh,mv.y));
}
function mapZoom(k,at){ // keeps the spot under the pointer where it is
  mapClamp();const p=at||{x:mv.x,y:mv.y},z=mv.z;mv.z*=k;mapClamp();const q=z/mv.z;mv.x=p.x+(mv.x-p.x)*q;mv.y=p.y+(mv.y-p.y)*q;mapPaint();
}
const inkPath=p=>{let d=`M${p[0]} ${p[1]}`;if(p.length<5)return d+`l.1 .1`+(p.length>3?`L${p[2]} ${p[3]}`:"");for(let i=2;i<p.length-2;i+=2)d+=`Q${p[i]} ${p[i+1]} ${r1((p[i]+p[i+2])/2)} ${r1((p[i+1]+p[i+3])/2)}`;return d+`L${p[p.length-2]} ${p[p.length-1]}`};
const pinLook=p=>{const k=PINS.find(x=>x[0]===p.k)||PINS[9];return p.k==="custom"?{col:PINCOLS[p.c][0],d:SHAPES.find(s=>s[0]===p.m)?.[2]||SHAPES[0][2],name:p.name||"Pin"}:{col:k[2],d:k[3],name:p.name||k[1]}};
const pinGlyph=(col,d)=>[sv("path",{d:"M0 0C-4 -8 -15 -13 -15 -25A15 15 0 0 1 15 -25C15 -13 4 -8 0 0Z",fill:col,stroke:"#f3ead2","stroke-width":2.2}),sv("path",{d,transform:"translate(-10.8 -35.8) scale(.9)",fill:"none",stroke:"#f6eed8","stroke-width":2.1,"stroke-linecap":"round","stroke-linejoin":"round"})];
const pinIcon=(col,d)=>sv("svg",{viewBox:"-18 -43 36 46","aria-hidden":"true"},...pinGlyph(col,d));
function mapPaint(all){ // all: pins or ink changed too, not just where we're looking
  if(!mapViews.length)return;mapClamp();const g=mapGeo(),w=g.w/mv.z,h=g.h/mv.z,x0=mv.x-w/2,y0=mv.y-h/2;
  for(const v of mapViews){
    v.svg.setAttribute("viewBox",[x0+(v.side==="R"?w/2:0),y0,v.side?w/2:w,h].map(r1).join(" "));
    if(all||!v.ink.parentNode){
      v.ink.replaceChildren(...(showInk?S.map.ink:[]).map((s,i)=>s.k==="text"
        ?sv("text",{x:s.x,y:s.y,"data-ink":i,fill:PENCOLS[s.c],"font-size":s.s,class:"mtext",stroke:s.c===4?"#15110d":"#f4ecd6","stroke-width":s.s/6},s.t)
        :sv("path",{d:inkPath(s.p),"data-ink":i,class:s.k,stroke:(s.k==="hi"?HICOLS:PENCOLS)[s.c],"stroke-width":s.w})));
      v.pins.replaceChildren(...S.map.pins.filter(p=>!only||p.k===only).sort((a,b)=>a.y-b.y).map(p=>{const l=pinLook(p),e=sv("g",{class:"pin","data-pin":p.id,tabindex:0,role:"button","aria-label":l.name},...pinGlyph(l.col,l.d),showNames&&p.name&&sv("text",{class:"pname",y:15},p.name.length>26?p.name.slice(0,25)+"…":p.name));e.at=p;return e}));
    }
    for(const e of v.pins.children)e.setAttribute("transform",`translate(${e.at.x} ${e.at.y}) scale(${r1(100/mv.z)/100})`);
  }
}
const mapSave=()=>{mapPast.push(mapWas);if(mapPast.length>40)mapPast.shift();mapWas=JSON.stringify(S.map);changed();mapPaint(true);mapBar()};
let mapWas="";
function mapUndo(){if(!mapPast.length)return;mapWas=mapPast.pop();S.map=JSON.parse(mapWas);changed();mapPaint(true);mapBar()}
function thin(p,e){ // fewer points for the same line
  const keep=new Uint8Array(p.length/2);keep[0]=keep[keep.length-1]=1;const go=(a,b)=>{let m=0,k=-1;const ax=p[a*2],ay=p[a*2+1],dx=p[b*2]-ax,dy=p[b*2+1]-ay,l=Math.hypot(dx,dy)||1;
    for(let i=a+1;i<b;i++){const d=Math.hypot(dx,dy)<.01?Math.hypot(p[i*2]-ax,p[i*2+1]-ay):Math.abs(dy*(p[i*2]-ax)-dx*(p[i*2+1]-ay))/l;if(d>m){m=d;k=i}}if(m>e){keep[k]=1;go(a,k);go(k,b)}};
  go(0,keep.length-1);const o=[];keep.forEach((k,i)=>k&&o.push(r1(p[i*2]),r1(p[i*2+1])));return o;
}
function mapText(s,x,y){
  ask(s?"Change the words":"Write on the map",[["t","Words",s?.t||""],["s","Size",String(s?.s||Math.max(14,Math.min(90,Math.round(24/mv.z)))),[...new Set([s?.s,...[16,24,34].map(n=>Math.max(8,Math.min(120,Math.round(n/mv.z))))].filter(Boolean))].sort((a,b)=>a-b).map(n=>[String(n),n*mv.z<20?"small":n*mv.z<30?"medium":"big"])]],v=>{
    if(s){s.t=v.t.slice(0,60);s.s=+v.s}else S.map.ink.push({k:"text",c:mapCol.pen,x:r1(x),y:r1(y),t:v.t.slice(0,60),s:+v.s});mapSave()},s&&(()=>{S.map.ink.splice(S.map.ink.indexOf(s),1);mapSave()}));
}
function pinForm(p,isNew){
  const own=p.k==="custom",k=PINS.find(x=>x[0]===p.k);
  ask(isNew?(own?"Your own pin":"New pin: "+k[1]):"Change pin",[["name",own?"What is it?":"Name (optional)",p.name,"text",!own],...(own?[["m","Shape",p.m,SHAPES.map(s=>[s[0],s[1]])],["c","Color",String(p.c),PINCOLS.map((c,i)=>[String(i),c[1]])]]:[["k","Kind",p.k,PINS.slice(0,9).map(x=>[x[0],x[1]])]]),["note","Note (optional)",p.note,"long"]],v=>{
    p.name=v.name.slice(0,60);p.note=v.note.slice(0,600);if(own){p.m=v.m;p.c=+v.c}else p.k=v.k;if(isNew)S.map.pins.push(p);mapSave()},
    !isNew&&(()=>{S.map.pins.splice(S.map.pins.indexOf(p),1);mapSave();say("Pin pulled out.",mapUndo)}));
  if(isNew&&!kept("map-warned")){keep("map-warned","1");$("form").querySelector("h3").after(para("Anyone with your link can see your pins, so don't mark a real stash.","warn smallp"))}
}
function pinCard(p){
  const l=pinLook(p),kind=p.k==="custom"?"":PINS.find(x=>x[0]===p.k)[1];
  popup(l.name,p.name&&kind&&para(kind,"pinkind"),p.note?make("p",{className:"text",textContent:p.note}):para("No note on this one.","faint"),make("div",{className:"acts"},closeBtn(),editing&&btn("change",()=>{$("form").close();pinForm(p)}),editing&&btn("pull it out",()=>{$("form").close();S.map.pins.splice(S.map.pins.indexOf(p),1);mapSave();say("Pin pulled out.",mapUndo)},"link")));
  $("form").querySelector("h3").prepend(pinIcon(l.col,l.d));
}
/* pointer handling: one finger or the mouse moves, pins, draws or erases. Two fingers always zoom. */
function mapHands(svg,side){
  const at=e=>{const g=mapGeo(),r=svg.getBoundingClientRect(),w=g.w/mv.z,h=g.h/mv.z;return {x:mv.x-w/2+(side==="R"?w/2:0)+(e.clientX-r.left)/r.width*(side?w/2:w),y:mv.y-h/2+(e.clientY-r.top)/r.height*h}};
  const fingers=new Map();let job=null,gap=0;
  const wipe=e=>{const p=at(e),d=11/mv.z,n=S.map.ink.length;S.map.ink=S.map.ink.filter(s=>{
      if(s.k==="text"){const w=s.t.length*s.s*.5;return !(p.x>s.x-w/2-d&&p.x<s.x+w/2+d&&p.y>s.y-s.s-d&&p.y<s.y+d)}
      const q=s.p,t=d+s.w/2;for(let i=0;i<q.length-2||i===0;i+=2){const ax=q[i],ay=q[i+1],bx=q[i+2]??ax,by=q[i+3]??ay,l=(bx-ax)**2+(by-ay)**2,u=l?Math.max(0,Math.min(1,((p.x-ax)*(bx-ax)+(p.y-ay)*(by-ay))/l)):0;if(Math.hypot(ax+u*(bx-ax)-p.x,ay+u*(by-ay)-p.y)<t)return false}return true});
    if(S.map.ink.length!==n){job.hit=true;mapPaint(true)}};
  svg.onpointerdown=e=>{
    if(e.button>0||finish)return;svg.setPointerCapture(e.pointerId);fingers.set(e.pointerId,e);
    if(fingers.size===2){if(job?.line)job.line.forEach(l=>l.remove());if(job?.hit)mapSave();job={type:"pinch"};const [a,b]=[...fingers.values()];gap=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);return}
    if(fingers.size>2)return;const p=at(e),pin=e.target.closest?.("[data-pin]")?.at,ink=e.target.closest?.("text[data-ink]"),word=ink&&S.map.ink[+ink.dataset.ink],t=editing?mapTool:"move";
    if(t==="move")job={type:"move",pin:pin,word:editing?word:null,from:e,p,start:{...mv},was:pin?{x:pin.x,y:pin.y}:word?{x:word.x,y:word.y}:null};
    else if(t==="hi"||t==="pen"){
      if(S.map.ink.length>=MAXINK){say("The map is full of marks. Erase some first.");return}
      const w=r1((t==="hi"?20:3.4)/mv.z);job={type:"draw",k:t,pts:[r1(p.x),r1(p.y)],w,line:mapViews.map(v=>{const l=sv("path",{class:t,stroke:(t==="hi"?HICOLS:PENCOLS)[mapCol[t]],"stroke-width":w});v.ink.append(l);return l})};job.line.forEach(l=>l.setAttribute("d",inkPath(job.pts)))}
    else if(t==="erase"){job={type:"erase",hit:false};wipe(e)}
    else job={type:"tap",from:e,p,pin};
  };
  svg.onpointermove=e=>{
    if(!fingers.has(e.pointerId)||!job)return;const old=fingers.get(e.pointerId);fingers.set(e.pointerId,e);
    if(job.type==="pinch"){if(fingers.size<2)return;const [a,b]=[...fingers.values()],n=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),c=at({clientX:(a.clientX+b.clientX)/2,clientY:(a.clientY+b.clientY)/2});
      mv.x-=(e.clientX-old.clientX)/2/mv.z;mv.y-=(e.clientY-old.clientY)/2/mv.z;if(gap>10&&n>10)mapZoom(n/gap,c);gap=n;return}
    if(job.type==="move"){const dx=e.clientX-job.from.clientX,dy=e.clientY-job.from.clientY;if(!job.moved&&Math.hypot(dx,dy)<5)return;job.moved=true;const o=editing&&job.pin||job.word;
      if(o){o.x=r1(Math.min(MAPW,Math.max(0,job.was.x+dx/mv.z)));o.y=r1(Math.min(MAPH,Math.max(0,job.was.y+dy/mv.z)));mapPaint(!!job.word)}else{mv.x=job.start.x-dx/mv.z;mv.y=job.start.y-dy/mv.z;mapPaint()}}
    else if(job.type==="draw"){for(const q of e.getCoalescedEvents?.()||[e]){const p=at(q),n=job.pts.length;if(Math.hypot(p.x-job.pts[n-2],p.y-job.pts[n-1])*mv.z>2.5)job.pts.push(r1(p.x),r1(p.y))}job.line.forEach(l=>l.setAttribute("d",inkPath(job.pts)))}
    else if(job.type==="erase")wipe(e);
  };
  svg.onpointerup=svg.onpointercancel=e=>{
    if(!fingers.delete(e.pointerId)||!job)return;if(job.type==="pinch"){if(!fingers.size)job=null;return}
    const j=job;job=null;if(e.type==="pointercancel"&&j.type==="draw"){j.line.forEach(l=>l.remove());return}
    if(j.type==="move"){if(j.moved){if(editing&&j.pin||j.word)mapSave()}else if(j.pin)pinCard(j.pin);else if(j.word)mapText(j.word)}
    else if(j.type==="draw"){let q=thin(j.pts,.8/mv.z),eps=1.4/mv.z;while(q.length>MAXPTS*2){q=thin(q,eps);eps*=1.5}S.map.ink.push({k:j.k,c:mapCol[j.k],w:j.w,p:q});mapSave()}
    else if(j.type==="erase"){if(j.hit)mapSave()}
    else if(Math.hypot(e.clientX-j.from.clientX,e.clientY-j.from.clientY)<12){
      if(mapTool==="text"){if(S.map.ink.length>=MAXINK)say("The map is full of marks. Erase some first.");else mapText(null,j.p.x,j.p.y)}
      else if(j.pin)pinCard(j.pin);
      else if(S.map.pins.length>=MAXPINS)say(`A map can hold ${MAXPINS} pins. Pull one out first.`);
      else{const k=pinKind||"custom";mapTool="move";pinKind=null;mapBar();pinForm({id:uid(),k,name:"",note:"",x:r1(j.p.x),y:r1(j.p.y),c:0,m:"dot"},true)}}
  };
  svg.onwheel=e=>{e.preventDefault();mapZoom(Math.exp(-e.deltaY*(e.ctrlKey?.01:.0016)),at(e))};
  svg.ondblclick=e=>{if(!editing||mapTool==="move")mapZoom(1.7,at(e))};
  svg.onkeydown=e=>{const p=e.target.closest?.("[data-pin]")?.at;if(p&&(e.key==="Enter"||e.key===" ")){e.preventDefault();pinCard(p)}};
}
const TOOLS=[["move","move","M12 3V21M3 12H21M12 3L9 6M12 3L15 6M12 21L9 18M12 21L15 18M3 12L6 9M3 12L6 15M21 12L18 9M21 12L18 15"],["pin","pin","M12 21C10 16 6 14 6 9A6 6 0 0 1 18 9C18 14 14 16 12 21M12 7V11M10 9H14"],["hi","highlighter","M14 4L20 10L11 17L7 13ZM7 13L5 18L11 17M4 21H14"],["pen","pen","M17 3.5L20.5 7L9 18.5L4.5 19.5L5.5 15ZM14.5 6L18 9.5"],["text","text","M5 6V4.5H19V6M12 4.5V19.5M9 19.5H15"],["erase","eraser","M8 19L3.5 14.5L13.5 4.5L20.5 11.5L13 19ZM8.5 9.5L15.5 16.5M8 19H20"]];
const ic=d=>sv("svg",{viewBox:"0 0 24 24","aria-hidden":"true"},sv("path",{d}));
function mapBar(){for(const f of mapBars)f()}
function mapTools(){
  const box=make("div",{className:"mbox mtools own"}),draw=()=>{
    const bs=TOOLS.map(([id,name,d])=>{const b=btn("",()=>{mapTool=mapTool===id&&id!=="move"?"move":id;if(id==="pin"&&mapTool==="pin")pinKind=null;mapBar()},"",{title:name,ariaLabel:name,ariaPressed:String(mapTool===id)});b.append(ic(d),make("span",{textContent:name}));return b});
    const u=btn("",mapUndo,"",{title:"undo",ariaLabel:"undo",disabled:!mapPast.length});u.append(ic("M9 6L4 11L9 16M4 11H14A5.5 5.5 0 0 1 14 20H11"),make("span",{textContent:"undo"}));
    const k=mapTool==="text"?"pen":mapTool,cols=(mapTool==="hi"?HICOLS:PENCOLS);
    const more=mapTool==="pin"?make("div",{className:"mmore"},...PINS.map(([id,name,col,d])=>{const b=btn("",()=>{pinKind=id;mapBar()},"",{ariaPressed:String(pinKind===id)});b.append(pinIcon(col||"#75407a",d||SHAPES[1][2]),make("span",{textContent:name}));return b}),make("p",{textContent:pinKind?"Now tap the map where it goes.":"Pick a pin."}))
      :["hi","pen","text"].includes(mapTool)?make("div",{className:"mcols"},...cols.map((c,i)=>btn("",()=>{mapCol[k]=i;mapBar()},"",{style:"--c:"+c,title:COLNAMES[k][i],ariaLabel:COLNAMES[k][i],ariaPressed:String(mapCol[k]===i)})),mapTool==="text"&&make("span",{textContent:"tap where the words go"})):mapTool==="erase"?make("div",{className:"mcols"},make("span",{textContent:"rub over lines and words"})):null;
    box.replaceChildren(...[more,make("div",{className:"mrow"},...bs,u)].filter(Boolean));for(const v of mapViews)v.svg.dataset.tool=editing?mapTool:"move"};
  mapBars.push(draw);draw();return box;
}
function mapKey(){
  const box=make("div",{className:"mbox mkey"}),draw=()=>{
    const open=keyOpen??!phone.matches,have=PINS.filter(k=>S.map.pins.some(p=>p.k===k[0])),n=S.map.pins.length;if(only&&!have.some(k=>k[0]===only)){only=null;mapPaint(true)}
    const tick=(t,on,f)=>btn((on?"✓ ":"  ")+t,()=>{f();mapPaint(true);mapBar()},"mtick",{ariaPressed:String(on)});
    const zoom=make("div",{className:"mzoom"},btn("−",()=>mapZoom(1/1.4),"",{ariaLabel:"Zoom out"}),btn("+",()=>mapZoom(1.4),"",{ariaLabel:"Zoom in"}),btn("key",()=>{keyOpen=!open;mapBar()},"",{ariaExpanded:String(open)}));
    box.replaceChildren(...[open&&make("div",{className:"mlist"},...have.map(([id,name,col,d])=>{const b=btn("",()=>{only=only===id?null:id;mapPaint(true);mapBar()},only&&only!==id?"off":"",{ariaPressed:String(only===id)});b.append(pinIcon(col||"#75407a",d||SHAPES[1][2]),make("span",{textContent:id==="custom"?"Own pins":name}),make("i",{textContent:S.map.pins.filter(p=>p.k===id).length}));return b}),!n&&make("p",{textContent:"No pins yet."}),only&&make("p",{textContent:"Tap it again to see all."}),
      !!n&&tick("names",showNames,()=>showNames=!showNames),!!S.map.ink.length&&tick("drawings",showInk,()=>showInk=!showInk)),zoom].filter(Boolean))};
  mapBars.push(draw);draw();return box;
}
function mapPages(){
  mapViews=[];mapBars=[];mapWas=JSON.stringify(S.map);if(mapLive!==(book?.lid||viewing?.id)){mapLive=book?.lid||viewing?.id;mapPast=[];only=null;mv=null;mapTool="move";showInk=showNames=true}
  const half=side=>{const ink=sv("g"),pins=sv("g"),svg=sv("svg",{class:"mapview",preserveAspectRatio:"none"},sv("rect",{x:-4000,y:-4000,width:10000,height:10000,fill:"#b9a574"}),sv("image",{href:"images/map.webp",width:MAPW,height:MAPH}),ink,pins);mapViews.push({svg,side,ink,pins});mapHands(svg,side);return svg};
  const name=make("div",{className:"mname",textContent:"Wendover"}),wrap=(...n)=>make("div",{className:"mapwrap"},...n);
  const out=phone.matches?[[[wrap(half(""),name,editing&&mapTools(),mapKey())],[]]]:[[[wrap(half("L"),name,editing&&mapTools())],[wrap(half("R"),mapKey())]]];
  mapPaint(true);return out;
}
addEventListener("resize",()=>{if(S&&mapViews.length)mapPaint()});

/* ---- sound: page turns and gunshots ---- */
let ac=null,bus=null,quiet=kept("journal-quiet")==="1",level=Math.min(1,Math.max(0,parseFloat(kept("journal-level")??".5")||0));
function sound(){ // starts on the first click, as browsers require
  if(quiet)return null;
  try{if(!ac){ac=new AudioContext();bus=ac.createGain();bus.gain.value=level*2;bus.connect(ac.destination)}if(ac.state!=="running")ac.resume();return ac}catch{return null}
}
function pageSound(){
  const ctx=sound();if(!ctx)return;const t=ctx.currentTime+.005;
  const noise=ctx.noise??=(()=>{const b=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;return b})();
  const n=(at,len,type,f0,f1,vol,atk=.003,q=.8)=>{at+=t;const s=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain();s.buffer=noise;s.loop=true;f.type=type;f.Q.value=q;f.frequency.setValueAtTime(f0,at);f.frequency.exponentialRampToValueAtTime(f1,at+len);
    g.gain.setValueAtTime(.0001,at);g.gain.exponentialRampToValueAtTime(vol*1.3,at+atk);g.gain.exponentialRampToValueAtTime(.0001,at+len);s.connect(f).connect(g).connect(bus);s.start(at,Math.random()*1.5);s.stop(at+len+.02)};
  const R=(a,b)=>a+Math.random()*(b-a);
  n(0,.36,"bandpass",800,3600,.34,.13,.6);for(let i=0;i<16;i++)n(.04+.38*i/16+R(0,.024),R(.008,.022),"bandpass",R(1400,5200),R(1400,5200),.3*R(.3,1),.001,1.5);
  n(.38,.26,"bandpass",3000,900,.2,.08,.6);n(.62,.07,"lowpass",1100,240,.4,.006);
}
const quietLabel=()=>$("sfxBtn").textContent="sound effects: "+(quiet?"off":"on");quietLabel();$("sfxVol").value=level;
$("sfxVol").oninput=e=>{level=+e.target.value;keep("journal-level",level);if(bus)bus.gain.value=level*2};$("sfxVol").onchange=pageSound;
$("sfxBtn").onclick=()=>{quiet=!quiet;keep("journal-quiet",quiet?"1":null);quietLabel();};

$("radioOff").onclick=airOff;

/* ---- feedback: goes to the admin page, nobody else can see it ---- */
let draft={},mail=[];
// replies come back to the browser the feedback was sent from: it keeps a ticket for each one, and nothing says who sent it
const tickets=()=>(kept("tickets")||"").split(",").filter(Boolean);
// a note stays up for two days after this browser first showed it, or until they ask not to see it again
const noteTimes=()=>{try{return JSON.parse(kept("note-times"))||{}}catch{return {}}};
function stillUp(l){const t=noteTimes();if(!(l.id in t)){t[l.id]=Date.now();keep("note-times",JSON.stringify(Object.fromEntries(Object.entries(t).slice(-60))))}return t[l.id]>Date.now()-2*864e5}
const hideNotes=list=>{const t=noteTimes();for(const l of list)t[l.id]=0;keep("note-times",JSON.stringify(t))};
const myKeys=async()=>(await allBooks()).filter(b=>b.id&&b.key).slice(0,12).map(b=>b.id+"."+b.key);
async function getMail(seen){
  const t=tickets();if(!API)return;const got=[];
  if(t.length)try{const d=await api("/reply",{method:"POST",json:{tickets:t,seen}});keep("tickets",d.alive.join(",")||null);got.push(...d.replies.filter(r=>!r.seen))}catch{}
  try{const owns=await myKeys();if(owns.length)got.push(...(await api("/letter/mine",{method:"POST",json:{owns,seen}})).letters.filter(stillUp).reverse())}catch{}
  mail=seen?got.filter(m=>m.j):got;
  $("mail").hidden=!mail.length;const replied=mail.every(m=>!m.j);$("mail").textContent=`BaronSioux ${replied?"replied":"wrote"} to you`+(mail.length>1?` (${mail.length})`:"");
}
function letterView(l){ // a note about your journal, with room for one answer
  const box=make("div",{className:"letter"},make("blockquote",{textContent:`About ${l.name||"your journal"}, ${new Date(l.t).toLocaleDateString([],{dateStyle:"medium"})}`}),para(l.v));
  if(l.a){box.append(make("blockquote",{textContent:"You answered: "+l.a}));return box}
  const area=make("textarea",{maxLength:1500,placeholder:"answer him if you want...",ariaLabel:"Your answer"}),oops=para("","warn smallp"),send=btn("send answer",async()=>{
    const a=area.value.trim();if(!a){area.focus();return}send.disabled=true;
    try{const k=(await myKeys()).find(k=>k.startsWith(l.j+"."));await api("/letter/mine",{method:"POST",json:{owns:[k],id:l.id,a}});l.a=a;for(const m of mail)if(m.id===l.id)m.a=a;box.replaceWith(letterView(l));say("Sent to BaronSioux.")}catch(x){oops.textContent=x.message;oops.hidden=false;send.disabled=false}});
  oops.hidden=true;box.append(area,oops,send);return box;
}
$("mail").onclick=()=>{
  popup(mail.every(m=>!m.j)?"BaronSioux replied":"BaronSioux wrote to you",...mail.map(r=>r.j?letterView(r):make("div",{className:"letter"},make("blockquote",{textContent:[r.think,r.want].filter(Boolean).join("\n")}),para(r.v))),make("div",{className:"acts"},closeBtn(),mail.some(m=>m.j)&&btn("don't show this again",()=>{hideNotes(mail.filter(m=>m.j));mail=[];$("mail").hidden=true;$("form").close()},"link")));
  getMail(true);
};
async function oldLetters(b,box){ // in the share window, once there are any
  try{const {letters}=await api("/letter/mine",{method:"POST",json:{owns:[b.id+"."+b.key],seen:true}});if(!letters.length)return;
    box.after(btn(`notes from BaronSioux (${letters.length})`,()=>popup("Notes from BaronSioux",...letters.map(letterView),make("div",{className:"acts"},closeBtn())),"link"))}catch{}
}
$("say").onclick=()=>{
  const area=(k,label,max)=>{const e=make("textarea",{value:draft[k]||"",maxLength:max,oninput:()=>draft[k]=e.value});return make("label",{},label,e)};
  const who=make("input",{value:draft.who||"",maxLength:60,placeholder:"optional",oninput:()=>draft.who=who.value});
  const send=btn("send",async()=>{
    if(!draft.think?.trim()&&!draft.want?.trim()){oops.textContent="Write something first.";oops.hidden=false;$("form").querySelector("textarea").focus();return}
    send.disabled=true;send.textContent="sending...";
    try{const r=await api("/feedback",{method:"POST",json:draft});if(r.ticket)keep("tickets",[...tickets(),r.ticket].slice(-10).join(","));draft={};if($("form").contains(send))$("form").close();say("Sent. Thanks for the feedback!")}catch(x){send.disabled=false;send.textContent="send";oops.textContent=x.message;oops.hidden=false}});
  const oops=para("","warn smallp");oops.hidden=true;
  popup("Feedback",area("think","What do you think of the site?",1500),area("want","What should I add?",1500),make("label",{},"Your name or Discord",who),para("No cussing, slurs, threats or harassment. This is a free, non-profit site made for fun, so be nice. Messages that break this rule won't send.","smallp"),para("Only BaronSioux can read this. If he replies, you'll see it here next time you open the site on this browser.","smallp"),oops,make("div",{className:"acts"},send,btn("cancel",()=>$("form").close())));
};


$("soundBtn").onclick=()=>{const b=$("soundbox");b.hidden=!b.hidden;$("soundBtn").setAttribute("aria-expanded",!b.hidden)};

/* ---- a blank journal, and a strict reader for journals made by other people ---- */
const blank=()=>({label:"",sub:"private. put it back.",cover:"brown",stickers:[],hand:"kalam",ink:"blue",heads:{},stats:[8,8,8,8,8,8],traits:[],moral:"",ammo:{},map:{pins:[],ink:[]},main:"",
  fields:["Name","Height","Age","Date of birth","Pre-war profession","Post-war profession","From","Faction","Status"].map(k=>({k,v:""})),
  about:"",found:"",song:"",lore:["Before the Flash","After the Flash","Places I've been","Things I don't talk about"].map(title=>({id:uid(),title,text:""})),
  events:[],photos:[],people:[],injuries:[],guns:[],wear:{pack:{name:"",cond:"",note:"",src:""},clothes:{name:"",cond:"",note:"",src:""}},items:[],log:[],money:0,today:"Day 1"});
const HEADS=["Core stats","Traits",...TRAITS.map(a=>a[1]),"Moral alignment",...STATS,"Who I am","About me","If you find this book","My song","Loadout","Sidearms","Extra guns","Injuries","Old scars","What happened","Events","People","My bag","Eaten, drunk & used","Worth keeping","Photos"];
function tidy(d){ // keeps only the shapes this app knows, whatever was sent
  d=d&&typeof d==="object"?d:{};const b=blank();
  const t=(v,n)=>typeof v==="string"?v.slice(0,n):typeof v==="number"?String(v):"",num=(v,lo,hi)=>Math.min(hi,Math.max(lo,Number.isFinite(+v)?+v:0));
  const pic=v=>typeof v==="string"&&/^(p|local)\/[a-z0-9]{4,40}$/.test(v)?v:"",one=(v,l)=>{const a=l.map(x=>Array.isArray(x)?x[0]:x);return a.includes(v)?v:a[0]};
  const list=(v,max,f)=>(Array.isArray(v)?v:[]).slice(0,max).filter(x=>x&&typeof x==="object").map(x=>({id:t(x.id,40)||uid(),...f(x)}));
  const wear=w=>({name:t(w?.name,120),cond:one(w?.cond,CONDS),note:t(w?.note,1000),src:pic(w?.src)});
  const o={label:t(d.label,40),sub:"sub" in d?t(d.sub,60):b.sub,cover:one(d.cover,COVERS),main:pic(d.main),hand:one(d.hand,HANDS),ink:one(d.ink,INKS),
    stickers:list(d.stickers,MAXSTICK,x=>({k:one(x.k,["",...STICKERS.map(a=>a[0])]),x:num(x.x,0,100),y:num(x.y,0,100),r:num(x.r,-360,360),s:num(x.s,10,70)})).filter(x=>x.k).map(({id,...x})=>x),
    heads:Object.fromEntries(Object.entries(d.heads&&typeof d.heads==="object"?d.heads:{}).filter(([k,v])=>HEADS.includes(k)&&typeof v==="string"&&v.trim()).map(([k,v])=>[k,v.slice(0,40)])),
    stats:(a=>a.reduce((n,v)=>n+COST[v-8],0)>POINTS?STATS.map(()=>8):a)(STATS.map((_,i)=>Math.round(num(d.stats?.[i],8,15)))),moral:t(d.moral,120),traits:TRAITS.flatMap(([k,,max])=>list((Array.isArray(d.traits)?d.traits:[]).filter(x=>x?.k===k),max,x=>({k,name:t(x.name,60),note:t(x.note,300)}))),
    ammo:Object.fromEntries(Object.entries(d.ammo&&typeof d.ammo==="object"?d.ammo:{}).slice(0,60).filter(([k,v])=>k.length<=60&&k!=="__proto__"&&Number.isFinite(+v)).map(([k,v])=>[k,Math.round(num(v,0,99999))])),
    map:{pins:list(d.map?.pins,MAXPINS,x=>({k:one(x.k,["custom",...PINS.map(a=>a[0])]),name:t(x.name,60),note:t(x.note,600),x:num(x.x,0,MAPW),y:num(x.y,0,MAPH),c:Math.round(num(x.c,0,PINCOLS.length-1)),m:one(x.m,SHAPES)})),
      ink:list(d.map?.ink,MAXINK,x=>x.k==="text"?{k:"text",c:Math.round(num(x.c,0,4)),x:num(x.x,0,MAPW),y:num(x.y,0,MAPH),t:t(x.t,60),s:num(x.s,6,160)}:{k:x.k==="hi"?"hi":"pen",c:Math.round(num(x.c,0,4)),w:num(x.w,.4,120),p:(Array.isArray(x.p)?x.p:[]).slice(0,MAXPTS*2).map(n=>num(n,-50,2000))}).map(({id,...x})=>x).filter(x=>x.k==="text"?x.t:x.p.length>=2&&x.p.length%2===0)},
    fields:list(d.fields,40,x=>({k:t(x.k,60),v:t(x.v,300)})),about:t(d.about,20000),found:t(d.found,4000),song:songOf(d.song)?.link||"",
    lore:list(d.lore,40,x=>({title:t(x.title,120),text:t(x.text,30000)})),events:list(d.events,400,x=>({d:t(x.d,60),t:t(x.t,4000),n:t(x.n,1000)})),
    photos:list(d.photos,40,x=>({src:pic(x.src),cap:t(x.cap,600)})).filter(x=>x.src),
    people:list(d.people,150,x=>({name:t(x.name,120),trust:one(x.trust,["Not sure yet",...TRUST.map(a=>a[0])]),met:t(x.met,300),debt:t(x.debt,300),note:t(x.note,3000),src:pic(x.src)})),
    injuries:list(d.injuries,150,x=>({t:t(x.t,200),how:t(x.how,2000),d:t(x.d,60),state:one(x.state,STATES)})),
    guns:list(d.guns,40,x=>({slot:one(x.slot,["extra",...SLOT.map(a=>a[0])]),name:t(x.name,120),cond:one(x.cond,CONDS),ammo:t(x.ammo,60),cap:num(x.cap,0,999),spare:num(x.spare,0,99),note:t(x.note,1000),src:pic(x.src),feed:x.feed,mags:x.mags,at:x.at})).map(g=>{ // journals from before update 2 only knew how many spares there were
      const cap=g.cap=Math.min(300,Math.round(g.cap)),old=!Array.isArray(g.mags);g.feed=FEED.some(f=>f[0]===g.feed)?g.feed:feedGuess(g);if(old&&g.feed==="hand"&&g.spare)g.feed="mag";
      g.mags=!cap?[]:old?Array(1+(g.feed==="hand"?0:Math.min(30,Math.round(g.spare)))).fill(cap):g.mags.slice(0,31).map(m=>Math.round(num(m,0,cap)));g.at=Math.round(num(g.at,0,Math.max(0,g.mags.length-1)));return g}),
    wear:{pack:wear(d.wear?.pack),clothes:wear(d.wear?.clothes)},
    items:list(d.items,400,x=>({sec:one(x.sec,SECTIONS),name:t(x.name,120),cond:one(x.cond,CONDS),qty:num(x.qty,1,99999),val:num(x.val,0,1e7),note:t(x.note,600)})),
    log:list(d.log,400,x=>({d:t(x.d,60),t:t(x.t,600)})),money:num(d.money,0,1e9),today:t(d.today,60)};
  if(!o.fields.length)o.fields=b.fields;return o;
}

/* ---- this device: journals live in the browser's own storage ---- */
const mem=new Map();let store=null,volatile=false;
const ready=new Promise(done=>{try{const q=indexedDB.open("survivor-journals",1);q.onupgradeneeded=()=>q.result.createObjectStore("books",{keyPath:"lid"});q.onsuccess=()=>{store=q.result;done()};q.onerror=q.onblocked=()=>{volatile=true;done()}}catch{volatile=true;done()}});
const db=(mode,f)=>new Promise((ok,no)=>{const q=f(store.transaction("books",mode).objectStore("books"));q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
const allBooks=async()=>{await ready;return (store?await db("readonly",s=>s.getAll()):[...mem.values()]).sort((a,b)=>b.t-a.t)};
const putBook=async b=>{await ready;if(store)await db("readwrite",s=>s.put(b));else mem.set(b.lid,b)};
const dropBook=async lid=>{await ready;if(store)await db("readwrite",s=>s.delete(lid));else mem.delete(lid)};
async function persist(){
  clearTimeout(keepT);if(!book)return;const b=book,text=JSON.stringify(S);b.S=JSON.parse(text);b.dirty=dirty&&!!b.id;
  b.photos={};for(const [p,f] of Object.entries(files))if(f.blob&&!f.to&&text.includes(`"${p}"`))b.photos[p]=f.blob;
  for(const p in homeBlobs)if(text.includes(`"${p}"`))b.photos[p]=homeBlobs[p]; // copies of shared photos, so this device always has the whole journal
  try{await putBook(b);tabs?.postMessage(b.lid);if(!b.id){dirty=false;if(book===b)mark(volatile?"not kept: this browser blocks saving":"saved on this device ✓",volatile)}}
  catch(e){if(book===b)mark("couldn't save on this device",true)}
}

// The same journal open in two tabs: whatever one tab saves, the other picks up, so neither overwrites the other.
let tabs=null;try{tabs=new BroadcastChannel("survivor-journals")}catch{}
if(tabs)tabs.onmessage=async e=>{
  const b=book;if(!b||e.data!==b.lid)return;const n=(await allBooks()).find(x=>x.lid===b.lid);if(!n||book!==b)return;
  clearTimeout(keepT);clearTimeout(pushT);dirty=false;stuck=false;Object.assign(b,{id:n.id,key:n.key,rev:n.rev,t:n.t});
  for(const [p,blob] of Object.entries(n.photos||{}))if(!files[p]){if(p.startsWith("p/")){homeBlobs[p]=blob;files[p]={url:URL.createObjectURL(blob)}}else files[p]={url:URL.createObjectURL(blob),blob}}
  S=tidy(n.S);redraw();cover();mark(n.dirty?"saving in your other tab...":b.id?"saved ✓":"saved on this device ✓");
};

/* ---- sharing ---- */
const api=async(path,o={})=>{
  let r;try{r=await fetch(API+path,{cache:"no-store",...o,headers:{...(o.key?{Authorization:"Bearer "+o.key}:{}),...(o.json?{"Content-Type":"application/json"}:{})},body:o.json?JSON.stringify(o.json):o.body})}catch{throw Object.assign(new Error("No connection."),{status:0})}
  const d=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(d.error||"The server had a problem ("+r.status+")."),{status:r.status,data:d});return d;
};
const viewLink=id=>`${API}/s/${id}`,editLink=b=>`${SITE}#e=${b.id}.${b.key}`;
function swap(o,from,to){for(const k in o)if(o[k]===from)o[k]=to;else if(o[k]&&typeof o[k]==="object")swap(o[k],from,to)}
async function push(){
  clearTimeout(pushT);const b=book;if(!b?.id||busy||stuck)return;busy=true;
  try{
    while(dirty&&book===b){
      mark("saving...");
      for(const [p,f] of Object.entries(files)){
        if(book!==b)return;if(!p.startsWith("local/")||!JSON.stringify(S).includes(`"${p}"`))continue;
        if(!f.to){const u=await api(`/j/${b.id}/photos`,{method:"POST",key:b.key,body:f.blob});f.to=u.path;files[u.path]={url:f.url};homeBlobs[u.path]=f.blob}
        if(book===b)swap(S,p,f.to);
      }
      if(book!==b)return;const text=JSON.stringify(S),d=await api("/j/"+b.id,{method:"PUT",key:b.key,json:{rev:b.rev,data:JSON.parse(text)}});
      b.rev=d.rev;if(book!==b){b.dirty=false;await putBook(b);return}
      dirty=JSON.stringify(S)!==text;await persist();
    }
    if(book===b&&!dirty)mark("saved ✓");
  }catch(x){
    if(book===b){
      if(x.status===409){stuck=true;mark("not sent",true);say("This journal was also changed on another device.",async()=>{b.rev=x.data.rev;stuck=false;push()},"keep this one")}
      else if(x.status===404||x.status===401){b.id=b.key="";b.rev=0;await bringHome(b);say("The shared copy is gone. Yours is still safe on this device.")}
      else{mark("kept here, not sent yet",true);say(x.message+" It's safe on this device.");if(!x.status||x.status>=429)pushT=setTimeout(push,15000)}
    }
  }finally{busy=false;if(book!==b&&dirty)push()}
}
const copy=(text,note)=>navigator.clipboard?.writeText(text).then(()=>say(note),()=>say("Couldn't copy. Select the link and copy it yourself."))??say("Select the link and copy it yourself.");
const popup=(title,...kids)=>{const f=$("form");f.onkeydown=null;f.replaceChildren(make("h3",{textContent:title}),...kids.filter(Boolean));if(!f.open)f.showModal()};
const para=(t,c="")=>make("p",{className:c,textContent:t}),closeBtn=()=>btn("close",()=>$("form").close());
$("credit").onclick=()=>popup("How this was made",para("I came up with the whole idea of the site, and I also spent a lot of time back and forth writing prompts, testing bugs, etc. and Claude made the whole site."),para("I don't mind agreeing to the fact I used AI to code this, but again, I myself have opinions and I don't mind using AI for my own creative work."),para("- BaronSioux"),make("div",{className:"acts"},closeBtn()));
function shareBox(){
  if(viewing){copy(viewLink(viewing.id),"Link copied.");return}
  if(!API){popup("Share",para("Sharing isn't switched on yet. Your journal is still saved on this device."),make("div",{className:"acts"},closeBtn()));return}
  const b=book;
  if(!b.id){
    const go=btn("make my link",async()=>{go.disabled=true;go.textContent="making it...";
      try{const d=await api("/j",{method:"POST"});Object.assign(b,{id:d.id,key:d.key,rev:0});dirty=true;stuck=false;await persist();await push();if(!b.id||dirty)throw new Error("The journal didn't finish uploading. It will keep trying.");shareBox()}
      catch(x){go.disabled=false;go.textContent="try again";say(x.message)}});
    popup("Share this journal",para("You'll get a link anyone can read. Only you can change it, and your edits show up on the same link."),para("Don't put private things in here, like your real name or photos of yourself.","warn"),make("div",{className:"acts"},go,closeBtn(),btn("save a backup",()=>backup(b),"link")));return;
  }
  const row=(v,note)=>make("div",{className:"linkrow"},make("input",{readOnly:true,value:v,ariaLabel:note,onfocus:e=>e.target.select()}),btn("copy",()=>copy(v,note)));
  let sure=false;const heads=para("Heads up: this link will stop working for good, everywhere you posted it. If you share again later, you get a new link. Just want to change something? Keep writing, your edits show up on the same link.","warn smallp");heads.hidden=true;
  const stop=btn("stop sharing",async()=>{if(!sure){sure=true;heads.hidden=false;stop.textContent="yes, stop sharing";return}
    try{await fetchPhotos();await api("/j/"+b.id,{method:"DELETE",key:b.key});b.id=b.key="";b.rev=0;await bringHome(b);$("form").close();say("Not shared anymore. It's still on this device.")}catch(x){say(x.message)}},"link");
  const spot=make("div",{className:"spot"});
  popup("Shared",make("label",{},"Link for everyone"),row(viewLink(b.id),"Link copied."),
    make("label",{},"Your secret edit link"),row(editLink(b),"Secret link copied. Keep it safe."),
    para("Anyone with the secret link can change your journal. Save it somewhere: it's the only way to edit from another device, or if you clear this browser.","warn smallp"),
    spot,heads,make("div",{className:"acts"},closeBtn(),btn("save a backup",()=>backup(b),"btn"),stop));shelfSpot(b,spot);oldLetters(b,spot);
}
// Photos that lived on the server are downloaded first, so the journal stays whole on this device.
async function bringHome(b){dirty=true;for(const p of new Set((JSON.stringify(S).match(/"p\/[a-z0-9]+"/g)||[]).map(x=>x.slice(1,-1))))if(homeBlobs[p]){const l="local/"+uid();files[l]={url:URL.createObjectURL(homeBlobs[p]),blob:homeBlobs[p]};swap(S,p,l)}await persist();redraw()}
const homeBlobs={};
async function fetchPhotos(){for(const p of new Set((JSON.stringify(S).match(/"p\/[a-z0-9]+"/g)||[]).map(x=>x.slice(1,-1))))if(!homeBlobs[p])try{const r=await fetch(API+"/"+p);if(r.ok)homeBlobs[p]=await r.blob()}catch{}
  if(book)persist()}
function reportBox(){
  const why=make("textarea",{maxLength:300,placeholder:"what's wrong with it?"});
  popup("Report this journal",para("Use this for things that shouldn't be here, like real people's private info or gross photos."),why,make("div",{className:"acts"},btn("send",async()=>{try{await api(`/j/${viewing.id}/report`,{method:"POST",json:{why:why.value}});$("form").close();say("Reported. Thanks for looking out.")}catch(x){say(x.message)}}),closeBtn()));
}

/* ---- the notes on the front page. These are the first versions; the admin page saves newer ones on the server. ---- */
const FIRST={
  news:{on:true,tag:"Update 2 is out!",until:Date.parse("2027-01-04T09:00:00+05:00"),lines:["Yes I read your feedback and most of the stuff you guys told me, I already was working on it.","Cover stickers: 25 of them, faction logos included. Close your journal and press stickers.","Wendover map: drop pins, highlight areas, draw routes and write on it.","Core stats: spend your 27 points, same as in the game. It's the page after Me, next to your traits and moral alignment.","Magazines, handgun mags and speedloaders, with gunshots. Fire, reload, and count your rounds.","Community shelf: ask to be on the front page so everyone can read yours. It's in the share window.","Handwriting: 7 styles and 5 inks. Press Aa while editing.","Backups: save your journal as a file, and load it back.","Spotify playlists play on the radio now.","Click any page header to rename it while editing."]},
  plans:{on:false,name:"Update 3",state:"Thinking about it",when:"",foot:"Got an idea? Press the feedback button in the top corner.",list:[["Custom covers","put your own picture on the cover."]]},
  notes:{on:true,list:[{t:Date.parse("2027-01-01T20:39:00+05:00"),text:["Baron here, Loving your journals and your theme songs (yes I can super-secretly check your journals, only shared ones ofc...don't ask why :)","Anyways, as I was saying, they are pretty peak, Love them for sure, I'll be adding a ton of more features, let me know if you would like to get anything added"].join("\n\n")}]}};
let words=FIRST;try{words=JSON.parse(kept("words"))||FIRST}catch{}
const bullets=lines=>make("ul",{className:"notes"},...lines.map(t=>make("li",{textContent:t})));
const showNews=n=>popup(n.tag||"Update",bullets(n.lines),make("div",{className:"acts"},btn("got it",()=>$("form").close())));
const showPlans=p=>popup("Planned stuff:-",make("p",{className:"plan"},p.name&&make("b",{textContent:p.name}),p.state&&make("span",{className:"works",textContent:p.state}),p.when&&make("small",{textContent:p.when})),
  make("ul",{className:"notes"},...p.list.map(([b,t])=>make("li",{},b&&make("b",{textContent:b+(t?": ":"")}),t))),p.foot&&para(p.foot,"smallp"),make("div",{className:"acts"},closeBtn()));
function showNotes(n){ // one note per page: swipe, use the arrows, or press the left and right keys
  const list=n.list,strip=make("div",{className:"strip",tabIndex:0,ariaLabel:"Dev notes"},...list.map(x=>make("article",{},x.t>0&&make("time",{textContent:new Date(x.t).toLocaleDateString([],{dateStyle:"medium"})}),...x.text.split(/\n+/).filter(t=>t.trim()).map(t=>para(t)))));
  const where=make("span",{role:"status"}),at=()=>Math.round(strip.scrollLeft/(strip.clientWidth||1)),go=i=>strip.scrollTo({left:i*strip.clientWidth,behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth"});
  const back=btn("‹",()=>go(at()-1),"btn",{ariaLabel:"Newer note"}),on=btn("›",()=>go(at()+1),"btn",{ariaLabel:"Older note"});
  const mark=()=>{const i=at();where.textContent=`${i+1} of ${list.length}`;back.disabled=i<=0;on.disabled=i>=list.length-1};strip.onscroll=mark;
  strip.onkeydown=e=>{if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();go(at()+(e.key==="ArrowRight"?1:-1))}};
  popup("Dev notes",strip,make("div",{className:"acts"},closeBtn(),list.length>1&&make("span",{className:"flip"},back,where,on)));mark();
}
let onAdmin=false;
function showWords(){ // puts up the tags that are switched on
  const {news:n,plans:p,notes:d}=words,newest=Math.max(0,...d.list.map(x=>x.t));
  $("news").hidden=!n.on||!n.tag||(n.until>0&&Date.now()>=n.until);$("news").textContent=n.tag;
  $("bookNews").hidden=$("news").hidden||onAdmin||kept("news-read")===n.tag;$("bookNews").firstChild.textContent=n.tag;$("bookNews").ariaLabel=n.tag; // the same note inside a journal, until this visitor has read it
  $("plans").hidden=!p.on;$("tags").hidden=onAdmin||($("news").hidden&&$("plans").hidden);
  $("devnote").hidden=onAdmin||!d.on||!d.list.length;$("devnote").classList.toggle("fresh",newest>(+kept("note-seen")||0));
}
$("news").onclick=$("bookNews").onclick=()=>{keep("news-read",words.news.tag);showWords();showNews(words.news)};$("plans").onclick=()=>showPlans(words.plans);
$("devnote").onclick=()=>{keep("note-seen",String(Math.max(0,...words.notes.list.map(x=>x.t))));showWords();showNotes(words.notes)};
showWords();setInterval(showWords,30000);

/* ---- stickers on the cover ---- */
const DOODLES=[["skull","Skull"],["radiation","Radiation"],["gas-mask","Gas mask"],["dead-smiley","Dead smiley"],["ace-of-spades","Ace of spades"],["dog-tags","Dog tags"],["keep-out","Keep out"],["the-flash","The flash"],["day-count","Day count"],["patched-heart","Patched heart"],["beans","Beans"],["alien","Alien"],["cactus","Cactus"],["rat","Rat"],["cat","Cat"],["cassette","Cassette"],["duct-tape","Duct tape"],["bullet-holes","Bullet holes"],["blood-hand","Bloody hand"],["claw-marks","Claw marks"]];
const FACTIONS=[["civil-defense-front","Civil Defense Front"],["uscpf","Civilization Preservation Force"],["wendover-rangers","Wendover Rangers Guild"],["wrenwood","Wrenwood"],["sovereigns","The Sovereigns"]];
const STICKERS=[...DOODLES,...FACTIONS],MAXSTICK=10,stickerSrc=k=>`images/stickers/${k}.webp`;
const stickerBox=(s,more={})=>make("span",{className:"st",style:`left:${s.x}%;top:${s.y}%;width:${s.s}%;transform:translate(-50%,-50%) rotate(${s.r}deg)`,...more},make("img",{src:stickerSrc(s.k),alt:"",draggable:false,decoding:"async"}));
let sticking=false,picked=-1;
function stickers(){
  $("stuck").replaceChildren(...S.stickers.map((s,i)=>{const e=stickerBox(s,sticking&&i===picked?{className:"st picked"}:{});e.dataset.n=i;if(sticking&&i===picked)e.append(make("i",{className:"turner",title:"Drag to turn and resize"}));return e}));
}
function setSticking(on){
  sticking=on;picked=-1;body.classList.toggle("sticking",on);$("tray").hidden=!on;$("stickBtn").textContent=on?"✓ done":"stickers";if(S){stickers();tray()}
}
function tray(){
  if(!sticking)return;const s=S.stickers[picked],fix=f=>()=>{f(S.stickers[picked]);changed();stickers()};
  const pick=([k,name])=>{const b=btn("",()=>{if(S.stickers.length>=MAXSTICK){say(`${MAXSTICK} stickers is the most a cover can hold. Peel one off first.`);return}
    S.stickers.push({k,x:28+Math.random()*44,y:46+Math.random()*32,r:Math.round(Math.random()*24-12),s:30});picked=S.stickers.length-1;changed();stickers();tray()},"",{title:name,ariaLabel:"Add "+name});b.append(make("img",{src:stickerSrc(k),alt:"",loading:"lazy"}));return b};
  const old=$("tray").querySelector(".sheet")?.scrollTop||0,oldX=$("tray").querySelector(".sheet")?.scrollLeft||0;
  $("tray").replaceChildren(make("div",{className:"trayhead"},make("b",{textContent:"Stickers"}),make("span",{textContent:`${S.stickers.length} of ${MAXSTICK}`})),
    s?make("div",{className:"trayacts"},btn("↺",fix(s=>s.r=(s.r-15)%360),"",{ariaLabel:"Turn left"}),btn("↻",fix(s=>s.r=(s.r+15)%360),"",{ariaLabel:"Turn right"}),btn("−",fix(s=>s.s=Math.max(10,s.s-4)),"",{ariaLabel:"Smaller"}),btn("+",fix(s=>s.s=Math.min(70,s.s+4)),"",{ariaLabel:"Bigger"}),
      btn("to front",()=>{S.stickers.push(...S.stickers.splice(picked,1));picked=S.stickers.length-1;changed();stickers()},"word"),btn("peel off",()=>{S.stickers.splice(picked,1);picked=-1;changed();stickers();tray()},"word red")):make("p",{textContent:S.stickers.length?"Tap one on the cover to turn, resize or peel it.":"Tap a sticker to put it on. Then drag it around."}),
    make("div",{className:"sheet"},...DOODLES.map(pick),make("h4",{textContent:"Factions"}),...FACTIONS.map(pick)));
  const n=$("tray").querySelector(".sheet");n.scrollTop=old;n.scrollLeft=oldX;
}
$("stuck").onpointerdown=e=>{
  if(!sticking)return;e.preventDefault();const el=e.target.closest(".st"),box=$("stuck").getBoundingClientRect();
  if(!el){if(picked>=0){picked=-1;stickers();tray()}return}
  const n=+el.dataset.n,s=S.stickers[n],turn=e.target.classList.contains("turner"),from={x:e.clientX,y:e.clientY,...{sx:s.x,sy:s.y,r:s.r,s:s.s}},cx=box.left+s.x/100*box.width,cy=box.top+s.y/100*box.height;let moved=false;
  if(picked!==n){picked=n;stickers();tray()}
  const a0=Math.atan2(from.y-cy,from.x-cx),d0=Math.hypot(from.x-cx,from.y-cy)||1,layer=$("stuck");layer.setPointerCapture(e.pointerId);
  layer.onpointermove=m=>{moved=true;
    if(turn){s.r=Math.round(from.r+(Math.atan2(m.clientY-cy,m.clientX-cx)-a0)*57.2958)%360;s.s=Math.round(Math.min(70,Math.max(10,from.s*Math.hypot(m.clientX-cx,m.clientY-cy)/d0))*10)/10}
    else{s.x=Math.round(Math.min(100,Math.max(0,from.sx+(m.clientX-from.x)/box.width*100))*10)/10;s.y=Math.round(Math.min(100,Math.max(0,from.sy+(m.clientY-from.y)/box.height*100))*10)/10}
    layer.children[n].style.cssText=`left:${s.x}%;top:${s.y}%;width:${s.s}%;transform:translate(-50%,-50%) rotate(${s.r}deg)`};
  layer.onpointerup=layer.onpointercancel=()=>{layer.onpointermove=layer.onpointerup=layer.onpointercancel=null;if(moved)changed()};
};
addEventListener("keydown",e=>{
  if(!sticking||picked<0||document.querySelector("dialog[open]")||/INPUT|TEXTAREA/.test(e.target.tagName))return;const s=S.stickers[picked],m={ArrowLeft:["x",-1],ArrowRight:["x",1],ArrowUp:["y",-1],ArrowDown:["y",1]}[e.key];
  if(m)s[m[0]]=Math.min(100,Math.max(0,s[m[0]]+m[1]));else if(e.key==="Delete"||e.key==="Backspace"){S.stickers.splice(picked,1);picked=-1;tray()}else return;e.preventDefault();changed();stickers();
});
$("stickBtn").onclick=()=>setSticking(!sticking);
// a small closed journal, as it stands on a shelf
const miniBook=(d,name,more={})=>make(more.href?"a":"button",{...(more.href?{}:{type:"button"}),className:"mini",ariaLabel:"Open "+name,data:{cover:d.cover||"brown"},...more},make("b",{textContent:name}),make("span",{className:"stuck"},...(d.stickers||[]).map(s=>stickerBox(s))),make("i"));

/* ---- handwriting and ink ---- */
const HANDS=[["kalam","Everyday"],["caveat","Quick"],["patrick","Neat"],["apple","Old cursive"],["scrawl","Scrawl"],["marker","Marker"],["typed","Typewriter"]],INKS=[["blue","Blue","#1d2940"],["black","Black","#17130e"],["red","Red","#7a1f14"],["green","Green","#2b4a26"],["pencil","Pencil","#4b4a47"]];
const penLook=()=>{const d=S&&!body.classList.contains("home")?S:{};body.dataset.hand=d.hand||"kalam";body.dataset.ink=d.ink||"blue"};
function penForm(){
  const draw=()=>{const line=HANDS.map(([id,name])=>{const b=btn("",()=>{S.hand=id;changed();penLook();draw()},"hand",{ariaPressed:String(S.hand===id),data:{hand:id}});b.append(make("small",{textContent:name}),make("span",{textContent:"Still alive. Day 42, 3 rounds left."}));return b});
    const dots=INKS.map(([id,name,c])=>{const b=btn("",()=>{S.ink=id;changed();penLook();draw()},"",{ariaPressed:String(S.ink===id),title:name,ariaLabel:name+" ink",style:"--c:"+c});return b});
    popup("My handwriting",make("div",{className:"hands",data:{ink:S.ink}},...line),make("label",{textContent:"Ink"}),make("div",{className:"inks"},...dots),make("div",{className:"acts"},closeBtn()))};draw();
}
$("penBtn").onclick=penForm;

/* ---- backups: the whole journal in one file ---- */
const asText=b=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(b)});
async function backup(b){
  if(b===book)await persist();say("Packing it up...");
  const d=JSON.parse(JSON.stringify(b.S)),photos={};let lost=0;
  for(const p of new Set((JSON.stringify(d).match(/"(?:p|local)\/[a-z0-9]+"/g)||[]).map(x=>x.slice(1,-1))))try{let f=b.photos?.[p];if(!f){const r=await fetch(API+"/"+p);if(!r.ok)throw 0;f=await r.blob()}photos[p]=await asText(f)}catch{lost++}
  const name=(d.label||d.fields?.[0]?.v||"my").replace(/[^\p{L}\p{N} _-]+/gu,"").trim().replace(/\s+/g,"-").slice(0,40)||"my",day=new Date().toLocaleDateString("en-CA");
  const a=make("a",{href:URL.createObjectURL(new Blob([JSON.stringify({app:"survivor-journals",v:2,saved:Date.now(),journal:d,photos})],{type:"application/json"})),download:`${name}-journal-${day}.json`});body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  say(lost?`Saved, but ${lost} photo${lost>1?"s":""} couldn't be packed. Try again with a connection.`:"Backup saved to your downloads.");
}
async function restore(file){
  let d;try{if(file.size>6e7)throw 0;d=JSON.parse(await file.text());if(d?.app!=="survivor-journals"||!d.journal||typeof d.journal!=="object")throw 0}catch{say("That isn't a Survivor Journals backup.");return}
  const s=tidy(d.journal),photos={};
  for(const p of new Set((JSON.stringify(s).match(/"(?:p|local)\/[a-z0-9]+"/g)||[]).map(x=>x.slice(1,-1)))){let to="";const t=d.photos?.[p];
    if(typeof t==="string"&&t.length<8e5&&/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(t)&&Object.keys(photos).length<60)try{const raw=atob(t.slice(t.indexOf(",")+1)),u=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)u[i]=raw.charCodeAt(i);to="local/"+uid()+Object.keys(photos).length;photos[to]=new Blob([u],{type:t.slice(5,t.indexOf(";"))})}catch{to=""}
    swap(s,p,to)}
  s.photos=s.photos.filter(x=>x.src);const b={lid:uid(),S:s,photos,id:"",key:"",rev:0,t:Date.now()};await putBook(b);location.hash="b="+b.lid;say("Loaded. It's a new journal on this device, not shared yet.");
}
const restoreBtn=()=>{const f=make("input",{type:"file",accept:".json,application/json"});f.onchange=()=>f.files[0]&&restore(f.files[0]);return make("label",{className:"btn"},"load a backup",f)};

/* ---- the community shelf: journals whose owners asked, and the admin said yes ---- */
let commons=[],allOut=false;try{commons=JSON.parse(kept("commons"))||[]}catch{}
// Cassian's cover in "See a finished one". While he's on the community shelf it follows the cover that was approved there
const EXAMPLE={id:"st8kstszg",label:"Cassian",cover:"navy",stickers:[["dog-tags",17.3,49.2,-11,15.3],["alien",81.3,46.6,41,13.4],["cassette",34.3,10.7,-10,13.2],["cat",88.4,88.7,0,13.1],["rat",78.5,91.2,-4,10],["bullet-holes",22.6,80,-18,15.7],["beans",31.5,51.7,7,14.1],["patched-heart",69.8,78.8,-10,23.5],["day-count",44.6,81.6,6,31.6],["ace-of-spades",45,54,-15,15.5]].map(([k,x,y,r,s])=>({k,x,y,r,s}))};
function showExample(){const d=tidy(commons.find(c=>c.id===EXAMPLE.id)||EXAMPLE),m=$("example").querySelector(".mini");m.dataset.cover=d.cover;m.querySelector("b").textContent=d.label;m.querySelector(".stuck").replaceChildren(...d.stickers.map(s=>stickerBox(s)))}
function commonShelf(){
  showExample();
  const box=$("commons");box.hidden=onAdmin||!commons.length;if(box.hidden)return;const few=allOut?commons:commons.slice(0,10);
  box.replaceChildren(make("h2",{textContent:"Community shelf"}),make("p",{className:"fine",textContent:"Survivors who let everyone read theirs."}),make("div",{className:"row"},...few.map(c=>{const d=tidy(c);return make("div",{className:"onshelf"},miniBook(d,d.label||"My Journal",{href:"#j="+c.id}))})),...(commons.length>few.length?[btn(`show all ${commons.length}`,()=>{allOut=true;commonShelf()},"btn")]:[]));
}
const getCommons=()=>API&&api("/shelf").then(d=>{commons=d.shelf;keep("commons",JSON.stringify(commons));if(body.classList.contains("home"))commonShelf()}).catch(()=>{});
const SHELF=["You asked to be on the community shelf. BaronSioux reads it first.","You're on the community shelf! Everyone can find your journal on the front page.","This one wasn't put on the community shelf."];
async function shelfSpot(b,box){ // inside the share window
  let s=null;const draw=()=>{const ok=s?.ok;box.replaceChildren(make("label",{textContent:"Community shelf"}),para(s?SHELF[ok]+(ok===2&&s.why?` Reason: ${s.why}`:""):"Want everyone to find it on the front page? Ask, and BaronSioux reads it first.","smallp"),
    btn(!s?"ask to be on it":ok===2?"ask again":ok?"take mine off":"never mind",async()=>{try{const on=!s||ok===2;await api(`/j/${b.id}/shelf`,{method:"PUT",key:b.key,json:{on}});s=on?{ok:0}:null;draw();getCommons()}catch(x){say(x.message)}},"btn"))};
  draw();try{const d=await api(`/j/${b.id}?rev=${b.rev}`,{key:b.key});s=d.shelf||null;draw();const n=d.reads;if(book===b)showReads(n);box.before(make("p",{className:"smallp",textContent:n?`Your journal was ${readBy(n)}. Only you can see this.`:"Nobody else has read it yet."}))}catch{}
}
const readBy=n=>`read by ${n} ${n===1?"person":"people"}`;
function showReads(n){$("reads").textContent=n?readBy(n):"";body.classList.toggle("hasreads",!!n)}
setInterval(async()=>{const b=book;if(!b?.id||document.hidden)return;try{const d=await api(`/j/${b.id}?rev=${b.rev}`,{key:b.key});if(book===b)showReads(d.reads)}catch{}},120000);
function shelfNews(b,s){ // tells the owner once, the next time they open it
  const now=s&&s.ok?s.ok+":"+s.decided:"";if(now&&b.shelfSeen!==now){b.shelfSeen=now;persist();say(s.ok===1?SHELF[1]:SHELF[2]+(s.why?` Reason: ${s.why}`:""))}
}

/* ---- moving between the shelf, a journal of yours, and someone else's ---- */
function setEditing(on){if(sticking)setSticking(false);editing=on;body.classList.toggle("editing",on);$("pencil").textContent=on?"✓ done":"✎ edit";redraw();cover()}
function openBook(d,mineToo){
  showReads(0);  setSticking(false);  onAdmin=false;clearTimeout(adminTimer);finish?.();airOff();at=0;L=R=null;spreads=[];body.classList.remove("home");body.classList.add("closed");coverEl.classList.remove("undone");$("book").append(coverEl);$("form").open&&$("form").close();$("soundbox").hidden=true;
  S=tidy(d);$("pencil").hidden=!mineToo;$("report").hidden=mineToo||!viewing;$("share").textContent=mineToo?"share":"copy link";$("save").hidden=!mineToo;setEditing(mineToo);scrollTo(0,0);
}
async function openMine(b){
  viewing=null;book=b;stuck=false;dirty=!!b.dirty;for(const p in files)delete files[p];for(const [p,blob] of Object.entries(b.photos||{}))if(p.startsWith("p/")){homeBlobs[p]=blob;files[p]={url:URL.createObjectURL(blob)}}else files[p]={url:URL.createObjectURL(blob),blob};
  openBook(b.S,true);mark(b.id?"":"saved on this device ✓");
  if(!b.id)return;
  try{const d=await api(`/j/${b.id}?rev=${b.rev}`,{key:b.key});if(book!==b)return;shelfNews(b,d.shelf);showReads(d.reads);
    if(d.same){if(dirty)push();else mark("saved ✓")}
    else if(!dirty){b.rev=d.rev;S=tidy(d.data);redraw();cover();await persist();mark("saved ✓")}
    else push(); // both changed: the server answers 409 and the person picks
    fetchPhotos();
  }catch(x){if(book!==b)return;if(x.status===404){b.id=b.key="";b.rev=0;await bringHome(b);say("The shared copy was taken down. Yours is still on this device.")}else mark("offline: kept on this device",true)}
}
async function newBook(){const b={lid:uid(),S:blank(),photos:{},id:"",key:"",rev:0,t:Date.now()};await putBook(b).catch(()=>{});location.hash="b="+b.lid}
async function leave(){if(book){await persist();if(dirty&&book.id)await push()}book=null;viewing=null}
function removeBook(b){
  dropBook(b.lid).then(()=>home());say("Took it off the shelf."+(b.id?" The shared link still works.":""),()=>putBook(b).then(()=>home()));
}
async function home(admin){setSticking(false);airOff();tvOff();onAdmin=admin===true;body.classList.toggle("admin",onAdmin);if(!onAdmin){clearTimeout(adminTimer);unsaved=false}
  finish?.();body.classList.add("home","closed");body.classList.remove("editing");editing=false;document.title="Survivor Journals";$("intro").hidden=$("example").hidden=$("contact").hidden=false;showWords();penLook();commonShelf();
  const books=await allBooks();
  $("shelf").replaceChildren(...books.map(b=>{const d=tidy(b.S),n=d.label||d.fields[0]?.v||"My Journal",m=miniBook(d,n,{onclick:()=>location.hash="b="+b.lid});
    return make("div",{className:"onshelf"},m,make("small",{textContent:b.id?"shared":"only on this device"}),btn("backup",()=>backup(b),"link")," ",btn("throw out",()=>removeBook(b),"link"))}));
  $("homeacts").replaceChildren(btn(books.length?"+ new journal":"start my journal",newBook,"btn big"),btn("I have an edit link",()=>ask("Open with a secret link",[["link","Paste your secret edit link",""]],v=>{const m=v.link.match(/e=([a-z0-9]+\.[a-z0-9]+)/);if(m)location.hash="e="+m[1];else say("That isn't a secret edit link.")})),restoreBtn());
  $("homenote").textContent=volatile?"This browser is blocking storage, so journals won't be kept. Try a normal window instead of a private one.":"Journals stay on this device until you share them. Clearing your browser data deletes the ones you haven't shared. The site counts visits, but never who or where you are.";
}
async function view(id){
  try{const d=await api("/j/"+id);viewing={id,rev:d.rev};openBook(d.data,false)}
  catch(x){await home();if(API&&x.status===404)popup("This journal isn't shared anymore",para("Its owner stopped sharing it, or it was taken down. Nothing is wrong on your side."),para("If someone sent you this link, ask them for a new one. Links stop working for good when a journal is unshared."),make("div",{className:"acts"},closeBtn()));else say(!API?"Sharing isn't switched on yet.":x.message)}
}
async function route(){
  await leave();const h=location.hash.slice(1);let m;
  if(h==="admin")return admin();
  if((m=h.match(/^b=([a-z0-9]+)$/))){const b=(await allBooks()).find(b=>b.lid===m[1]);if(b)return openMine(b)}
  if((m=h.match(/^j=([a-z0-9]{6,20})$/))){const b=(await allBooks()).find(b=>b.id===m[1]);return b?openMine(b):view(m[1])}
  if((m=h.match(/^e=([a-z0-9]{6,20})\.([a-z0-9]{20,60})$/))){
    const [,id,k]=m,old=(await allBooks()).find(b=>b.id===id);
    try{if(!old){const d=await api("/j/"+id,{key:k});if(!d.mine){await home();say("That secret link doesn't work.");history.replaceState(null,"",SITE);return}
        const b={lid:uid(),S:tidy(d.data),photos:{},id,key:k,rev:d.rev,t:Date.now()};await putBook(b);history.replaceState(null,"","#b="+b.lid);return openMine(b)}
      history.replaceState(null,"","#b="+old.lid);return openMine(old); // the key never stays in the address bar
    }catch(x){history.replaceState(null,"",SITE);await home();say(x.status===404?"That journal doesn't exist anymore.":x.message);return}
  }
  home();
}
$("homeBtn").onclick=()=>{if(location.hash)location.hash="";else route()};$("share").onclick=shareBox;$("report").onclick=reportBox;$("coverBtn").onclick=coverForm;$("pencil").onclick=()=>setEditing(!editing);
addEventListener("hashchange",route);
addEventListener("pagehide",()=>{if(book)persist()});
document.addEventListener("visibilitychange",()=>{if(document.hidden&&book){persist();if(dirty&&book.id)push()}});
addEventListener("beforeunload",e=>{if(book?.id&&dirty)e.preventDefault()});
setInterval(async()=>{if(!viewing||document.hidden)return;const v=viewing;try{const d=await api(`/j/${v.id}?rev=${v.rev}`);if(viewing===v&&!d.same){v.rev=d.rev;S=tidy(d.data);redraw();cover()}}catch{}},60000);

/* ---- who's here: a random code that changes every day, and which journal is open. No names, addresses or places. ---- */
const dayNow=()=>Math.floor((Date.now()+5*36e5)/864e5);
let lastPing="";
function ping(){
  if(!API||document.hidden||onAdmin||kept("is-admin"))return;
  const d=dayNow();let [day,v,...opened]=(kept("visit")||"").split(",");if(+day!==d||!v){v=Array.from(crypto.getRandomValues(new Uint8Array(18)),x=>(x%36).toString(36)).join("");opened=[]}
  const j=viewing?.id||book?.id||"",o=!!viewing&&!opened.includes(j);const read=(kept("read")??opened.join(",")).split(",").filter(Boolean),r=!!viewing&&!read.includes(j);if(r)read.push(j);keep("read",read.slice(-2000).join(",")); // which journals this browser has read stays here; the server only hears "a new reader"
  if(o)opened.push(j);keep("visit",[d,v,...opened.slice(-200)].join(","));
  const w=book&&editing?1:0;lastPing=j+w;fetch(API+"/ping",{method:"POST",body:JSON.stringify({v,j,w,o:o?1:0,r:r?1:0})}).catch(()=>{});
}
setInterval(ping,90000);setInterval(()=>{if((viewing?.id||book?.id||"")+(book&&editing?1:0)!==lastPing)ping()},4000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)ping()});

/* ---- admin: open the site with #admin ---- */
function when(t){ // "Jan 1, 2027, 6:02 PM (3 min ago)"
  const m=Math.max(0,Math.floor((Date.now()-t)/6e4)),h=Math.floor(m/60),d=Math.floor(h/24);
  return new Date(t).toLocaleString([],{dateStyle:"medium",timeStyle:"short"})+` (${m<1?"just now":m<60?m+" min ago":h<24?h+(h>1?" hours ago":" hour ago"):d+(d>1?" days ago":" day ago")})`;
}
let adminTimer=0,unsaved=false;
addEventListener("beforeunload",e=>{if(onAdmin&&unsaved)e.preventDefault()});
async function admin(){
  onAdmin=true;await home(true);$("intro").hidden=$("example").hidden=$("contact").hidden=true;showWords();
  $("commons").hidden=true;let k="",d=null,now=null,tab="now",open="";try{k=sessionStorage.getItem("admin")||"";tab=sessionStorage.getItem("admin-tab")||"now"}catch{}
  const known=kept("journals-seen")?.split(","),seen=+kept("feedback-seen")||0; // what was already there on the last visit
  const h2=t=>{const [,a,b]=t.match(/^(.*?)( \(.*\))?$/);return make("h2",{},a,b&&make("span",{textContent:b}))},sec=(...x)=>make("section",{className:"fbs"},...x),table=(heads,rows,c="")=>make("div",{className:"wide"},make("table",{className:"adm "+c},make("tr",{},...heads.map(t=>make("th",{textContent:t}))),...rows));
  const td=(...x)=>make("td",{},...x.map(y=>typeof y==="number"?String(y):y)),n=(x,one,many=one+"s")=>`${x} ${x===1?one:many}`,link=j=>make("a",{href:"#j="+j.id,target:"_blank",rel:"noopener",textContent:j.name||"(no name)"});
  const isNew=j=>known?!known.includes(j.id):!!j.born;
  // messages with any of these never arrive
  const blocked=make("details",{className:"fb words",ontoggle:async()=>{
    if(!blocked.open||blocked.children.length>1)return;
    try{const {list}=await api("/blocked",{key:k}),area=make("textarea",{value:list.join("\n"),rows:12,spellcheck:false,ariaLabel:"Blocked words, one on each line"});
      blocked.append(para("One on each line. Feedback and reports with any of these don't get sent, and nothing is saved. Put a * on both sides, like *word*, to also stop it inside longer words."),area,btn("save the list",async()=>{try{const r=await api("/blocked",{method:"PUT",key:k,json:{list:area.value.split("\n")}});area.value=r.list.join("\n");say(`Saved. ${r.list.length} blocked.`)}catch(x){say(x.message)}},"btn"))}catch(x){say(x.message)}}},make("summary",{},make("span",{textContent:"Show the list (it has slurs in it)"})));
  const write=j=>ask("Write to the owner of "+(j.name||"this journal"),[["v","Only they can read it, and they can answer once. They'll see it next time they open the site","","long"]],async v=>{if(await put("/letter/"+j.id,{method:"POST",json:v})){say("Sent. They'll see it next time they visit.");load()}});
  const put=async(path,o)=>{try{await api(path,{...o,key:k});return true}catch(x){say(x.message);return false}};
  const twice=(text,sure,go)=>{let s=false;const b=btn(text,()=>{if(!s){s=true;b.textContent=sure;setTimeout(()=>{s=false;b.textContent=text},5000);return}go()},"link");return b};
  const bin=path=>twice("delete","sure?",async()=>{if(await put(path,{method:"DELETE"}))load()});
  let find="",sort="updated";
  const logs={},shown=new Set(); // the days that are open, and what was in them
  function dayRow(x){
    const body=make("div",{className:"daylog"}),name=x.d===now.today?"Today":x.d===now.today-1?"Yesterday":new Date(x.d*864e5).toLocaleDateString([],{weekday:"short",month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
    const say2=l=>{const j=l.j&&(l.there?link({id:l.j,name:l.name}):make("b",{textContent:l.name||"a removed journal"}));return l.what==="came"?["someone came on"]:l.what==="back"?["someone came back"]:l.what==="opened"?["someone opened ",j]:j?["the owner wrote in ",j]:["someone wrote in a journal that isn't shared"]};
    const fill=()=>{const r=logs[x.d];body.replaceChildren(...(!r?[para("loading...")]:r.length?r.map(l=>make("div",{},make("time",{textContent:new Date(l.t).toLocaleTimeString([],{timeStyle:"short"})}),make("span",{},...say2(l)))):[para("Only the totals were saved for this day.")]))};
    const get=async()=>{fill();try{logs[x.d]=(await api("/log/"+x.d,{key:k})).log;fill()}catch(e){body.replaceChildren(para(e.message))}};
    const e=make("details",{className:"fb day",open:shown.has(x.d)},make("summary",{},make("b",{textContent:name}),make("span",{textContent:[n(x.people,"person","people"),n(x.opens,"journal opened","journals opened"),n(x.writers,"person wrote","people wrote")].join(", ")})),body);
    e.ontoggle=()=>{if(e.open===shown.has(x.d))return;if(e.open){shown.add(x.d);get()}else shown.delete(x.d)};if(e.open)get();return e;
  }

  const tabs={
    now(){
      const big=(x,t)=>make("div",{className:"big"},make("b",{textContent:String(x)}),make("span",{textContent:t})),t=now?.days.find(x=>x.d===now.today)||{people:0,writers:0,opens:0},late=[...d.journals].sort((a,b)=>b.n-a.n),news=late.filter(isNew).length;
      const bell=make("input",{type:"checkbox",checked:!!kept("admin-bell"),onchange:()=>keep("admin-bell",bell.checked?"1":null)});
      return [sec(h2("Right now"),make("div",{className:"bigs"},big(now?.now??"...","on the site"),big(now?.reading??"...","reading a journal"),big(now?.writing??"...","writing in theirs")),
          now?.on.length?make("ul",{className:"notes"},...now.on.map(j=>make("li",{},link(j),": "+[j.reading&&j.reading+" reading",j.writing&&"owner is writing"].filter(Boolean).join(", ")))):para("No shared journal is open right now."),
          make("label",{className:"tick"},bell,"tell me when someone comes on (keep this page open)")),
        sec(h2("Today"),make("div",{className:"bigs"},big(t.people,"people visited"),big(t.writers,"opened their own journal"),big(t.opens,"journals opened"),now?.visits!==undefined&&big(now.visits.toLocaleString("en"),"visits in total"))),
        sec(h2("Newly added"+(news?` (${news} new)`:"")),...(late.length?late.slice(0,Math.max(5,Math.min(news,30))).map(j=>make("div",{className:"fb added"+(isNew(j)?" new":"")},make("b",{},link(j)),make("time",{textContent:j.born?when(j.born):"shared before dates were saved"}))):[para("Nothing yet.")])),
        !!now&&sec(h2("Daily log"),...(now.days.length?now.days.map(dayRow):[para("No visits yet.")])),
        make("p",{className:"fine",textContent:"Each browser counts once a day. Yours isn't counted. People who leave drop off after about 3 minutes."})];
    },
    journals(){
      const list=make("div"),draw=()=>{
        const by={updated:j=>j.updated,added:j=>j.n,views:j=>j.views||0,photos:j=>j.photos,reports:j=>j.reports,name:0}[sort],q=find.toLowerCase(),rows=d.journals.filter(j=>!q||((j.name||"")+" "+(j.note||"")).toLowerCase().includes(q)).sort((a,b)=>by?by(b)-by(a):(a.name||"").localeCompare(b.name||""));
        list.replaceChildren(rows.length?table(["Journal","Last change","Photos","Read by","Reports",""],rows.map(j=>make("tr",{className:j.reports?"bad":""},make("td",{className:isNew(j)?"new":""},link(j),j.note&&make("i",{textContent:j.note})),td(when(j.updated)),td(j.photos),td(j.views||0),td(j.reports?`${j.reports}: ${j.why||"no reason given"}`:"",!!j.reports&&make("br"),!!j.reports&&btn("it's fine, clear",async()=>{if(await put("/mark/"+j.id,{method:"PUT",json:{clear:1}}))load()},"link")),
          td(btn(j.note?"edit note":"add note",()=>ask("Your note about "+(j.name||"this journal"),[["v","Only you can see this",j.note||"","text",true]],async v=>{if(await put("/mark/"+j.id,{method:"PUT",json:v}))load()}),"link")," ",btn("write to them",()=>write(j),"link")," ",bin("/j/"+j.id))))):para("No journals match."))};
      const box=make("input",{type:"search",placeholder:"find a name or a note",value:find,ariaLabel:"Find a journal",oninput:()=>{find=box.value;draw()}}),pick=make("select",{ariaLabel:"Sort by",onchange:()=>{sort=pick.value;draw()}},...[["updated","last changed"],["added","newest"],["views","most read"],["photos","most photos"],["reports","reported first"],["name","A to Z"]].map(([value,textContent])=>make("option",{value,textContent})));pick.value=sort;draw();
      const unread=d.letters.filter(l=>l.at>seen).length,row=l=>make("div",{className:"fb said"+(l.at>seen?" new":"")},make("b",{},"To ",link({id:l.j,name:l.name})),make("time",{textContent:when(l.t)}),para(l.v),
        l.a?make("div",{className:"answer"},make("h4",{textContent:"They answered "+when(l.at)}),para(l.a)):make("small",{textContent:l.seen?"They read it "+when(l.seen)+". No answer yet. ":"They haven't seen it yet. "}),bin("/letter/"+l.id));
      return [d.letters.length&&sec(h2(`Your notes to people (${d.letters.length}${unread?`, ${unread} new`:""})`),...[...d.letters].sort((a,b)=>(b.at||b.t)-(a.at||a.t)).map(row)),sec(h2(`Journals (${d.journals.length})`),make("div",{className:"bar"},box,pick),list)];
    },
    feedback(){
      const rank={"":0,planned:1,done:2,nope:2},all=[...d.feedback].sort((a,b)=>rank[a.mark||""]-rank[b.mark||""]||b.t-a.t),fresh=all.filter(f=>f.t>seen).length;
      const note=f=>{const pick=make("select",{ariaLabel:"Mark as",onchange:async()=>{if(await put("/mark/"+f.id,{method:"PUT",json:{v:pick.value}}))load()}},...[["","not sorted yet"],["planned","planned"],["done","done"],["nope","not doing it"]].map(([value,textContent])=>make("option",{value,textContent})));pick.value=f.mark||"";
        const e=make("details",{className:"fb"+(f.t>seen?" new":"")+(rank[f.mark]===2?" over":""),open:open===f.id,ontoggle:()=>{if(e.open)open=f.id;else if(open===f.id)open=""}},make("summary",{},make("b",{textContent:f.who||"someone"}),f.mark&&make("em",{textContent:f.mark}),make("time",{textContent:when(f.t)}),make("span",{textContent:(f.think||f.want).slice(0,90)})),
          f.think&&make("h4",{textContent:"What they think"}),f.think&&para(f.think),f.want&&make("h4",{textContent:"What to add"}),f.want&&para(f.want),f.reply&&make("div",{className:"answer"},make("h4",{textContent:f.seen?"You replied. They read it "+when(f.seen):"You replied. They haven't seen it yet"}),para(f.reply)),
          make("div",{className:"bar"},pick,f.can?btn(f.reply?"change reply":"reply",()=>ask("Reply to "+(f.who||"someone"),[["v","They'll see this the next time they open the site","" +(f.reply||""),"long",true]],async v=>{if(await put("/reply/"+f.id,{method:"PUT",json:{v:v.v}})){say(v.v?"Sent. They'll see it next time they visit.":"Reply taken back.");load()}}),"btn"):make("small",{textContent:"Sent before replies existed"}),bin("/feedback/"+f.id)));return e};
      return [sec(h2(`Feedback (${all.length}${fresh?`, ${fresh} new`:""})`),...(all.length?all.map(note):[para("Nothing yet.")])),sec(h2("Blocked words"),blocked)];
    },
    front(){return [editor()]},
    shelf(){
      const by=ok=>d.shelf.filter(x=>x.ok===ok),put2=async(x,o)=>{if(await put("/shelf/"+x.j,{method:"PUT",json:{rev:x.rev,...o}})){getCommons()}load()};
      const no=(x,t)=>btn(t,()=>ask(t==="no"?"Turn it down":"Take it off",[["why","Tell them why (optional, they can read this)","","long",true]],v=>put2(x,{ok:2,why:v.why})),"btn");
      const card=(x,...acts)=>{const c=tidy({cover:x.cover,stickers:x.stickers,label:x.name});return make("div",{className:"ask"},miniBook(c,x.name||"(no name)",{href:"#j="+x.j,target:"_blank",rel:"noopener"}),make("div",{},make("b",{},link({id:x.j,name:x.name})),...acts))};
      const wait=by(0),on=by(1),off=by(2);
      return [sec(h2(`Waiting for you (${wait.length})`),...(wait.length?[para("Open each one and read it before you say yes."),...wait.map(x=>card(x,make("small",{textContent:"asked "+when(x.t)}),make("div",{className:"bar"},btn("put it on the shelf",()=>put2(x,{ok:1}),"btn"),no(x,"no"))))]:[para("Nobody's waiting.")])),
        sec(h2(`On the shelf (${on.length})`),...(on.length?on.map(x=>card(x,x.rev>x.seen&&make("small",{className:"hot",textContent:`changed since you approved it: ${when(x.updated)}`}),make("div",{className:"bar"},x.rev>x.seen&&btn("looked at it, it's fine",()=>put2(x,{ok:1}),"btn"),no(x,"take it off")))):[para("Empty for now.")])),
        off.length&&sec(h2(`Turned down (${off.length})`),...off.map(x=>make("div",{className:"fb added"},make("b",{},link({id:x.j,name:x.name})),x.why&&make("span",{textContent:x.why}),btn("put it on after all",()=>put2(x,{ok:1}),"link"))))].filter(Boolean);
    },
    removed(){return [sec(h2("Removed journals"),d.gone.length?table(["Journal","When","Who did it","Old link"],d.gone.map(g=>make("tr",{},td(g.name||"(no name)"),td(when(g.t)),td(g.who==="admin"?"you":"the owner stopped sharing"),td(g.id)))):para("None yet. Journals removed from now on show up here for 30 days, so you can tell why a link stopped working."))]},
  };
  let form=null;const editor=()=>form??=buildEditor();
  function buildEditor(){
    const w=structuredClone(words),later=make("span",{role:"status"}),touch=()=>{unsaved=true;later.textContent="not saved yet"};
    const tick=(o,t)=>{const e=make("input",{type:"checkbox",checked:o.on,onchange:()=>{o.on=e.checked;touch()}});return make("label",{className:"tick"},e,t)};
    const line=(o,key,t,max)=>{const e=make("input",{value:o[key],maxLength:max,oninput:()=>{o[key]=e.value;touch()}});return make("label",{},t,e)};
    const area=(t,value,set,rows,max=8000)=>{const e=make("textarea",{value,rows,maxLength:max,oninput:()=>{set(e.value);touch()}});return make("label",{},t,e)};
    const rows=v=>v.split("\n").map(x=>x.trim()).filter(Boolean),local=t=>{if(!t)return"";const x=new Date(t);return new Date(t-x.getTimezoneOffset()*6e4).toISOString().slice(0,16)};
    const until=make("input",{type:"datetime-local",value:local(w.news.until),onchange:()=>{w.news.until=until.value?new Date(until.value).getTime():0;touch()}}),inDays=x=>btn(x?`in ${x} days`:"never",()=>{w.news.until=x?Date.now()+x*864e5:0;until.value=local(w.news.until);touch()},"link");
    const notes=make("div"),drawNotes=()=>notes.replaceChildren(...w.notes.list.map((x,i)=>make("div",{className:"card"},area(x.t?new Date(x.t).toLocaleDateString([],{dateStyle:"medium"}):"Note",x.text,v=>x.text=v,4,2000),
      make("div",{className:"bar"},i>0&&btn("move up",()=>{w.notes.list.splice(i-1,0,...w.notes.list.splice(i,1));touch();drawNotes()},"link"),twice("delete","sure?",()=>{w.notes.list.splice(i,1);touch();drawNotes()})))));drawNotes();
    const save=btn("save changes",async()=>{save.disabled=true;
      try{const r=await api("/site",{method:"PUT",key:k,json:w});words=r.words;keep("words",JSON.stringify(words));unsaved=false;form=null;showWords();render();say("Saved. It's on the front page now.")}catch(x){say(x.message)}save.disabled=false});
    return make("div",{className:"editor"},
      sec(h2("Update note"),tick(w.news,"show it"),line(w.news,"tag","Words on the tag",60),area("What's new, one thing per line",w.news.lines.join("\n"),v=>w.news.lines=rows(v),7),make("label",{},"Takes itself down on (empty means never)",until),make("div",{className:"bar"},inDays(2),inDays(7),inDays(0)),btn("see how it looks",()=>showNews(w.news))),
      sec(h2("Planned stuff"),tick(w.plans,"show it"),line(w.plans,"name","Name",60),line(w.plans,"state","Red label",60),line(w.plans,"when","Line under it",120),area("What's coming, one per line, like:   Name: what it does",w.plans.list.map(([a,b])=>a+(a&&b?": ":"")+b).join("\n"),v=>w.plans.list=rows(v).map(x=>{const i=x.indexOf(":");return i>0&&i<=60?[x.slice(0,i).trim(),x.slice(i+1).trim()]:["",x]}),7),line(w.plans,"foot","Last line",300),btn("see how it looks",()=>showPlans(w.plans))),
      sec(h2("Dev notes"),tick(w.notes,"show them"),para("The first one shows first. People swipe to see the rest."),btn("+ new note",()=>{w.notes.list.unshift({t:Date.now(),text:""});touch();drawNotes();notes.querySelector("textarea").focus()}),notes,btn("see how they look",()=>{const l=w.notes.list.filter(x=>x.text.trim());l.length?showNotes({list:l}):say("Write a note first.")})),
      make("div",{className:"savebar"},save,later,btn("undo my changes",()=>{unsaved=false;form=null;render()},"link")));
  }
  const nav=make("div",{className:"atabs",role:"tablist"}),out=make("div",{className:"apage"});
  function render(){
    if(!d||!onAdmin)return;const fresh=d.feedback.filter(f=>f.t>seen).length,bad=d.journals.filter(j=>j.reports).length,said=d.letters.filter(l=>l.at>seen).length;
    nav.replaceChildren(...[["now","Visitors",now?.now],["journals","Journals",[bad&&bad+" reported",said&&said+" answered"].filter(Boolean).join(", ")],["feedback","Feedback",fresh&&fresh+" new"],["shelf","Shelf",(now?.waiting??d.shelf.filter(x=>!x.ok).length)||0],["front","Front page"],["removed","Removed"]].map(([id,t,x])=>btn(t+(x?` (${x})`:""),()=>{tab=id;try{sessionStorage.setItem("admin-tab",id)}catch{}render()},"btn",{role:"tab",ariaSelected:String(tab===id)})));
    out.replaceChildren(...(tabs[tab]||tabs.now)().filter(Boolean));$("shelf").replaceChildren(nav,out);
    document.title=(now?.now?`(${now.now}) `:"")+"Admin";
  }
  const live=async()=>{ // asks who's here twice a minute while this page is open
    clearTimeout(adminTimer);if(!onAdmin)return;
    if(!document.hidden||kept("admin-bell"))try{const was=now?.now,asked=now?.waiting,r=await api("/live",{key:k});if(!onAdmin)return;now=r;if(asked!==undefined&&r.waiting>asked){say("Someone asked to be on the community shelf.");load()}
      if(was!==undefined&&r.now>was&&kept("admin-bell")){say(n(r.now,"person","people")+" on the site now.");pageSound()}
      if(tab==="now"&&!out.contains(document.activeElement))render();else document.title=(r.now?`(${r.now}) `:"")+"Admin"}catch{}
    clearTimeout(adminTimer);if(onAdmin)adminTimer=setTimeout(live,30000);
  };
  const load=async()=>{
    try{const [x,w]=await Promise.all([api("/admin",{key:k}),api("/site").catch(()=>({}))]);d=x;if(w.words&&!unsaved){words=w.words;keep("words",JSON.stringify(words));form=null;showWords()}try{sessionStorage.setItem("admin",k)}catch{}keep("is-admin","1");$("toast").hidden=true}catch(x){say(x.message);if(x.status!==401)return;k="";try{sessionStorage.removeItem("admin")}catch{}return login()}
    if(!onAdmin)return;if(d.feedback.length)keep("feedback-seen",String(Math.max(...d.feedback.map(f=>f.t))));keep("journals-seen",d.journals.map(j=>j.id).join(","));
    $("homenote").textContent=`${n(d.journals.length,"shared journal")}, ${(d.bytes/1e6).toFixed(1)} MB of about 500 MB used.`;$("homeacts").replaceChildren(btn("refresh",()=>{load();live()}),btn("leave",()=>{if(unsaved&&!confirmLeave())return;try{sessionStorage.removeItem("admin")}catch{}location.hash=""}));
    render();
  };
  let warned=false;const confirmLeave=()=>{if(warned)return true;warned=true;say("You have changes you haven't saved. Press leave again to drop them.");return false};
  const login=()=>ask("Admin",[["k","Admin password","","password"]],async v=>{k=v.k;await load();if(d)live()});
  if(k){await load();if(d)live()}else login();
}
route().then(ping,ping);
getCommons();
getMail();setInterval(()=>{if(!document.hidden&&!mail.length)getMail()},300000);
const count=(n,one)=>n.toLocaleString("en")+" "+one+(n===1?"":"s");
function showTotals(d){if(!d.visits)return;$("totals").textContent=`${count(d.visits,"visit")}, ${count(d.journals,"journal")} shared`;$("totals").hidden=false}
setInterval(()=>{if(API&&!document.hidden&&!onAdmin&&body.classList.contains("home"))api("/site").then(showTotals).catch(()=>{})},60000);
if(API)api("/site").then(d=>{showTotals(d);if(d.words){words=d.words;keep("words",JSON.stringify(words));showWords()}}).catch(()=>{});
