/* ===================== Kilométrage : application à part (demande d'Anass du 14/12/2026) =====================
   Même base Firebase que Valtera (projet valtera-1ad0f) et mêmes collections km_* : aucune donnée à déplacer.
   Réservée au propriétaire : l'accès est vérifié en lisant km_config/settings (les règles Firestore refusent tout autre compte).
   Le module de calcul est vt_km.js (partagé avec Valtera), injecté juste après ce fichier par build_km.py. */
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
async function commitSoft(p){
  const r=await Promise.race([p.then(()=>"ok"),new Promise(res=>setTimeout(()=>res("queued"),navigator.onLine?10000:700))]);
  if(r==="queued")p.catch(e=>toast(errMsg(e,"Un enregistrement fait hors ligne a été refusé par le serveur.")));
  return r}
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
  KM.rest=Math.max(0,C.rest);$("#kmWHint").textContent=KM.rest>0?"« J’ai retiré ma part » sans montant enregistre le reste à retirer ("+kmDH(KM.rest)+").":""}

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
  if(!o){f.querySelectorAll("input[type=number]").forEach(i=>{if(i.id!=="kmPPx")i.value=""});KM.lMan=false;return}
  if(k==="pl"){$("#kmPDate").value=o.date;$("#kmPDh").value=o.dh;$("#kmPPx").value=o.prix||"";$("#kmPL").value=o.l||"";$("#kmPCard").checked=o.card!==false;KM.lMan=!!o.l}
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
    try{await kmPut("km_pleins",ed?ed.id:null,{date,month:date.slice(0,7),dh,prix:px||null,l:l||null,card:$("#kmPCard").checked,ts:ed?ed.ts||Date.now():Date.now()});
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
    const ra=k==="out"&&!ed?kmR2(kmCardSum().rest-dh):0;
    const o=ed?{...ed,date,dh}:k==="out"?{date,dh,kind:"out",ts:Date.now()}:{date,dh,indice:+KM.S.indice||null,ts:Date.now()};delete o.id;
    try{await kmPut("km_carte",ed?ed.id:null,o);kmFormEdit(k,null);KM.cur=date.slice(0,7);
      m.textContent=ed?"Modifié : "+kmD(date)+" · "+kmDH(dh)+".":k==="out"?"Retrait enregistré : "+kmDH(dh)+(ra<-0.004?" · avance à couvrir "+kmDH(-ra)+(kmAdvKm(-ra)?" ≈ "+kmKm(kmAdvKm(-ra))+" à faire.":"."):"."):"Recharge ajoutée : "+kmDH(dh)+" = "+kmKm(dh/(+KM.S.indice||1))+" à l’indice "+kmF2(KM.S.indice)+".";renderKm()}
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

/* ===================== Kilométrage : écrans, onglets, tableau de bord, connexion (après vt_km.js) ===================== */
const KA={tab:"home",inst:null};
const KA_TABS=["home","trips","card","more"];

/* ---------- onglets ---------- */
function kaGo(t,push=true){if(!KA_TABS.includes(t))t="home";KA.tab=t;
  $$("[data-tab]").forEach(s=>s.hidden=s.dataset.tab!==t);
  $$(".ka-nav [data-go]").forEach(b=>{const on=b.dataset.go===t;b.classList.toggle("on",on);if(on)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current")});
  if(push&&location.hash!=="#"+t)history.replaceState(null,"","#"+t);
  window.scrollTo({top:0});if(t==="home")kaDash()}
document.addEventListener("click",e=>{const b=e.target.closest("[data-go]");if(!b)return;e.preventDefault();kaGo(b.dataset.go);
  const f=b.dataset.focus&&$(b.dataset.focus);if(f)setTimeout(()=>{f.scrollIntoView({behavior:"smooth",block:"center"});f.focus({preventScroll:true})},60)});
window.addEventListener("hashchange",()=>kaGo(location.hash.slice(1),false));
$("#kmOutBox").onclick=()=>kaGo("card");

/* ---------- tableau de bord (Accueil) ---------- */
function kaDash(){if(!$("#dRes"))return;const C=kmCardSum(),ix=+KM.S.indice||0,g=kmGain();
  const set=(id,v)=>{const e=$(id);if(e)e.textContent=v};
  set("#dRes",kmSg(C.res));
  const lit=C.res/(kmPx()||1),aut=g.gas>0?Math.floor(Math.max(0,C.res)/g.gas):0;
  set("#dResN",C.res>=0?"≈ "+kmF2(lit)+" L · environ "+kmKm(aut)+" d’autonomie":"Négatif : corrige le réservoir dans « Carte »");
  set("#dSoc",C.soc>0.004?kmDH(C.soc):"Couvert");
  set("#dSocN",C.soc>0.004?"≈ "+kmKm(Math.ceil(C.soc/(ix||1)-1e-9))+" à faire":"les km couvrent tout");
  const b=$("#dBen");if(b){b.textContent=C.rest>=-0.004?kmDH(Math.max(0,C.rest)):kmDH(-C.rest,"− ");b.className=C.rest>=-0.004?"g":"r"}
  set("#dBenN",C.rest>=-0.004?"à retirer quand tu veux":"retiré d’avance");
  set("#dBal",C.cs.length?kmDH(C.bal):"—");
  set("#dBalN",C.cs.length?C.cs.length+" recharge"+(C.cs.length>1?"s":"")+" · "+kmDH(C.tc)+" au total":"Ajoute ta première recharge");
  const last=C.cs[C.cs.length-1];
  if(last){const li=+last.indice||ix||1,target=Math.round((+last.dh||0)/li),km=KM.trips.filter(t=>t.date>=last.date).reduce((s,t)=>s+(+t.km||0),0),pct=target?Math.min(100,km/target*100):0;
    const left=target-km;set("#dCycK",left>0?kmKm(left)+" à faire":left<0?"Dépassée de "+kmKm(-left):"Atteinte");
    set("#dCyc",kmDH(last.dh)+" le "+kmD(last.date)+" · "+kmKm(km)+" faits sur "+kmKm(target));const bar=$("#dCycBar");if(bar)bar.style.width=pct.toFixed(1)+"%"}
  else{set("#dCycK","—");set("#dCyc","Aucune recharge");const bar=$("#dCycBar");if(bar)bar.style.width="0%"}
  const tr=KM.trips.slice().sort((a,b)=>kmByD(b,a)).slice(0,5),box=$("#dTrips");
  if(box)box.innerHTML=tr.length?tr.map(t=>'<div class="ka-tr"><span class="d">'+esc(kmD(t.date))+'</span><span class="x">'+esc(t.desc)+'</span><b>'+esc(kmKm(t.km))+'</b><span class="m">'+esc(kmDH(kmAmt(t)))+"</span></div>").join("")
    :'<p class="ka-empty">Aucun trajet pour l’instant : ajoute le premier dans « Trajets ».</p>';
  set("#kaBarMonth",kmMonth(KM.cur))}
const _kaRender=renderKm;renderKm=function(){_kaRender();try{kaDash()}catch(e){}};

/* ---------- écrans : chargement, connexion, accès refusé, application ---------- */
function kaScreen(s){for(const id of["kaLoad","kaGate","kaDeny","kaApp"])$("#"+id).hidden=id!==s;document.body.classList.toggle("in-app",s==="kaApp")}
function kaUser(u){ME.uid=u.uid;ME.email=u.email||"";ME.name=u.displayName||"";
  const ini=(ME.name||ME.email||"?").split(/[\s@.]+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join("");
  $("#kaAv").textContent=ini||"?";$("#kaMName").textContent=ME.name||"—";$("#kaMMail").textContent=ME.email}
async function kaCheck(u){
  try{await fdb.collection("km_config").doc("settings").get();ME.role="owner";try{localStorage.setItem("ka_ok",u.uid)}catch(e){}return "ok"}
  catch(e){if(e&&e.code==="permission-denied")return "deny";
    let ok=null;try{ok=localStorage.getItem("ka_ok")}catch(x){}if(ok===u.uid){ME.role="owner";return "ok"}return "err"}}
function kaConnErr(e){const c=e?.code||"";
  const m=c==="auth/popup-closed-by-user"||c==="auth/cancelled-popup-request"?"Fenêtre de connexion fermée : réessaie.":c==="auth/popup-blocked"?"Autorise les fenêtres pop-up pour ce site, puis réessaie.":c==="auth/unauthorized-domain"?"Ce site n’est pas autorisé dans Firebase (domaines autorisés).":c==="auth/network-request-failed"?"Pas de connexion internet.":"Connexion impossible pour le moment.";
  $("#kaGateMsg").textContent=m}
async function kaLogin(){const b=$("#kaLogin");b.disabled=true;$("#kaGateMsg").textContent="";
  const p=new firebase.auth.GoogleAuthProvider();p.setCustomParameters({prompt:"select_account"});
  try{await auth.signInWithPopup(p)}
  catch(e){if(e?.code==="auth/popup-blocked"||e?.code==="auth/operation-not-supported-in-this-environment"){try{await auth.signInWithRedirect(p);return}catch(e2){kaConnErr(e2)}}else kaConnErr(e)}
  b.disabled=false}
async function kaLogout(){stopKm();ME.role=null;try{localStorage.removeItem("ka_ok")}catch(e){}$("#kaMenu").hidden=true;await auth.signOut()}
$("#kaLogin").onclick=kaLogin;$("#kaDenyOut").onclick=kaLogout;$("#kaOut").onclick=kaLogout;
$("#kaAvBtn").onclick=e=>{e.stopPropagation();$("#kaMenu").hidden=!$("#kaMenu").hidden};
document.addEventListener("click",e=>{if(!e.target.closest("#kaMenu"))$("#kaMenu").hidden=true});

/* ---------- installer l'application ---------- */
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();KA.inst=e;$("#kaInst").hidden=false});
$("#kaInst").onclick=async()=>{if(!KA.inst)return;KA.inst.prompt();try{await KA.inst.userChoice}catch(e){}KA.inst=null;$("#kaInst").hidden=true};
window.addEventListener("appinstalled",()=>{$("#kaInst").hidden=true;toast("Kilométrage est installé sur ton appareil.")});

/* ---------- démarrage ---------- */
(function(){
  $("#kmAg").hidden=true; /* l'agenda Google reste dans Valtera pour l'instant */
  kaGo(location.hash.slice(1)||"home",false);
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
    kaScreen("kaApp");kmFillSet();listenKm();renderKm()});
  if("serviceWorker" in navigator&&location.protocol==="https:")navigator.serviceWorker.register("sw.js").catch(()=>{});
})();
