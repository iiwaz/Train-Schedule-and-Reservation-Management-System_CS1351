import React, { useMemo, useState, useEffect } from "react";
import { ref, push, onValue, update, runTransaction } from "firebase/database";
import { signOut } from "firebase/auth";
import { auth, database } from "./firebase";
import LoginForm from "./LoginForm";
import ReportModal from "./Reportmodal";
import { sendTicketEmail, printTicket } from "./ticketUtils";
import { executeR2NetworkContingency, watchConnectionStatus } from "./reservationContingency";
import { encryptTicket, decryptTicket } from "./cryptoUtils";
import IconText from "./IconText";
import { CheckCircle2, Mail, Search, X, Printer, Ban, AlertTriangle, TrainFront, Pencil, Check, Loader2 } from "lucide-react";

// ----------------- Types -----------------
interface Ticket {
  id: string; from: string; to: string; date: string;
  passengerName: string; passengerEmail: string;
  seatClass: string; passengers: number;
  departureTime: string; arrivalTime: string; trainNumber: string;
  status: string; createdAt: number; price?: number;
}
interface Flight {
  trainNumber: string; departureTime: string; arrivalTime: string;
  duration: string; price: number;
}

// ----------------- Constants -----------------
const STATIONS     = ["الرياض","القصيم","جدة","المدينة","الدمام"];
const SEAT_CLASSES = ["درجة أولى","درجة ثانية","درجة أعمال"];

// ---- إعدادات الرحلات (عدّلها هنا بسهولة) ----
const CLASS_PRICES: Record<string,number> = {   // السعر للراكب حسب الدرجة (نفس السعر لكل الرحلات)
  "درجة ثانية": 100,
  "درجة أولى":  180,
  "درجة أعمال": 300,
};
const SEATS_PER_TRIP  = 100;                    // عدد مقاعد كل رحلة
const TRAIN_SPEED_KMH = 200;                    // سرعة القطار (نفسها لكل الرحلات)
const DEPARTURES      = ["06:00","10:00","14:00","17:00"];   // 4 رحلات يومياً لكل مسار
const DISTANCES_KM: Record<string,number> = {   // المسافة التقريبية بين المحطات
  "الرياض|القصيم":330,  "الرياض|جدة":950,   "الرياض|المدينة":850,  "الرياض|الدمام":450,
  "القصيم|جدة":800,     "القصيم|المدينة":400, "القصيم|الدمام":700,
  "جدة|المدينة":420,    "جدة|الدمام":1350,   "المدينة|الدمام":1300,
};
const distanceBetween = (a:string,b:string)=> DISTANCES_KM[`${a}|${b}`] ?? DISTANCES_KM[`${b}|${a}`] ?? 500;
const toTime = (mins:number)=>`${String(Math.floor(mins/60)%24).padStart(2,"0")}:${String(mins%60).padStart(2,"0")}`;

const ICONS = {
  logo:       "Imges/logo.png",
  dashboard:  "Imges/dashboard.png",
  booking:    "Imges/ticket.png",
  tickets:    "Imges/tickets.png",
  ticket:     "Imges/ticket.png",
  Schedule:   "Imges/Schedule.png",
  Statistics: "Imges/Statistics.png",
  Printer:    "Imges/Printer.png",
};

function generateFlights(from: string, to: string, seatClass: string): Flight[] {
  const durMin = Math.round(distanceBetween(from,to)/TRAIN_SPEED_KMH*60/5)*5;     // نفس السرعة => المدة حسب المسافة
  const h = Math.floor(durMin/60), m = durMin%60;
  const duration = m ? `${h}س ${m}د` : `${h}س`;
  const fi = STATIONS.indexOf(from)+1, ti = STATIONS.indexOf(to)+1;
  return DEPARTURES.map((dep,i)=>{
    const [dh,dm] = dep.split(":").map(Number);
    return {
      trainNumber:   `RR-${fi}${ti}${i+1}`,              // رقم ثابت لكل رحلة (مسار + ترتيب)
      departureTime: dep,
      arrivalTime:   toTime(dh*60+dm+durMin),
      duration,
      price:         CLASS_PRICES[seatClass] ?? 100,
    };
  });
}

const inputStyle: React.CSSProperties = {
  width:"100%", padding:"11px 14px", borderRadius:"10px",
  background:"rgba(255,255,255,0.06)", border:"1px solid rgba(148,180,193,0.2)",
  color:"#e0ecf5", fontSize:"14px", outline:"none", boxSizing:"border-box",
};
const labelStyle: React.CSSProperties = {
  fontSize:"12px", color:"#94b4c1", display:"block", marginBottom:"5px", fontWeight:"500",
};

// ----------------- مزامنة الحجوزات المحفوظة محلياً (R2) مع حجز المقاعد -----------------
const PENDING_KEY = "rihal_pending_reservations";
let syncRunning = false;   // يمنع تشغيل مزامنتين في نفس الوقت (تكرار الحجز)

async function syncOfflineBookings(uid: string): Promise<{synced:number; rejected:number}> {
  if (syncRunning) return { synced:0, rejected:0 };
  syncRunning = true;
  let synced = 0, rejected = 0;
  try {
    let pending: {uid:string; data:Record<string,any>}[] = [];
    try { pending = JSON.parse(localStorage.getItem(PENDING_KEY) || "[]"); } catch { pending = []; }

    const remaining: typeof pending = [];
    for (const item of pending) {
      if (item.uid !== uid) { remaining.push(item); continue; }   // حجز لحساب آخر
      try {
        const t = await decryptTicket(item.data, uid);            // التفاصيل مشفّرة، نفكّها محلياً فقط لمعرفة الرحلة
        if (!t.date || !t.trainNumber) { remaining.push(item); continue; }
        const need    = Number(t.passengers) || 1;
        const seatRef = ref(database, `seats/${t.date}/${t.trainNumber}`);
        const res = await runTransaction(seatRef, (cur) => {
          const used = Number(cur) || 0;
          if (used + need > SEATS_PER_TRIP) return;               // الرحلة اكتملت أثناء انقطاع الاتصال
          return used + need;
        });
        if (!res.committed) { rejected++; continue; }             // يُحذف من الطابور ويُبلَّغ المستخدم
        try {
          await push(ref(database, `tickets/${uid}`), item.data);
          synced++;
        } catch (err) {
          await runTransaction(seatRef, (cur) => Math.max(0, (Number(cur) || 0) - need));   // تراجع عن حجز المقاعد
          remaining.push(item);
        }
      } catch {
        remaining.push(item);                                     // فشل الاتصال: نحتفظ به للمحاولة لاحقاً
      }
    }
    localStorage.setItem(PENDING_KEY, JSON.stringify(remaining));
  } finally {
    syncRunning = false;
  }
  return { synced, rejected };
}

export default function App() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [username, setUsername] = useState("");
  const [uid,      setUid]      = useState("");

  const [activeView,      setActiveView]      = useState<"dashboard"|"tickets">("dashboard");
  const [showModal,       setShowModal]       = useState(false);
  const [showReport,      setShowReport]      = useState(false);
  const [step,            setStep]            = useState<"form"|"results"|"confirm">("form");
  const [tickets,         setTickets]         = useState<Ticket[]>([]);
  const [loading,         setLoading]         = useState(false);
  const [successMsg,      setSuccessMsg]      = useState("");
  const [flights,         setFlights]         = useState<Flight[]>([]);
  const [selectedFlight,  setSelectedFlight]  = useState<Flight|null>(null);
  const [searchQuery,     setSearchQuery]     = useState("");
  const [cancelConfirmId, setCancelConfirmId] = useState<string|null>(null);
  const [emailStatus,     setEmailStatus]     = useState<"idle"|"sending"|"sent"|"error">("idle");

  const [form, setForm] = useState({
    passengerName:"", passengerEmail:"", from:"", to:"", date:"",
    seatClass:"درجة ثانية", passengers:1,
  });

  // ---- الإحصائيات: تُحسب من تذاكر الحساب الحالي (حسب تاريخ الحجز)، والملغاة لا تُحسب ----
  const stats = useMemo(()=>{
    const DAYS = ["السبت","الأحد","الإثنين","الثلاثاء","الأربعاء","الخميس","الجمعة"];
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    const sinceSat = (now.getDay()+1)%7;                       // الأسبوع يبدأ من السبت
    const todayStart     = new Date(y,m,d).getTime();
    const yesterdayStart = new Date(y,m,d-1).getTime();
    const weekStart      = new Date(y,m,d-sinceSat).getTime();
    const prevWeekStart  = new Date(y,m,d-sinceSat-7).getTime();

    const active = tickets.filter(t=>t.status!=="ملغاة" && t.createdAt);
    const week = DAYS.map(day=>({day,value:0}));
    let todayCount=0, yesterdayCount=0, thisWeek=0, lastWeek=0;
    active.forEach(t=>{
      const c = t.createdAt;
      if (c>=todayStart) todayCount++;
      else if (c>=yesterdayStart) yesterdayCount++;
      if (c>=weekStart){ thisWeek++; week[(new Date(c).getDay()+1)%7].value++; }
      else if (c>=prevWeekStart) lastWeek++;
    });
    return {week, todayCount, yesterdayCount, thisWeek, lastWeek, total:active.length};
  },[tickets]);

  const weeklyData = stats.week;
  const maxValue   = Math.max(1, ...weeklyData.map(d=>d.value));
  const pct = (cur:number, prev:number)=>{
    if (prev===0) return cur>0 ? "جديد" : "—";
    const p = Math.round((cur-prev)/prev*100);
    return `${p>0?"+":""}${p}%`;
  };

  useEffect(()=>{
    if (!loggedIn || !uid) return;
    let latest = 0;
    const unsub = onValue(ref(database,`tickets/${uid}`), async (snap)=>{
      const run = ++latest;
      const data = snap.val();
      if (!data){ setTickets([]); return; }
      // فك التشفير محلياً قبل العرض (قاعدة البيانات لا تحتوي إلا على نص مشفر)
      const list:Ticket[] = await Promise.all(
        Object.entries(data).map(async ([id,val]:any)=>({ id, ...(await decryptTicket(val, uid)) } as Ticket))
      );
      if (run !== latest) return;          // تجاهل النتيجة القديمة إذا وصل تحديث أحدث
      list.sort((a,b)=>b.createdAt-a.createdAt);
      setTickets(list);
    });
    return ()=>{ latest++; unsub(); };
  },[loggedIn, uid]);

  // ---- حالة الاتصال + مزامنة الحجوزات المحفوظة محلياً (R2) ----
  const [isOnline, setIsOnline] = useState(true);
  useEffect(() => watchConnectionStatus(setIsOnline), []);

  useEffect(() => {
    if (!loggedIn || !uid) return;
    const sync = async () => {
      const { synced, rejected } = await syncOfflineBookings(uid);
      if (synced > 0){
        setSuccessMsg(`تمت مزامنة ${synced} حجز كان محفوظاً محلياً`);
        setTimeout(()=>setSuccessMsg(""),6000);
      }
      if (rejected > 0){
        alert(`تعذّر تأكيد ${rejected} حجز تم أثناء انقطاع الاتصال لأن مقاعد الرحلة اكتملت`);
      }
    };
    if (navigator.onLine) sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [loggedIn, uid]);

  // المقاعد المحجوزة لكل رحلة في التاريخ المختار (مشتركة بين كل الحسابات)
  const [booked, setBooked] = useState<Record<string,number>>({});
  useEffect(()=>{
    if (!loggedIn || !showModal || step==="form" || !form.date) return;
    const unsub = onValue(
      ref(database,`seats/${form.date}`),
      (snap)=>setBooked(snap.val()||{}),
      ()=>setBooked({})
    );
    return ()=>unsub();
  },[loggedIn, showModal, step, form.date]);
  const seatsLeft = (f:Flight)=> Math.max(0, SEATS_PER_TRIP-(booked[f.trainNumber]||0));

  const openModal  = ()=>{ setStep("form"); setSelectedFlight(null); setFlights([]); setEmailStatus("idle"); setShowModal(true); };
  const closeModal = ()=>{ setShowModal(false); setStep("form"); setSelectedFlight(null); setEmailStatus("idle"); };

  const handleSearch = ()=>{
    if (!form.passengerName||!form.passengerEmail||!form.from||!form.to||!form.date){
      alert("يرجى تعبئة جميع الحقول بما فيها الإيميل"); return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.passengerEmail)){
      alert("يرجى إدخال بريد إلكتروني صحيح"); return;
    }
    if (form.from===form.to){ alert("محطة المغادرة والوصول لا يمكن أن تكون نفسها"); return; }
    setFlights(generateFlights(form.from, form.to, form.seatClass));
    setStep("results");
  };

  const handleBooking = async ()=>{
    if (!selectedFlight) return;
    setLoading(true);
    setEmailStatus("idle");
    const ticketData = {
      ...form,
      departureTime: selectedFlight.departureTime,
      arrivalTime:   selectedFlight.arrivalTime,
      trainNumber:   selectedFlight.trainNumber,
      price:         selectedFlight.price * form.passengers,
      status:        "مؤكد",
      createdAt:     Date.now(),
    };
    // تشفير بيانات التذكرة قبل أي حفظ (محلي أو في قاعدة البيانات)
    let secureTicket: Record<string, any>;
    try {
      secureTicket = await encryptTicket(ticketData, uid);
    } catch (e:any) {
      alert("تعذّر تشفير بيانات الحجز: "+e?.message);
      setLoading(false); return;
    }

    // بدون إنترنت: نحفظ الحجز المشفّر محلياً ويُؤكَّد (مع التحقق من المقاعد) عند عودة الاتصال
    if (!navigator.onLine) {
      const msg = await executeR2NetworkContingency(secureTicket, database, uid);
      alert(msg + "\nسيتم التحقق من توفر المقاعد وتأكيد الحجز تلقائياً عند عودة الاتصال.");
      setLoading(false);
      return;
    }

    try {
      // حجز المقاعد بشكل ذرّي حتى لا تتجاوز الرحلة 100 مقعد
      const seatRef = ref(database,`seats/${form.date}/${selectedFlight.trainNumber}`);
      const reserve = await runTransaction(seatRef,(cur)=>{
        const used = Number(cur)||0;
        if (used+form.passengers>SEATS_PER_TRIP) return;      // لا تكفي المقاعد => إلغاء العملية
        return used+form.passengers;
      });
      if (!reserve.committed){
        alert("عذراً، المقاعد المتبقية في هذه الرحلة لا تكفي لعدد الركاب");
        setLoading(false); return;
      }
      try {
        await push(ref(database,`tickets/${uid}`), secureTicket);
      } catch(err){
        await runTransaction(seatRef,(cur)=>Math.max(0,(Number(cur)||0)-form.passengers));  // تراجع عن الحجز
        throw err;
      }
      setSuccessMsg(`تم حجز التذكرة بنجاح — ${form.from} ← ${form.to} | ${selectedFlight.trainNumber}`);

      

      // Send email
      setEmailStatus("sending");
      try {
        await sendTicketEmail({
          passengerName:  form.passengerName,
          passengerEmail: form.passengerEmail,
          from:           form.from,
          to:             form.to,
          date:           form.date,
          departureTime:  selectedFlight.departureTime,
          arrivalTime:    selectedFlight.arrivalTime,
          trainNumber:    selectedFlight.trainNumber,
          seatClass:      form.seatClass,
          passengers:     form.passengers,
          price:          selectedFlight.price * form.passengers,
          status:         "مؤكد",
        });
        setEmailStatus("sent");
      } catch {
        setEmailStatus("error");
      }

      setForm({passengerName:"",passengerEmail:"",from:"",to:"",date:"",seatClass:"درجة ثانية",passengers:1});
      closeModal();
      setTimeout(()=>setSuccessMsg(""),6000);
    } catch(e:any){
      if (!navigator.onLine){
        // انقطع الاتصال أثناء الحجز: نحفظه محلياً بدل فقدانه
        const msg = await executeR2NetworkContingency(secureTicket, database, uid);
        alert(msg);
      } else {
        alert("خطأ: "+e?.message);
      }
    }
    setLoading(false);
  };

  const handleCancel = async (id:string)=>{
    const t = tickets.find(x=>x.id===id);
    try {
      await update(ref(database,`tickets/${uid}/${id}`),{status:"ملغاة"});
      if (t && t.status!=="ملغاة" && t.date && t.trainNumber){
        // إرجاع مقاعد التذكرة الملغاة إلى الرحلة
        runTransaction(ref(database,`seats/${t.date}/${t.trainNumber}`),(cur)=>Math.max(0,(Number(cur)||0)-(t.passengers||1)))
          .catch(e=>console.error("seat release failed",e));
      }
      setSuccessMsg("تم إلغاء التذكرة بنجاح");
      setTimeout(()=>setSuccessMsg(""),4000);
    } catch(e:any){ alert("خطأ: "+e?.message); }
    setCancelConfirmId(null);
  };

  const handleLogout = async ()=>{
    await signOut(auth);
    setLoggedIn(false); setUsername(""); setUid(""); setTickets([]);
  };

  const filteredTickets = tickets.filter(t=>
    t.passengerName?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const today = new Date().toLocaleDateString("ar-SA",{
    weekday:"long", year:"numeric", month:"long", day:"numeric",
  });

  if (!loggedIn) {
    return (
      <LoginForm
        onLogin={(name: string, userId: string) => {
          setUsername(name); setUid(userId); setLoggedIn(true);
        }}
      />
    );
  }

  return (
    <div dir="rtl" className="min-h-screen flex flex-col md:flex-row text-[#e8edf5] relative overflow-hidden"
      style={{fontFamily:"'Segoe UI','Arial',sans-serif"}}>

      <div style={{position:"fixed",inset:0,backgroundImage:"url('Imges/Train_Background.jpg')",backgroundSize:"cover",backgroundPosition:"center",zIndex:-2}}/>
      <div style={{position:"fixed",inset:0,background:"rgba(13,31,60,0.90)",zIndex:-1}}/>

      {/* ----------------- Sidebar ----------------- */}
      <aside className="w-full md:w-[260px] h-auto md:h-screen bg-white/5 border-l border-white/10 flex flex-col backdrop-blur">
        <div style={{width:"100%",height:"120px",overflow:"hidden"}}>
          <img src={ICONS.logo} alt="logo" style={{width:"100%",height:"100%",objectFit:"cover"}}/>
        </div>

        <nav style={{padding:"16px 12px",flex:1}}>
          {[
            {id:"dashboard", icon:ICONS.dashboard, label:"لوحة التحكم"},
            {id:"booking",   icon:ICONS.booking,   label:"حجز تذكرة"},
            {id:"tickets",   icon:ICONS.tickets,   label:"التذاكر المحجوزة"},
            {id:"report",    icon:ICONS.Printer,   label:"طباعة تقرير"},
          ].map(item=>(
            <button key={item.id}
              onClick={()=>{
                if(item.id==="booking") openModal();
                else if(item.id==="report") setShowReport(true);
                else setActiveView(item.id as any);
              }}
              style={{
                width:"100%", textAlign:"right", padding:"12px 16px",
                borderRadius:"10px", border:"none",
                background: activeView===item.id
                  ? "linear-gradient(135deg,rgba(29,143,196,0.25),rgba(29,143,196,0.1))" : "transparent",
                color: activeView===item.id ? "#5ac8f5" : "#a0b8c8",
                fontWeight: activeView===item.id ? "600" : "400",
                fontSize:"16px", cursor:"pointer",
                display:"flex", alignItems:"center", gap:"10px", marginBottom:"4px",
                borderRight: activeView===item.id ? "3px solid #1d8fc4" : "3px solid transparent",
                transition:"all 0.2s ease",
              }}>
              <img src={item.icon} alt={item.label} style={{width:"26px",height:"26px",objectFit:"contain"}}/>
              {item.label}
            </button>
          ))}
        </nav>

        <div style={{padding:"16px 20px",borderTop:"1px solid rgba(148,180,193,0.1)",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
          <div style={{display:"flex",alignItems:"center",gap:"10px"}}>
            <div style={{width:"34px",height:"34px",borderRadius:"50%",background:"linear-gradient(135deg,#1a5f8a,#1d8fc4)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:"14px",fontWeight:"700",color:"#fff",flexShrink:0}}>
              {username.charAt(0).toUpperCase()}
            </div>
            <div>
              <div style={{fontSize:"13px",fontWeight:"600",color:"#e0ecf5",maxWidth:"120px",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{username}</div>
              <div style={{fontSize:"10px",color:"#4a6a7a"}}>مسؤول النظام</div>
            </div>
          </div>
          <button onClick={handleLogout} style={{background:"rgba(239,68,68,0.1)",border:"1px solid rgba(239,68,68,0.2)",borderRadius:"8px",padding:"6px 10px",color:"#f87171",cursor:"pointer",fontSize:"12px"}}>خروج</button>
        </div>
      </aside>

      {/* ----------------- Main ----------------- */}
      <main className="flex-1 p-4 md:p-8 overflow-y-auto">
        {!isOnline && (
          <div style={{background:"rgba(239,68,68,0.1)",border:"1px solid rgba(239,68,68,0.35)",borderRadius:"12px",padding:"10px 16px",marginBottom:"16px",color:"#fca5a5",fontSize:"13px"}}>
            لا يوجد اتصال بالإنترنت — الحجوزات ستُحفظ محلياً وتُؤكَّد عند عودة الاتصال
          </div>
        )}
        {successMsg && (
          <div style={{background:"rgba(34,197,94,0.1)",border:"1px solid rgba(34,197,94,0.3)",borderRadius:"12px",padding:"14px 20px",marginBottom:"20px",color:"#4ade80",display:"flex",alignItems:"center",gap:"10px",fontSize:"14px"}}>
            <IconText icon={CheckCircle2} size={18}>{successMsg}</IconText>
            {emailStatus==="sending" && <span style={{color:"#94b4c1",fontSize:"12px"}}>· جاري إرسال التذكرة بالإيميل...</span>}
            {emailStatus==="sent"    && <span style={{color:"#4ade80",fontSize:"12px",display:"inline-flex",alignItems:"center",gap:4}}>· تم إرسال التذكرة للإيميل <Mail size={13}/></span>}
            {emailStatus==="error"   && <span style={{color:"#f87171",fontSize:"12px"}}>· تعذّر إرسال الإيميل (تحقق من إعداد EmailJS)</span>}
          </div>
        )}

        {/* ----------------- Dashboard ----------------- */}
        {activeView==="dashboard" && (
          <div style={{display:"flex",flexDirection:"column",gap:"24px"}}>
            <div style={{background:"rgba(255,255,255,0.03)",border:"1px solid rgba(148,180,193,0.12)",borderRadius:"16px",padding:"24px 28px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <h1 style={{fontSize:"26px",fontWeight:"700",margin:0,color:"#fff"}}>لوحة التحكم</h1>
                <p style={{margin:"4px 0 0",color:"#6a90a8",fontSize:"13px"}}>{today}</p>
              </div>
              <button onClick={openModal} style={{background:"linear-gradient(135deg,#1a5f8a,#1d8fc4)",border:"none",borderRadius:"10px",padding:"12px 22px",color:"#fff",fontWeight:"600",fontSize:"14px",cursor:"pointer",boxShadow:"0 4px 15px rgba(29,143,196,0.35)",display:"flex",alignItems:"center",gap:"8px"}}>
                <img src={ICONS.ticket} alt="" style={{width:"18px",height:"18px"}}/>
                <span>حجز تذكرة جديدة</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {label:"تذاكر اليوم",     value:String(stats.todayCount),  icon:ICONS.ticket,     color:"#1d8fc4",delta:pct(stats.todayCount,stats.yesterdayCount)},
                {label:"الأسبوع الحالي",  value:String(stats.thisWeek),    icon:ICONS.Schedule,   color:"#0e9f6e",delta:pct(stats.thisWeek,stats.lastWeek)},
                {label:"إجمالي الحجوزات",value:String(stats.total),       icon:ICONS.Statistics, color:"#9061f9",delta:"متراكم"},
              ].map(card=>(
                <div key={card.label} style={{background:"rgba(255,255,255,0.03)",border:"1px solid rgba(148,180,193,0.1)",borderRadius:"14px",padding:"22px",position:"relative",overflow:"hidden"}}>
                  <div style={{position:"absolute",top:"-10px",left:"-10px",width:"80px",height:"80px",background:`radial-gradient(circle,${card.color}20,transparent 70%)`,borderRadius:"50%"}}/>
                  <img src={card.icon} alt="" style={{width:"28px",height:"28px",marginBottom:"8px"}}/>
                  <div style={{fontSize:"28px",fontWeight:"700",color:"#fff",lineHeight:1}}>{card.value}</div>
                  <div style={{fontSize:"12px",color:"#6a90a8",marginTop:"6px"}}>{card.label}</div>
                  <div style={{position:"absolute",top:"18px",left:"18px",fontSize:"11px",color:card.color,background:`${card.color}15`,padding:"3px 8px",borderRadius:"20px",fontWeight:"600"}}>{card.delta}</div>
                </div>
              ))}
            </div>

            <div style={{background:"rgba(255,255,255,0.03)",border:"1px solid rgba(148,180,193,0.1)",borderRadius:"16px",padding:"24px"}}>
              <h3 style={{margin:"0 0 20px",fontSize:"16px",fontWeight:"600",color:"#c5d8e8"}}>حركة التذاكر خلال الأسبوع</h3>
              <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:"8px",height:"200px",alignItems:"end"}}>
                {weeklyData.map(item=>(
                  <div key={item.day} style={{display:"flex",flexDirection:"column",alignItems:"center",height:"100%"}}>
                    <div style={{fontSize:"11px",color:"#1d8fc4",marginBottom:"4px",fontWeight:"600"}}>{item.value}</div>
                    <div style={{flex:1,width:"100%",display:"flex",alignItems:"flex-end"}}>
                      <div style={{width:"100%",height:`${(item.value/maxValue)*100}%`,background:"linear-gradient(to top,#1a5f8a,#1d8fc4)",borderRadius:"6px 6px 0 0",boxShadow:"0 -2px 10px rgba(29,143,196,0.3)"}}/>
                    </div>
                    <span style={{fontSize:"10px",marginTop:"8px",color:"#6a90a8"}}>{item.day.slice(0,3)}</span>
                  </div>
                ))}
              </div>
            </div>

            {tickets.length>0 && (
              <div style={{background:"rgba(255,255,255,0.03)",border:"1px solid rgba(148,180,193,0.1)",borderRadius:"16px",padding:"24px"}}>
                <h3 style={{margin:"0 0 16px",fontSize:"16px",fontWeight:"600",color:"#c5d8e8"}}>آخر الحجوزات</h3>
                <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
                  {tickets.slice(0,3).map(t=>(
                    <div key={t.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"12px 16px",background:"rgba(255,255,255,0.03)",borderRadius:"10px",border:"1px solid rgba(148,180,193,0.08)"}}>
                      <div style={{display:"flex",gap:"16px",alignItems:"center"}}>
                        <img src={ICONS.ticket} alt="" style={{width:"20px",height:"20px"}}/>
                        <div>
                          <div style={{fontSize:"14px",fontWeight:"600",color:"#e0ecf5"}}>{t.passengerName}</div>
                          <div style={{fontSize:"12px",color:"#6a90a8"}}>{t.from} ← {t.to} · {t.departureTime}</div>
                        </div>
                      </div>
                      <div style={{textAlign:"left"}}>
                        <div style={{fontSize:"11px",color:t.status==="ملغاة"?"#f87171":"#4ade80",fontWeight:"600"}}>{t.status}</div>
                        <div style={{fontSize:"11px",color:"#6a90a8"}}>{t.date}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ----------------- Tickets view ----------------- */}
        {activeView==="tickets" && (
          <div>
            <div style={{marginBottom:"20px",display:"flex",justifyContent:"space-between",alignItems:"flex-end",gap:"16px",flexWrap:"wrap"}}>
              <div>
                <h2 style={{fontSize:"22px",fontWeight:"700",margin:0,color:"#fff"}}>التذاكر المحجوزة</h2>
                <p style={{margin:"4px 0 0",color:"#6a90a8",fontSize:"13px"}}>
                  {searchQuery ? `${filteredTickets.length} نتيجة` : `إجمالي ${tickets.length} تذكرة`}
                </p>
              </div>
              <div style={{position:"relative",minWidth:"260px"}}>
                <span style={{position:"absolute",right:"12px",top:"50%",transform:"translateY(-50%)",fontSize:"14px",color:"#6a90a8",pointerEvents:"none",display:"flex"}}><Search size={16}/></span>
                <input type="text" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}
                  placeholder="ابحث باسم المسافر..."
                  style={{width:"100%",padding:"10px 36px 10px 14px",borderRadius:"10px",background:"rgba(255,255,255,0.06)",border:"1px solid rgba(148,180,193,0.2)",color:"#e0ecf5",fontSize:"13px",outline:"none",boxSizing:"border-box"}}/>
                {searchQuery && (
                  <button onClick={()=>setSearchQuery("")} style={{position:"absolute",left:"10px",top:"50%",transform:"translateY(-50%)",background:"none",border:"none",color:"#6a90a8",cursor:"pointer",padding:0,display:"flex"}}><X size={14}/></button>
                )}
              </div>
            </div>

            {filteredTickets.length===0 ? (
              <div style={{textAlign:"center",padding:"60px",background:"rgba(255,255,255,0.03)",borderRadius:"16px",border:"1px solid rgba(148,180,193,0.1)",color:"#6a90a8"}}>
                <img src={ICONS.ticket} alt="" style={{width:"48px",height:"48px",opacity:0.6,marginBottom:"12px"}}/>
                <div style={{fontSize:"16px"}}>{searchQuery ? `لا توجد نتائج لـ "${searchQuery}"` : "لا توجد تذاكر محجوزة حتى الآن"}</div>
              </div>
            ) : (
              <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
                {filteredTickets.map(t=>{
                  const isCancelled  = t.status==="ملغاة";
                  const isConfirming = cancelConfirmId===t.id;
                  return (
                    <div key={t.id} style={{background:isCancelled?"rgba(239,68,68,0.04)":"rgba(255,255,255,0.03)",border:`1px solid ${isCancelled?"rgba(239,68,68,0.15)":"rgba(148,180,193,0.1)"}`,borderRadius:"14px",padding:"18px 22px",opacity:isCancelled?0.7:1}}>
                      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                        <div>
                          <div style={{fontSize:"11px",color:"#6a90a8",marginBottom:"2px"}}>المسافر</div>
                          <div style={{fontWeight:"600",color:"#e0ecf5"}}>{t.passengerName}</div>
                          <div style={{fontSize:"11px",color:"#6a90a8"}}>{t.passengerEmail}</div>
                        </div>
                        <div>
                          <div style={{fontSize:"11px",color:"#6a90a8",marginBottom:"2px"}}>الرحلة</div>
                          <div style={{fontWeight:"500",color:"#94b4c1"}}>{t.from} <span style={{color:"#1d8fc4"}}>←</span> {t.to}</div>
                          <div style={{fontSize:"11px",color:"#4a6a7a"}}>{t.trainNumber}</div>
                        </div>
                        <div>
                          <div style={{fontSize:"11px",color:"#6a90a8",marginBottom:"2px"}}>المواعيد</div>
                          <div style={{color:"#c5d8e8",fontSize:"13px"}}>{t.departureTime} ← {t.arrivalTime}</div>
                          <div style={{fontSize:"11px",color:"#6a90a8"}}>{t.date}</div>
                        </div>
                        <div>
                          <div style={{fontSize:"11px",color:"#6a90a8",marginBottom:"2px"}}>الدرجة</div>
                          <div style={{color:"#c5d8e8",fontSize:"13px"}}>{t.seatClass}</div>
                        </div>
                        <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:"6px"}}>
                          <div style={{background:isCancelled?"rgba(239,68,68,0.1)":"rgba(34,197,94,0.1)",border:`1px solid ${isCancelled?"rgba(239,68,68,0.25)":"rgba(34,197,94,0.2)"}`,borderRadius:"8px",padding:"5px 12px",fontSize:"12px",color:isCancelled?"#f87171":"#4ade80",fontWeight:"600",whiteSpace:"nowrap"}}>{t.status}</div>
                          {/* Print ticket button */}
                          <button onClick={()=>printTicket({
                            passengerName:t.passengerName, passengerEmail:t.passengerEmail||"",
                            from:t.from, to:t.to, date:t.date,
                            departureTime:t.departureTime, arrivalTime:t.arrivalTime,
                            trainNumber:t.trainNumber, seatClass:t.seatClass,
                            passengers:t.passengers, price:t.price||0, status:t.status,
                          })} style={{background:"rgba(29,143,196,0.1)",border:"1px solid rgba(29,143,196,0.25)",borderRadius:"7px",padding:"5px 12px",fontSize:"11px",color:"#5ac8f5",cursor:"pointer",fontWeight:"500",whiteSpace:"nowrap"}}>
                            <IconText icon={Printer} size={13}>طباعة</IconText>
                          </button>
                          {!isCancelled && (
                            <button onClick={()=>setCancelConfirmId(isConfirming?null:t.id)} style={{background:isConfirming?"rgba(239,68,68,0.15)":"rgba(255,255,255,0.05)",border:`1px solid ${isConfirming?"rgba(239,68,68,0.35)":"rgba(148,180,193,0.15)"}`,borderRadius:"7px",padding:"5px 12px",fontSize:"11px",color:isConfirming?"#f87171":"#94b4c1",cursor:"pointer",fontWeight:"500",whiteSpace:"nowrap",transition:"all 0.2s"}}>
                              {isConfirming?"إلغاء الحجز؟":<IconText icon={Ban} size={13}>إلغاء</IconText>}
                            </button>
                          )}
                        </div>
                      </div>
                      {isConfirming && (
                        <div style={{marginTop:"14px",paddingTop:"14px",borderTop:"1px solid rgba(239,68,68,0.15)",display:"flex",alignItems:"center",justifyContent:"space-between",gap:"12px"}}>
                          <span style={{fontSize:"13px",color:"#fca5a5"}}><AlertTriangle size={14} style={{display:"inline",verticalAlign:"-2px",marginInlineEnd:6}}/>هل أنت متأكد من إلغاء تذكرة <strong>{t.passengerName}</strong>؟</span>
                          <div style={{display:"flex",gap:"8px",flexShrink:0}}>
                            <button onClick={()=>setCancelConfirmId(null)} style={{background:"rgba(255,255,255,0.06)",border:"1px solid rgba(148,180,193,0.2)",borderRadius:"8px",padding:"7px 16px",color:"#94b4c1",fontSize:"12px",fontWeight:"600",cursor:"pointer"}}>تراجع</button>
                            <button onClick={()=>handleCancel(t.id)} style={{background:"linear-gradient(135deg,#b91c1c,#ef4444)",border:"none",borderRadius:"8px",padding:"7px 16px",color:"#fff",fontSize:"12px",fontWeight:"700",cursor:"pointer",boxShadow:"0 4px 12px rgba(239,68,68,0.3)"}}>تأكيد الإلغاء</button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* ----------------- Booking Modal ----------------- */}
      {showModal && (
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",backdropFilter:"blur(8px)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:1000}}>
          <div style={{background:"linear-gradient(145deg,#0d1f3c,#0f2744)",border:"1px solid rgba(148,180,193,0.2)",borderRadius:"20px",padding:"32px",width:step==="results"?"640px":"520px",maxWidth:"95vw",maxHeight:"90vh",overflowY:"auto",boxShadow:"0 25px 60px rgba(0,0,0,0.5)"}}>

            {/* Modal header */}
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"22px"}}>
              <div>
                <h2 style={{margin:0,fontSize:"18px",fontWeight:"700",color:"#fff"}}>
                  {step==="form" && <IconText icon={Search} size={18}>البحث عن رحلة</IconText>}
                  {step==="results" && <IconText icon={TrainFront} size={18}>اختر رحلتك</IconText>}
                  {step==="confirm" && <IconText icon={CheckCircle2} size={18}>تأكيد الحجز</IconText>}
                </h2>
                <div style={{display:"flex",alignItems:"center",gap:"6px",marginTop:"10px"}}>
                  {(["form","results","confirm"] as const).map((s,i)=>(
                    <React.Fragment key={s}>
                      <div style={{width:"26px",height:"26px",borderRadius:"50%",background:step===s?"#1d8fc4":(["form","results","confirm"].indexOf(step)>i?"rgba(29,143,196,0.5)":"rgba(255,255,255,0.08)"),display:"flex",alignItems:"center",justifyContent:"center",fontSize:"11px",fontWeight:"700",color:"#fff",border:step===s?"2px solid #5ac8f5":"2px solid transparent"}}>{i+1}</div>
                      {i<2 && <div style={{width:"28px",height:"2px",background:"rgba(148,180,193,0.2)"}}/>}
                    </React.Fragment>
                  ))}
                  <span style={{fontSize:"12px",color:"#6a90a8",marginRight:"8px"}}>
                    {step==="form"?"بيانات الرحلة":step==="results"?"اختيار الرحلة":"تأكيد الحجز"}
                  </span>
                </div>
              </div>
              <button onClick={closeModal} style={{background:"rgba(255,255,255,0.08)",border:"none",borderRadius:"8px",width:"36px",height:"36px",color:"#94b4c1",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}><X size={18}/></button>
            </div>

            {/* STEP 1 */}
            {step==="form" && (
              <div style={{display:"flex",flexDirection:"column",gap:"14px"}}>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"12px"}}>
                  <div>
                    <label style={labelStyle}>اسم المسافر الرئيسي</label>
                    <input type="text" value={form.passengerName}
                      onChange={e=>setForm({...form,passengerName:e.target.value})}
                      placeholder="أدخل الاسم الكامل" style={inputStyle}/>
                  </div>
                  <div>
                    <label style={labelStyle}>البريد الإلكتروني للراكب</label>
                    <input type="email" value={form.passengerEmail}
                      onChange={e=>setForm({...form,passengerEmail:e.target.value})}
                      placeholder="example@email.com" style={inputStyle}/>
                  </div>
                </div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"12px"}}>
                  <div>
                    <label style={labelStyle}>محطة المغادرة</label>
                    <select value={form.from} onChange={e=>setForm({...form,from:e.target.value})}
                      style={{...inputStyle,color:form.from?"#e0ecf5":"#6a90a8"}}>
                      <option value="">اختر المحطة</option>
                      {STATIONS.map(s=><option key={s} value={s} style={{background:"#0d1f3c"}}>{s}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={labelStyle}>محطة الوصول</label>
                    <select value={form.to} onChange={e=>setForm({...form,to:e.target.value})}
                      style={{...inputStyle,color:form.to?"#e0ecf5":"#6a90a8"}}>
                      <option value="">اختر المحطة</option>
                      {STATIONS.map(s=><option key={s} value={s} style={{background:"#0d1f3c"}}>{s}</option>)}
                    </select>
                  </div>
                </div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:"12px"}}>
                  <div>
                    <label style={labelStyle}>تاريخ السفر</label>
                    <input type="date" value={form.date}
                      onChange={e=>setForm({...form,date:e.target.value})}
                      min={new Date().toISOString().split("T")[0]} style={inputStyle}/>
                  </div>
                  <div>
                    <label style={labelStyle}>عدد الركاب</label>
                    <select value={form.passengers} onChange={e=>setForm({...form,passengers:Number(e.target.value)})} style={inputStyle}>
                      {[1,2,3,4,5,6].map(n=><option key={n} value={n} style={{background:"#0d1f3c"}}>{n} {n===1?"راكب":"ركاب"}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={labelStyle}>درجة الجلوس</label>
                    <select value={form.seatClass} onChange={e=>setForm({...form,seatClass:e.target.value})} style={inputStyle}>
                      {SEAT_CLASSES.map(c=><option key={c} value={c} style={{background:"#0d1f3c"}}>{c}</option>)}
                    </select>
                  </div>
                </div>
                {/* Email notice */}
                
                <button onClick={handleSearch} style={{marginTop:"6px",background:"linear-gradient(135deg,#1a5f8a,#1d8fc4)",border:"none",borderRadius:"12px",padding:"13px",color:"#fff",fontWeight:"700",fontSize:"15px",cursor:"pointer",boxShadow:"0 6px 20px rgba(29,143,196,0.4)",display:"flex",alignItems:"center",justifyContent:"center",gap:"8px"}}>
                  <IconText icon={Search} size={16}>البحث عن رحلة</IconText>
                </button>
              </div>
            )}

            {/* STEP 2 */}
            {step==="results" && (
              <div>
                <div style={{background:"rgba(29,143,196,0.08)",border:"1px solid rgba(29,143,196,0.2)",borderRadius:"10px",padding:"11px 16px",marginBottom:"16px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                  <span style={{fontSize:"13px",color:"#94b4c1"}}>{form.from} ← {form.to} · {form.date} · {form.passengers} {form.passengers===1?"راكب":"ركاب"} · {form.seatClass}</span>
                  <button onClick={()=>setStep("form")} style={{background:"none",border:"none",color:"#5ac8f5",fontSize:"12px",cursor:"pointer",fontWeight:"600"}}><IconText icon={Pencil} size={12}>تعديل</IconText></button>
                </div>
                <div style={{display:"flex",flexDirection:"column",gap:"10px"}}>
                  {flights.map(f=>(
                    <div key={f.trainNumber} style={{background:"rgba(255,255,255,0.03)",border:"1px solid rgba(148,180,193,0.12)",borderRadius:"14px",padding:"16px 18px",display:"grid",gridTemplateColumns:"48px 1fr auto auto",gap:"14px",alignItems:"center",transition:"border-color 0.2s,background 0.2s"}}
                      onMouseEnter={e=>{e.currentTarget.style.borderColor="rgba(29,143,196,0.45)";e.currentTarget.style.background="rgba(29,143,196,0.05)";}}
                      onMouseLeave={e=>{e.currentTarget.style.borderColor="rgba(148,180,193,0.12)";e.currentTarget.style.background="rgba(255,255,255,0.03)";}}>
                      <div style={{background:"rgba(29,143,196,0.12)",borderRadius:"8px",padding:"6px",textAlign:"center"}}>
                        <div style={{display:"flex"}}><TrainFront size={22}/></div>
                        <div style={{fontSize:"9px",color:"#5ac8f5",marginTop:"2px",lineHeight:1}}>{f.trainNumber}</div>
                      </div>
                      <div>
                        <div style={{display:"flex",alignItems:"center",gap:"8px",marginBottom:"5px"}}>
                          <span style={{fontSize:"19px",fontWeight:"700",color:"#fff"}}>{f.departureTime}</span>
                          <div style={{flex:1,display:"flex",alignItems:"center",gap:"4px"}}>
                            <div style={{flex:1,height:"1px",background:"rgba(148,180,193,0.2)"}}/>
                            <span style={{fontSize:"10px",color:"#6a90a8",whiteSpace:"nowrap"}}>{f.duration}</span>
                            <div style={{flex:1,height:"1px",background:"rgba(148,180,193,0.2)"}}/>
                          </div>
                          <span style={{fontSize:"19px",fontWeight:"700",color:"#fff"}}>{f.arrivalTime}</span>
                        </div>
                        <div style={{display:"flex",gap:"8px"}}>
                          <span style={{fontSize:"11px",color:seatsLeft(f)<=10?"#f97316":"#6a90a8"}}>{seatsLeft(f)===0?"مكتملة":seatsLeft(f)<=10?<IconText icon={AlertTriangle} size={12}>{seatsLeft(f)} مقاعد فقط</IconText>:`${seatsLeft(f)} مقعد`}</span>
                        </div>
                      </div>
                      <div style={{textAlign:"center",minWidth:"72px"}}>
                        <div style={{fontSize:"19px",fontWeight:"700",color:"#5ac8f5"}}>{f.price*form.passengers}</div>
                        <div style={{fontSize:"11px",color:"#6a90a8"}}>ريال</div>
                        {form.passengers>1 && <div style={{fontSize:"10px",color:"#4a6a7a"}}>{f.price} × {form.passengers}</div>}
                      </div>
                      <button disabled={seatsLeft(f)<form.passengers} onClick={()=>{setSelectedFlight(f);setStep("confirm");}} style={{background:"linear-gradient(135deg,#1a5f8a,#1d8fc4)",border:"none",borderRadius:"10px",padding:"9px 16px",color:"#fff",fontWeight:"600",fontSize:"13px",cursor:seatsLeft(f)<form.passengers?"not-allowed":"pointer",opacity:seatsLeft(f)<form.passengers?0.4:1,boxShadow:"0 4px 12px rgba(29,143,196,0.3)",whiteSpace:"nowrap"}}>{seatsLeft(f)<form.passengers?"لا تكفي المقاعد":"اختر ←"}</button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* STEP 3 */}
            {step==="confirm" && selectedFlight && (
              <div style={{display:"flex",flexDirection:"column",gap:"16px"}}>
                <div style={{background:"rgba(29,143,196,0.08)",border:"1px solid rgba(29,143,196,0.25)",borderRadius:"14px",padding:"20px"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"14px"}}>
                    <div>
                      <div style={{fontSize:"12px",color:"#6a90a8",marginBottom:"2px"}}>الرحلة المختارة</div>
                      <div style={{fontSize:"22px",fontWeight:"700",color:"#fff"}}>{selectedFlight.departureTime} ← {selectedFlight.arrivalTime}</div>
                      <div style={{fontSize:"12px",color:"#94b4c1",marginTop:"3px"}}>{form.from} ← {form.to} · {selectedFlight.duration}</div>
                    </div>
                    <div style={{textAlign:"left"}}>
                      <div style={{fontSize:"24px",fontWeight:"700",color:"#5ac8f5"}}>{selectedFlight.price*form.passengers} ريال</div>
                      <div style={{fontSize:"11px",color:"#6a90a8"}}>{selectedFlight.trainNumber}</div>
                    </div>
                  </div>
                  <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:"10px"}}>
                    {[{label:"التاريخ",value:form.date},{label:"الركاب",value:`${form.passengers} ${form.passengers===1?"راكب":"ركاب"}`},{label:"الدرجة",value:form.seatClass}].map(row=>(
                      <div key={row.label} style={{background:"rgba(255,255,255,0.05)",borderRadius:"8px",padding:"10px 12px"}}>
                        <div style={{fontSize:"11px",color:"#6a90a8",marginBottom:"2px"}}>{row.label}</div>
                        <div style={{fontSize:"13px",fontWeight:"600",color:"#c5d8e8"}}>{row.value}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div style={{background:"rgba(255,255,255,0.03)",borderRadius:"10px",padding:"13px 16px",border:"1px solid rgba(148,180,193,0.1)",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                  <span style={{color:"#6a90a8",fontSize:"13px"}}>المسافر</span>
                  <div style={{textAlign:"left"}}>
                    <div style={{color:"#e0ecf5",fontWeight:"600",fontSize:"13px"}}>{form.passengerName}</div>
                    <div style={{color:"#94b4c1",fontSize:"12px"}}>{form.passengerEmail}</div>
                  </div>
                </div>
                {/* Email notice in confirm step */}
                <div style={{background:"rgba(34,197,94,0.08)",border:"1px solid rgba(34,197,94,0.2)",borderRadius:"10px",padding:"10px 14px",fontSize:"12px",color:"#4ade80",display:"flex",alignItems:"center",gap:"8px"}}>
                  <Mail size={14} style={{display:"inline",verticalAlign:"-2px",marginInlineEnd:6}}/>ستُرسل التذكرة على: <strong>{form.passengerEmail}</strong>
                </div>
                <div style={{display:"flex",gap:"10px",marginTop:"4px"}}>
                  <button onClick={()=>setStep("results")} style={{flex:1,background:"rgba(255,255,255,0.06)",border:"1px solid rgba(148,180,193,0.2)",borderRadius:"12px",padding:"13px",color:"#94b4c1",fontWeight:"600",fontSize:"14px",cursor:"pointer"}}>← العودة</button>
                  <button onClick={handleBooking} disabled={loading} style={{flex:2,background:loading?"rgba(29,143,196,0.4)":"linear-gradient(135deg,#1a5f8a,#1d8fc4)",border:"none",borderRadius:"12px",padding:"13px",color:"#fff",fontWeight:"700",fontSize:"15px",cursor:loading?"not-allowed":"pointer",boxShadow:loading?"none":"0 6px 20px rgba(29,143,196,0.4)",display:"flex",alignItems:"center",justifyContent:"center",gap:"8px"}}>
                    {loading?<IconText icon={Loader2} spin>جاري الحجز...</IconText>:<IconText icon={Check}>تأكيد الحجز وإرسال التذكرة</IconText>}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ----------------- Report Modal ----------------- */}
      {showReport && (
        <ReportModal tickets={tickets} username={username} onClose={()=>setShowReport(false)}/>
      )}
    </div>
  );
}
