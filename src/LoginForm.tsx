import React, { useState } from "react";
import { createUserWithEmailAndPassword, signInWithEmailAndPassword } from "firebase/auth";
import { ref, set, get } from "firebase/database";
import { auth, database as db } from "./firebase";
import IconText from "./IconText";
import { AlertTriangle, Eye, EyeOff, Loader2, Check, LogIn } from "lucide-react";

interface LoginFormProps {
  onLogin: (username: string, uid: string) => void;
}

const inputStyle: React.CSSProperties = {
  width: "100%", padding: "11px 14px", borderRadius: "10px",
  background: "rgba(255,255,255,0.06)", border: "1px solid rgba(148,180,193,0.2)",
  color: "#e0ecf5", fontSize: "14px", outline: "none", boxSizing: "border-box",
};
const labelStyle: React.CSSProperties = {
  fontSize: "12px", color: "#94b4c1", display: "block", marginBottom: "5px", fontWeight: "500",
};

const LoginForm: React.FC<LoginFormProps> = ({ onLogin }) => {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      if (isRegister) {
        if (!username.trim()) { setError("يرجى إدخال اسم المستخدم"); setLoading(false); return; }
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await set(ref(db, "users/" + cred.user.uid), { username, email });
        onLogin(username, cred.user.uid);
      } else {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        const snap = await get(ref(db, "users/" + cred.user.uid));
        const name = snap.exists() ? snap.val().username : email.split("@")[0];
        onLogin(name, cred.user.uid);
      }
    } catch (err: any) {
      switch (err.code) {
        case "auth/email-already-in-use":
          setError("البريد الإلكتروني مستخدم من قبل.");
          break;

        case "auth/invalid-credential":
          setError("البريد الإلكتروني أو كلمة المرور غير صحيحة.");
          break;

        case "auth/user-not-found":
          setError("لا يوجد حساب بهذا البريد.");
          break;

        case "auth/wrong-password":
          setError("كلمة المرور غير صحيحة.");
          break;

        case "auth/weak-password":
          setError("كلمة المرور يجب أن تكون 6 أحرف على الأقل.");
          break;

        case "auth/invalid-email":
          setError("صيغة البريد الإلكتروني غير صحيحة.");
          break;

        case "auth/too-many-requests":
          setError("تمت محاولات كثيرة، حاول لاحقاً.");
          break;

        default:
          setError("حدث خطأ غير متوقع.");
          console.error(err);
     }
   }
    setLoading(false);
  };

  const ICONS = {
    logo: "Imges/logo.png",
  };

  return (
    <div dir="rtl" style={{
      minHeight: "100vh",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontFamily: "'Segoe UI','Arial',sans-serif",
      position: "relative", overflow: "hidden",
    }}>
      
      {/* ----------------- Background ----------------- */}
      <div style={{
        position: "fixed",
        inset: 0,
        backgroundImage: "url('Imges/Train_Background.jpg')",
        backgroundSize: "cover",
        backgroundPosition: "center",
        zIndex: -2
      }} />

      {/* ----------------- Color Layer ----------------- */}
      <div style={{
        position: "fixed",
        inset: 0,
        background: "rgba(13, 31, 60, 0.75)",
        zIndex: -1
      }} />

      {/* ----------------- Logo ----------------- */}
      <div style={{ 
        position: "absolute", 
        top: "20px", 
        right: "20px", 
        zIndex: 10 
      }}>
        <img
          src={ICONS.logo}
          alt="logo"
          style={{ width: "300px", height: "auto", objectFit: "contain" }}
        />
      </div>

      {/* ----------------- Card (صندوق تسجيل الدخول) ----------------- */}
      <div style={{
        background: "rgba(255,255,255,0.04)", backdropFilter: "blur(20px)",
        border: "1px solid rgba(148,180,193,0.18)", borderRadius: "22px",
        padding: "40px 36px", width: "420px", maxWidth: "92vw",
        boxShadow: "0 30px 70px rgba(0,0,0,0.45)",
        position: "relative", 
        zIndex: 1
      }}>
        {/* ----------------- Header ----------------- */}
        <div style={{ textAlign: "center", marginBottom: "24px" }}>
          <div style={{ fontSize: "32px", marginBottom: "8px" }}>{isRegister ? "" : ""}</div>
          <h2 style={{ margin: 0, fontSize: "22px", fontWeight: "700", color: "#fff" }}>
            {isRegister ? "إنشاء حساب جديد" : "مرحباً بك"}
          </h2>
          <p style={{ margin: "6px 0 0", color: "#6a90a8", fontSize: "13px" }}>
            {isRegister ? "أنشئ حسابك للبدء بالرحلة" : "سجّل دخولك لمتابعة رحلتك"}
          </p>
        </div>

        {/* ----------------- Toggle tabs ----------------- */}
        <div style={{
          display: "flex", background: "rgba(255,255,255,0.05)",
          borderRadius: "12px", padding: "4px", marginBottom: "24px",
        }}>
          {[{ label: "تسجيل الدخول", val: false }, { label: "حساب جديد", val: true }].map((tab) => (
            <button key={String(tab.val)}
              onClick={() => { setIsRegister(tab.val); setError(""); }}
              style={{
                flex: 1, padding: "9px", borderRadius: "9px", border: "none", cursor: "pointer",
                background: isRegister === tab.val
                  ? "linear-gradient(135deg,#1a5f8a,#1d8fc4)" : "transparent",
                color: isRegister === tab.val ? "#fff" : "#6a90a8",
                fontWeight: isRegister === tab.val ? "700" : "400",
                fontSize: "13px", transition: "all 0.2s",
                boxShadow: isRegister === tab.val ? "0 4px 12px rgba(29,143,196,0.3)" : "none",
              }}>{tab.label}</button>
          ))}
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {error && (
            <div style={{
              background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.25)",
              borderRadius: "10px", padding: "10px 14px",
              color: "#fca5a5", fontSize: "13px", textAlign: "center",
            }}><IconText icon={AlertTriangle} size={16}>{error}</IconText></div>
          )}

          {isRegister && (
            <div>
              <label style={labelStyle}>اسم المستخدم</label>
              <input type="text" value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="أدخل اسمك" required style={inputStyle} />
            </div>
          )}

          <div>
            <label style={labelStyle}>البريد الإلكتروني</label>
            <input type="email" value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="example@email.com" required style={inputStyle} />
          </div>

          <div>
            <label style={labelStyle}>كلمة المرور</label>
            <div style={{ position: "relative" }}>
              <input
                type={showPass ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isRegister ? "٦ أحرف على الأقل" : "كلمة المرور"}
                required
                style={{ ...inputStyle, paddingLeft: "40px" }}
              />
              <button type="button" onClick={() => setShowPass(!showPass)} style={{
                position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)",
                background: "none", border: "none", color: "#6a90a8",
                cursor: "pointer", padding: 0, display: "flex",
              }}>{showPass ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
            </div>
          </div>

          <button type="submit" disabled={loading} style={{
            marginTop: "6px",
            background: loading ? "rgba(29,143,196,0.4)" : "linear-gradient(135deg,#1a5f8a,#1d8fc4)",
            border: "none", borderRadius: "12px", padding: "13px",
            color: "#fff", fontWeight: "700", fontSize: "15px",
            cursor: loading ? "not-allowed" : "pointer",
            boxShadow: loading ? "none" : "0 6px 20px rgba(29,143,196,0.4)",
            display: "flex", alignItems: "center", justifyContent: "center", gap: "8px",
            transition: "all 0.2s",
          }}>
            {loading ? <IconText icon={Loader2} spin>جاري التحقق...</IconText> : isRegister ? <IconText icon={Check}>إنشاء الحساب</IconText> : <IconText icon={LogIn}>تسجيل الدخول</IconText>}
          </button>
        </form>

        <p style={{ textAlign: "center", marginTop: "18px", fontSize: "12px", color: "#4a6a7a" }}>
          نظام إدارة حجوزات القطارات · رحال
        </p>
      </div>
    </div>
  );
};

export default LoginForm;