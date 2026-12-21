/* ===================== Kilométrage : application à part (demande d'Anass du 14/12/2026) =====================
   Même base Firebase que Valtera (projet valtera-1ad0f) et mêmes collections km_* : aucune donnée à déplacer.
   Réservée au propriétaire : l'accès est vérifié en lisant km_config/settings (les règles Firestore refusent tout autre compte).
   Le module de calcul est vt_km.js, injecté juste après ce fichier par build_km.py. */
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const CFG=window.VT_CONFIG||{};
const ME={uid:null,email:"",name:"",role:null};
const isOwner=()=>ME.role==="owner",canKm=()=>ME.role==="owner";
let auth=null,fdb=null;
function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("show");clearTimeout(t._t);t._t=setTimeout(()=>t.classList.remove("show"),2600)}
function errMsg(e,fallback){const c=e?.code||"";
  if(c==="permission-denied")return "Action non autorisée pour ton compte.";
  if(c==="unavailable"||c==="network"||c==="auth/network-request-failed")return "Pas de connexion internet : réessaie dès que le réseau revient.";
  if(c==="offline"||c==="unauthenticated")return "Session terminée : reconnecte-toi.";
  if(c==="resource-exhausted")return "Limite du jour atteinte sur le serveur : réessaie plus tard.";
  return fallback||"Échec de l’enregistrement, réessaie."}
/* hors ligne (demande d'Anass du 14/12/2026 : « بلا الانترنت… ملي تدخل الانترنت كيتوفكارد ») : Firestore garde chaque écriture
   sur le téléphone (enablePersistence) et l'envoie seul au retour du réseau. On n'attend donc jamais le serveur plus de 2,5 s :
   la saisie est enregistrée sur l'appareil, le bandeau #kaNet compte ce qui reste à envoyer, puis « Synchronisé ». */
const NET={pend:0,old:false,shown:false,had:false,t:null};
function netUpd(){const el=$("#kaNet");if(!el)return;const off=!navigator.onLine,n=NET.pend,busy=n>0||NET.old;
  clearTimeout(NET.t);
  const show=(cls,tx)=>{el.className="ka-net "+cls;el.textContent=tx;el.hidden=false;NET.shown=true};
  if(off){NET.had=NET.had||busy;show("off","Hors ligne · tu peux continuer : "+(n?n+" saisie"+(n>1?"s":"")+" en attente, envoyée"+(n>1?"s":"")+" ":NET.old?"saisies en attente, envoyées ":"tes saisies seront envoyées ")+"au retour d’internet.");return}
  if(busy){NET.had=true;const tx="Envoi de "+(n?n+" saisie"+(n>1?"s":""):"tes saisies")+" faite"+(n>1||!n?"s":"")+" hors ligne…";
    if(NET.shown)show("sync",tx);else NET.t=setTimeout(()=>{if(NET.pend>0||NET.old)show("sync",tx)},2500);return}
  if(NET.shown&&NET.had)toast("Synchronisé : tout est enregistré en ligne.");
  el.hidden=true;NET.shown=false;NET.had=false}
async function commitSoft(p){
  NET.pend++;netUpd();p.then(()=>{},()=>{}).then(()=>{NET.pend=Math.max(0,NET.pend-1);netUpd()});
  const r=await Promise.race([p.then(()=>"ok"),new Promise(res=>setTimeout(()=>res("queued"),navigator.onLine?2500:600))]);
  if(r==="queued")p.catch(e=>toast(errMsg(e,"Un enregistrement fait hors ligne a été refusé par le serveur.")));
  return r}
window.addEventListener("online",()=>netUpd());window.addEventListener("offline",()=>netUpd());
/* téléchargement d'un fichier (Excel de la société, sauvegarde) : même fonction que Valtera (vt_boot.js), absente de km-v1/v2 */
async function saveFile(name,data){
  const type=name.endsWith(".csv")?"text/csv;charset=utf-8":name.endsWith(".json")?"application/json":"application/octet-stream";
  const blob=data instanceof Blob?data:new Blob([data],{type});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},3000);toast("Fichier téléchargé : "+name)}
function loadScript(src){return new Promise((res,rej)=>{const s=document.createElement("script");s.src=src;s.onload=res;s.onerror=()=>rej({code:"lib"});document.head.append(s)})}


/* ===================== kilométrage : note de frais kilométrique (propriétaire seulement) ===================== */
/* Données du propriétaire : km_trajets, km_pleins, km_carte, km_config/settings, km_config/history (lui seul).
   Une autre personne qui a le module : les mêmes collections sous kmu/{uid}/ (à elle seule ; le propriétaire peut lire). */
const KM_DEF={nom:"",cv:6,indice:1.4,conso:6.5,prix:15.9};
const KM_MFR=["Janvier","Février","Mars","Avril","Mai","Juin","Juillet","Août","Septembre","Octobre","Novembre","Décembre"];
const kmP2=n=>String(n).padStart(2,"0");
const kmToday=()=>{const d=new Date();return d.getFullYear()+"-"+kmP2(d.getMonth()+1)+"-"+kmP2(d.getDate())};
const KM={S:{...KM_DEF},trips:[],pleins:[],cart:[],hist:[],unsubs:[],edit:null,busy:false,lMan:false,rest:0,out:false,idx:new Map(),chips:[],cur:kmToday().slice(0,7),day:kmToday()};
const kmR2=x=>Math.round(x*100)/100;
const kmDH=(n,sg="")=>sg+(+n||0).toLocaleString("fr-FR",{minimumFractionDigits:2,maximumFractionDigits:2})+" DH";
const kmSg=n=>(n<-0.004?"− ":"")+kmDH(Math.abs(n));
const kmF2=n=>(+n||0).toFixed(2).replace(".",",");
const kmKm=n=>Math.round(+n||0).toLocaleString("fr-FR")+" km";
const kmD=s=>{const p=String(s||"").split("-");return p.length===3?p[2]+"/"+p[1]+"/"+p[0]:""};
const kmMonth=ym=>{const[y,m]=ym.split("-").map(Number);return KM_MFR[m-1]+" "+y};
const kmShift=(ym,k)=>{let[y,m]=ym.split("-").map(Number);m+=k;while(m<1){m+=12;y--}while(m>12){m-=12;y++}return y+"-"+kmP2(m)};
const kmNorm=s=>String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/\s+/g," ").trim();
const kmPlaces=s=>String(s||"").replace(/ /g," ").split(/\s*(?:[+\/,;:=]|\s-\s|\set\s|\sa\s)\s*/i).map(x=>x.trim().replace(/^-|-$/g,"").trim()).filter(x=>x.length>1);
const kmKey=s=>kmPlaces(s).map(kmNorm).filter(Boolean).sort().join("|");
const kmAmt=t=>kmR2((+t.km||0)*(+t.indice||0));
const kmByD=(a,b)=>a.date===b.date?(a.ts||0)-(b.ts||0):a.date<b.date?-1:1;
const kmSure=b=>{if(b.classList.contains("sure"))return true;b.classList.add("sure");b.dataset.t=b.textContent;b.textContent="Sûr ?";setTimeout(()=>{if(b.isConnected){b.classList.remove("sure");b.textContent=b.dataset.t}},3500);return false};

/* ---------- suggestions : km d’un trajet déjà fait, lieux fréquents ---------- */
function kmIdx(){
  KM.idx=new Map();const freq=new Map();
  const all=[...KM.hist,...KM.trips].sort((a,b)=>a.date<b.date?-1:1);
  for(const t of all){const k=kmKey(t.desc);if(k)KM.idx.set(k,{km:+t.km,date:t.date});
    for(const p of kmPlaces(t.desc)){const n=kmNorm(p);if(!n||/^\d/.test(n))continue;const f=freq.get(n)||{c:0,label:p};f.c++;f.label=p;freq.set(n,f)}}
  KM.chips=[...freq.values()].sort((a,b)=>b.c-a.c).slice(0,16).map(f=>f.label.replace(/\s+/g," ").toLowerCase().replace(/(^|\s)\S/g,c=>c.toUpperCase()));
  $("#kmChips").innerHTML=KM.chips.map((c,i)=>'<button type="button" class="chip" data-i="'+i+'">'+esc(c)+"</button>").join("")||'<span class="meta">Ils apparaîtront après tes premiers trajets, ou en important un ancien fichier NDF (Réglages).</span>';
  const seen=new Set(),opts=[];
  for(const t of all.slice().reverse()){const n=kmNorm(t.desc);if(!seen.has(n)){seen.add(n);opts.push(t.desc)}if(opts.length>=250)break}
  $("#kmDl").innerHTML=opts.map(o=>'<option value="'+esc(o)+'">').join("");
  $("#kmHistN").textContent=KM.hist.length?KM.hist.length+" anciens trajets en mémoire pour les suggestions.":"Aucun ancien trajet importé.";
  kmSugg()}
function kmSugg(){const k=kmKey($("#kmDesc").value),h=k&&KM.idx.get(k);
  if(h&&String(h.km)!==$("#kmKm").value){$("#kmSuggTx").textContent="Dernière fois ("+kmD(h.date)+") : "+h.km+" km pour ce trajet.";$("#kmSuggBtn").dataset.km=h.km;$("#kmSugg").hidden=false}
  else $("#kmSugg").hidden=true}

/* ---------- rendu ---------- */
function kmOdo(km){const s=String(Math.max(0,Math.round(km))).padStart(6,"0").slice(-7);$("#kmOdo").innerHTML=[...s].map((d,i)=>'<span'+(i===s.length-1?' class="u"':"")+">"+d+"</span>").join("")}
/* l’appli peut rester ouverte plusieurs jours : les dates du jour des formulaires suivent */
function kmDayCheck(){const t=kmToday(),o=KM.day;if(o===t)return;KM.day=t;
  ["#kmDate","#kmPDate","#kmRDate","#kmODate"].forEach(s=>{const i=$(s);if(i&&(!i.value||i.value===o)&&!(s==="#kmDate"&&KM.edit))i.value=t});
  if(KM.cur===o.slice(0,7))KM.cur=t.slice(0,7)}
/* carte gasoil : tout l’historique, quel que soit l’ordre des dates (recharge, pleins, retraits) */
/* Réservoir (règle d’Anass, vt-v42, 14/12/2026) : reste dans le réservoir = départ (res0, réglages) + pleins − gasoil consommé par les trajets.
   Un plein l’augmente, les kilomètres le diminuent (ex. d’Anass : 77 + plein 550 = 627 ; 200 consommés → 427 ; + 300 → 727).
   Consommé = km × consommation des réglages / 100 × prix moyen payé au litre. « Il reste vraiment … DH » corrige res0.
   Ma part = NDF − gasoil consommé ; reste à retirer = part + pleins payés en espèces − retraits (négatif = avance à couvrir). */
function kmPx(){const pl=KM.pleins.filter(p=>+p.l>0&&+p.dh>0),L=pl.reduce((s,p)=>s+(+p.l),0);return L>0?kmR2(pl.reduce((s,p)=>s+(+p.dh),0)/L):(+KM.S.prix||0)}
function kmCons(km){return kmR2((+km||0)*(+KM.S.conso||0)/100*kmPx())}
/* consommé des trajets, chacun au prix du dernier plein fait avant lui : un nouveau plein ne change pas le gasoil déjà consommé */
function kmConsT(trips){const pl=KM.pleins.filter(p=>+p.dh>0&&(+p.l>0||+p.prix>0)).sort(kmByD),c=(+KM.S.conso||0)/100,first=pl[0];
  const px=t=>{let q=null;for(const p of pl){if(p.date<=t.date)q=p;else break}q=q||first;return q?(+q.l>0?(+q.dh)/(+q.l):+q.prix):(+KM.S.prix||0)};
  return kmR2(trips.reduce((s,t)=>s+(+t.km||0)*c*px(t),0))}
function kmCardSum(){
  const cs=KM.cart.filter(c=>kmKind(c)==="rech").sort(kmByD),outs=KM.cart.filter(c=>c.kind==="out").sort(kmByD),cardP=KM.pleins.filter(p=>p.card!==false);
  const sum=(a,f)=>kmR2(a.reduce((s,x)=>s+(+f(x)||0),0));
  const tr=sum(cs,c=>c.dh),tc=tr,tp=sum(cardP,p=>p.dh),tpc=sum(KM.pleins.filter(p=>p.card===false),p=>p.dh),to=sum(outs,c=>c.dh),km=KM.trips.reduce((s,t)=>s+(+t.km||0),0),ndf=sum(KM.trips,kmAmt);
  /* usage perso (vt-v44, choix d’Anass) : « Il reste vraiment … DH » enregistre l’écart (réservoir calculé − réel) dans km_carte {kind:"perso"} :
     il sort du réservoir ET du bénéfice (gasoil pris pour lui le week-end), jamais de la part de la société ; aucun effet sur le solde de la carte. */
  const prs=KM.cart.filter(c=>c.kind==="perso").sort(kmByD),perso=sum(prs,c=>c.dh);
  const cons=kmConsT(KM.trips),res0=kmR2(+KM.S.res0||0),res=kmR2(res0+tp+tpc-cons-perso),part=kmR2(ndf-cons),rest=kmR2(part+tpc-to-perso);
  const soc=kmR2(res0+tp+to-ndf);/* réservoir = part de la société (à rouler à l’indice) + bénéfice d’Anass (rest) */
  return{cs,outs,cardP,prs,perso,tr,tc,tp,tpc,to,km,ndf,cons,res0,res,soc,part,rest,bal:kmR2(tc-tp-to),advKm:rest<0?kmAdvKm(-rest):0,lastOut:outs[outs.length-1]||null}}
/* consommation réelle (demande d’Anass du 14/12/2026, avis du « conseil ») : de plein complet à plein complet, avec le compteur.
   Litres de tous les pleins faits après un plein complet (avec compteur), jusqu’au plein complet suivant (avec compteur) compris, ÷ km entre les deux compteurs. */
function kmConsReal(){const all=KM.pleins.slice().sort((a,b)=>a.date===b.date?((+a.odo||0)-(+b.odo||0))||((a.ts||0)-(b.ts||0)):a.date<b.date?-1:1);
  const lit=p=>+p.l>0?+p.l:+p.prix>0?(+p.dh||0)/(+p.prix):(+p.dh||0)/(kmPx()||1);
  let st=null,acc=0,L=0,km=0,n=0,last=null;
  for(const p of all){if(st)acc+=lit(p);
    if(p.full&&+p.odo>0){if(st&&+p.odo>+st.odo){const d=+p.odo-(+st.odo);L+=acc;km+=d;n++;last={l100:kmR2(acc/d*100),km:d,date:p.date}}st=p;acc=0}}
  return n&&km>=50?{l100:kmR2(L/km*100),L:kmR2(L),km,n,last}:null}
/* km faits en tout entre le premier et le dernier compteur noté (pleins et trajets) ; km perso ≈ total − km pro de la même période */
function kmOdoKm(){const r=[...KM.pleins.filter(p=>+p.odo>0).map(p=>({d:p.date,o:+p.odo})),...KM.trips.filter(t=>+t.k1>0).map(t=>({d:t.date,o:+t.k1}))].sort((a,b)=>a.o-b.o);
  if(r.length<2)return null;const a=r[0],b=r[r.length-1],tot=b.o-a.o;if(!(tot>0)||b.d<a.d)return null;
  const pro=KM.trips.filter(t=>t.date>a.d&&t.date<=b.d).reduce((s,t)=>s+(+t.km||0),0);return{from:a.d,to:b.d,tot,pro,perso:Math.max(0,tot-pro)}}
function kmLastOdo(){let o=0;KM.pleins.forEach(p=>{if(+p.odo>o)o=+p.odo});KM.trips.forEach(t=>{if(+t.k1>o)o=+t.k1});return o}
function kmGain(){const S=KM.S,g=kmR2((+S.conso||0)/100*kmPx());return{ix:+S.indice||0,gas:g,net:kmR2((+S.indice||0)-g)}}
function kmAdvKm(dh){const g=kmGain();return g.net>0.009?Math.ceil(dh/g.net-1e-9):0}
const kmKind=c=>c.kind==="out"?"out":c.kind==="perso"?"perso":"rech";
function kmRestTx(C){return C.rest>0.004?"Reste à retirer : "+kmDH(C.rest):C.rest<-0.004?"Avance à couvrir : "+kmDH(-C.rest)+(C.advKm?" ≈ "+kmKm(C.advKm)+" à faire":""):C.to>0?"Part entièrement retirée":"Aucun retrait pour l’instant"}
function kmAdvTx(C){const g=kmGain();
  return C.advKm?"Chaque km te rapporte environ "+esc(kmF2(g.net))+" DH (indice "+esc(kmF2(g.ix))+" − gasoil ≈ "+esc(kmF2(g.gas))+" DH/km) : environ <b>"+kmKm(C.advKm)+"</b> à faire pour couvrir cette avance."
    :"Avec la consommation des réglages, le gasoil coûte autant que l’indice : les km ne couvriront pas cette avance."}
function renderKm(){if(!$("#kmView"))return;kmDayCheck();
  const cur=KM.cur,S=KM.S;
  const list=KM.trips.filter(t=>t.month===cur).sort(kmByD),pl=KM.pleins.filter(p=>p.month===cur).sort(kmByD);
  const km=list.reduce((s,t)=>s+(+t.km||0),0),remb=kmR2(list.reduce((s,t)=>s+kmAmt(t),0));
  const real=kmR2(pl.reduce((s,p)=>s+(+p.dh||0),0)),est=kmConsT(list),gas=real>0?real:est,net=kmR2(remb-est);
  $("#kmMonth").textContent=kmMonth(cur);$("#kmMName").textContent=kmMonth(cur);$("#kmDays").textContent=new Set(list.map(t=>t.date)).size;
  kmOdo(km);$("#kmRemb").textContent=kmDH(remb);$("#kmGas").textContent=kmDH(gas);$("#kmNet").textContent=kmDH(net);$("#kmNetBox").classList.toggle("neg",net<0);
  $("#kmGLab").textContent=real>0?"Gasoil payé ce mois":"Gasoil (estimation)";
  $("#kmGNote").textContent=real>0?pl.length+" plein(s) ce mois":(km?kmKm(km)+" × "+String(S.conso).replace(".",",")+" L/100 × "+kmF2(kmPx())+" DH/L":"");
  const C=kmCardSum();$("#kmOutF").textContent=kmDH(C.to);$("#kmOutBox").classList.toggle("adv",C.rest<-0.004);
  $("#kmOutN").textContent=(C.lastOut?"Dernier retrait le "+kmD(C.lastOut.date)+" · ":"")+kmRestTx(C);
  $("#kmIx").textContent=kmF2(S.indice);$("#kmGx").textContent=kmF2(S.prix);$("#kmNom").textContent=S.nom||ME.name||"";
  $("#kmTbl").innerHTML=list.length?'<table class="km-t"><thead><tr><th>Date</th><th>Descriptif</th><th class="n">Km</th><th class="n">Montant</th><th>Dossier</th><th></th></tr></thead><tbody>'+list.map(t=>'<tr data-id="'+esc(t.id)+'"><td class="dt" data-l="Date">'+esc(kmD(t.date))+'</td><td data-l="Descriptif">'+esc(t.desc)+'</td><td class="n" data-l="Km">'+esc(t.km)+'</td><td class="n" data-l="Montant">'+esc(kmDH(kmAmt(t)))+'</td><td class="mut" data-l="Dossier">'+esc(t.refs||"")+'</td><td data-l=""><div class="km-ra"><button type="button" class="btn sm ed">Modifier</button><button type="button" class="btn sm kdel">Supprimer</button></div></td></tr>').join("")+'</tbody><tfoot><tr><td data-l="">Total</td><td></td><td class="n" data-l="Km">'+km+'</td><td class="n" data-l="Montant">'+esc(kmDH(remb))+'</td><td></td><td></td></tr></tfoot></table>'
    :'<div class="km-empty">Aucun trajet en '+esc(kmMonth(cur))+'. Ajoute le premier avec le formulaire.</div>';
  kmRenderMv(pl);
  kmRenderIx(list);kmRenderCard()}
function kmRenderIx(list){const S=KM.S,px=+S.prix||0,ci=+S.indice||0;
  if(document.activeElement!==$("#kmIpxIn"))$("#kmIpxIn").value=px||"";if(document.activeElement!==$("#kmIxIn"))$("#kmIxIn").value=ci||"";$("#kmIraw").textContent=kmF2(px/10);
  const off=list.filter(t=>Math.abs((+t.indice||0)-ci)>1e-9).length;
  $("#kmIxB").innerHTML=(off?'<button type="button" class="btn ixa" id="kmIxApply">Appliquer '+kmF2(ci)+" aux "+off+" trajet(s) de "+esc(kmMonth(KM.cur))+"</button>":"")}
function kmRenderCard(){
  const C=kmCardSum(),{cs,outs,tr:tR,tp,to}=C,ci=+KM.S.indice||1;
  $("#kmBal").textContent=cs.length?kmDH(C.bal):"—";
  $("#kmKSub").innerHTML=[["Recharges ("+cs.length+")",kmDH(tR,"+ ")],["Gasoil payé avec la carte",kmDH(tp,"− ")],["Retraits ("+outs.length+")",kmDH(to,"− ")]].map(r=>"<div><span>"+esc(r[0])+"</span><b>"+esc(r[1])+"</b></div>").join("");
  const last=cs[cs.length-1];let h="";
  if(last){const li=+last.indice||ci,tot=kmR2(+last.dh||0),target=Math.round(tot/li),tr=KM.trips.filter(t=>t.date>=last.date),km=tr.reduce((s,t)=>s+(+t.km||0),0),ndf=kmR2(tr.reduce((s,t)=>s+kmAmt(t),0)),pct=target?Math.min(100,km/target*100):0,left=target-km;
    h+='<div class="kl"><span>Recharge du '+esc(kmD(last.date))+'</span><b>'+esc(kmDH(last.dh))+'</b></div>'
    +'<div class="kl"><span>Équivaut, à l’indice '+esc(kmF2(li))+'</span><b>'+kmKm(target)+'</b></div>'
    +'<div class="km-bar" role="img" aria-label="'+Math.round(pct)+' %"><i style="width:'+pct.toFixed(1)+'%"></i></div>'
    +'<div class="kl"><span>Parcouru depuis la recharge</span><b>'+kmKm(km)+" = "+esc(kmDH(ndf))+'</b></div>'
    +'<div class="kl"><span>'+(left>0?"Reste avant d’atteindre "+esc(kmDH(tot)):left<0?"Recharge dépassée de":"Recharge atteinte exactement")+'</span><b>'+kmKm(Math.abs(left))+'</b></div>'}
  else h+='<div class="km-empty">Ajoute ta dernière recharge (date et montant) pour voir le solde de la carte et les kilomètres qu’elle couvre.</div>';
  const nO=outs.length,lo=C.lastOut;
  const g=kmGain(),lit=C.res/(kmPx()||1),aut=g.gas>0?Math.floor(Math.max(0,C.res)/g.gas):0,nP=KM.pleins.length,cf=String(KM.S.conso).replace(".",",");
  h+='<div class="kl sep"><span><b>Réservoir (gasoil)</b></span><b></b></div>'
    +(C.res0?'<div class="kl"><span>Déjà dans le réservoir au départ</span><b>'+esc((C.res0<0?"− ":"+ ")+kmDH(Math.abs(C.res0)))+'</b></div>':"")
    +'<div class="kl"><span>Pleins ('+nP+')</span><b>'+esc(kmDH(tp+C.tpc,"+ "))+'</b></div>'
    +'<div class="kl"><span>Consommé par les trajets · '+kmKm(C.km)+' × '+esc(cf)+' L/100, au prix de chaque plein</span><b class="r">'+esc(kmDH(C.cons,"− "))+'</b></div>'
    +(Math.abs(C.perso)>0.004?'<div class="kl"><span>'+(C.perso>0?"Usage perso (réservoir corrigé)":"Correction du réservoir (en plus)")+'</span><b class="'+(C.perso>0?"r":"g")+'">'+esc(kmDH(Math.abs(C.perso),C.perso>0?"− ":"+ "))+'</b></div>':"")
    +'<div class="kl big"><span>Reste dans le réservoir</span><b class="'+(C.res<-0.004?"r":"")+'">'+esc(kmSg(C.res))+'</b></div>'
    +(C.soc>0.004?'<div class="kl sub"><span>dont pour la société · ≈ '+kmKm(Math.ceil(C.soc/(+KM.S.indice||1)-1e-9))+' à faire à l’indice '+esc(kmF2(+KM.S.indice||0))+'</span><b>'+esc(kmDH(C.soc))+'</b></div>'
      :C.soc<-0.004?'<div class="kl sub"><span>pour la société · tes km dépassent de ≈ '+kmKm(Math.floor(-C.soc/(+KM.S.indice||1)+1e-9))+' : c’est pour toi</span><b class="r">'+esc(kmDH(-C.soc,"− "))+'</b></div>'
      :'<div class="kl sub"><span>dont pour la société · déjà couvert par les km</span><b>0,00 DH</b></div>')
    +(C.rest>=-0.004?'<div class="kl sub"><span>'+(C.soc<-0.004?"ton bénéfice (dont "+esc(kmDH(Math.max(0,C.res)))+" dans le réservoir)":"dont ton bénéfice")+'</span><b class="g">'+esc(kmDH(Math.max(0,C.rest)))+'</b></div>'
      :'<div class="kl sub"><span>bénéfice déjà retiré d’avance</span><b class="r">'+esc(kmDH(-C.rest,"− "))+'</b></div>')
    +(C.res>=0?'<p class="km-info">≈ '+esc(kmF2(lit))+' L · environ '+kmKm(aut)+' d’autonomie. Un plein l’augmente, les kilomètres le diminuent.</p>'
      :'<p class="km-adv">Négatif : un plein manque, il y avait du gasoil avant le début du suivi, ou la consommation des réglages ('+esc(cf)+' L/100) est trop haute. Corrige avec le montant réel ci-dessous.</p>');
  let q='<div class="kl"><span><b>Ma part</b></span><b></b></div>'
    +'<div class="kl"><span>NDF · '+kmKm(C.km)+' × indice</span><b>'+esc(kmDH(C.ndf,"+ "))+'</b></div>'
    +'<div class="kl"><span>Gasoil consommé</span><b class="r">'+esc(kmDH(C.cons,"− "))+'</b></div>'
    +'<div class="kl big"><span>Ma part (NDF − gasoil consommé)</span><b class="'+(C.part<-0.004?"r":"g")+'">'+esc(kmSg(C.part))+'</b></div>'
    +(C.tpc>0?'<div class="kl"><span>Pleins payés en espèces (à reprendre sur la carte)</span><b class="g">'+esc(kmDH(C.tpc,"+ "))+'</b></div>':"")
    +'<div class="kl"><span>Déjà retiré'+(nO?" · "+nO+" retrait"+(nO>1?"s":"")+", le dernier le "+esc(kmD(lo.date)):"")+'</span><b class="'+(to>0?"r":"")+'">'+esc(kmDH(to,to>0?"− ":""))+'</b></div>'
    +(Math.abs(C.perso)>0.004?'<div class="kl"><span>'+(C.perso>0?"Usage perso (gasoil pris sur ton bénéfice)":"Correction du réservoir (ajoutée à ton bénéfice)")+'</span><b class="'+(C.perso>0?"r":"g")+'">'+esc(kmDH(Math.abs(C.perso),C.perso>0?"− ":"+ "))+'</b></div>':"")
    +(C.rest<-0.004?'<div class="kl big w"><span>Avance à couvrir</span><b>'+esc(kmDH(-C.rest))+'</b></div><p class="km-adv">'+kmAdvTx(C)+'</p>'
      :'<div class="kl big"><span>'+(C.rest>0.004?"Reste à retirer":to>0?"Part entièrement retirée":"Reste à retirer")+'</span><b class="'+(C.rest>0.004?"g":"")+'">'+esc(kmDH(Math.max(0,C.rest)))+'</b></div>');
  $("#kmPart").innerHTML=q;
  const pr=C.prs.slice().reverse().slice(0,6);
  $("#kmResL").innerHTML=pr.length?'<span class="meta">Corrections enregistrées</span>'+pr.map(c=>'<div class="km-mr" data-kid="'+esc(c.id)+'"><span class="dt">'+esc(kmD(c.date))+'</span><span class="mut">réel '+esc(kmDH(c.real))+'</span><b class="'+(c.dh>0?"r":"g")+'">'+esc(kmDH(Math.abs(c.dh),c.dh>0?"− ":"+ "))+'</b><div class="km-ra"><button type="button" class="btn sm kdel">Supprimer</button></div></div>').join(""):"";
  if(cs.length&&C.bal<-0.004)h='<p class="km-adv">Le solde de la carte est négatif : une recharge manque peut-être, ou un plein payé en espèces est marqué « carte ».</p>'+h;
  $("#kmCyc").innerHTML=h;
  /* km-v11 (règle d’Anass du 21/12/2026) : ce qui est à lui = NDF − pleins carte − retraits − départ (= −soc), limité au solde de la carte */
  KM.rest=Math.max(0,Math.min(-C.soc,C.cs.length?C.bal:0));$("#kmWHint").textContent=KM.rest>0.004?"« J’ai retiré ma part » sans montant enregistre ce qui est à toi ("+kmDH(KM.rest)+").":""}

/* ---------- mouvements : recharges, compléments, pleins, retraits — chacun dans sa case ---------- */
const KM_MV={rech:{f:"#kmRF",l:"#kmLR",t:"#kmTR",a:"#kmAR",sg:"+ ",none:"Aucune recharge",n:"recharge"},
  out:{f:"#kmOF",l:"#kmLO",t:"#kmTO",a:"#kmAO",sg:"− ",none:"Aucun retrait",n:"retrait"},pl:{f:"#kmPF",l:"#kmPTbl",t:"#kmTP",a:"#kmAP",sg:"",none:"Aucun plein",n:"plein"}};
function kmRenderMv(pl){const cur=KM.cur,mn=kmMonth(cur);$("#kmMvM").textContent=mn;
  const btn=(k,id)=>'<div class="km-ra">'+'<button type="button" class="btn sm ed">Modifier</button><button type="button" class="btn sm kdel">Supprimer</button></div>';
  const foot=(k,all,mo)=>{const d=KM_MV[k],ta=kmR2(all.reduce((s,x)=>s+(+x.dh||0),0));$(d.a).textContent=all.length>mo.length?"Depuis le début : "+all.length+" "+d.n+(all.length>1?"s":"")+" · "+kmDH(ta,d.sg):""};
  for(const k of["rech","out"]){const d=KM_MV[k],all=KM.cart.filter(c=>kmKind(c)===k).sort(kmByD),mo=all.filter(c=>(c.date||"").startsWith(cur));
    $(d.t).textContent=kmDH(mo.reduce((s,c)=>s+(+c.dh||0),0),mo.length?d.sg:"");
    $(d.l).innerHTML=mo.length?mo.slice().reverse().map(c=>'<div class="km-mr" data-kid="'+esc(c.id)+'" data-k="'+k+'"><span class="dt">'+esc(kmD(c.date))+'</span><b>'+esc(kmDH(c.dh,d.sg))+'</b>'+btn(k)+'</div>').join(""):'<div class="km-me">'+d.none+" en "+esc(mn)+".</div>";foot(k,all,mo)}
  const all=KM.pleins.slice().sort(kmByD),d=KM_MV.pl;$(d.t).textContent=kmDH(pl.reduce((s,p)=>s+(+p.dh||0),0));
  $(d.l).innerHTML=pl.length?pl.slice().reverse().map(p=>'<div class="km-mr" data-pid="'+esc(p.id)+'" data-k="pl"><span class="dt">'+esc(kmD(p.date))+'</span><b>'+esc(kmDH(p.dh))+'</b><span class="mut">'+(p.l?esc(kmF2(p.l))+" L":"")+(p.prix?" à "+esc(kmF2(p.prix))+" DH/L":"")+" · "+(p.card===false?"espèces":"carte")+"</span>"+btn("pl")+"</div>").join(""):'<div class="km-me">'+d.none+" en "+esc(mn)+".</div>";foot("pl",all,pl)}
function kmFormEdit(k,o){const d=KM_MV[k],f=$(d.f);KM.mv={k,id:o?o.id:null};f.classList.toggle("ed",!!o);f.querySelector("[data-cancel]").hidden=!o;
  const sb=f.querySelector("button[type=submit]");sb.dataset.t=sb.dataset.t||sb.textContent;sb.textContent=o?"Enregistrer la modification":sb.dataset.t;
  if(!o){f.querySelectorAll("input[type=number]").forEach(i=>{if(i.id!=="kmPPx")i.value=""});KM.lMan=false;if(k==="pl"){$("#kmPFull").checked=false;const lo=kmLastOdo();$("#kmPOdo").placeholder=lo?"dernier : "+lo.toLocaleString("fr-FR"):"facultatif"}return}
  if(k==="pl"){$("#kmPDate").value=o.date;$("#kmPDh").value=o.dh;$("#kmPPx").value=o.prix||"";$("#kmPL").value=o.l||"";$("#kmPOdo").value=o.odo||"";$("#kmPFull").checked=!!o.full;$("#kmPCard").checked=o.card!==false;KM.lMan=!!o.l}
  else{f.querySelector("input[type=date]").value=o.date;f.querySelector("input[type=number]").value=o.dh}
  f.scrollIntoView({behavior:"smooth",block:"center"})}

/* ---------- Firestore ---------- */
const kmCol=n=>fdb.collection(isOwner()?n:"kmu/"+ME.uid+"/"+n),kmDoc=d=>kmCol("km_config").doc(d);
function kmPut(col,id,obj){return commitSoft((id?kmCol(col).doc(id):kmCol(col).doc()).set(obj))}
function kmDel(col,id){return commitSoft(kmCol(col).doc(id).delete())}
function kmSaveS(n){return commitSoft(kmDoc("settings").set(n))}
function kmErr(e){if(e&&e.code==="permission-denied")$("#kmDenied").hidden=false}
function listenKm(){if(!canKm()||!fdb||KM.unsubs.length)return;
  const on=(q,f)=>KM.unsubs.push(q.onSnapshot(s=>{$("#kmDenied").hidden=true;f(s)},kmErr));
  const docs=s=>s.docs.map(d=>({...d.data(),id:d.id}));
  on(kmCol("km_trajets"),s=>{KM.trips=docs(s);if(!KM.edit&&!$("#kmK0").value)$("#kmK0").value=kmLastK1();kmIdx();renderKm()});
  on(kmCol("km_pleins"),s=>{KM.pleins=docs(s);renderKm()});
  on(kmCol("km_carte"),s=>{KM.cart=docs(s);renderKm()});
  on(kmDoc("settings"),d=>{KM.S={...KM_DEF,...(d.exists?d.data():{})};kmFillSet();renderKm()});
  on(kmDoc("history"),d=>{KM.hist=d.exists?(d.data().items||[]).map(a=>({desc:a[0],km:a[1],date:a[2]})):[];kmIdx()})}
function stopKm(){KM.unsubs.forEach(u=>{try{u()}catch(e){}});KM.unsubs=[]}

/* ---------- formulaire trajet ---------- */
function kmLastK1(){const w=KM.trips.filter(t=>t.k1).sort((a,b)=>a.date<b.date?1:-1)[0];return w?w.k1:""}
function kmReset(){KM.edit=null;$("#kmForm").reset();$("#kmDate").value=kmToday();$("#kmK0").value=kmLastK1();$("#kmFTitle").textContent="Nouveau trajet";$("#kmSave").textContent="Enregistrer le trajet";$("#kmCancel").hidden=true;kmSugg()}
function kmRefs(v,date){const y=(date||kmToday()).slice(0,4),tk=v.split(/[\s,+;]+/).filter(Boolean);if(!tk.some(t=>/^\d{1,5}$/.test(t)))return v.trim();return tk.map(t=>/^\d{1,5}$/.test(t)?t+"/"+y:t).join(" + ")}
function kmFillSet(){const S=KM.S;$("#kmSNom").value=S.nom||ME.name||"";$("#kmSCv").value=S.cv;$("#kmSIx").value=S.indice;$("#kmSConso").value=S.conso;$("#kmSPrix").value=S.prix;if(document.activeElement!==$("#kmPPx"))$("#kmPPx").value=S.prix}
async function kmAgenda(){const m=$("#kmFMsg");m.textContent="";
  if(typeof agLoad!=="function"||typeof agApi!=="function"){toast("Agenda indisponible.");return}
  agLoad();if(!AG.tok||AG.exp<Date.now()){toast("Connecte d’abord l’agenda Google, puis réessaie.");if(typeof agOpen==="function")agOpen();return}
  const date=$("#kmDate").value||kmToday();m.textContent="Lecture de l’agenda…";
  try{if(!AG.cals.length)await agLoadCals();
    const d0=new Date(date+"T00:00:00"),d1=new Date(d0.getTime()+864e5);
    const j=await agApi("/calendars/"+encodeURIComponent(AG.cal)+"/events?singleEvents=true&orderBy=startTime&maxResults=50&timeMin="+encodeURIComponent(d0.toISOString())+"&timeMax="+encodeURIComponent(d1.toISOString()));
    const ps=(j.items||[]).filter(e=>e.status!=="cancelled").map(e=>agParse(e.summary,e.description,(e.start||{}).dateTime||(e.start||{}).date,(e.end||{}).dateTime||(e.end||{}).date));
    if(!ps.length){m.textContent="Aucun rendez-vous ce jour-là dans l’agenda.";return}
    const lieux=[...new Set(ps.map(p=>p.lieu).filter(Boolean))],doss=[...new Set(ps.map(p=>p.dossier).filter(Boolean))];
    if(lieux.length)$("#kmDesc").value=lieux.join(" + ");if(doss.length)$("#kmRefs").value=doss.join(" + ");kmSugg();
    m.textContent=ps.length+" rendez-vous repris de l’agenda : vérifie le descriptif et ajoute les km."}
  catch(e){m.textContent=e&&e.code==="api-off"?"L’API Google Agenda n’est pas encore activée pour Valtera (voir Fiches de visite › Agenda).":e&&e.code==="expired"?"La connexion à l’agenda a expiré : reconnecte-la.":"Lecture de l’agenda impossible."}}

/* ---------- Excel : même fiche que la société ---------- */
let kmXlP=null;
function kmXL(){if(window.ExcelJS)return Promise.resolve(window.ExcelJS);return kmXlP||(kmXlP=loadScript("../vendor/exceljs/exceljs.min.js").then(()=>window.ExcelJS).catch(e=>{kmXlP=null;throw {code:"xl-lib"}}))}
function kmSheet(wb,ym,list,st){
  const[y,m]=ym.split("-").map(Number),F="Century Gothic";
  const ws=wb.addWorksheet("Note de Frais Kilométrique"+kmP2(m)+"-"+String(y).slice(2),{views:[{showGridLines:false}],pageSetup:{paperSize:9,orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:0}});
  [12,42,10,12,9,17,32,17].forEach((w,i)=>ws.getColumn(i+1).width=w);
  const th={style:"thin"},box={top:th,left:th,bottom:th,right:th},DH='#,##0.00\\ "DH"';
  ws.mergeCells("A1:H2");Object.assign(ws.getCell("A1"),{value:"Note de frais Kilométrique",font:{name:F,size:18,bold:true},alignment:{horizontal:"center",vertical:"middle"}});
  Object.assign(ws.getCell("A3"),{value:"Nom :",font:{name:F,size:11,bold:true}});Object.assign(ws.getCell("B3"),{value:st.nom,font:{name:F,size:10,bold:true}});
  Object.assign(ws.getCell("A4"),{value:"Mois :",font:{name:F,size:11,bold:true}});Object.assign(ws.getCell("B4"),{value:KM_MFR[m-1]+"                                01/"+kmP2(m)+"/"+y,font:{name:F,size:10,bold:true}});
  ["Date","Descriptif, lieu de déplacement","Chevaux fiscaux","Nombre de Kilomètre","Indice","Montant indemnisé","Commentaire","TOTAL"].forEach((h,i)=>{const c=String.fromCharCode(65+i);ws.mergeCells(c+"5:"+c+"6");Object.assign(ws.getCell(c+"5"),{value:h,font:{name:F,size:9,bold:true},alignment:{horizontal:"center",vertical:"middle",wrapText:true},border:box})});
  ws.getRow(5).height=20;ws.getRow(6).height=20;
  const fm=["dd/mm/yyyy","@","0","0","0.00",DH,"@",DH];let r=7;
  for(const t of(list.length?list:[null])){const row=ws.getRow(r),amt=t?kmAmt(t):"",f={formula:'IF(D'+r+'>0,IFERROR(E'+r+'*D'+r+',""),"")',result:amt},hh={formula:"F"+r,result:amt};
    const v=t?[new Date(Date.UTC(+t.date.slice(0,4),+t.date.slice(5,7)-1,+t.date.slice(8,10))),t.desc,+t.cv||+st.cv,+t.km,+t.indice,f,t.refs||"",hh]:[null,null,+st.cv,null,+st.indice,f,null,hh];
    v.forEach((x,i)=>{const c=row.getCell(i+1);c.value=x;c.numFmt=fm[i];c.font={name:F,size:10,bold:i===5||i===7};c.alignment={horizontal:"center",vertical:"middle",wrapText:true};c.border=box});
    row.height=Math.max(18,14*Math.max(1,Math.ceil(((t&&t.desc)||"").length/44),Math.ceil(((t&&t.refs)||"").length/34)));r++}
  const last=r-1,km=list.reduce((s,t)=>s+(+t.km||0),0),sum=kmR2(list.reduce((s,t)=>s+kmAmt(t),0)),tot=ws.getRow(r),B={name:F,size:11,bold:true};
  Object.assign(tot.getCell(1),{value:"TOTAUX",font:B,alignment:{horizontal:"center"}});
  Object.assign(tot.getCell(4),{value:{formula:"SUM(D7:D"+last+")",result:km},numFmt:"0",font:B,alignment:{horizontal:"center"}});
  Object.assign(tot.getCell(6),{value:{formula:"SUM(F7:F"+last+")",result:sum},numFmt:DH,font:B,alignment:{horizontal:"center"}});
  for(let i=1;i<=8;i++)tot.getCell(i).border={top:th,bottom:th};
  const tf=ws.getRow(r+1);
  Object.assign(tf.getCell(7),{value:"TOTAL FRAIS",font:{name:F,size:10,bold:true},alignment:{horizontal:"center"}});
  Object.assign(tf.getCell(8),{value:{formula:"SUM(H7:H"+last+")",result:sum},numFmt:DH,font:B,alignment:{horizontal:"center"}});
  ws.pageSetup.printArea="A1:H"+(r+1)}
async function kmExport(all){const m=$("#kmXMsg");m.textContent="";
  const sorted=KM.trips.slice().sort(kmByD),yr=KM.cur.slice(0,4);
  const yms=all?[...new Set(sorted.filter(t=>(t.month||"").startsWith(yr)).map(t=>t.month))].sort():[KM.cur];
  if(!yms.length||(!all&&!sorted.some(t=>t.month===KM.cur))){m.textContent="Aucun trajet "+(all?"en "+yr:"en "+kmMonth(KM.cur))+".";return}
  m.textContent="Préparation du fichier…";
  try{const st={...KM.S,nom:KM.S.nom||ME.name||""},XL=await kmXL(),wb=new XL.Workbook();wb.creator=st.nom;yms.forEach(ym=>kmSheet(wb,ym,sorted.filter(t=>t.month===ym),st));
    const buf=await wb.xlsx.writeBuffer(),nm=st.nom.split(/\s+/).reverse().join(" ").trim();
    await saveFile("NDF Kilometrique - "+nm+(all?" "+yr:" "+KM.cur.slice(5)+"-"+yr)+".xlsx",new Blob([buf],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));m.textContent=""}
  catch(e){m.textContent=e&&e.code==="xl-lib"?"Le module Excel n’a pas pu se charger : vérifie la connexion.":"Export impossible, réessaie."}}
/* import d’un ancien fichier NDF : seulement pour les suggestions (descriptif → km) */
async function kmImport(file){const m=$("#kmSMsg");m.textContent="Lecture du fichier…";
  try{const XL=await kmXL(),wb=new XL.Workbook();await wb.xlsx.load(await file.arrayBuffer());
    const txt=v=>v==null?"":typeof v==="object"?(v.richText?v.richText.map(x=>x.text).join(""):v.result!=null?String(v.result):v.text!=null?String(v.text):""):String(v);
    const num=v=>v&&typeof v==="object"&&"result" in v?+v.result:+v;const found=[];
    wb.eachSheet(ws=>{for(let r=7;r<=Math.min(ws.rowCount,80);r++){const row=ws.getRow(r),a=row.getCell(1).value,d=txt(row.getCell(2).value).replace(/ /g," ").replace(/\s+/g," ").replace(/^[\s+\-:]+|[\s+\-]+$/g,""),k=num(row.getCell(4).value);
      if(a instanceof Date&&d&&k>0)found.push([d,Math.round(k),a.toISOString().slice(0,10)])}});
    if(!found.length){m.textContent="Aucun trajet trouvé dans ce fichier (format NDF attendu : date en A, descriptif en B, km en D).";return}
    const have=new Set(KM.hist.map(t=>t.date+"|"+kmNorm(t.desc))),add=found.filter(x=>!have.has(x[2]+"|"+kmNorm(x[0])));
    const items=[...KM.hist.map(t=>[t.desc,t.km,t.date]),...add].sort((a,b)=>a[2]<b[2]?-1:1).slice(-3000);
    await commitSoft(kmDoc("history").set({items,updatedAt:Date.now()}));m.textContent=add.length+" trajet(s) ajouté(s) aux suggestions ("+found.length+" lus)."}
  catch(e){m.textContent=e&&e.code==="xl-lib"?"Le module Excel n’a pas pu se charger.":errMsg(e,"Lecture impossible : est-ce bien un fichier Excel (.xlsx) ?")}}

/* ---------- événements ---------- */
(function(){if(!$("#kmView"))return;
  $("#kmPrev").onclick=()=>{KM.cur=kmShift(KM.cur,-1);renderKm()};$("#kmNext").onclick=()=>{KM.cur=kmShift(KM.cur,1);renderKm()};
  ["#kmDate","#kmPDate","#kmRDate","#kmODate"].forEach(s=>$(s).value=kmToday());
  const calc=()=>{const a=+$("#kmK0").value,b=+$("#kmK1").value;if(a>0&&b>a){$("#kmKm").value=b-a;kmSugg()}};$("#kmK0").oninput=calc;$("#kmK1").oninput=calc;
  $("#kmDesc").oninput=kmSugg;$("#kmKm").oninput=kmSugg;$("#kmRefs").onblur=()=>{$("#kmRefs").value=kmRefs($("#kmRefs").value,$("#kmDate").value)};
  $("#kmSuggBtn").onclick=()=>{$("#kmKm").value=$("#kmSuggBtn").dataset.km;kmSugg();$("#kmKm").focus()};
  $("#kmChips").onclick=e=>{const b=e.target.closest("button[data-i]");if(!b)return;const d=$("#kmDesc"),v=d.value.trim(),p=KM.chips[+b.dataset.i];d.value=v?v+" + "+p:p;kmSugg();d.focus()};
  $("#kmCancel").onclick=()=>{kmReset();$("#kmFMsg").textContent=""};$("#kmAg").onclick=kmAgenda;
  $("#kmForm").onsubmit=async e=>{e.preventDefault();if(KM.busy)return;const m=$("#kmFMsg");
    const date=$("#kmDate").value,desc=$("#kmDesc").value.replace(/\s+/g," ").trim(),km=Math.round(+$("#kmKm").value);
    if(!date){m.textContent="Indique la date.";return}if(!desc){m.textContent="Indique le descriptif du déplacement.";return}if(!(km>0)){m.textContent="Indique les kilomètres (ou le compteur).";return}
    const old=KM.edit&&KM.trips.find(t=>t.id===KM.edit),o={date,month:date.slice(0,7),desc,km,refs:kmRefs($("#kmRefs").value,date),cv:+KM.S.cv||6,indice:old?old.indice:+KM.S.indice,ts:old?old.ts:Date.now()};
    const k0=+$("#kmK0").value,k1=+$("#kmK1").value;if(k0>0)o.k0=k0;if(k1>0)o.k1=k1;
    KM.busy=true;$("#kmSave").disabled=true;
    try{const st=await kmPut("km_trajets",KM.edit,o);KM.cur=o.month;kmReset();if(k1>0)$("#kmK0").value=k1;m.textContent=(st==="queued"?"Enregistré sur l’appareil (envoi au retour du réseau) : ":"Enregistré : ")+kmD(date)+" · "+km+" km · "+kmDH(kmAmt(o));const od=$("#kmOdo");od.classList.remove("go");void od.offsetWidth;od.classList.add("go");renderKm()}
    catch(err){m.textContent=errMsg(err)}KM.busy=false;$("#kmSave").disabled=false};
  $("#kmTbl").onclick=async e=>{const tr=e.target.closest("tr[data-id]");if(!tr)return;const t=KM.trips.find(x=>x.id===tr.dataset.id);if(!t)return;
    if(e.target.closest(".ed")){KM.edit=t.id;$("#kmDate").value=t.date;$("#kmDesc").value=t.desc;$("#kmKm").value=t.km;$("#kmRefs").value=t.refs||"";$("#kmK0").value=t.k0||"";$("#kmK1").value=t.k1||"";$("#kmCpt").open=!!(t.k0||t.k1);
      $("#kmFTitle").textContent="Modifier le trajet du "+kmD(t.date);$("#kmSave").textContent="Enregistrer la modification";$("#kmCancel").hidden=false;kmSugg();$("#kmForm").scrollIntoView({behavior:"smooth",block:"start"});return}
    const b=e.target.closest(".kdel");if(!b||!kmSure(b))return;try{await kmDel("km_trajets",t.id)}catch(err){toast(errMsg(err,"Échec de la suppression."))}};
  /* indice */
  $("#kmIxB").onclick=async e=>{const b=e.target.closest("button");if(!b||KM.busy)return;const m=$("#kmIxMsg");
    if(b.id!=="kmIxApply")return;const ci=+KM.S.indice,todo=KM.trips.filter(t=>t.month===KM.cur&&Math.abs((+t.indice||0)-ci)>1e-9);KM.busy=true;m.textContent="Mise à jour…";
    try{for(const t of todo){const{id,...o}=t;await kmPut("km_trajets",id,{...o,indice:ci})}m.textContent=todo.length+" trajet(s) passé(s) à l’indice "+kmF2(ci)+"."}catch(err){m.textContent=errMsg(err)}KM.busy=false};
  const setIx=async v=>{const m=$("#kmIxMsg");v=kmR2(+String(v).replace(",","."));if(!(v>0)){m.textContent="Indique un indice valide, par exemple 1,55.";return}
    try{await kmSaveS({...KM.S,indice:v});m.textContent="Indice : "+kmF2(v)+" DH/km pour les nouveaux trajets."}catch(err){m.textContent=errMsg(err)}};
  $("#kmIxSet").onclick=()=>setIx($("#kmIxIn").value);$("#kmIxIn").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();setIx($("#kmIxIn").value)}};
  $("#kmIpxIn").onchange=async()=>{const v=kmR2(+$("#kmIpxIn").value);if(!(v>0)||Math.abs(v-(+KM.S.prix||0))<1e-9)return;try{await kmSaveS({...KM.S,prix:v});$("#kmIxMsg").textContent="Prix du litre : "+kmF2(v)+" DH. Choisis l’indice."}catch(err){$("#kmIxMsg").textContent=errMsg(err)}};
  /* pleins */
  const autoL=()=>{if(KM.lMan)return;const d=+$("#kmPDh").value,p=+$("#kmPPx").value;$("#kmPL").value=d>0&&p>0?kmR2(d/p):""};
  $("#kmPDh").oninput=autoL;$("#kmPPx").oninput=autoL;$("#kmPL").oninput=()=>{KM.lMan=$("#kmPL").value!==""};
  $("#kmPF").onsubmit=async e=>{e.preventDefault();const m=$("#kmPF").parentNode.querySelector(".note"),date=$("#kmPDate").value,dh=kmR2(+$("#kmPDh").value),px=kmR2(+$("#kmPPx").value||0),l=kmR2(+$("#kmPL").value||(px?dh/px:0));
    if(!date||!(dh>0)){m.textContent="Indique la date et le montant payé.";return}
    const ed=KM.mv&&KM.mv.k==="pl"&&KM.mv.id?KM.pleins.find(p=>p.id===KM.mv.id):null,newest=KM.pleins.reduce((a,p)=>p.date>a?p.date:a,"");
    const odo=Math.round(+$("#kmPOdo").value||0),lo=kmLastOdo();
    if(odo>0&&!ed&&lo&&odo<lo&&date>=newest){m.textContent="Compteur plus petit que le dernier noté ("+lo.toLocaleString("fr-FR")+" km) : vérifie-le.";return}
    const keep=ed?(({id,...r})=>r)(ed):{};
    try{await kmPut("km_pleins",ed?ed.id:null,{...keep,date,month:date.slice(0,7),dh,prix:px||null,l:l||null,odo:odo||null,full:$("#kmPFull").checked,card:$("#kmPCard").checked,ts:ed?ed.ts||Date.now():Date.now()});
      m.textContent=(ed?"Plein modifié : ":"Plein ajouté : ")+kmDH(dh)+(l?" · "+kmF2(l)+" L":"");kmFormEdit("pl",null);KM.cur=date.slice(0,7);renderKm();
      if(!ed&&px>0&&Math.abs(px-(+KM.S.prix||0))>1e-9&&date>=newest){await kmSaveS({...KM.S,prix:px});m.textContent+=" · nouveau prix du litre : "+kmF2(px)+" DH."}}
    catch(err){m.textContent=errMsg(err)}};
  /* carte gasoil */
  $("#kmOutBox").onclick=()=>$(".km-card").scrollIntoView({behavior:"smooth",block:"start"});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&!$("#kmView").hidden)renderKm()});
  const mvSave=async(k,e)=>{e.preventDefault();const d=KM_MV[k],f=$(d.f),m=f.parentNode.querySelector(".note"),date=f.querySelector("input[type=date]").value;let dh=kmR2(+f.querySelector("input[type=number]").value);
    const ed=KM.mv&&KM.mv.k===k&&KM.mv.id?KM.cart.find(c=>c.id===KM.mv.id):null;
    if(k==="out"&&!ed&&!(dh>0))dh=kmR2(KM.rest);
    if(!date||!(dh>0)){m.textContent=k==="out"?"Rien à retirer pour l’instant : indique le montant retiré.":"Indique la date et le montant.";return}
    const ra=k==="out"&&!ed?kmR2(-kmCardSum().soc-dh):0,ix=+KM.S.indice||1.4;/* km-v11 : ce qui reste à toi après ce retrait */
    const o=ed?{...ed,date,dh}:k==="out"?{date,dh,kind:"out",ts:Date.now()}:{date,dh,indice:+KM.S.indice||null,ts:Date.now()};delete o.id;
    try{await kmPut("km_carte",ed?ed.id:null,o);kmFormEdit(k,null);KM.cur=date.slice(0,7);
      m.textContent=ed?"Modifié : "+kmD(date)+" · "+kmDH(dh)+".":k==="out"?"Retrait enregistré : "+kmDH(dh)+(ra<-0.004?" · c’est "+kmDH(-ra)+" de plus que tes km : ≈ "+kmKm(Math.ceil(-ra/ix-1e-9))+" à faire.":ra>0.004?" · il te reste "+kmDH(ra)+".":" · tout ce qui était à toi est retiré."):"Recharge ajoutée : "+kmDH(dh)+" = "+kmKm(dh/(+KM.S.indice||1))+" à l’indice "+kmF2(KM.S.indice)+".";renderKm()}
    catch(err){m.textContent=errMsg(err)}};
  for(const k of["rech","out"])$(KM_MV[k].f).onsubmit=e=>mvSave(k,e);
  document.querySelectorAll(".km-mf [data-cancel]").forEach(b=>b.onclick=()=>{const k=Object.keys(KM_MV).find(x=>KM_MV[x].f==="#"+b.closest("form").id);kmFormEdit(k,null);b.closest(".km-box").querySelector(".note").textContent=""});
  $(".km-mv").onclick=async e=>{const r=e.target.closest(".km-mr");if(!r)return;const k=r.dataset.k,pl=k==="pl",id=pl?r.dataset.pid:r.dataset.kid,o=(pl?KM.pleins:KM.cart).find(x=>x.id===id);if(!o)return;
    if(e.target.closest(".ed")){kmFormEdit(k,o);return}
    const b=e.target.closest(".kdel");if(!b||!kmSure(b))return;try{await kmDel(pl?"km_pleins":"km_carte",id);if(KM.mv&&KM.mv.id===id)kmFormEdit(k,null)}catch(err){toast(errMsg(err,"Échec de la suppression."))}};
  /* réservoir : « Il reste vraiment … DH » → ajuste le départ (res0) pour que le reste affiché = le montant réel */
  $("#kmResF").onsubmit=async e=>{e.preventDefault();const m=$("#kmResF .note"),v=$("#kmResIn").value.trim();
    if(v===""||!(+v>=0)){m.textContent="Indique le montant de gasoil qui reste vraiment dans le réservoir (en DH).";return}
    const C=kmCardSum(),real=kmR2(+v),d=kmR2(C.res-real);
    if(Math.abs(d)<0.005){m.textContent="Le réservoir est déjà à "+kmDH(real)+" : rien à corriger.";return}
    try{await kmPut("km_carte",null,{date:kmToday(),dh:d,real,kind:"perso",ts:Date.now()});$("#kmResIn").value="";
      m.textContent="Réservoir : "+kmDH(real)+". "+(d>0?kmDH(d)+" retirés de ton bénéfice (usage perso).":kmDH(-d)+" ajoutés à ton bénéfice.")}catch(err){m.textContent=errMsg(err)}};
  $("#kmResL").onclick=async e=>{const r=e.target.closest(".km-mr"),b=e.target.closest(".kdel");if(!r||!b||!kmSure(b))return;try{await kmDel("km_carte",r.dataset.kid)}catch(err){toast(errMsg(err,"Échec de la suppression."))}};
  /* export, réglages, import */
  $("#kmXMonth").onclick=()=>kmExport(false);$("#kmXYear").onclick=()=>kmExport(true);
  $("#kmSF").onsubmit=async e=>{e.preventDefault();const m=$("#kmSMsg");
    const n={...KM.S,nom:$("#kmSNom").value.trim()||ME.name||"",cv:+$("#kmSCv").value||KM_DEF.cv,indice:+$("#kmSIx").value||KM_DEF.indice,conso:+$("#kmSConso").value||0,prix:+$("#kmSPrix").value||0};
    try{await kmSaveS(n);m.textContent="Réglages enregistrés."}catch(err){m.textContent=errMsg(err)}};
  $("#kmImp").onclick=()=>$("#kmImpIn").click();$("#kmImpIn").onchange=e=>{const f=e.target.files[0];e.target.value="";if(f)kmImport(f)};
  kmReset();kmFillSet();kmIdx();renderKm()})();

/* ===================== Kilométrage : application à part — design v2 (km-v2, 14/12/2026) =====================
   Écrans : Accueil, Historique, bouton + (feuilles de saisie), Carte, Bilan (Ma voiture, Mois par mois, Réglages).
   Le module vt_km.js (ancien onglet Km de Valtera, qui ne sert plus qu'ici) garde les calculs, les formulaires et l'écriture des trajets,
   pleins et mouvements de la carte ; ses éléments sont déplacés ici au démarrage (kaMount) sans changer leurs identifiants.
   « Ma voiture » (demande d'Anass du 14/12/2026) : forfait mensuel de la société (KM.S.forf depuis KM.S.forfDu, dans km_config/settings)
   et dépenses voiture dans km_config/frais {items:[{id,date,cat,dh,note,sp,ts}]} (sp = 12 : réparti sur 12 mois).
   Résultat d'un mois = forfait + ta part (NDF − gasoil consommé) − dépenses voiture du mois. */
const KA={tab:"home",seg:"car",per:"m",hf:"all",inst:null,frais:[],fOn:false,ks:null,kfEdit:null,kfCat:null,kfSpT:false};
const KA_TABS=["home","hist","card","bilan"],KA_SEGS=["car","months","set"];
const KA_CAT=[["assur","Assurance",1],["vign","Vignette (taxe)",1],["vid","Vidange",0],["pneu","Pneus",0],["entr","Entretien / réparation",0],
  ["vt","Visite technique",1],["lav","Lavage",0],["park","Parking / péage",0],["cred","Crédit / leasing",0],["autre","Autre",0]];
const kaCat=id=>KA_CAT.find(c=>c[0]===id)||KA_CAT[KA_CAT.length-1];
/* rappels (km-v6) : une dépense de ces types peut porter la prochaine échéance (date `next` et / ou compteur `nextKm`) */
const KA_NX=["assur","vign","vt","vid","pneu","entr"],KA_NXY=["assur","vign","vt"];
const KA_MS=["Janv.","Févr.","Mars","Avr.","Mai","Juin","Juil.","Août","Sept.","Oct.","Nov.","Déc."];
const kaN=n=>(+n||0).toLocaleString("fr-FR",{minimumFractionDigits:2,maximumFractionDigits:2});
const kaN0=n=>Math.round(+n||0).toLocaleString("fr-FR");
const kaDHh=(n,sg)=>(sg||"")+esc(kaN(Math.abs(n)))+' <span class="u">DH</span>';
const kaSgn=n=>n<-0.004?"− ":"";
const kaMs=ym=>KA_MS[+ym.slice(5,7)-1];
const kaId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const kaSvg=d=>'<svg class="ka-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+"</svg>";
const KA_IC={trip:kaSvg('<circle cx="6" cy="18.5" r="2"/><circle cx="18" cy="5.5" r="2"/><path d="M8 18.5h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16"/>'),
  pl:kaSvg('<path d="M4.5 20V5.5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2V20"/><path d="M3 20h13"/><path d="M14.5 9.5h1.8a1.7 1.7 0 0 1 1.7 1.7v4.6a1.5 1.5 0 0 0 3 0V8.2l-2.8-2.8"/><path d="M7.5 8h4"/>'),
  rech:kaSvg('<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 9.5h19M12 12.5v4M10 14.5h4"/>'),
  out:kaSvg('<path d="M7 17L17 7M8.5 7H17v8.5"/>'),
  perso:kaSvg('<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'),
  frais:kaSvg('<path d="M3.5 13.5l1.7-4.7A2 2 0 0 1 7.1 7.5h9.8a2 2 0 0 1 1.9 1.3l1.7 4.7V17h-17z"/><path d="M6 17v2M18 17v2"/>'),
  plus:kaSvg('<path d="M12 5v14M5 12h14"/>'),redo:kaSvg('<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 3.5v5h5"/>')};

/* ---------- onglets et segments ---------- */
function kaGo(t,push=true){if(!KA_TABS.includes(t))t="home";KA.tab=t;
  $$("[data-tab]").forEach(s=>s.hidden=s.dataset.tab!==t);
  $$(".ka-tabs [data-go]").forEach(b=>{const on=b.dataset.go===t;b.classList.toggle("on",on);if(on)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current")});
  if(push&&location.hash!=="#"+t)history.replaceState(history.state,"","#"+t);
  window.scrollTo({top:0})}
function kaSeg(s){if(!KA_SEGS.includes(s))s="car";KA.seg=s;
  $$(".ka-seg[role=tablist] [data-seg]").forEach(b=>b.setAttribute("aria-selected",b.dataset.seg===s?"true":"false"));
  $$("[data-pane]").forEach(p=>p.hidden=p.dataset.pane!==s)}

/* ---------- feuilles de saisie (bouton +) ---------- */
const KS_T={menu:["Ajouter","Choisis ce que tu veux enregistrer"],trip:["Trajet","km × indice = NDF"],pl:["Plein de gasoil","payé avec la carte ou en espèces"],
  rech:["Recharge de la carte","avance de la société"],out:["Retrait de ma part","ce que tu prends sur la carte"],perso:["Il reste vraiment…","corriger le réservoir (usage perso)"],
  frais:["Dépense voiture","assurance, vignette, vidange, pneus…"]};
function kaPane(k){return $('.ks-pane[data-k="'+k+'"]')}
function kaSheet(k,keep){if(!KS_T[k])k="menu";
  if(!keep){if(k==="trip"){kmReset();$("#kmFMsg").textContent=""}else if(KM_MV[k])_kaFE(k,null);else if(k==="frais")kfReset()}
  const ed=keep&&(k==="trip"?!!KM.edit:KM_MV[k]?!!(KM.mv&&KM.mv.id):k==="frais"?!!KA.kfEdit:false);
  $("#ksT").textContent=(ed?"Modifier : ":"")+KS_T[k][0];$("#ksS").textContent=KS_T[k][1];
  $$(".ks-pane").forEach(p=>p.hidden=p.dataset.k!==k);
  kaPane(k).querySelectorAll(".note").forEach(n=>n.textContent="");
  if(k==="menu")kaRecent();
  const was=!!KA.ks;KA.ks=k;$("#ks").hidden=false;document.body.classList.add("ks-on");
  if(!was)history.pushState({ks:1},"");
  $(".ks-b").scrollTop=0;setTimeout(()=>{try{$("#ksT").focus({preventScroll:true})}catch(e){}},30)}
function kaClose(fromPop){if(!KA.ks)return;KA.ks=null;$("#ks").hidden=true;document.body.classList.remove("ks-on");
  if(KM.edit)kmReset();if(KM.mv&&KM.mv.id)_kaFE(KM.mv.k,null);if(KA.kfEdit)kfReset();
  if(!fromPop&&history.state&&history.state.ks)history.back()}
window.addEventListener("popstate",()=>{if(KA.ks)kaClose(true)});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&KA.ks)kaClose()});
/* le module écrit puis remet le formulaire à zéro et met son message : on le montre en toast et on ferme la feuille */
function kaSaved(){const k=KA.ks;if(!k||k==="menu")return;setTimeout(()=>{if(KA.ks!==k)return;const n=kaPane(k).querySelector(".note"),tx=n&&n.textContent.trim();if(tx)toast(tx);if(n)n.textContent="";kaClose()},0)}
const _kaFE=kmFormEdit;kmFormEdit=function(k,o){_kaFE(k,o);if(o)kaSheet(k,true)};
const _kaPut=kmPut;kmPut=async function(col,id,obj){const r=await _kaPut(col,id,obj);kaSaved();return r};
const _kaStop=stopKm;stopKm=function(){_kaStop();KA.fOn=false};
function kaEditTrip(t){KM.edit=t.id;$("#kmDate").value=t.date;$("#kmDesc").value=t.desc;$("#kmKm").value=t.km;$("#kmRefs").value=t.refs||"";$("#kmK0").value=t.k0||"";$("#kmK1").value=t.k1||"";$("#kmCpt").open=!!(t.k0||t.k1);
  $("#kmFTitle").textContent="Modifier le trajet du "+kmD(t.date);$("#kmSave").textContent="Enregistrer la modification";$("#kmCancel").hidden=false;kmSugg();kaSheet("trip",true)}
function kaRecent(){const seen=new Set(),out=[];
  for(const t of KM.trips.slice().sort((a,b)=>kmByD(b,a))){const n=kmNorm(t.desc);if(!n||seen.has(n))continue;seen.add(n);out.push(t);if(out.length>=3)break}
  KA.rec=out;$("#ksRec").innerHTML=out.length?'<h3>Refaire un trajet récent</h3>'+out.map((t,i)=>'<button type="button" class="kd-r" data-rt="'+i+'">'+KA_IC.redo+'<span>'+esc(t.desc)+'</span><b class="kn">'+esc(kmKm(t.km))+"</b></button>").join(""):""}

/* ---------- mouvements : liste commune (Historique, Accueil) ---------- */
function kaItems(){const it=[],P=(o,x)=>it.push({o,date:o.date||"",ts:+o.ts||0,...x});
  for(const t of KM.trips)P(t,{k:"trip",ti:t.desc,sub:"Trajet"+(t.refs?" · "+t.refs:"")+" · "+kmKm(t.km),v:kmAmt(t),sg:"+ ",n:"NDF"});
  for(const p of KM.pleins)P(p,{k:"pl",ti:"Plein de gasoil",sub:(p.card===false?"Espèces":"Carte")+(p.l?" · "+kmF2(p.l)+" L":"")+(p.prix?" × "+kmF2(p.prix)+" DH/L":""),v:+p.dh,sg:"− ",n:p.card===false?"espèces":"carte"});
  for(const c of KM.cart){const k=kmKind(c);
    if(k==="rech")P(c,{k,ti:"Recharge carte",sub:"Avance de la société"+(c.indice?" · indice "+kmF2(c.indice):""),v:+c.dh,sg:"+ ",n:c.indice?"≈ "+kmKm((+c.dh||0)/c.indice):""});
    else if(k==="out")P(c,{k,ti:"Retrait de ma part",sub:"Pris sur la carte",v:+c.dh,sg:"− ",n:"ma part"});
    else P(c,{k,ti:"Correction du réservoir",sub:"Il reste vraiment "+kmDH(c.real)+(+c.dh>0?" · usage perso":""),v:Math.abs(+c.dh||0),sg:+c.dh>0?"− ":"+ ",n:"bénéfice"})}
  for(const f of KA.frais){const c=kaCat(f.cat);P(f,{k:"frais",ti:c[1],sub:(f.note?f.note+" · ":"")+((+f.sp||1)>1?"réparti sur "+f.sp+" mois":"Dépense voiture"),v:+f.dh,sg:"− ",n:(+f.sp||1)>1?"≈ "+kmDH(f.dh/f.sp)+"/mois":"voiture"})}
  return it.sort((a,b)=>a.date===b.date?b.ts-a.ts:a.date<b.date?1:-1)}
function kaRow(x,act){const main='<span class="kr-i">'+KA_IC[x.k]+'</span><span class="kr-t"><b>'+esc(x.ti)+"</b><small>"+esc(x.sub)+'</small></span><span class="kr-v"><b class="kn">'+x.sg+esc(kaN(x.v))+"</b><small>"+esc(x.n)+"</small></span>";
  if(!act)return '<div class="kr k-'+x.k+'"><div class="kr-m">'+main+"</div></div>";
  return '<div class="kr k-'+x.k+'" data-k="'+x.k+'" data-id="'+esc(x.o.id)+'"><button type="button" class="kr-m" aria-expanded="false">'+main+'</button><div class="kr-a" hidden>'
    +(x.k!=="perso"?'<button type="button" class="btn sm ed">Modifier</button>':"")+'<button type="button" class="btn sm kdel">Supprimer</button></div></div>'}
function kaDayL(d){const t=kmToday(),y=new Date(Date.now()-864e5),yy=y.getFullYear()+"-"+kmP2(y.getMonth()+1)+"-"+kmP2(y.getDate());
  const s=new Date(d+"T12:00:00").toLocaleDateString("fr-FR",{weekday:"short",day:"2-digit",month:"short"});
  return d===t?"Aujourd’hui · "+s:d===yy?"Hier · "+s:s.charAt(0).toUpperCase()+s.slice(1)}
async function kaRowAct(e){const r=e.target.closest(".kr[data-id]");if(!r)return;const k=r.dataset.k,id=r.dataset.id;
  if(e.target.closest(".kr-m")){const a=r.querySelector(".kr-a"),open=a.hidden;$$(".kr-a").forEach(x=>{x.hidden=true;x.previousElementSibling.setAttribute("aria-expanded","false")});a.hidden=!open;r.querySelector(".kr-m").setAttribute("aria-expanded",open?"true":"false");return}
  const src=k==="trip"?KM.trips:k==="pl"?KM.pleins:k==="frais"?KA.frais:KM.cart,o=src.find(x=>x.id===id);if(!o)return;
  if(e.target.closest(".ed")){if(k==="trip")kaEditTrip(o);else if(k==="frais")kfEdit(o);else kmFormEdit(k,o);return}
  const b=e.target.closest(".kdel");if(!b||!kmSure(b))return;
  try{if(k==="frais")await kfRemove(id);else await kmDel(k==="trip"?"km_trajets":k==="pl"?"km_pleins":"km_carte",id);toast("Supprimé.")}catch(err){toast(errMsg(err,"Échec de la suppression."))}}

/* ---------- calculs par mois ---------- */
/* km-v11 : plus de consommation estimée. Gasoil du mois = NDF − pleins achetés ce mois (carte et espèces) : ça varie avec les pleins, juste sur plusieurs mois. */
function kaMonth(ym){const tr=KM.trips.filter(t=>t.month===ym),km=tr.reduce((s,t)=>s+(+t.km||0),0),ndf=kmR2(tr.reduce((s,t)=>s+kmAmt(t),0)),
    pl=kmR2(KM.pleins.filter(p=>(p.month||(p.date||"").slice(0,7))===ym).reduce((s,p)=>s+(+p.dh||0),0));
  return{tr,km,ndf,pl,cons:pl,part:kmR2(ndf-pl)}}
function kaFraisM(ym){let s=0;const cats={};for(const f of KA.frais){const m0=(f.date||"").slice(0,7),sp=Math.max(1,+f.sp||1);if(!m0)continue;
    let hit=false;if(sp===1)hit=m0===ym;else for(let i=0;i<sp;i++)if(kmShift(m0,i)===ym){hit=true;break}
    if(hit){const v=(+f.dh||0)/sp;s+=v;cats[f.cat]=(cats[f.cat]||0)+v}}
  return{s:kmR2(s),cats}}
function kaForfM(ym){const f=+KM.S.forf||0;if(!(f>0))return 0;const du=KM.S.forfDu||"0000-00";return ym>=du?f:0}
/* usure (dépréciation) : (prix d’achat − revente estimée) ÷ mois de garde, à partir de usDu, pendant usAns années (Bilan › Ma voiture, facultatif) */
function kaUsM(ym){const S=KM.S,a=+S.usAch||0,r=+S.usRev||0,n=Math.round((+S.usAns||0)*12),du=S.usDu||"";
  if(!(a>0)||!(n>0)||!(a>r)||!du||ym<du||ym>kmShift(du,n-1))return 0;return kmR2((a-r)/n)}
function kaCarM(ym){const g=kaMonth(ym),fo=kaForfM(ym),fr=kaFraisM(ym),us=kaUsM(ym);return{...g,forf:fo,frais:fr.s,us,cats:fr.cats,res:kmR2(fo+g.part-fr.s-us)}}
function kaFirstM(){let s=kmToday().slice(0,7);const tk=d=>{d=(d||"").slice(0,7);if(d&&d<s)s=d};
  KM.trips.forEach(t=>tk(t.date));KM.pleins.forEach(p=>tk(p.date));KM.cart.forEach(c=>tk(c.date));KA.frais.forEach(f=>tk(f.date));if(+KM.S.forf>0&&KM.S.forfDu)tk(KM.S.forfDu);return s}
function kaRange(p){const cur=KM.cur,today=kmToday().slice(0,7),a=[];
  if(p==="m")return[cur];
  if(p==="y"){const y=cur.slice(0,4),end=y===today.slice(0,4)?today:y+"-12",f=kaFirstM(),st=f>y+"-01"&&f.slice(0,4)===y?f:y+"-01";for(let m=st;m<=end;m=kmShift(m,1))a.push(m);return a.length?a:[cur]}
  for(let m=kaFirstM();m<=today;m=kmShift(m,1))a.push(m);return a.length?a:[today]}

/* ---------- Accueil ---------- */
/* km-v11 (règle d’Anass du 21/12/2026) : un plein de X DH se justifie par X ÷ indice km pro. Une fois ces km faits, le gasoil qui reste est à lui :
   l’application ne le compte plus (ni réservoir, ni consommation, ni week-end). Chaque km pro en plus × indice est à lui, à retirer de la carte.
   G = NDF − pleins payés avec la carte − retraits déjà faits − gasoil au départ (= −soc). G > 0 : « À toi » ; G < 0 : « Pour la société » (km à faire).
   Les pleins payés en espèces ne comptent pas (c’est son argent). */
function kaG(){const C=kmCardSum(),G=kmR2(-C.soc),ix=+KM.S.indice||1.4,bal=C.cs.length?kmR2(C.bal):0;
  return{C,G,ix,bal,take:kmR2(Math.max(0,Math.min(G,bal))),km:G<-0.004?Math.ceil(-G/ix-1e-9):0}}
const kaGL=X=>X.G>0.004?"À toi":X.G<-0.004?"Pour la société":"Tout est réglé";
function kaGN(X){return X.G>0.004?"Tes km dépassent tes pleins et tes retraits : tu peux retirer ce montant de la carte."
    +(X.G>X.bal+0.004?" Il ne reste que "+esc(kmDH(Math.max(0,X.bal)))+" sur la carte : retire-les maintenant, le reste après la prochaine recharge.":"")
  :X.G<-0.004?"≈ "+esc(kmKm(X.km))+" à faire à l’indice "+esc(kmF2(X.ix))+" pour justifier tes pleins et tes retraits."
  :"Tes kilomètres justifient exactement tes pleins et tes retraits."}
/* « Retirer ce montant » : la feuille Retrait s’ouvre avec le montant déjà rempli */
function kaTake(){const X=kaG();kaSheet("out");if(X.take>0.004){$("#kmODh").value=X.take.toFixed(2);$("#kmODate").value=kmToday()}}
function kaHome(){const cur=KM.cur,M=kaMonth(cur);
  const set=(id,h)=>{const e=$(id);if(e)e.innerHTML=h};
  set("#hPart",esc(kaN(M.pl)));
  set("#hSub","NDF = km pro × indice · "+esc(kmMonth(cur)));set("#hMoreN",esc(kmMonth(cur)));
  set("#hKm",esc(kaN0(M.km)));set("#hNdf",esc(kaN(M.ndf)));
  {const X=kaG(),c=$("#hSocC");
   set("#hSocL",kaGL(X));set("#hSoc",kaDHh(Math.abs(X.G)));set("#hSocN",kaGN(X));
   set("#hSocBal",X.C.cs.length?esc(kmSg(X.C.bal)):"—");
   c.classList.toggle("ok",X.G>=-0.004);c.classList.toggle("neg",false);
   const tb=$("#hTake");tb.hidden=!(X.take>0.004);if(X.take>0.004)tb.innerHTML=KA_IC.out+"Retirer "+esc(kmDH(X.take))}
  const pl=KM.pleins.filter(p=>(p.date||"").startsWith(cur)),plL=pl.reduce((s,p)=>s+(+p.l||0),0);
  const mv=k=>KM.cart.filter(c=>kmKind(c)===k&&(c.date||"").startsWith(cur)),rc=mv("rech"),ot=mv("out"),sum=a=>a.reduce((s,c)=>s+(+c.dh||0),0);
  set("#tPl",kaDHh(M.pl));set("#tPlN",pl.length?pl.length+" plein"+(pl.length>1?"s":"")+(plL?" · "+esc(kmF2(plL))+" L":""):"aucun plein");
  set("#tRc",kaDHh(sum(rc)));set("#tRcN",rc.length?rc.length+" recharge"+(rc.length>1?"s":"")+" carte":"aucune recharge");
  set("#tOt",kaDHh(sum(ot)));set("#tOtN",ot.length?ot.length+" retrait"+(ot.length>1?"s":"")+" de ma part":"aucun retrait");
  /* mois par mois (6 derniers mois jusqu'au mois affiché) : NDF et pleins (faits seulement) */
  const ms=[];for(let i=5;i>=0;i--)ms.push(kmShift(cur,-i));const D=ms.map(m=>({m,...kaMonth(m)})),mx=Math.max(1,...D.map(d=>Math.max(d.ndf,d.pl))),today=kmToday().slice(0,7);
  set("#hChart",D.map(d=>{const h=v=>Math.max(v>0?3:0,Math.round(v/mx*108));return '<div class="kch-c'+(d.m===today?" now":"")+'" title="'+esc(kmMonth(d.m))+" : NDF "+esc(kmDH(d.ndf))+", pleins "+esc(kmDH(d.pl))+'"><div class="kch-b"><i class="b" style="height:'+h(d.ndf)+'px"></i><i class="o" style="height:'+h(d.pl)+'px"></i></div><span class="kch-m">'+kaMs(d.m)+'</span><b class="kn'+(d.part<-0.004?" neg":"")+'">'+(d.km||d.pl?(d.part<-0.004?"− ":"")+kaN0(Math.abs(d.part)):"—")+"</b></div>"}).join(""));
  const last=kaItems().slice(0,5);set("#hLast",last.length?last.map(x=>kaRow(x,false)).join(""):'<p class="ka-empty">Aucun mouvement pour l’instant : touche + pour ajouter ton premier trajet.</p>')}

/* ---------- Historique ---------- */
function kaHist(){const cur=KM.cur,all=kaItems().filter(x=>x.date.startsWith(cur)),f=KA.hf,list=f==="all"?all:all.filter(x=>x.k===f),M=kaMonth(cur);
  $("#hiSub").textContent=kmMonth(cur)+" · "+all.length+" mouvement"+(all.length>1?"s":"");
  $$("#hiF [data-f]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.f===f?"true":"false"));
  const pl=KM.pleins.filter(p=>(p.date||"").startsWith(cur)).reduce((s,p)=>s+(+p.dh||0),0),fr=KA.frais.filter(x=>(x.date||"").startsWith(cur)).reduce((s,x)=>s+(+x.dh||0),0);
  $("#hiSum").innerHTML='<div><b class="kn t-trip">'+esc(kaN(M.ndf))+'</b><span>NDF · '+esc(kmKm(M.km))+'</span></div><div><b class="kn t-pl">'+esc(kaN(pl))+'</b><span>Pleins</span></div><div><b class="kn t-frais">'+esc(kaN(fr))+"</b><span>Voiture</span></div>";
  if(!list.length){$("#hiList").innerHTML='<p class="ka-empty box">'+(all.length?"Aucun mouvement de ce type en ":"Aucun mouvement en ")+esc(kmMonth(cur))+".</p>";return}
  const days=[];for(const x of list){let d=days[days.length-1];if(!d||d.date!==x.date){d={date:x.date,it:[]};days.push(d)}d.it.push(x)}
  $("#hiList").innerHTML=days.map(d=>'<div class="hi-d"><h3>'+esc(kaDayL(d.date))+'</h3><div class="kc kr-l">'+d.it.map(x=>kaRow(x,true)).join("")+"</div></div>").join("")}

/* ---------- Carte ---------- */
function kaCardP(){const C=kmCardSum(),ix=+KM.S.indice||1;
  $("#cpM").textContent=kmMonth(KM.cur);$("#cpBal").innerHTML=C.cs.length?kaDHh(C.bal,kaSgn(C.bal)):"—";$("#cpBal").classList.toggle("neg",C.bal<-0.004);
  $("#cpR").textContent="+ "+kaN(C.tc);$("#cpP").textContent="− "+kaN(C.tp);$("#cpO").textContent="− "+kaN(C.to);
  const last=C.cs[C.cs.length-1];let t="Ajoute ta dernière recharge pour voir le solde et les kilomètres qu’elle couvre.";
  if(last){const li=+last.indice||ix,target=Math.round((+last.dh||0)/li),km=KM.trips.filter(x=>x.date>=last.date).reduce((s,x)=>s+(+x.km||0),0),left=target-km;
    t="Dernière recharge : "+kmD(last.date)+" · "+kmDH(last.dh)+" = "+kmKm(target)+" · "+(left>0?kmKm(left)+" encore à justifier":left<0?"dépassée de "+kmKm(-left):"atteinte")}
  $("#cpLast").textContent=t;
  const X=kaG(),ln=(l,n,v)=>'<div class="cp-ln"><span>'+l+(n?"<small>"+n+"</small>":"")+'</span><b class="kn">'+v+"</b></div>";
  $("#cpDet").innerHTML=ln("Tes km pro × indice (NDF)",esc(kmKm(C.km)),"+ "+esc(kaN(C.ndf)))
    +ln("Pleins payés avec la carte",C.cardP.length+" plein"+(C.cardP.length>1?"s":""),"− "+esc(kaN(C.tp)))
    +ln("Déjà retiré de la carte",C.outs.length?C.outs.length+" retrait"+(C.outs.length>1?"s":""):"aucun retrait","− "+esc(kaN(C.to)))
    +(C.res0>0.004?ln("Gasoil au départ","dans le réservoir au début du suivi","− "+esc(kaN(C.res0))):"")
    +'<div class="cp-tot '+(X.G<-0.004?"soc":"moi")+'"><span>'+kaGL(X)+"<small>"+kaGN(X)+'</small></span><b class="kn">'+esc(kmDH(Math.abs(X.G)))+"</b></div>"
    +(X.take>0.004?'<button type="button" class="btn pri cp-take" id="cpTake">'+KA_IC.out+"Retirer "+esc(kmDH(X.take))+"</button>":"")
    +'<p class="ka-p sm">Un plein de X DH se justifie par X ÷ '+esc(kmF2(X.ix))+' km pro. Le gasoil qui reste ensuite est à toi : l’application ne le compte pas. Les pleins payés en espèces ne comptent pas non plus (c’est ton argent).</p>'}

/* ---------- Bilan : Ma voiture ---------- */
function kaBilan(){const ms=kaRange(KA.per),S=KM.S,hasF=+S.forf>0;
  $$("#bcPer [data-p]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.p===KA.per?"true":"false"));
  const T={km:0,ndf:0,cons:0,part:0,forf:0,frais:0,us:0,res:0,cats:{},nF:0};
  for(const m of ms){const V=kaCarM(m);for(const k of["km","ndf","cons","part","forf","frais","us","res"])T[k]+=V[k];if(V.forf>0)T.nF++;for(const c in V.cats)T.cats[c]=(T.cats[c]||0)+V.cats[c]}
  for(const k of["ndf","cons","part","forf","frais","us","res"])T[k]=kmR2(T[k]);
  const per=KA.per==="m"?kmMonth(ms[0]):KA.per==="y"?"Année "+ms[0].slice(0,4)+" ("+(ms.length>1?kaMs(ms[0]).toLowerCase()+" → "+kaMs(ms[ms.length-1]).toLowerCase()+", ":"")+ms.length+" mois)":"Depuis "+kmMonth(ms[0]).toLowerCase()+" ("+ms.length+" mois)";
  $("#bcRes").classList.toggle("neg",T.res<-0.004);$("#bcL").textContent=T.res<-0.004?"Tu perds":"Tu gagnes";$("#bcV").innerHTML=kaDHh(T.res,kaSgn(T.res));
  $("#bcP").textContent=per+(hasF?"":" · indique le forfait de la société ci-dessous")+(ms.length>1&&hasF?" · en moyenne "+kmSg(T.res/ms.length)+" par mois":"");
  const line=(l,n,v,cls)=>'<div class="bc-ln"><span>'+l+"<small>"+n+'</small></span><b class="kn '+cls+'">'+v+"</b></div>";
  $("#bcLines").innerHTML=line("Forfait de la société",hasF?esc(T.nF+" mois × "+kmDH(S.forf)):"pas encore indiqué","+ "+esc(kaN(T.forf)),"g")
    +line("Kilométrage − gasoil acheté",esc("NDF "+kaN(T.ndf)+" − pleins "+kaN(T.cons)+" · "+kmKm(T.km))+(KA.per==="m"?" · varie avec les pleins : regarde aussi « Cette année »":""),(T.part<-0.004?"− ":"+ ")+esc(kaN(Math.abs(T.part))),T.part<-0.004?"r":"g")
    +line("Dépenses voiture",T.km>0&&T.frais>0?esc(kmF2(T.frais/T.km)+" DH par km pro"):"assurance, vignette, entretien…","− "+esc(kaN(T.frais)),"r")
    +(+S.usAch>0?line("Usure de la voiture",esc(kmDH(kaUsM(S.usDu||ms[0])||((+S.usAch-(+S.usRev||0))/Math.max(1,Math.round((+S.usAns||1)*12))))+" par mois"),"− "+esc(kaN(T.us)),"r"):"");
  const O=null;/* km-v11 : plus de part pro au compteur (km perso hors calcul, demande d’Anass) */if(O){const sh=Math.min(1,O.pro/O.tot),rp=kmR2(T.forf+T.part-(T.frais+T.us)*sh);
    $("#bcLines").insertAdjacentHTML("beforeend",'<div class="bc-pro">Au compteur, '+Math.round(sh*100)+' % de tes km sont pro. En comptant seulement cette part des dépenses'+(T.us>0?" et de l’usure":"")+' : <b class="kn">'+(rp<-0.004?"tu perds ":"tu gagnes ")+esc(kmDH(Math.abs(rp)))+"</b></div>")}
  const cs=Object.entries(T.cats).sort((a,b)=>b[1]-a[1]),mx=cs.length?cs[0][1]:1;
  $("#bcCats").innerHTML=cs.length?'<div class="bc-cats">'+cs.map(([c,v])=>'<div class="bc-c"><span>'+esc(kaCat(c)[1])+'</span><i><s style="width:'+(v/mx*100).toFixed(1)+'%"></s></i><b class="kn">'+esc(kaN(v))+"</b></div>").join("")+"</div>":"";
  const fl=KA.frais.filter(f=>ms.includes((f.date||"").slice(0,7))).sort((a,b)=>kmByD(b,a));
  $("#bcList").innerHTML=fl.length?'<div class="kr-l">'+fl.map(f=>{const c=kaCat(f.cat),sp=Math.max(1,+f.sp||1);return kaRow({k:"frais",o:f,ti:c[1],sub:kmD(f.date)+(f.note?" · "+f.note:""),v:+f.dh,sg:"− ",n:sp>1?"≈ "+kmDH(f.dh/sp)+"/mois":"voiture"},true)}).join("")+"</div>"
    :'<p class="ka-empty">Aucune dépense '+(KA.per==="m"?"en "+esc(kmMonth(ms[0])):"sur cette période")+". Touche « Ajouter » : assurance, vignette, vidange, pneus…</p>";
  if(document.activeElement!==$("#bcFv"))$("#bcFv").value=+S.forf>0?S.forf:"";
  if(document.activeElement!==$("#bcFd"))$("#bcFd").value=S.forfDu||kaFirstM();
  const fv=(id,v)=>{if(document.activeElement!==$(id))$(id).value=v};
  fv("#bcUa",+S.usAch>0?S.usAch:"");fv("#bcUr",+S.usAch>0?(+S.usRev||0):"");fv("#bcUn",+S.usAch>0?S.usAns:"");fv("#bcUd",S.usDu||S.forfDu||kaFirstM())}

/* ---------- Bilan : mois par mois ---------- */
function kaMonths(){const cur=KM.cur,first=kaFirstM(),ms=[];for(let i=11;i>=0;i--){const m=kmShift(cur,-i);if(m>=first||i===0)ms.push(m)}
  const R=ms.map(m=>({m,...kaCarM(m)})),T={km:0,part:0,car:0,res:0};R.forEach(r=>{T.km+=r.km;T.part+=r.part;T.car+=r.forf-r.frais-r.us;T.res+=r.res});
  const td=(v,c)=>'<td class="kn'+(c||"")+'">'+v+"</td>",sg=v=>(v<-0.004?"− ":"")+esc(kaN0(Math.abs(v)));
  $("#bmT").innerHTML='<table class="bm-t"><thead><tr><th scope="col" style="width:20%">Mois</th><th scope="col" style="width:15%">Km</th><th scope="col" style="width:21%">Gasoil</th><th scope="col" style="width:22%">Voiture</th><th scope="col" style="width:22%">Résultat</th></tr></thead><tbody>'
    +R.slice().reverse().map(r=>'<tr><th scope="row">'+esc(kaMs(r.m)+" "+r.m.slice(2,4))+"</th>"+td(esc(kaN0(r.km)))+td(sg(r.part))+td(sg(r.forf-r.frais-r.us))+td(sg(r.res),r.res<-0.004?" neg":" pos")+"</tr>").join("")
    +'</tbody><tfoot><tr><th scope="row">Total</th>'+td(esc(kaN0(T.km)))+td(sg(T.part))+td(sg(T.car))+td(sg(T.res),T.res<-0.004?" neg":" pos")+"</tr></tfoot></table>"}

/* km au compteur assez longs pour en tirer la part pro / perso : au moins 300 km et 7 jours entre le premier et le dernier compteur, et des km pro dedans */
function kaOdo(){const O=kmOdoKm();if(!O)return null;const days=(new Date(O.to)-new Date(O.from))/864e5;return O.tot>=300&&days>=7&&O.pro>0?O:null}
/* ---------- rappels (Bilan › Ma voiture, bandeau de l'Accueil) ---------- */
function kaRaps(){const last={};for(const f of KA.frais){if(!(f.next||+f.nextKm>0))continue;if(!last[f.cat]||f.date>last[f.cat].date)last[f.cat]=f}
  const odo=kmLastOdo(),t=new Date(kmToday()+"T12:00:00");
  return Object.values(last).map(f=>{const days=f.next?Math.round((new Date(f.next+"T12:00:00")-t)/864e5):null,km=+f.nextKm>0&&odo?(+f.nextKm)-odo:null;
    const late=(days!=null&&days<0)||(km!=null&&km<0),soon=!late&&((days!=null&&days<=30)||(km!=null&&km<=1000));return{f,days,km,late,soon,odo}})
    .sort((a,b)=>(b.late-a.late)||(b.soon-a.soon)||((a.days??99999)-(b.days??99999))||((a.km??1e9)-(b.km??1e9)))}
function kaRapTx(r){const out=[];
  if(r.days!=null)out.push(r.days<0?"en retard de "+(-r.days)+" jour"+(-r.days>1?"s":""):r.days===0?"aujourd’hui":"dans "+r.days+" jour"+(r.days>1?"s":""));
  if(r.km!=null)out.push(r.km<0?"compteur dépassé de "+kmKm(-r.km):"encore "+kmKm(r.km));
  else if(+r.f.nextKm>0)out.push("au compteur "+(+r.f.nextKm).toLocaleString("fr-FR")+" km");
  return out.join(" · ")}
function kaGcal(r){const c=kaCat(r.f.cat),d=r.f.next.replace(/-/g,""),e=new Date(r.f.next+"T12:00:00");e.setDate(e.getDate()+1);
  const d2=e.getFullYear()+kmP2(e.getMonth()+1)+kmP2(e.getDate());
  return "https://calendar.google.com/calendar/render?action=TEMPLATE&text="+encodeURIComponent(c[1]+" (voiture)")+"&dates="+d+"/"+d2
    +"&details="+encodeURIComponent("Rappel de l’application Kilométrage."+(r.f.note?" Dernière fois : "+r.f.note+".":"")+(+r.f.nextKm>0?" Ou au compteur "+r.f.nextKm+" km.":""))}
function kaRap(){const L=kaRaps();
  let h='<div class="ka-h2 ic"><h2>Rappels</h2></div>';
  h+=L.length?L.map(r=>{const c=kaCat(r.f.cat);return '<div class="rp'+(r.late?" late":r.soon?" soon":"")+'"><span class="rp-t"><b>'+esc(c[1])+"</b><small>"+(r.f.next?"le "+esc(kmD(r.f.next))+" · ":"")+esc(kaRapTx(r))+"</small></span>"
      +(r.f.next?'<a class="rp-g" href="'+esc(kaGcal(r))+'" target="_blank" rel="noopener">Google Agenda</a>':"")+"</div>"}).join("")
    :'<p class="ka-p">Quand tu ajoutes une dépense (assurance, vignette, visite technique, vidange…), indique la prochaine fois : le rappel s’affiche ici, et tu peux l’ajouter à Google Agenda pour être prévenu.</p>';
  $("#bcRap").innerHTML=h;
  const u=L.find(r=>r.late||r.soon),b=$("#hRap");b.hidden=!u;
  if(u){b.className="kh-rap"+(u.late?" late":"");b.innerHTML='<b>'+(u.late?"En retard":"Rappel")+" : "+esc(kaCat(u.f.cat)[1])+"</b><span>"+esc(kaRapTx(u))+"</span>"}}
/* ---------- consommation réelle (Bilan › Ma voiture) ---------- */
/* km-v11 : la consommation n’entre plus dans aucun calcul (demande d’Anass) : carte cachée */
function kaCons(){const b=$("#bcCons");if(b)b.hidden=true;return;const R=kmConsReal(),S=KM.S,cur=+S.conso||0,O=kaOdo();
  let h='<h2>Consommation de la voiture</h2><div class="cs-2"><div><span>Utilisée pour les calculs</span><b class="kn">'+esc(kmF2(cur))+' L/100</b><small>réglage</small></div>'
    +'<div'+(R?"":' class="na"')+'><span>Mesurée (plein à plein)</span><b class="kn">'+(R?esc(kmF2(R.l100))+" L/100":"—")+"</b><small>"+(R?R.n+" intervalle"+(R.n>1?"s":"")+" · "+esc(kmKm(R.km)):"pas encore mesurée")+"</small></div></div>";
  if(R){const gas=R.l100/100*kmPx(),net=(+S.indice||0)-gas;
    h+='<p class="ka-p">À '+esc(kmF2(R.l100))+" L/100, chaque km pro te laisse <b>"+esc(kmF2(net))+" DH</b> (indice "+esc(kmF2(S.indice))+" − gasoil "+esc(kmF2(gas))+" DH/km).</p>";
    h+=Math.abs(R.l100-cur)>=0.05?'<button type="button" class="btn pri" id="bcUse">Utiliser '+esc(kmF2(R.l100))+' L/100 pour les calculs</button><p class="ka-p sm">Ta part, le réservoir et Ma voiture seront recalculés avec cette consommation. Corrige ensuite le réservoir si besoin.</p>'
      :'<p class="ka-ok">Les calculs utilisent déjà ta consommation mesurée.</p>'}
  else h+='<p class="ka-p">Pour la mesurer : remplis le réservoir à fond et, dans le plein, note le <b>compteur</b> et coche <b>Plein complet</b>. Fais pareil au plein complet suivant : ta consommation réelle s’affiche ici.</p>';
  if(O)h+='<div class="cs-km"><span>Depuis le '+esc(kmD(O.from))+" : "+esc(kmKm(O.tot))+" au compteur, dont "+esc(kmKm(Math.min(O.pro,O.tot)))+' pro</span><b class="kn">≈ '+esc(kmKm(O.perso))+" perso</b></div>";
  $("#bcCons").innerHTML=h}
function kaBackup(){saveFile("Kilometrage_sauvegarde_"+kmToday()+".json",JSON.stringify({app:"Kilométrage",version:2,date:new Date().toISOString(),reglages:KM.S,
  trajets:KM.trips,pleins:KM.pleins,carte:KM.cart,depenses_voiture:KA.frais,anciens_trajets:KM.hist.map(t=>[t.desc,t.km,t.date])},null,1))}

function kaRender(){if(!$("#hPart"))return;for(const f of[kaHome,kaHist,kaCardP,kaBilan,kaCons,kaRap,kaMonths]){try{f()}catch(e){console.error(e)}}}
const _kaR=renderKm;renderKm=function(){_kaR();kaRender()};

/* ---------- dépenses voiture (km_config/frais) ---------- */
function kaSaveFrais(items){KA.frais=items;kaRender();
  return commitSoft(kmDoc("frais").set({items:items.map(f=>({id:f.id,date:f.date,cat:f.cat,dh:f.dh,note:f.note||"",sp:Math.max(1,+f.sp||1),ts:+f.ts||Date.now(),next:f.next||"",nextKm:+f.nextKm||0})),updatedAt:Date.now()}))}
function kaAddY(d,n){const x=new Date((d||kmToday())+"T12:00:00");x.setFullYear(x.getFullYear()+n);return x.getFullYear()+"-"+kmP2(x.getMonth()+1)+"-"+kmP2(x.getDate())}
function kfSel(id,auto){KA.kfCat=id;$$("#kfCats [data-c]").forEach(b=>b.setAttribute("aria-checked",b.dataset.c===id?"true":"false"));if(auto&&!KA.kfSpT)$("#kfSp").checked=!!kaCat(id)[2];
  const nx=KA_NX.includes(id);$("#kfNx").hidden=!nx;
  if(auto&&nx&&!KA.kfEdit){if(KA_NXY.includes(id)&&(!$("#kfNd").value||KA.kfNdA)){$("#kfNd").value=kaAddY($("#kfDate").value,1);KA.kfNdA=true}
    const lo=kmLastOdo();if(id==="vid"&&lo&&!$("#kfNk").value)$("#kfNk").value=lo+10000}}
function kfReset(){KA.kfEdit=null;KA.kfSpT=false;KA.kfNdA=false;$("#kfF").reset();$("#kfDate").value=kmToday();$("#kfNx").hidden=true;kfSel(null);$("#kfSave").textContent="Ajouter la dépense";$("#kfDel").hidden=true;$("#kfMsg").textContent=""}
function kfEdit(f){kfReset();KA.kfEdit=f.id;$("#kfDate").value=f.date;$("#kfDh").value=f.dh;$("#kfNote").value=f.note||"";$("#kfNd").value=f.next||"";$("#kfNk").value=+f.nextKm>0?f.nextKm:"";kfSel(f.cat,false);$("#kfSp").checked=(+f.sp||1)>1;KA.kfSpT=true;
  $("#kfSave").textContent="Enregistrer la modification";$("#kfDel").hidden=false;kaSheet("frais",true)}
function kfRemove(id){return kaSaveFrais(KA.frais.filter(f=>f.id!==id))}

/* ---------- déplacement des éléments du module dans les écrans ---------- */
function kaMount(){
  const mn=$("#kmPrev").closest(".km-mnav");$("#kaMnav").replaceWith(mn);
  $("#kaWarn").append($("#kmDenied"));
  kaPane("trip").append($("#kmForm"));
  for(const[k,f]of[["rech","#kmRF"],["pl","#kmPF"],["out","#kmOF"]]){const form=$(f),box=form.closest(".km-box"),p=kaPane(k);p.append(form);box.querySelectorAll(":scope > .note, :scope > .meta").forEach(n=>p.append(n))}
  kaPane("perso").append($("#kmResF"));
  const mv=$(".km-mv"),meta={rc:["rech","Recharges"],pl:["pl","Pleins de gasoil"],ot:["out","Retraits de ma part"]};
  for(const cls in meta){const[k]=meta[cls],box=mv.querySelector(".km-box."+cls),bh=box.querySelector(".km-bh"),tot=bh.querySelector("b");
    box.classList.add("k-"+k);bh.insertAdjacentHTML("afterbegin",'<span class="kr-i">'+KA_IC[k]+"</span>");
    const add=document.createElement("button");add.type="button";add.className="ka-addb";add.dataset.add=k;add.innerHTML=KA_IC.plus+"Ajouter";bh.append(add);
    const row=document.createElement("div");row.className="ka-mvt";row.innerHTML="<span>Ce mois</span>";row.append(tot);bh.after(row)}
  $("#cpMv").append(mv);
  /* km-v11 : « Réservoir et ma part » du module (#kmCyc, #kmPart) reste rangé caché ; la Carte montre « Ton calcul » (kaCardP) */
  $("#bmX").append($("#kmXMonth").closest(".panel"));
  const st=$("#kmSF").closest("details");st.open=true;$("#bsSlot").append($("#kmIxIn").closest(".panel"),st);
  $("#kfCats").innerHTML=KA_CAT.map(c=>'<button type="button" role="radio" aria-checked="false" data-c="'+c[0]+'">'+esc(c[1])+"</button>").join("");
  $("#kmAg").hidden=true; /* agenda : impossible (agenda sur le compte Tinsa), voir CLAUDE.md */
  $("#kmOutBox").onclick=()=>kaGo("card");
  /* Annuler dans un formulaire du module : il le remet à zéro, puis on ferme la feuille */
  [$("#kmCancel"),...$$(".km-mf [data-cancel]")].forEach(b=>b.addEventListener("click",()=>setTimeout(()=>kaClose(),0)))}

/* ---------- évènements ---------- */
document.addEventListener("click",e=>{
  if(e.target.closest("#hTake, #cpTake")){e.preventDefault();kaTake();return}
  const ad=e.target.closest("[data-add]");if(ad){e.preventDefault();$("#kaMenu").hidden=true;kaSheet(ad.dataset.add||"menu");return}
  if(e.target.closest("[data-close]")){kaClose();return}
  const rt=e.target.closest("[data-rt]");if(rt){const t=(KA.rec||[])[+rt.dataset.rt];kaSheet("trip");if(t){$("#kmDesc").value=t.desc;$("#kmKm").value=t.km;kmSugg()}return}
  const g=e.target.closest("[data-go]");if(g){e.preventDefault();$("#kaMenu").hidden=true;kaGo(g.dataset.go);if(g.dataset.seg)kaSeg(g.dataset.seg);return}
  const sg=e.target.closest(".ka-seg[role=tablist] [data-seg]");if(sg){kaSeg(sg.dataset.seg);return}
  const p=e.target.closest("#bcPer [data-p]");if(p){KA.per=p.dataset.p;kaBilan();return}
  const f=e.target.closest("#hiF [data-f]");if(f){KA.hf=f.dataset.f;kaHist();return}
  const c=e.target.closest("#kfCats [data-c]");if(c){kfSel(c.dataset.c,true);$("#kfMsg").textContent="";return}
  if(e.target.closest("#hiList, #bcList"))kaRowAct(e)});
window.addEventListener("hashchange",()=>{if(!KA.ks)kaGo(location.hash.slice(1),false)});
$("#kfSp").onchange=()=>{KA.kfSpT=true};
/* la prochaine date proposée (+1 an) suit la date de la dépense tant qu'Anass ne l'a pas tapée lui-même */
$("#kfNd").oninput=()=>{KA.kfNdA=false};
$("#kfDate").addEventListener("change",()=>{if(KA.kfNdA&&KA_NXY.includes(KA.kfCat)&&$("#kfDate").value)$("#kfNd").value=kaAddY($("#kfDate").value,1)});
$("#bsBak").onclick=kaBackup;
$("#bcUs").onsubmit=async e=>{e.preventDefault();const m=$("#bcUMsg"),a=kmR2(+$("#bcUa").value||0),r=kmR2(+$("#bcUr").value||0),n=+String($("#bcUn").value).replace(",",".")||0,d=$("#bcUd").value||kmToday().slice(0,7);
  if(!(a>0)){try{await kmSaveS({...KM.S,usAch:0});m.textContent="Usure retirée du calcul."}catch(err){m.textContent=errMsg(err)}return}
  if(!(n>0)){m.textContent="Indique combien d’années tu comptes garder la voiture.";return}
  if(!(r<a)){m.textContent="La revente estimée doit être plus petite que le prix d’achat.";return}
  try{await kmSaveS({...KM.S,usAch:a,usRev:r,usAns:n,usDu:d});m.textContent="Usure : "+kmDH((a-r)/Math.round(n*12))+" par mois pendant "+String(n).replace(".",",")+" an"+(n>1?"s":"")+", depuis "+kmMonth(d).toLowerCase()+"."}
  catch(err){m.textContent=errMsg(err)}};
$("#bcCons").onclick=async e=>{if(!e.target.closest("#bcUse"))return;const R=kmConsReal();if(!R)return;
  try{await kmSaveS({...KM.S,conso:R.l100});toast("Consommation : "+kmF2(R.l100)+" L/100 pour tous les calculs.")}catch(err){toast(errMsg(err))}};
$("#kfF").onsubmit=async e=>{e.preventDefault();const m=$("#kfMsg"),date=$("#kfDate").value,dh=kmR2(+$("#kfDh").value),cat=KA.kfCat;
  if(!cat){m.textContent="Choisis le type de dépense.";return}if(!date||!(dh>0)){m.textContent="Indique la date et le montant.";return}
  const old=KA.kfEdit&&KA.frais.find(f=>f.id===KA.kfEdit),sp=$("#kfSp").checked?12:1;
  const nx=KA_NX.includes(cat),next=nx?$("#kfNd").value:"",nextKm=nx?Math.round(+$("#kfNk").value||0):0;
  if(next&&next<=date){m.textContent="La prochaine fois doit être après la date de la dépense.";return}
  const o={id:old?old.id:kaId(),date,cat,dh,note:$("#kfNote").value.replace(/\s+/g," ").trim(),sp,ts:old?old.ts||Date.now():Date.now(),next,nextKm};
  try{const st=await kaSaveFrais(KA.frais.filter(f=>f.id!==o.id).concat([o]));
    toast((old?"Dépense modifiée : ":"Dépense ajoutée : ")+kaCat(cat)[1]+" · "+kmDH(dh)+(sp>1?" (≈ "+kmDH(dh/sp)+" par mois)":"")+(st==="queued"?" · envoi au retour du réseau":""));kaClose()}
  catch(err){m.textContent=errMsg(err)}};
$("#kfDel").onclick=async()=>{const b=$("#kfDel");if(!KA.kfEdit||!kmSure(b))return;try{await kfRemove(KA.kfEdit);toast("Dépense supprimée.");kaClose()}catch(err){$("#kfMsg").textContent=errMsg(err)}};
$("#bcForf").onsubmit=async e=>{e.preventDefault();const m=$("#bcFMsg"),v=kmR2(+$("#bcFv").value||0),d=$("#bcFd").value;
  if(!(v>=0)){m.textContent="Indique le montant que la société te paie par mois.";return}
  try{await kmSaveS({...KM.S,forf:v,forfDu:d||kmToday().slice(0,7)});m.textContent=v>0?"Forfait : "+kmDH(v)+" par mois depuis "+kmMonth(d||kmToday().slice(0,7)).toLowerCase()+".":"Forfait retiré."}
  catch(err){m.textContent=errMsg(err)}};

/* ---------- écrans : chargement, connexion, accès refusé, application ---------- */
function kaScreen(s){for(const id of["kaLoad","kaGate","kaDeny","kaApp"])$("#"+id).hidden=id!==s;document.body.classList.toggle("in-app",s==="kaApp")}
function kaUser(u){ME.uid=u.uid;ME.email=u.email||"";ME.name=u.displayName||"";
  const ini=(ME.name||ME.email||"?").split(/[\s@.]+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join("");
  $("#kaAv").textContent=ini||"?";$("#kaMName").textContent=ME.name||"—";$("#kaMMail").textContent=ME.email}
/* accès : la 1re fois on attend la réponse du serveur ; ensuite (ka_ok = ce compte) l'appli s'ouvre tout de suite, même sans réseau,
   et la vérification continue en arrière-plan (refusée → écran « Accès réservé »). Les données restent protégées par les règles. */
async function kaCheck(u){let ok=null;try{ok=localStorage.getItem("ka_ok")}catch(x){}
  const probe=fdb.collection("km_config").doc("settings").get().then(()=>{try{localStorage.setItem("ka_ok",u.uid)}catch(e){}return "ok"},e=>e&&e.code==="permission-denied"?"deny":"err");
  if(ok===u.uid){ME.role="owner";probe.then(r=>{if(r==="deny"&&ME.uid===u.uid){try{localStorage.removeItem("ka_ok")}catch(e){}stopKm();ME.role=null;$("#kaDenyMail").textContent=u.email||"";kaScreen("kaDeny")}});return "ok"}
  const r=await probe;if(r==="ok")ME.role="owner";return r}
/* saisies faites hors ligne lors d'une ouverture précédente, pas encore envoyées */
function kaPendOld(){if(!fdb||typeof fdb.waitForPendingWrites!=="function")return;let done=false;
  fdb.waitForPendingWrites().then(()=>{done=true;if(NET.old){NET.old=false;netUpd()}},()=>{done=true});
  setTimeout(()=>{if(!done){NET.old=true;netUpd()}},1200)}
function kaConnErr(e){const c=e?.code||"";
  const m=c==="auth/popup-closed-by-user"||c==="auth/cancelled-popup-request"?"Fenêtre de connexion fermée : réessaie.":c==="auth/popup-blocked"?"Autorise les fenêtres pop-up pour ce site, puis réessaie.":c==="auth/unauthorized-domain"?"Ce site n’est pas autorisé dans Firebase (domaines autorisés).":c==="auth/network-request-failed"?"Pas de connexion internet.":"Connexion impossible pour le moment.";
  $("#kaGateMsg").textContent=m}
async function kaLogin(){const b=$("#kaLogin");b.disabled=true;$("#kaGateMsg").textContent="";
  const p=new firebase.auth.GoogleAuthProvider();p.setCustomParameters({prompt:"select_account"});
  try{await auth.signInWithPopup(p)}
  catch(e){if(e?.code==="auth/popup-blocked"||e?.code==="auth/operation-not-supported-in-this-environment"){try{await auth.signInWithRedirect(p);return}catch(e2){kaConnErr(e2)}}else kaConnErr(e)}
  b.disabled=false}
async function kaLogout(){kaClose();stopKm();ME.role=null;KA.frais=[];try{localStorage.removeItem("ka_ok")}catch(e){}$("#kaMenu").hidden=true;await auth.signOut()}
$("#kaLogin").onclick=kaLogin;$("#kaDenyOut").onclick=kaLogout;$("#kaOut").onclick=kaLogout;
$("#kaAvBtn").onclick=e=>{e.stopPropagation();$("#kaMenu").hidden=!$("#kaMenu").hidden};
document.addEventListener("click",e=>{if(!e.target.closest("#kaMenu"))$("#kaMenu").hidden=true});
function kaListen(){listenKm();if(KA.fOn)return;KA.fOn=true;
  KM.unsubs.push(kmDoc("frais").onSnapshot(d=>{KA.frais=d.exists?(d.data().items||[]).filter(f=>f&&f.id&&f.date):[];kaRender()},kmErr))}

/* ---------- installer l'application ---------- */
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();KA.inst=e;$("#kaInst").hidden=false});
$("#kaInst").onclick=async()=>{if(!KA.inst)return;KA.inst.prompt();try{await KA.inst.userChoice}catch(e){}KA.inst=null;$("#kaInst").hidden=true};
window.addEventListener("appinstalled",()=>{$("#kaInst").hidden=true;toast("Kilométrage est installé sur ton appareil.")});

/* ---------- démarrage ---------- */
(function(){
  kaMount();kfReset();kaSeg("car");kaGo(location.hash.slice(1)||"home",false);kaRender();
  if(!window.firebase||!CFG.firebase){kaScreen("kaGate");$("#kaGateMsg").textContent="Connexion au serveur impossible : recharge la page.";return}
  firebase.initializeApp(CFG.firebase);auth=firebase.auth();fdb=firebase.firestore();
  try{fdb.settings({ignoreUndefinedProperties:true,cacheSizeBytes:100*1048576,merge:true})}catch(e){}
  (async()=>{try{await fdb.enablePersistence({synchronizeTabs:true})}catch(e){}})();
  auth.getRedirectResult().catch(kaConnErr);
  auth.onAuthStateChanged(async u=>{
    if(!u){stopKm();ME.uid=null;ME.role=null;kaScreen("kaGate");return}
    kaUser(u);kaScreen("kaLoad");const r=await kaCheck(u);
    if(r==="deny"){$("#kaDenyMail").textContent=u.email||"";kaScreen("kaDeny");return}
    if(r!=="ok"){kaScreen("kaGate");$("#kaGateMsg").textContent="Pas de connexion internet : réessaie dès que le réseau revient.";return}
    kaScreen("kaApp");kmFillSet();kaListen();renderKm();kaPendOld();netUpd()});
  let swOk=location.protocol==="https:";try{swOk=swOk||localStorage.getItem("__sw")==="1"}catch(e){} /* __sw : tests hors ligne sur localhost */
  if("serviceWorker" in navigator&&swOk)navigator.serviceWorker.register("sw.js").catch(()=>{});
})();
