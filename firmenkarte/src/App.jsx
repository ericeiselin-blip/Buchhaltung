import { useState, useEffect, useCallback, useRef } from "react";

/* ─── Google Fonts injection ─────────────────────────────────── */
const injectFonts = () => {
  if (document.getElementById("fk-fonts")) return;
  const l = document.createElement("link");
  l.id = "fk-fonts";
  l.rel = "stylesheet";
  l.href = "https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=JetBrains+Mono:wght@400;500;700&display=swap";
  document.head.appendChild(l);
  const s = document.createElement("style");
  s.textContent = `
    @keyframes fadeUp   { from{opacity:0;transform:translateY(16px)} to{opacity:1;transform:translateY(0)} }
    @keyframes fadeIn   { from{opacity:0} to{opacity:1} }
    @keyframes pulse    { 0%,100%{opacity:1} 50%{opacity:.5} }
    @keyframes scanLine { 0%{top:0} 100%{top:100%} }
    @keyframes shimmer  { 0%{background-position:-200% 0} 100%{background-position:200% 0} }
    @keyframes spin     { to{transform:rotate(360deg)} }
    @keyframes popIn    { 0%{transform:scale(.85);opacity:0} 100%{transform:scale(1);opacity:1} }
    .fk-card  { animation: fadeUp .35s ease both }
    .fk-pop   { animation: popIn .25s cubic-bezier(.34,1.56,.64,1) both }
    .fk-spin  { animation: spin 1s linear infinite }
    ::-webkit-scrollbar { display:none }
    input[type=number]::-webkit-outer-spin-button,
    input[type=number]::-webkit-inner-spin-button { -webkit-appearance:none }
    input[type=date]::-webkit-calendar-picker-indicator { filter:invert(.5) }
    * { -webkit-tap-highlight-color: transparent }
  `;
  document.head.appendChild(s);
};

/* ─── Constants ─────────────────────────────────────────────── */
const STORAGE_KEY  = "fk-ausgaben-v4";
const SETTINGS_KEY = "fk-settings-v4";
const CAL_CACHE    = "fk-cal-v4";
const GCAL_MCP     = "https://calendarmcp.googleapis.com/mcp/v1";

const KAT = [
  { id:"reise",            label:"Reise",         icon:"✈️",  color:"#3B82F6", steuer:"19%" },
  { id:"verpflegung",      label:"Verpflegung",   icon:"🍽️",  color:"#F59E0B", steuer:"7%"  },
  { id:"buero",            label:"Büro",           icon:"📎",  color:"#8B5CF6", steuer:"19%" },
  { id:"software",         label:"Software",      icon:"💻",  color:"#06B6D4", steuer:"19%" },
  { id:"werbung",          label:"Werbung",       icon:"📣",  color:"#EC4899", steuer:"19%" },
  { id:"unterkunft",       label:"Unterkunft",    icon:"🏨",  color:"#10B981", steuer:"7%"  },
  { id:"telekommunikation",label:"Telefon",       icon:"📱",  color:"#6366F1", steuer:"19%" },
  { id:"fortbildung",      label:"Training",      icon:"📚",  color:"#F97316", steuer:"19%" },
  { id:"sonstiges",        label:"Sonstiges",     icon:"📋",  color:"#6B7280", steuer:"19%" },
];

const MONATE = ["Jan","Feb","Mär","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Dez"];
const fmt    = v  => new Intl.NumberFormat("de-DE",{style:"currency",currency:"EUR"}).format(v||0);
const heute  = () => new Date().toISOString().split("T")[0];
const mj     = d  => { const x=new Date(d); return `${MONATE[x.getMonth()]} ${x.getFullYear()}`; };
const fmtT   = i  => { try{ return new Date(i).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}); }catch{return "";} };

/* ─── API helpers ───────────────────────────────────────────── */
async function callAI(body) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ model:"claude-sonnet-4-20250514", max_tokens:1000, ...body })
  });
  return r.json();
}
const toB64 = f => new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result.split(",")[1]); r.onerror=rej; r.readAsDataURL(f); });

function normEv(e) {
  const att=(e.attendees||[]).map(a=>typeof a==="string"?a:(a.displayName||a.email||"")).filter(Boolean);
  const hints=att.map(a=>{const m=a.match(/@([\w-]+)\./);return m?m[1]:"";}).filter(h=>h&&!["gmail","outlook","hotmail","yahoo","icloud","googlemail","me","mac","proton"].includes(h));
  return { id:e.id||Math.random().toString(36), summary:e.summary||e.title||"Termin", start:e.start?.dateTime||e.start?.date||e.start||"", end:e.end?.dateTime||e.end?.date||e.end||"", attendees:att, organizer:e.organizer?.displayName||e.organizer?.email||"", location:e.location||"", companyHints:hints };
}
function parseEvs(data) {
  if(!data?.content) return [];
  const txt=data.content.filter(b=>b.type==="text").map(b=>b.text).join("\n");
  const tryJ=s=>{ try{ const p=JSON.parse(s); return Array.isArray(p)?p:(p.items||p.events||null); }catch{return null;} };
  const jb=txt.match(/```(?:json)?([\s\S]*?)```/); if(jb){const r=tryJ(jb[1].trim());if(r)return r.map(normEv);}
  const ra=txt.match(/\[[\s\S]*?\]/); if(ra){const r=tryJ(ra[0]);if(r)return r.map(normEv);}
  for(const tr of data.content.filter(b=>b.type==="mcp_tool_result")){const r=tryJ(tr.content?.[0]?.text||"");if(r?.length)return r.map(normEv);}
  return [];
}

/* ─── Design tokens ─────────────────────────────────────────── */
const T = {
  bg:      "#07070F",
  surface: "rgba(255,255,255,0.04)",
  surfaceHover: "rgba(255,255,255,0.07)",
  glass:   "rgba(255,255,255,0.06)",
  glassBorder: "rgba(255,255,255,0.10)",
  lime:    "#C8FF00",
  limeGlow:"rgba(200,255,0,0.15)",
  cyan:    "#00E5FF",
  text:    "#F0EEF8",
  muted:   "rgba(240,238,248,0.45)",
  dim:     "rgba(240,238,248,0.20)",
  ff:      "'Syne', sans-serif",
  mono:    "'JetBrains Mono', monospace",
  r:       "20px",
  rLg:     "28px",
  shadow:  "0 8px 32px rgba(0,0,0,0.5)",
  shadowLg:"0 20px 60px rgba(0,0,0,0.7)",
};

/* ─── Micro components ───────────────────────────────────────── */
const GlassCard = ({children, style={}, className="fk-card", onClick}) => (
  <div className={className} onClick={onClick} style={{
    background: T.glass,
    border: `1px solid ${T.glassBorder}`,
    borderRadius: T.rLg,
    backdropFilter: "blur(20px)",
    WebkitBackdropFilter: "blur(20px)",
    padding: 20,
    ...style
  }}>{children}</div>
);

const Pill = ({children, color, style={}}) => (
  <span style={{
    background: color ? color+"22" : T.surface,
    color: color || T.muted,
    border: `1px solid ${color ? color+"44" : T.glassBorder}`,
    borderRadius: 99, fontSize: 10, fontFamily: T.mono,
    padding: "3px 10px", letterSpacing: "0.5px",
    display:"inline-flex", alignItems:"center", gap:4,
    ...style
  }}>{children}</span>
);

const LimeBtn = ({children, onClick, style={}, sm}) => (
  <button onClick={onClick} style={{
    background: T.lime,
    color: "#000",
    border:"none", borderRadius: sm ? 12 : 16,
    padding: sm ? "8px 16px" : "14px 24px",
    fontFamily: T.ff, fontSize: sm ? 12 : 14,
    fontWeight: 700, letterSpacing:"0.3px",
    cursor:"pointer",
    boxShadow: `0 4px 20px ${T.limeGlow}`,
    transition: "all .15s",
    ...style
  }}>{children}</button>
);

const GhostBtn = ({children, onClick, style={}, danger}) => (
  <button onClick={onClick} style={{
    background: danger ? "rgba(239,68,68,0.08)" : T.surface,
    color: danger ? "#EF4444" : T.muted,
    border: `1px solid ${danger ? "rgba(239,68,68,0.2)" : T.glassBorder}`,
    borderRadius: 12, padding: "10px 16px",
    fontFamily: T.ff, fontSize: 12, fontWeight: 600,
    cursor:"pointer", transition:"all .15s",
    ...style
  }}>{children}</button>
);

const Input = ({label, style={}, ...props}) => (
  <div style={{marginBottom:14}}>
    {label && <div style={{fontSize:10,fontFamily:T.mono,color:T.muted,marginBottom:6,letterSpacing:"1px",textTransform:"uppercase"}}>{label}</div>}
    <input {...props} style={{
      width:"100%", background:"rgba(255,255,255,0.05)",
      border:`1px solid ${T.glassBorder}`,
      borderRadius:14, color:T.text,
      fontFamily:T.mono, fontSize:15,
      padding:"12px 14px", outline:"none",
      boxSizing:"border-box", transition:"border-color .2s",
      ...style
    }}/>
  </div>
);

/* ─── Main App ───────────────────────────────────────────────── */
export default function App() {
  useEffect(() => { injectFonts(); }, []);

  const [view, setView]   = useState("home");
  const [ausgaben, setA]  = useState([]);
  const [settings, setSt] = useState({firma:"Meine GmbH", steuernr:""});
  const emptyF = {betrag:"",haendler:"",datum:heute(),kategorie:"",notiz:"",belegNr:"",linkedEvent:null,belegBild:null};
  const [form, setForm]   = useState(emptyF);
  const [editId, setEId]  = useState(null);
  const [kiLoad, setKL]   = useState(false);
  const [kiKat,  setKK]   = useState("");
  const [fMon,   setFM]   = useState("");
  const [fKat,   setFK]   = useState("");
  const [toast,  setTst]  = useState(null);
  const [calEvs, setCE]   = useState([]);
  const [calLoad,setCL]   = useState(false);
  const [calErr, setCAE]  = useState("");
  const calCache = useRef({});
  const [qpAmt,  setQPA]  = useState("");

  // Scan
  const [scanFiles,  setSF] = useState([]);
  const [scanPrev,   setSP] = useState([]);
  const [scanRes,    setSR] = useState([]);
  const [scanLoad,   setSL] = useState(false);
  const [scanProg,   setSProg] = useState(0);
  const [scanDone,   setSD] = useState(false);
  const fileRef = useRef();

  useEffect(()=>{
    try{
      const a=localStorage.getItem(STORAGE_KEY); if(a)setA(JSON.parse(a));
      const s=localStorage.getItem(SETTINGS_KEY); if(s)setSt(JSON.parse(s));
      const c=localStorage.getItem(CAL_CACHE); if(c)calCache.current=JSON.parse(c);
    }catch{}
  },[]);

  const save   = useCallback(d=>{ setA(d); localStorage.setItem(STORAGE_KEY,JSON.stringify(d)); },[]);
  const saveSt = s => { setSt(s); localStorage.setItem(SETTINGS_KEY,JSON.stringify(s)); };
  const toast_ = (msg, type="ok") => { setTst({msg,type}); setTimeout(()=>setTst(null),2800); };

  /* Calendar */
  const fetchCal = useCallback(async(date, force=false)=>{
    if(!date) return;
    if(!force&&calCache.current[date]){ setCE(calCache.current[date]); return; }
    setCL(true); setCAE(""); setCE([]);
    try{
      const data=await callAI({
        system:"Fetch Google Calendar events. Return ONLY a JSON array: [{id,summary,start,end,attendees,organizer,location}]. No other text.",
        messages:[{role:"user",content:`Events for ${date}. JSON array only.`}],
        mcp_servers:[{type:"url",url:GCAL_MCP,name:"google-calendar"}]
      });
      const evs=parseEvs(data);
      calCache.current[date]=evs;
      localStorage.setItem(CAL_CACHE,JSON.stringify(calCache.current));
      setCE(evs); if(!evs.length) setCAE("Keine Termine.");
    }catch{ setCAE("Kalender nicht erreichbar."); }
    setCL(false);
  },[]);

  useEffect(()=>{ if(view==="add") fetchCal(form.datum); },[form.datum,view]);

  /* KI */
  const analyzeKI = async(h,b,ctx="")=>{
    if(!h||h.length<2) return;
    setKL(true); setKK("");
    try{
      const d=await callAI({messages:[{role:"user",content:`Kategorisiere. Antworte NUR mit ID: reise,verpflegung,buero,software,werbung,unterkunft,telekommunikation,fortbildung,sonstiges\nHändler:"${h}"${b?`\nBetrag:${b}€`:""}${ctx?`\nKontext:${ctx}`:""}`}]});
      const k=d?.content?.[0]?.text?.trim().toLowerCase().split(/\s/)[0];
      const f=KAT.find(x=>x.id===k);
      if(f){ setKK(f.label); setForm(p=>({...p,kategorie:f.id})); }
    }catch{}
    setKL(false);
  };

  const linkEv = ev => {
    const co=ev.companyHints[0]?ev.companyHints[0][0].toUpperCase()+ev.companyHints[0].slice(1):"";
    const ppl=[ev.organizer,...ev.attendees].filter(Boolean);
    const n=[]; if(ppl.length)n.push(`Mit: ${ppl.slice(0,3).join(", ")}`); if(ev.location)n.push(`Ort: ${ev.location}`);
    const h=co||ev.summary;
    setForm(p=>({...p,haendler:h,notiz:n.join(" · "),linkedEvent:ev}));
    analyzeKI(h,form.betrag,ev.summary);
    toast_(`📅 „${ev.summary}" verknüpft`);
  };

  /* Scan */
  const onFileSelect = async e => {
    const files=[...e.target.files]; if(!files.length) return;
    setSF(files); setSR([]); setSD(false); setSProg(0);
    const prev=await Promise.all(files.map(f=>new Promise(res=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.readAsDataURL(f); })));
    setSP(prev);
  };
  const runScan = async()=>{
    if(!scanFiles.length) return;
    setSL(true); setSR([]); setSProg(0);
    const results=[];
    for(let i=0;i<scanFiles.length;i++){
      try{
        const b64=await toB64(scanFiles[i]);
        const data=await callAI({
          system:"Belegerfassung DE. Antworte NUR mit JSON-Objekt, kein Markdown.",
          messages:[{role:"user",content:[
            {type:"image",source:{type:"base64",media_type:scanFiles[i].type||"image/jpeg",data:b64}},
            {type:"text",text:`Extrahiere: haendler, betrag(Zahl), datum(YYYY-MM-DD), mwst_satz(19 oder 7), kategorie(reise/verpflegung/buero/software/werbung/unterkunft/telekommunikation/fortbildung/sonstiges), belegNr, notiz(max 60 Zeichen), konfidenz(0-100). Nur JSON.`}
          ]}]
        });
        const txt=data?.content?.[0]?.text||"{}";
        results.push({...JSON.parse(txt.replace(/```json|```/g,"").trim()),dateiname:scanFiles[i].name,preview:scanPrev[i],ok:true});
      }catch{ results.push({dateiname:scanFiles[i].name,preview:scanPrev[i],ok:false}); }
      setSProg(Math.round(((i+1)/scanFiles.length)*100));
    }
    setSR(results); setSL(false); setSD(true);
  };
  const importScan = r => {
    if(!r.ok) return;
    save([{id:Date.now()+Math.random()+"",haendler:r.haendler||"",betrag:parseFloat(r.betrag)||0,datum:r.datum||heute(),kategorie:r.kategorie||"sonstiges",notiz:r.notiz||"",belegNr:r.belegNr||"",linkedEvent:null,belegBild:r.preview||null,erstellt:new Date().toISOString()},...ausgaben]);
    toast_(`✅ ${r.haendler||r.dateiname} importiert`);
  };
  const importAll = () => { scanRes.filter(r=>r.ok).forEach(importScan); toast_(`✅ ${scanRes.filter(r=>r.ok).length} Belege importiert`); setTimeout(()=>setView("list"),600); };

  /* Quick pay */
  const doQuickPay = () => {
    const b=parseFloat(qpAmt.replace(",",".")); if(!b||b<=0){ toast_("Betrag eingeben","err"); return; }
    setForm({...emptyF,betrag:b.toFixed(2),datum:heute()}); setKK(""); setEId(null); setQPA(""); setView("add");
    toast_("💳 Betrag übernommen");
  };

  /* Submit */
  const submit = () => {
    if(!form.betrag||!form.haendler||!form.datum||!form.kategorie){ toast_("Pflichtfelder ausfüllen","err"); return; }
    const e={id:editId||Date.now()+"", ...form, betrag:parseFloat(String(form.betrag).replace(",",".")), erstellt:new Date().toISOString()};
    if(editId){ save(ausgaben.map(a=>a.id===editId?e:a)); toast_("✅ Aktualisiert"); }
    else { save([e,...ausgaben]); toast_("✅ Gespeichert"); }
    setForm(emptyF); setKK(""); setEId(null); setView("list");
  };

  const doEdit = a => { setForm({betrag:String(a.betrag),haendler:a.haendler,datum:a.datum,kategorie:a.kategorie,notiz:a.notiz||"",belegNr:a.belegNr||"",linkedEvent:a.linkedEvent||null,belegBild:a.belegBild||null}); setEId(a.id); setView("add"); };
  const doDel  = id => { save(ausgaben.filter(a=>a.id!==id)); toast_("🗑️ Gelöscht"); };

  const filtered = ausgaben.filter(a=>(!fMon||mj(a.datum)===fMon)&&(!fKat||a.kategorie===fKat));
  const total    = ausgaben.reduce((s,a)=>s+a.betrag,0);
  const vst19    = ausgaben.filter(a=>KAT.find(k=>k.id===a.kategorie)?.steuer==="19%").reduce((s,a)=>s+(a.betrag/1.19*0.19),0);
  const vst7     = ausgaben.filter(a=>KAT.find(k=>k.id===a.kategorie)?.steuer==="7%").reduce((s,a)=>s+(a.betrag/1.07*0.07),0);
  const katSums  = KAT.map(k=>({...k,sum:ausgaben.filter(a=>a.kategorie===k.id).reduce((s,a)=>s+a.betrag,0)})).filter(k=>k.sum>0).sort((a,b)=>b.sum-a.sum);
  const months   = [...new Set(ausgaben.map(a=>mj(a.datum)))];

  const exportCSV = () => {
    const rows=[["Datum","Händler","Kategorie","Betrag","Netto","MwSt","Beleg-Nr.","Termin","Teilnehmer","Ort","Notiz"],
      ...filtered.map(a=>{ const k=KAT.find(k=>k.id===a.kategorie); const r=k?.steuer==="19%"?1.19:k?.steuer==="7%"?1.07:1; const ev=a.linkedEvent;
        return [a.datum,a.haendler,k?.label||"",a.betrag.toFixed(2),(a.betrag/r).toFixed(2),`VSt ${k?.steuer||""}`,a.belegNr||"",ev?.summary||"",ev?.attendees?.join(", ")||"",ev?.location||"",a.notiz||""]; })];
    const csv=rows.map(r=>r.map(v=>`"${v}"`).join(";")).join("\n");
    const blob=new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob); const el=document.createElement("a"); el.href=url; el.download=`Kostenabrechnung_${settings.firma.replace(/\s/g,"_")}.csv`; el.click();
    toast_("✅ CSV exportiert");
  };

  /* ─── Layout ──────────────────────────────────────────────── */
  const navItems = [
    {id:"home",  icon:"⬡",  label:"Home"},
    {id:"scan",  icon:"⊡",  label:"Scan"},
    {id:"add",   icon:"+",  label:"Neu",  fab:true},
    {id:"list",  icon:"≡",  label:"Belege"},
    {id:"export",icon:"↑",  label:"Export"},
  ];

  return (
    <div style={{fontFamily:T.ff, background:T.bg, color:T.text, minHeight:"100vh", maxWidth:430, margin:"0 auto", position:"relative", overflowX:"hidden"}}>

      {/* ── Ambient background orbs ── */}
      <div style={{position:"fixed",inset:0,pointerEvents:"none",zIndex:0,overflow:"hidden"}}>
        <div style={{position:"absolute",top:"-20%",left:"-20%",width:"60%",height:"60%",background:"radial-gradient(circle,rgba(200,255,0,.06) 0%,transparent 70%)",borderRadius:"50%"}}/>
        <div style={{position:"absolute",top:"40%",right:"-20%",width:"55%",height:"55%",background:"radial-gradient(circle,rgba(0,229,255,.05) 0%,transparent 70%)",borderRadius:"50%"}}/>
        <div style={{position:"absolute",bottom:"-10%",left:"20%",width:"50%",height:"50%",background:"radial-gradient(circle,rgba(139,92,246,.04) 0%,transparent 70%)",borderRadius:"50%"}}/>
      </div>

      {/* ── Content ── */}
      <div style={{position:"relative",zIndex:1,paddingBottom:100}}>
        {view==="home"   && <HomeView/>}
        {view==="scan"   && <ScanView/>}
        {view==="add"    && <AddView/>}
        {view==="list"   && <ListView/>}
        {view==="export" && <ExportView/>}
      </div>

      {/* ── Bottom nav ── */}
      <div style={{position:"fixed",bottom:20,left:"50%",transform:"translateX(-50%)",zIndex:100,width:"calc(100% - 32px)",maxWidth:398}}>
        <div style={{
          background:"rgba(10,10,20,0.85)",
          backdropFilter:"blur(24px)",WebkitBackdropFilter:"blur(24px)",
          border:"1px solid rgba(255,255,255,0.10)",
          borderRadius:28,
          padding:"6px 4px",
          display:"flex", alignItems:"center",
          boxShadow:"0 8px 40px rgba(0,0,0,0.6)",
        }}>
          {navItems.map(n=>(
            <button key={n.id} onClick={()=>{ if(n.id==="add"){setForm(emptyF);setKK("");setEId(null);} setView(n.id); }} style={{
              flex:1, background:n.fab
                ? (view==="add" ? T.lime : "linear-gradient(135deg,"+T.lime+",#A0E000)")
                : "none",
              border:"none",
              borderRadius: n.fab ? 18 : 0,
              margin: n.fab ? "0 2px" : 0,
              padding: n.fab ? "12px 0" : "10px 0",
              color: n.fab ? "#000" : view===n.id ? T.lime : T.muted,
              fontFamily: n.fab ? T.ff : T.mono,
              fontSize: n.fab ? 22 : 18,
              fontWeight: n.fab ? 700 : 400,
              cursor:"pointer",
              transition:"all .2s",
              display:"flex", flexDirection:"column", alignItems:"center", gap:2,
              boxShadow: n.fab ? `0 4px 20px ${T.limeGlow}` : "none",
            }}>
              <span style={{lineHeight:1}}>{n.icon}</span>
              {!n.fab && <span style={{fontSize:8,letterSpacing:"0.5px",fontFamily:T.ff,fontWeight:600,opacity:.7}}>{n.label}</span>}
            </button>
          ))}
        </div>
      </div>

      {/* ── Toast ── */}
      {toast && (
        <div className="fk-pop" style={{
          position:"fixed",top:20,left:"50%",transform:"translateX(-50%)",zIndex:200,
          background: toast.type==="err" ? "rgba(239,68,68,0.15)" : "rgba(200,255,0,0.1)",
          border: `1px solid ${toast.type==="err" ? "rgba(239,68,68,0.3)" : "rgba(200,255,0,0.3)"}`,
          backdropFilter:"blur(20px)",WebkitBackdropFilter:"blur(20px)",
          borderRadius:16, padding:"12px 20px",
          color: toast.type==="err" ? "#EF4444" : T.lime,
          fontFamily:T.ff, fontSize:13, fontWeight:600,
          whiteSpace:"nowrap",
          boxShadow:"0 8px 32px rgba(0,0,0,0.4)",
        }}>{toast.msg}</div>
      )}
    </div>
  );

  /* ═══════════════════════════════════════════════════════════
     HOME
  ═══════════════════════════════════════════════════════════ */
  function HomeView() {
    return (
      <div style={{padding:"24px 16px 0"}}>
        {/* Header */}
        <div style={{marginBottom:28}}>
          <div style={{fontSize:11,fontFamily:T.mono,color:T.muted,letterSpacing:"2px",textTransform:"uppercase",marginBottom:4}}>Firmenkarte</div>
          <div style={{fontSize:26,fontWeight:800,letterSpacing:"-0.5px"}}>{settings.firma}</div>
        </div>

        {/* Hero card */}
        <GlassCard style={{
          background:"linear-gradient(135deg,rgba(200,255,0,.08),rgba(0,229,255,.05))",
          border:"1px solid rgba(200,255,0,0.15)",
          marginBottom:12, padding:24,
        }}>
          <div style={{fontSize:11,fontFamily:T.mono,color:T.muted,letterSpacing:"1.5px",textTransform:"uppercase",marginBottom:8}}>Gesamtausgaben</div>
          <div style={{fontSize:42,fontWeight:800,letterSpacing:"-1px",color:T.text,fontFamily:T.mono,lineHeight:1}}>{fmt(total)}</div>
          <div style={{display:"flex",gap:8,marginTop:16,flexWrap:"wrap"}}>
            <Pill color={T.lime}>↑ {fmt(vst19+vst7)} VSt erstattbar</Pill>
            <Pill color={T.cyan}>{ausgaben.length} Belege</Pill>
          </div>
        </GlassCard>

        {/* VSt cards */}
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:12}}>
          {[["VSt 19%", fmt(vst19), T.lime],["VSt 7%", fmt(vst7), T.cyan]].map(([l,v,c])=>(
            <GlassCard key={l} style={{padding:16}}>
              <div style={{fontSize:9,fontFamily:T.mono,color:T.muted,letterSpacing:"1px",textTransform:"uppercase",marginBottom:6}}>{l}</div>
              <div style={{fontSize:22,fontWeight:700,fontFamily:T.mono,color:c}}>{v}</div>
              <div style={{fontSize:9,color:T.dim,marginTop:4,fontFamily:T.mono}}>erstattbar</div>
            </GlassCard>
          ))}
        </div>

        {/* Quick pay */}
        <GlassCard style={{marginBottom:12,padding:18}}>
          <div style={{fontSize:11,fontFamily:T.mono,color:T.muted,letterSpacing:"1.5px",textTransform:"uppercase",marginBottom:10}}>💳 Sofort nach Zahlung</div>
          <div style={{display:"flex",gap:8}}>
            <input
              type="number" step="0.01" placeholder="0,00 €"
              value={qpAmt} onChange={e=>setQPA(e.target.value)}
              onKeyDown={e=>e.key==="Enter"&&doQuickPay()}
              style={{flex:1,background:"rgba(255,255,255,0.05)",border:`1px solid ${T.glassBorder}`,borderRadius:14,color:T.text,fontFamily:T.mono,fontSize:20,fontWeight:700,padding:"12px 14px",outline:"none"}}
            />
            <LimeBtn onClick={doQuickPay} style={{padding:"12px 18px",fontSize:18,borderRadius:14}}>→</LimeBtn>
          </div>
        </GlassCard>

        {/* Category breakdown */}
        {katSums.length > 0 && (
          <GlassCard style={{marginBottom:12,padding:18}}>
            <div style={{fontSize:11,fontFamily:T.mono,color:T.muted,letterSpacing:"1.5px",textTransform:"uppercase",marginBottom:14}}>Kategorien</div>
            {katSums.slice(0,5).map((k,i)=>{
              const max=katSums[0].sum||1;
              return (
                <div key={k.id} className="fk-card" style={{marginBottom:12,animationDelay:`${i*0.05}s`}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:5}}>
                    <div style={{display:"flex",alignItems:"center",gap:8}}>
                      <span style={{fontSize:16}}>{k.icon}</span>
                      <span style={{fontSize:13,fontWeight:600}}>{k.label}</span>
                    </div>
                    <span style={{fontFamily:T.mono,fontSize:13,fontWeight:700,color:k.color}}>{fmt(k.sum)}</span>
                  </div>
                  <div style={{height:3,background:"rgba(255,255,255,0.06)",borderRadius:3,overflow:"hidden"}}>
                    <div style={{width:`${(k.sum/max)*100}%`,height:"100%",background:`linear-gradient(90deg,${k.color},${k.color}88)`,borderRadius:3,transition:"width .6s cubic-bezier(.4,0,.2,1)"}}/>
                  </div>
                </div>
              );
            })}
          </GlassCard>
        )}

        {/* Recent */}
        {ausgaben.slice(0,3).length>0 && (
          <GlassCard style={{padding:18}}>
            <div style={{fontSize:11,fontFamily:T.mono,color:T.muted,letterSpacing:"1.5px",textTransform:"uppercase",marginBottom:14}}>Zuletzt erfasst</div>
            {ausgaben.slice(0,3).map((a,i)=>{
              const k=KAT.find(k=>k.id===a.kategorie);
              return (
                <div key={a.id} className="fk-card" style={{display:"flex",alignItems:"center",gap:12,paddingBottom:i<2?12:0,marginBottom:i<2?12:0,borderBottom:i<2?"1px solid rgba(255,255,255,0.06)":"none",animationDelay:`${i*0.06}s`}}>
                  <div style={{width:40,height:40,borderRadius:12,background:k?.color+"22",border:`1px solid ${k?.color+"44"}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,flexShrink:0}}>{k?.icon||"📋"}</div>
                  <div style={{flex:1}}>
                    <div style={{fontSize:14,fontWeight:700}}>{a.haendler}</div>
                    {a.linkedEvent&&<div style={{fontSize:10,fontFamily:T.mono,color:T.cyan,marginTop:1}}>📅 {a.linkedEvent.summary}</div>}
                    <div style={{fontSize:10,fontFamily:T.mono,color:T.dim,marginTop:1}}>{a.datum}</div>
                  </div>
                  <div style={{fontFamily:T.mono,fontSize:15,fontWeight:700,color:k?.color||T.text}}>{fmt(a.betrag)}</div>
                </div>
              );
            })}
          </GlassCard>
        )}
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════
     SCAN
  ═══════════════════════════════════════════════════════════ */
  function ScanView() {
    return (
      <div style={{padding:"24px 16px 0"}}>
        <div style={{fontSize:22,fontWeight:800,letterSpacing:"-0.5px",marginBottom:6}}>Belege scannen</div>
        <div style={{fontSize:13,color:T.muted,marginBottom:20,lineHeight:1.5}}>KI liest Händler, Betrag und Kategorie automatisch aus.</div>

        <input ref={fileRef} type="file" accept="image/*" multiple style={{display:"none"}} onChange={onFileSelect}/>

        {/* Pick buttons */}
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:16}}>
          {[
            {icon:"🖼️",label:"Galerie / Ordner",capture:false},
            {icon:"📸",label:"Kamera",capture:true},
          ].map(btn=>(
            <GlassCard key={btn.label} className="" onClick={()=>{ btn.capture?fileRef.current.setAttribute("capture","environment"):fileRef.current.removeAttribute("capture"); fileRef.current.click(); }} style={{padding:20,textAlign:"center",cursor:"pointer",transition:"background .2s"}}>
              <div style={{fontSize:28,marginBottom:6}}>{btn.icon}</div>
              <div style={{fontSize:12,fontWeight:600,color:T.muted}}>{btn.label}</div>
            </GlassCard>
          ))}
        </div>

        {/* Previews */}
        {scanPrev.length>0 && (
          <GlassCard style={{marginBottom:12,padding:16}}>
            <div style={{fontSize:11,fontFamily:T.mono,color:T.muted,letterSpacing:"1px",textTransform:"uppercase",marginBottom:10}}>{scanFiles.length} Datei{scanFiles.length>1?"en":""} ausgewählt</div>
            <div style={{display:"flex",gap:8,overflowX:"auto",paddingBottom:4,marginBottom:12}}>
              {scanPrev.map((p,i)=>(
                <div key={i} style={{flexShrink:0,width:64,height:64,borderRadius:12,overflow:"hidden",border:`1px solid ${T.glassBorder}`,position:"relative"}}>
                  <img src={p} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>
                  {scanDone&&scanRes[i]&&<div style={{position:"absolute",bottom:2,right:2,width:14,height:14,borderRadius:7,background:scanRes[i].ok?"#22C55E":"#EF4444",border:"1px solid #000",fontSize:8,display:"flex",alignItems:"center",justifyContent:"center"}}>{scanRes[i].ok?"✓":"✗"}</div>}
                </div>
              ))}
            </div>
            {scanLoad ? (
              <div>
                <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
                  <span style={{fontSize:11,fontFamily:T.mono,color:T.cyan}}>⟳ Analyse läuft…</span>
                  <span style={{fontSize:11,fontFamily:T.mono,color:T.cyan}}>{scanProg}%</span>
                </div>
                <div style={{height:4,background:"rgba(255,255,255,0.06)",borderRadius:4,overflow:"hidden"}}>
                  <div style={{width:`${scanProg}%`,height:"100%",background:`linear-gradient(90deg,${T.lime},${T.cyan})`,borderRadius:4,transition:"width .3s"}}/>
                </div>
              </div>
            ) : !scanDone ? (
              <LimeBtn onClick={runScan} style={{width:"100%",textAlign:"center",padding:14}}>🔍 {scanFiles.length} Beleg{scanFiles.length>1?"e":""} analysieren</LimeBtn>
            ) : null}
          </GlassCard>
        )}

        {/* Results */}
        {scanDone && scanRes.length>0 && (
          <div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
              <div style={{fontSize:14,fontWeight:700}}>Ergebnisse <span style={{fontFamily:T.mono,color:T.lime}}>{scanRes.filter(r=>r.ok).length}/{scanRes.length}</span></div>
              {scanRes.filter(r=>r.ok).length>0&&<LimeBtn sm onClick={importAll}>Alle importieren</LimeBtn>}
            </div>
            {scanRes.map((r,i)=>{
              const k=KAT.find(x=>x.id===r.kategorie);
              return (
                <GlassCard key={i} style={{marginBottom:10,padding:14}}>
                  <div style={{display:"flex",gap:12,alignItems:"flex-start"}}>
                    {r.preview&&<img src={r.preview} alt="" style={{width:50,height:50,objectFit:"cover",borderRadius:10,border:`1px solid ${T.glassBorder}`,flexShrink:0}}/>}
                    <div style={{flex:1,minWidth:0}}>
                      {r.ok ? <>
                        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:5}}>
                          <div style={{fontSize:14,fontWeight:700,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:160}}>{r.haendler||"?"}</div>
                          <div style={{fontFamily:T.mono,fontSize:15,fontWeight:700,color:k?.color||T.text,flexShrink:0}}>{fmt(parseFloat(r.betrag)||0)}</div>
                        </div>
                        <div style={{display:"flex",gap:5,flexWrap:"wrap",marginBottom:4}}>
                          {k&&<Pill color={k.color}>{k.icon} {k.label}</Pill>}
                          <Pill color="#22C55E">VSt {r.mwst_satz||19}%</Pill>
                          {r.datum&&<Pill>{r.datum}</Pill>}
                        </div>
                        {r.konfidenz&&<div style={{fontSize:10,fontFamily:T.mono,color:r.konfidenz>75?T.lime:r.konfidenz>50?"#F59E0B":"#EF4444"}}>Sicherheit: {r.konfidenz}%</div>}
                      </> : <div style={{color:"#EF4444",fontSize:12}}>Konnte nicht gelesen werden</div>}
                    </div>
                    {r.ok&&<LimeBtn sm onClick={()=>importScan(r)} style={{flexShrink:0}}>＋</LimeBtn>}
                  </div>
                </GlassCard>
              );
            })}
            <GhostBtn onClick={()=>{setSF([]);setSP([]);setSR([]);setSD(false);}} style={{width:"100%",marginTop:4}}>Neue Dateien auswählen</GhostBtn>
          </div>
        )}
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════
     ADD / EDIT
  ═══════════════════════════════════════════════════════════ */
  function AddView() {
    const ev=form.linkedEvent;
    return (
      <div style={{padding:"24px 16px 0"}}>
        <div style={{fontSize:22,fontWeight:800,letterSpacing:"-0.5px",marginBottom:20}}>{editId?"Bearbeiten":"Neue Ausgabe"}</div>

        {/* Linked event banner */}
        {ev && (
          <GlassCard className="fk-pop" style={{background:"rgba(0,229,255,0.06)",border:"1px solid rgba(0,229,255,0.2)",marginBottom:14,padding:14}}>
            <div style={{display:"flex",gap:10,alignItems:"flex-start"}}>
              <span style={{fontSize:20}}>📅</span>
              <div style={{flex:1}}>
                <div style={{fontSize:9,fontFamily:T.mono,color:T.cyan,letterSpacing:"1px",textTransform:"uppercase",marginBottom:2}}>Verknüpfter Termin</div>
                <div style={{fontSize:13,fontWeight:700}}>{ev.summary}</div>
                {ev.attendees?.length>0&&<div style={{fontSize:10,color:T.muted,marginTop:2}}>👥 {ev.attendees.slice(0,3).join(", ")}</div>}
                {ev.location&&<div style={{fontSize:10,color:T.muted,marginTop:1}}>📍 {ev.location}</div>}
              </div>
              <GhostBtn sm onClick={()=>setForm(p=>({...p,linkedEvent:null,notiz:""}))} style={{padding:"4px 10px",fontSize:12}}>✕</GhostBtn>
            </div>
          </GlassCard>
        )}

        <GlassCard style={{padding:20,marginBottom:12}}>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:0}}>
            <Input label="Datum *" type="date" value={form.datum} onChange={e=>{setForm(p=>({...p,datum:e.target.value,linkedEvent:null}));setCE([]);}} style={{fontSize:14}}/>
            <Input label="Betrag (€) *" type="number" step="0.01" placeholder="0.00" value={form.betrag} onChange={e=>setForm(p=>({...p,betrag:e.target.value}))} style={{fontSize:14}}/>
          </div>

          <div style={{marginBottom:14}}>
            <div style={{fontSize:10,fontFamily:T.mono,color:T.muted,marginBottom:6,letterSpacing:"1px",textTransform:"uppercase"}}>Händler / Firma *</div>
            <input placeholder="z.B. Lufthansa, AWS…" value={form.haendler}
              onChange={e=>{setForm(p=>({...p,haendler:e.target.value}));setKK("");}}
              onBlur={()=>form.haendler.length>=2&&analyzeKI(form.haendler,form.betrag,ev?.summary||"")}
              style={{width:"100%",background:"rgba(255,255,255,0.05)",border:`1px solid ${T.glassBorder}`,borderRadius:14,color:T.text,fontFamily:T.mono,fontSize:15,padding:"12px 14px",outline:"none",boxSizing:"border-box"}}/>
            {(kiLoad||kiKat) && (
              <div style={{marginTop:6}}>
                <Pill color={kiLoad?T.muted:T.lime}>{kiLoad?"⟳ KI analysiert…":`✦ ${kiKat}`}</Pill>
              </div>
            )}
          </div>

          <div style={{marginBottom:14}}>
            <div style={{fontSize:10,fontFamily:T.mono,color:T.muted,marginBottom:10,letterSpacing:"1px",textTransform:"uppercase"}}>Kategorie *</div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:7}}>
              {KAT.map(k=>(
                <button key={k.id} onClick={()=>setForm(p=>({...p,kategorie:k.id}))} style={{
                  background: form.kategorie===k.id ? k.color+"22" : "rgba(255,255,255,0.03)",
                  border: `1px solid ${form.kategorie===k.id ? k.color+"66" : T.glassBorder}`,
                  borderRadius:14, padding:"10px 4px", fontFamily:T.ff, fontSize:10,
                  color: form.kategorie===k.id ? k.color : T.muted, cursor:"pointer", transition:"all .15s",
                  display:"flex",flexDirection:"column",alignItems:"center",gap:3,
                }}>
                  <span style={{fontSize:18}}>{k.icon}</span>
                  <span style={{fontSize:8,fontWeight:600,lineHeight:1.2,textAlign:"center"}}>{k.label}</span>
                  <span style={{fontSize:7,opacity:.6,fontFamily:T.mono}}>VSt {k.steuer}</span>
                </button>
              ))}
            </div>
          </div>

          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:0}}>
            <Input label="Beleg-Nr." placeholder="R-001" value={form.belegNr} onChange={e=>setForm(p=>({...p,belegNr:e.target.value}))}/>
            <Input label="Notiz" placeholder="Projekt…" value={form.notiz} onChange={e=>setForm(p=>({...p,notiz:e.target.value}))}/>
          </div>

          <div style={{display:"flex",gap:8,marginTop:6}}>
            <GhostBtn onClick={()=>{setEId(null);setForm(emptyF);setKK("");setView("list");}} style={{flex:1}}>Abbrechen</GhostBtn>
            <LimeBtn onClick={submit} style={{flex:2}}>{editId?"Speichern":"Hinzufügen"}</LimeBtn>
          </div>
        </GlassCard>

        {/* Calendar */}
        <GlassCard style={{padding:18}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
            <div>
              <div style={{fontSize:13,fontWeight:700}}>Termine</div>
              <div style={{fontSize:10,fontFamily:T.mono,color:T.muted,marginTop:1}}>{form.datum?new Date(form.datum+"T12:00:00").toLocaleDateString("de-DE",{weekday:"long",day:"2-digit",month:"long"}):"–"}</div>
            </div>
            <GhostBtn sm onClick={()=>{delete calCache.current[form.datum];localStorage.setItem(CAL_CACHE,JSON.stringify(calCache.current));fetchCal(form.datum,true);}} style={{padding:"6px 12px",fontSize:11}}>↺ Neu</GhostBtn>
          </div>

          {calLoad&&<div style={{textAlign:"center",padding:24,color:T.cyan}}>
            <div className="fk-spin" style={{fontSize:24,display:"inline-block",marginBottom:6}}>⟳</div>
            <div style={{fontSize:11,fontFamily:T.mono}}>Kalender laden…</div>
          </div>}
          {!calLoad&&calErr&&<div style={{background:"rgba(139,92,246,.08)",border:"1px solid rgba(139,92,246,.2)",borderRadius:12,padding:12,fontSize:11,color:"#A78BFA",fontFamily:T.mono}}>{calErr}</div>}
          {!calLoad&&!calErr&&calEvs.length===0&&<div style={{textAlign:"center",padding:16,color:T.dim,fontSize:12}}>Keine Termine gefunden</div>}

          {calEvs.map(e=>(
            <div key={e.id} onClick={()=>form.linkedEvent?.id===e.id?setForm(p=>({...p,linkedEvent:null,notiz:""})):linkEv(e)}
              style={{background:form.linkedEvent?.id===e.id?"rgba(0,229,255,0.08)":"rgba(255,255,255,0.02)",border:`1px solid ${form.linkedEvent?.id===e.id?"rgba(0,229,255,0.3)":T.glassBorder}`,borderRadius:14,padding:"12px 14px",marginBottom:8,cursor:"pointer",transition:"all .2s"}}>
              <div style={{display:"flex",justifyContent:"space-between",gap:8}}>
                <div style={{flex:1}}>
                  <div style={{fontSize:13,fontWeight:700,color:form.linkedEvent?.id===e.id?T.cyan:T.text,marginBottom:3}}>{e.summary}</div>
                  {e.start&&<div style={{fontSize:10,fontFamily:T.mono,color:T.muted}}>{fmtT(e.start)}{e.end?` – ${fmtT(e.end)}`:""}</div>}
                  {e.location&&<div style={{fontSize:10,color:T.dim,marginTop:1}}>📍 {e.location}</div>}
                  {e.attendees?.length>0&&<div style={{fontSize:10,color:T.dim,marginTop:1}}>👥 {e.attendees.slice(0,3).join(", ")}</div>}
                  {e.companyHints?.length>0&&<div style={{marginTop:6}}><Pill color={T.cyan}>🏢 {e.companyHints[0][0].toUpperCase()+e.companyHints[0].slice(1)}</Pill></div>}
                </div>
                <div style={{fontSize:20,flexShrink:0}}>{form.linkedEvent?.id===e.id?"✅":"🗓️"}</div>
              </div>
            </div>
          ))}
          {!calLoad&&calEvs.length>0&&<div style={{textAlign:"center",fontSize:10,fontFamily:T.mono,color:T.dim,marginTop:4}}>Antippen → automatisch befüllen</div>}
        </GlassCard>
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════
     LIST
  ═══════════════════════════════════════════════════════════ */
  function ListView() {
    return (
      <div style={{padding:"24px 16px 0"}}>
        <div style={{fontSize:22,fontWeight:800,letterSpacing:"-0.5px",marginBottom:16}}>Belege</div>

        <div style={{display:"flex",gap:8,marginBottom:14}}>
          {[
            {val:fMon,set:setFM,opts:[["","Alle Monate"],...months.map(m=>[m,m])],placeholder:"Monat"},
            {val:fKat,set:setFK,opts:[["","Alle Kats"],...KAT.map(k=>[k.id,`${k.icon} ${k.label}`])],placeholder:"Kat"},
          ].map((s,i)=>(
            <select key={i} value={s.val} onChange={e=>s.set(e.target.value)} style={{flex:1,background:"rgba(255,255,255,0.05)",border:`1px solid ${T.glassBorder}`,borderRadius:12,color:T.text,fontFamily:T.mono,fontSize:11,padding:"9px 10px",outline:"none"}}>
              {s.opts.map(([v,l])=><option key={v} value={v} style={{background:"#0d0d1a"}}>{l}</option>)}
            </select>
          ))}
        </div>

        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
          <span style={{fontSize:11,fontFamily:T.mono,color:T.muted}}>{filtered.length} Belege · {fmt(filtered.reduce((s,a)=>s+a.betrag,0))}</span>
        </div>

        {filtered.length===0&&(
          <GlassCard style={{textAlign:"center",padding:40}}>
            <div style={{fontSize:36,marginBottom:8}}>📭</div>
            <div style={{fontSize:13,color:T.muted}}>Noch keine Ausgaben</div>
          </GlassCard>
        )}

        {filtered.map((a,i)=>{
          const k=KAT.find(k=>k.id===a.kategorie);
          const rate=k?.steuer==="19%"?1.19:k?.steuer==="7%"?1.07:1;
          return (
            <GlassCard key={a.id} style={{padding:14,marginBottom:10,animationDelay:`${i*0.04}s`}}>
              <div style={{display:"flex",alignItems:"flex-start",gap:12}}>
                <div style={{width:44,height:44,borderRadius:14,background:k?.color+"22",border:`1px solid ${k?.color+"44"}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,flexShrink:0,overflow:"hidden"}}>
                  {a.belegBild?<img src={a.belegBild} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:k?.icon||"📋"}
                </div>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
                    <div style={{fontSize:14,fontWeight:700,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:165}}>{a.haendler}</div>
                    <div style={{fontFamily:T.mono,fontSize:15,fontWeight:700,color:k?.color||T.text,flexShrink:0}}>{fmt(a.betrag)}</div>
                  </div>
                  {a.linkedEvent&&(
                    <div style={{background:"rgba(0,229,255,0.06)",border:"1px solid rgba(0,229,255,0.15)",borderRadius:8,padding:"4px 10px",marginTop:5,marginBottom:2}}>
                      <div style={{fontSize:10,fontFamily:T.mono,color:T.cyan,fontWeight:700}}>📅 {a.linkedEvent.summary}</div>
                      {a.linkedEvent.attendees?.length>0&&<div style={{fontSize:9,color:T.muted}}>👥 {a.linkedEvent.attendees.slice(0,2).join(", ")}</div>}
                    </div>
                  )}
                  <div style={{display:"flex",gap:5,marginTop:5,flexWrap:"wrap"}}>
                    {k&&<Pill color={k.color}>{k.icon} {k.label}</Pill>}
                    <Pill color="#22C55E">VSt {k?.steuer}</Pill>
                    {a.belegNr&&<Pill>#{a.belegNr}</Pill>}
                  </div>
                  <div style={{fontSize:10,fontFamily:T.mono,color:T.dim,marginTop:4}}>{a.datum} · Netto {fmt(a.betrag/rate)}</div>
                  {a.notiz&&<div style={{fontSize:10,color:T.muted,marginTop:2,fontStyle:"italic"}}>{a.notiz}</div>}
                </div>
                <div style={{display:"flex",flexDirection:"column",gap:5,flexShrink:0}}>
                  <GhostBtn onClick={()=>doEdit(a)} style={{padding:"5px 9px",fontSize:12,borderRadius:10}}>✏️</GhostBtn>
                  <GhostBtn danger onClick={()=>doDel(a.id)} style={{padding:"5px 9px",fontSize:12,borderRadius:10}}>🗑️</GhostBtn>
                </div>
              </div>
            </GlassCard>
          );
        })}
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════
     EXPORT
  ═══════════════════════════════════════════════════════════ */
  function ExportView() {
    return (
      <div style={{padding:"24px 16px 0"}}>
        <div style={{fontSize:22,fontWeight:800,letterSpacing:"-0.5px",marginBottom:6}}>Export</div>
        <div style={{fontSize:13,color:T.muted,marginBottom:20}}>Fertig für Steuerberater & DATEV</div>

        <GlassCard style={{marginBottom:12,padding:20}}>
          <div style={{fontSize:11,fontFamily:T.mono,color:T.muted,letterSpacing:"1.5px",textTransform:"uppercase",marginBottom:14}}>Firmeneinstellungen</div>
          <Input label="Firmenname" value={settings.firma} onChange={e=>saveSt({...settings,firma:e.target.value})}/>
          <Input label="Steuernummer" placeholder="123/456/78901" value={settings.steuernr} onChange={e=>saveSt({...settings,steuernr:e.target.value})}/>
        </GlassCard>

        <GlassCard style={{marginBottom:12,padding:20}}>
          <div style={{fontSize:11,fontFamily:T.mono,color:T.muted,letterSpacing:"1.5px",textTransform:"uppercase",marginBottom:14}}>CSV Export</div>
          <div style={{marginBottom:14}}>
            <div style={{fontSize:10,fontFamily:T.mono,color:T.muted,marginBottom:6,letterSpacing:"1px",textTransform:"uppercase"}}>Monat</div>
            <select value={fMon} onChange={e=>setFM(e.target.value)} style={{width:"100%",background:"rgba(255,255,255,0.05)",border:`1px solid ${T.glassBorder}`,borderRadius:12,color:T.text,fontFamily:T.mono,fontSize:13,padding:"11px 12px",outline:"none"}}>
              <option value="" style={{background:"#0d0d1a"}}>Alle Monate</option>
              {months.map(m=><option key={m} value={m} style={{background:"#0d0d1a"}}>{m}</option>)}
            </select>
          </div>

          {/* Summary */}
          <div style={{background:"rgba(255,255,255,0.03)",border:`1px solid ${T.glassBorder}`,borderRadius:14,padding:14,marginBottom:16}}>
            {[
              ["Firma",settings.firma,T.lime],
              ["Steuernr.",settings.steuernr||"—",T.muted],
              ["Zeitraum",fMon||"Gesamt",T.text],
              ["Belege",filtered.length,T.cyan],
              ["Gesamtbetrag",fmt(filtered.reduce((s,a)=>s+a.betrag,0)),T.lime],
              ["VSt gesamt",fmt(vst19+vst7),"#22C55E"],
              ["Mit Termin",`${ausgaben.filter(a=>a.linkedEvent).length}×`,T.cyan],
              ["Gescannte Belege",`${ausgaben.filter(a=>a.belegBild).length}×`,T.muted],
            ].map(([l,v,c])=>(
              <div key={l} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderBottom:"1px solid rgba(255,255,255,0.04)"}}>
                <span style={{fontSize:12,color:T.muted,fontFamily:T.mono}}>{l}</span>
                <span style={{fontSize:12,fontFamily:T.mono,fontWeight:700,color:c||T.text}}>{v}</span>
              </div>
            ))}
          </div>

          <LimeBtn onClick={exportCSV} style={{width:"100%",textAlign:"center",padding:14}}>📊 CSV herunterladen</LimeBtn>
          <div style={{fontSize:10,fontFamily:T.mono,color:T.dim,marginTop:10,lineHeight:1.7}}>
            Datum · Händler · Kategorie · Brutto · Netto · MwSt · Termin · Teilnehmer · Ort · Notiz
          </div>
        </GlassCard>

        <GlassCard style={{border:"1px solid rgba(239,68,68,0.15)",padding:18}}>
          <div style={{fontSize:11,fontFamily:T.mono,color:"#EF4444",letterSpacing:"1.5px",textTransform:"uppercase",marginBottom:12}}>Daten löschen</div>
          <GhostBtn danger onClick={()=>{if(window.confirm("Alle Ausgaben löschen?")){save([]);toast_("🗑️ Alle Daten gelöscht");}}} style={{width:"100%",padding:12}}>Alle Daten löschen</GhostBtn>
        </GlassCard>
      </div>
    );
  }
}
