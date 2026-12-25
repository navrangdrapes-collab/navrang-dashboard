/* Navrang Drapes shared calculations. Used by the website (calc.js) and the Apps Script backend (Calc.gs). */
var S = S || {orders:[],products:[],calls:{},inbound:[],purchases:[],rto:[],ig:[],costs:null,ads:null,reports:null,per:'7d',cFrom:'',cTo:'',q:'',lowStock:3};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const TZ='Asia/Kolkata';
const dkey=d=>new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d));
const todayKey=()=>dkey(Date.now());
const fmtT=d=>d?new Intl.DateTimeFormat('en-IN',{timeZone:TZ,day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}).format(new Date(d)):'';
const fmtD=k=>k?new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(k+'T00:00:00Z')):'';
const inr=(n,dec=0)=>(n<0?'−':'')+'₹'+Math.abs(Math.round(n*10**dec)/10**dec).toLocaleString('en-IN',{maximumFractionDigits:dec,minimumFractionDigits:0});
const pct=(a,b)=>b?(a/b*100).toFixed(1)+'%':'—';
const num=v=>{const n=parseFloat(v);return isFinite(n)?n:0};
const addDays=(k,n)=>{const d=new Date(k+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const daysBetween=(a,b)=>{const out=[];for(let k=a;k<=b;k=addDays(k,1))out.push(k);return out};
const gidNum=g=>String(g||'').split('/').pop();
const STAGES=['Placed','Confirmed','Packed','Dispatched','In transit','Out for delivery','Delivered','RTO'];
const CALL_ST={pending:['Pending 1st attempt','warn'],callback:['Callback scheduled','info'],completed:['Completed','ok'],unreachable:['Unreachable','bad']};
const OUTCOMES=['Confirmed / Ready to ship','Callback requested','Tailoring / measurement query','Address / payment issue','Unreachable','Cancelled'];
const CANCEL_R=['COD refused / unconfirmed','Changed mind','Delivery timeline too long','Duplicate order','Custom fit / dimension issue','Out of stock','Unreachable after 3 attempts'];
const INQ=['Order status / tracking','Product / fabric query','Tailoring / blouse stitching','Return / exchange','Payment / COD','Address change','Complaint','Other'];
const RES=['Resolved','Pending','Escalated to owner'];
const COND=['Intact','Minor crease','Damaged'];
const COURIERS=['Delhivery','Shiprocket','Xpressbees','Blue Dart','DTDC','Ecom Express','India Post','Other'];
const PILLARS={'Draping tutorials':'#2a6fdb','New saree drops':'#d61f69','Festive collections':'#e8452c','Customer UGC / reviews':'#1f8a70','Behind the scenes':'#7b2cbf','Offers':'#c98a00'};
const FORMATS=['Reel','Carousel','Single post','Story'];
const IG_STAGES=['Idea / brief','Shoot & edit','Caption & hashtags ready','Scheduled','Published'];
function period(){const t=todayKey(),m=t.slice(0,8);
 if(S.per==='today')return[t,t,'Today'];
 if(S.per==='7d')return[addDays(t,-6),t,'Last 7 days'];
 if(S.per==='h1')return[m+'01',m+'15','1st–15th '+fmtMon(t)];
 if(S.per==='m'){const last=new Date(Date.UTC(+t.slice(0,4),+t.slice(5,7),0)).getUTCDate();return[m+'01',m+String(Math.min(30,last)).padStart(2,'0'),'1st–30th '+fmtMon(t)]}
 const a=S.cFrom||addDays(t,-29),b=S.cTo||t;return[a<=b?a:b,a<=b?b:a,'Custom range']}
const fmtMon=k=>new Intl.DateTimeFormat('en-IN',{month:'short',timeZone:'UTC'}).format(new Date(k+'T00:00:00Z'));
const inP=(k,p=period())=>k>=p[0]&&k<=p[1];
const prodBy=v=>S.products.find(p=>p.v===String(v));
const pname=v=>{const p=prodBy(v);return p?p.ti:'Product '+v};
const psku=v=>{const p=prodBy(v);return p?(p.sku||'#'+String(p.v).slice(-6)):''};
function stageOf(o){
 if(o.x)return'Cancelled';
 if(S.rto.some(r=>r.order===o.n))return'RTO';
 const f=o.f?.[0];
 if(f){const s=f.s;if(s==='DELIVERED')return'Delivered';if(s==='OUT_FOR_DELIVERY')return'Out for delivery';if(['FAILURE','NOT_DELIVERED'].includes(s))return'RTO';
  if(['IN_TRANSIT','ATTEMPTED_DELIVERY','CARRIER_PICKED_UP','PICKED_UP'].includes(s))return'In transit';return'Dispatched'}
 const c=S.calls[key(o.n)];
 if(c?.packed)return'Packed';
 if((c?.outcome||'').startsWith('Confirmed')||(o.tags||[]).some(t=>/^confirmed$/i.test(t))||!o.cod)return'Confirmed';
 return'Placed'}
const key=n=>String(n).replace('#','');
const stCls=s=>({Delivered:'ok',Cancelled:'bad',RTO:'bad',Placed:'warn','Out for delivery':'info','In transit':'info',Dispatched:'info',Confirmed:'ok',Packed:'neu'}[s]||'');
function sla(o){const placed=new Date(o.t),f=o.f?.[0];
 if(o.x)return['—',''];
 if(f){const same=dkey(f.t)===dkey(o.t);const hrs=(new Date(f.t)-placed)/36e5;return[same?'Same day':Math.round(hrs)+'h to dispatch',same?'ok':hrs<=24?'warn':'bad']}
 const hrs=(Date.now()-placed)/36e5;const h=Math.floor(hrs),m=Math.floor((hrs-h)*60);
 return[`${h}h ${String(m).padStart(2,'0')}m open`,dkey(o.t)===todayKey()?'warn':'bad']}
function callOf(o){return S.calls[key(o.n)]||{status:'pending',attempts:0}}
/* Cancellation agreed here but not yet done in Shopify. */
const cancelAsked=o=>!o.x&&!o.f?.length&&callOf(o).outcome==='Cancelled';
function callOverdue(o){const c=callOf(o);if(o.x||o.f?.length||cancelAsked(o))return false;
 if(c.status==='callback'&&c.callbackAt&&new Date(c.callbackAt)<Date.now())return true;
 if(c.status==='pending'&&(Date.now()-new Date(o.t))/36e5>2)return true;return false}
function ordersInP(p=period()){return S.orders.filter(o=>inP(dkey(o.t),p))}
function dispatchedInP(p=period()){return S.orders.filter(o=>!o.x&&o.f?.length&&inP(dkey(o.f[0].t),p))}
function matchQ(...vals){const q=S.q.trim().toLowerCase().replace(/^#/,'');if(!q)return true;return vals.some(v=>String(v??'').toLowerCase().replace(/^#/,'').includes(q)||String(v??'').replace(/\D/g,'').includes(q.replace(/\D/g,'')||'§'))}

/* stock ledger */
function ledger(p=period()){
 return S.products.map(pr=>{
  const pend=S.purchases.filter(x=>x.v===pr.v&&!x.applied).reduce((a,x)=>a+num(x.qty),0);
  const rest=S.rto.filter(x=>x.v===pr.v&&x.restock&&!x.applied).reduce((a,x)=>a+1,0);
  const live=pr.qty+pend+rest;
  const purP=S.purchases.filter(x=>x.v===pr.v&&inP(x.date,p)).reduce((a,x)=>a+num(x.qty),0);
  const salesP=S.orders.filter(o=>!o.x&&o.f?.length&&inP(dkey(o.f[0].t),p)).reduce((a,o)=>a+o.li.filter(l=>l.v===pr.v).reduce((s,l)=>s+l.q,0),0);
  const rtoP=S.rto.filter(x=>x.v===pr.v&&x.restock&&inP(dkey(x.restockAt||x.t),p)).length;
  const later=(k)=>k>p[1];
  const purAfter=S.purchases.filter(x=>x.v===pr.v&&later(x.date)).reduce((a,x)=>a+num(x.qty),0);
  const salesAfter=S.orders.filter(o=>!o.x&&o.f?.length&&later(dkey(o.f[0].t))).reduce((a,o)=>a+o.li.filter(l=>l.v===pr.v).reduce((s,l)=>s+l.q,0),0);
  const rtoAfter=S.rto.filter(x=>x.v===pr.v&&x.restock&&later(dkey(x.restockAt||x.t))).length;
  const close=live-purAfter+salesAfter-rtoAfter;
  const open=close-purP+salesP-rtoP;
  const low=num(S.lowStock??3);
  return{...pr,open,purP,salesP,rtoP,close,live,pend,rest,flag:live<=0?'Out of stock':live<=low?'Low stock':''}})}
const stockOf=v=>{const l=ledger().find(x=>x.v===String(v));return l?l.live:null};
const C=()=>Object.assign({pack:80,ship:85,codFee:40,rtoFreight:85,dryClean:120,overheads:{staff:0,tools:0,studio:0,other:0},cogs:{}},S.costs||{});
function adsDay(k){const d=S.ads?.days?.[k]||{};return num(d.meta)+num(d.google)}
function adsTotal(p=period()){return daysBetween(p[0],p[1]).reduce((a,k)=>a+adsDay(k),0)}
function cogsOf(v){const c=C().cogs?.[v];return c!=null&&c!==''?num(c):null}
function lineEcon(o,l,p){const c=C();const price=num(l.amt);const cogs=(cogsOf(l.v)??0)*l.q;const pack=c.pack*l.q;
 const units=o.li.reduce((a,x)=>a+x.q,0)||1;const ship=(c.ship+(o.cod?c.codFee:0))*l.q/units;
 return{price,cogs,pack,ship,hasCogs:cogsOf(l.v)!=null}}
function productProfit(p=period()){
 const disp=dispatchedInP(p);const totalUnits=disp.reduce((a,o)=>a+o.li.reduce((s,l)=>s+l.q,0),0);
 const days=daysBetween(p[0],p[1]);const alloc={};let allocSum=0;
 days.forEach(k=>{const a=S.ads?.days?.[k]?.alloc||{};for(const v in a){alloc[v]=(alloc[v]||0)+num(a[v]);allocSum+=num(a[v])}});
 const spend=adsTotal(p),unalloc=Math.max(0,spend-allocSum);
 const rows={};
 disp.forEach(o=>o.li.forEach(l=>{const e=lineEcon(o,l,p);const r=rows[l.v]||(rows[l.v]={v:l.v,ti:prodBy(l.v)?.ti||l.ti,units:0,price:0,cogs:0,pack:0,ship:0,ads:0,missing:false});
  r.units+=l.q;r.price+=e.price;r.cogs+=e.cogs;r.pack+=e.pack;r.ship+=e.ship;if(!e.hasCogs)r.missing=true}));
 Object.values(rows).forEach(r=>{r.ads=(alloc[r.v]||0)+(totalUnits?unalloc*r.units/totalUnits:0);r.net=r.price-r.cogs-r.pack-r.ship-r.ads;r.m=r.price?r.net/r.price:0});
 return Object.values(rows).sort((a,b)=>b.net-a.net)}
function rtoLoss(r){const c=C();const o=S.orders.find(x=>x.n===r.order);const fwd=c.ship+(o?.cod?c.codFee:0);
 const cogs=cogsOf(r.v)??0;const ov=(S.costs?.rtoOverride||{})[r.id]||{};
 const v={fwd:ov.fwd??fwd,rev:ov.rev??c.rtoFreight,pack:ov.pack??c.pack,clean:ov.clean??(r.cond==='Minor crease'?c.dryClean:0),dmg:ov.dmg??(r.cond==='Damaged'?cogs:0)};
 v.total=num(v.fwd)+num(v.rev)+num(v.pack)+num(v.clean)+num(v.dmg);return v}
function pnl(p=period()){const c=C();const placed=ordersInP(p);
 const gross=placed.reduce((a,o)=>a+num(o.tot)+num(o.disc),0);
 const canc=placed.filter(o=>o.x).reduce((a,o)=>a+num(o.tot)+num(o.disc),0);
 const disc=placed.filter(o=>!o.x).reduce((a,o)=>a+num(o.disc),0);
 const disp=dispatchedInP(p);
 const netDisp=disp.reduce((a,o)=>a+num(o.cur||o.tot),0);
 const pending=gross-canc-disc-placed.filter(o=>!o.x&&o.f?.length).reduce((a,o)=>a+num(o.cur||o.tot),0);
 let cogs=0,pack=0,ship=0,missing=0;disp.forEach(o=>o.li.forEach(l=>{const e=lineEcon(o,l,p);cogs+=e.cogs;pack+=e.pack;ship+=e.ship;if(!e.hasCogs)missing++}));
 const rtos=S.rto.filter(r=>inP(dkey(r.t),p));const rtoL=rtos.reduce((a,r)=>a+rtoLoss(r).total,0);
 const ads=adsTotal(p);const nd=daysBetween(p[0],p[1]).length;
 const oh=c.overheads||{};const ohM=num(oh.staff)+num(oh.tools)+num(oh.studio)+num(oh.other);const ohP=ohM*12/365*nd;
 const net=netDisp-cogs-pack-ship-rtoL-ads-ohP;
 return{gross,canc,disc,pending,netDisp,cogs,pack,ship,rtoL,ads,ohP,ohM,net,margin:netDisp?net/netDisp:0,missing,nd,dispN:disp.length,placedN:placed.length}}
function dailyPnl(p=period()){let [a,b]=p;if(a===b)a=addDays(b,-13);return daysBetween(a,b).map(k=>({k,...pnl([k,k])}))}
function reportPeriod(t){const k=todayKey(),m=k.slice(0,8);if(t==='daily')return[k,k,'Daily report · '+fmtD(k)];if(t==='weekly')return[addDays(k,-6),k,'Weekly report · '+fmtD(addDays(k,-6))+' – '+fmtD(k)];
 if(t==='h1')return[m+'01',m+'15','1st–15th report · '+fmtMon(k)];const last=new Date(Date.UTC(+k.slice(0,4),+k.slice(5,7),0)).getUTCDate();return[m+'01',m+String(Math.min(30,last)).padStart(2,'0'),'Monthly report · 1st–30th '+fmtMon(k)]}
function reportData(t){const p=reportPeriod(t);const ord=ordersInP(p),disp=dispatchedInP(p);const P=pnl(p);const len=daysBetween(p[0],p[1]).length;const prev=[addDays(p[0],-len),addDays(p[0],-1)];const PP=pnl(prev);
 const calls=ord.map(callOf);const inb=S.inbound.filter(x=>inP(dkey(x.t),p));const rt=S.rto.filter(r=>inP(dkey(r.t),p));const pur=S.purchases.filter(x=>inP(x.date,p));
 const outc={},cr={};ord.forEach(o=>{const c=callOf(o);if(c.outcome)outc[c.outcome]=(outc[c.outcome]||0)+1;if(c.cancelReason)cr[c.cancelReason]=(cr[c.cancelReason]||0)+1});
 const prof=productProfit(p);const led=ledger(p).filter(x=>x.salesP||x.purP||x.rtoP);const igp=S.ig.filter(g=>g.stage==='Published'&&inP(g.date||'',p));
 return{p,ord,disp,P,PP,calls,inb,rt,pur,outc,cr,prof,led,igp,t}}
function reportHtml(t){const d=reportData(t),P=d.P;const tr=(a,b)=>`<tr><td style="padding:4px 10px 4px 0;color:#555">${esc(a)}</td><td style="padding:4px 0;text-align:right;font-weight:600">${b}</td></tr>`;
 const sec=(h,body)=>`<h3 style="font-family:Arial,sans-serif;font-weight:700;font-size:17px;margin:18px 0 6px;color:#000">${esc(h)}</h3>${body}`;
 const tbl=rows=>`<table style="border-collapse:collapse;width:100%;max-width:560px;font-size:14px">${rows}</table>`;
 const comp=d.calls.filter(c=>c.status==='completed').length;
 let h=`<div style="font-family:Arial,sans-serif;color:#111;max-width:640px"><div style="background:#000;color:#fff;padding:14px 16px;border-radius:8px;border-bottom:4px solid #9d542a"><div style="font-size:13px;opacity:.8">Navrang Drapes</div><div style="font-size:21px;font-weight:700">${esc(d.p[2])}</div></div>`;
 h+=sec('Headline',tbl(tr('Orders placed',d.ord.length)+tr('Dispatched',d.disp.length)+tr('Net dispatched revenue',inr(P.netDisp))+tr('Ad spend',inr(P.ads))+tr('RTO loss',inr(P.rtoL))+tr('Net profit / loss',`<span style="color:${P.net>=0?'#0f7a45':'#b3261e'}">${inr(P.net)} (${(P.margin*100).toFixed(1)}%)</span>`)+(d.t!=='daily'?tr('vs previous period',`${d.PP.netDisp?((P.netDisp/d.PP.netDisp-1)*100).toFixed(1)+'% revenue':'—'} · ${inr(P.net-d.PP.net)} profit`):'')));
 h+=sec('Orders & dispatch',tbl(tr('COD / prepaid',`${d.ord.filter(o=>o.cod).length} / ${d.ord.filter(o=>!o.cod).length}`)+tr('Cancelled',d.ord.filter(o=>o.x).length)+tr('Same-day dispatch',pct(d.disp.filter(o=>dkey(o.f[0].t)===dkey(o.t)).length,d.disp.length))+tr('Still undispatched',d.ord.filter(o=>!o.x&&!o.f?.length).length)));
 h+=sec('Intern calls',tbl(tr('Calls completed',`${comp} of ${d.ord.length}`)+tr('Pending / callback',d.calls.filter(c=>['pending','callback'].includes(c.status||'pending')).length)+tr('Unreachable',d.calls.filter(c=>c.status==='unreachable').length)+Object.entries(d.outc).map(([k,v])=>tr('Response: '+k,v)).join('')+Object.entries(d.cr).map(([k,v])=>tr('Cancel reason: '+k,v)).join('')+tr('Inbound calls',`${d.inb.length} (${d.inb.filter(x=>x.status!=='Resolved').length} unresolved)`)));
 h+=sec('Stock movement',tbl(tr('Units purchased',d.pur.reduce((a,x)=>a+num(x.qty),0))+tr('Units dispatched',d.disp.reduce((a,o)=>a+o.li.reduce((s,l)=>s+l.q,0),0))+tr('RTOs received',`${d.rt.length} (${d.rt.filter(r=>r.photo).length} with photo, ${d.rt.filter(r=>r.restock).length} restocked)`)+tr('Low / out of stock now',ledger().filter(x=>x.flag&&x.status==='ACTIVE').length)));
 if(d.t!=='daily'){const w=d.prof.slice(0,3),l=d.prof.slice(-3).reverse().filter(r=>!w.includes(r));h+=sec('Per-product winners & losers',tbl(w.map(r=>tr('▲ '+r.ti,inr(r.net))).join('')+l.map(r=>tr('▼ '+r.ti,inr(r.net))).join('')||tr('No dispatches','—')));
  h+=sec('Instagram',tbl(tr('Posts published',d.igp.length)+tr('Reach',d.igp.reduce((a,g)=>a+num(g.m?.reach),0).toLocaleString('en-IN'))+tr('DM inquiries',d.igp.reduce((a,g)=>a+num(g.m?.dms),0))+tr('IG-attributed orders',d.igp.reduce((a,g)=>a+num(g.m?.orders),0))))}
 h+=sec('Accounts',tbl(tr('Gross Shopify sales',inr(P.gross))+tr('Less cancellations',inr(-P.canc))+tr('Less discounts',inr(-P.disc))+tr('Net dispatched revenue',inr(P.netDisp))+tr('Less COGS & packaging',inr(-(P.cogs+P.pack)))+tr('Less shipping & RTO losses',inr(-(P.ship+P.rtoL)))+tr('Less ad spend',inr(-P.ads))+tr('Less fixed overheads',inr(-P.ohP))+tr('Net profit / loss',inr(P.net))));
 h+=`<p style="font-size:12px;color:#777;margin-top:18px">Generated ${esc(fmtT(new Date()))} IST from the Navrang Drapes dashboard. Shopify data as of ${esc(fmtT(S.shopSynced))}.</p></div>`;return h}
function reportCsv(t){const d=reportData(t);const rows=[['Section','Item','Value']];const P=d.P;
 [['Gross Shopify sales',P.gross],['Cancellations',-P.canc],['Discounts',-P.disc],['Net dispatched revenue',P.netDisp],['COGS',-P.cogs],['Packaging & tailoring',-P.pack],['Shipping & COD',-P.ship],['RTO losses',-P.rtoL],['Ad spend',-P.ads],['Fixed overheads',-P.ohP],['Net profit',P.net]].forEach(([a,b])=>rows.push(['P&L',a,Math.round(b)]));
 d.prof.forEach(r=>rows.push(['Product profit',r.ti,Math.round(r.net)]));
 d.ord.forEach(o=>{const c=callOf(o);rows.push(['Order',o.n,[o.cust,o.cod?'COD':'Prepaid',num(o.cur||o.tot),stageOf(o),c.status,c.outcome||'',c.cancelReason||''].join(' | ')])});
 d.rt.forEach(r=>rows.push(['RTO',r.awb,[r.order,r.cond,Math.round(rtoLoss(r).total)].join(' | ')]));
 return rows.map(r=>r.map(c=>{const s=String(c??'');return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}).join(',')).join('\n')}
