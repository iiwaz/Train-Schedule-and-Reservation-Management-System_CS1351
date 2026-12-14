import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const mock = {
 'firebase/app': 'export const initializeApp = () => ({});',
 'firebase/auth': `export const getAuth=()=>({});
 export const signInWithEmailAndPassword=async(a,email,pw)=>{if(email==='qa@example.invalid'&&pw==='phase3-demo-password')return {user:{uid:'qa-user'}};throw Object.assign(new Error('Invalid credential'),{code:'auth/invalid-credential'});};
 export const createUserWithEmailAndPassword=async()=>{throw Object.assign(new Error('Test account only'),{code:'auth/invalid-credential'});};
 export const signOut=async()=>{};`,
 'firebase/database': `
 const db=window.__phase3Db;
 export const getDatabase=()=>({});
 export const ref=(_,path)=>({path});
 export const get=async(r)=>db.snapshot(r.path);
 export const set=async(r,val)=>db.write(r.path,val);
 export const push=(r,val)=>{const child={path:r.path+'/test-'+(++db.seq)};if(arguments.length===2)db.write(child.path,val);return child;};
 export const update=async(r,val)=>db.write(r.path,{...db.read(r.path),...val});
 export const runTransaction=async(r,fn)=>{const next=fn(db.read(r.path));if(next===undefined)return {committed:false,snapshot:db.snapshot(r.path)};db.write(r.path,next);return {committed:true,snapshot:db.snapshot(r.path)};};
 export const onValue=(r,cb)=>db.subscribe(r.path,cb);
 `.replace("if(arguments.length===2)","if(val!==undefined)"),
 './ticketUtils': 'export const sendTicketEmail=async()=>{}; export const printTicket=()=>{};'
};
export default defineConfig({plugins:[{name:'phase3-test-services-only',enforce:'pre',resolveId(id){if(Object.hasOwn(mock,id))return '\0phase3:'+id;},load(id){if(id.startsWith('\0phase3:'))return mock[id.slice(8)];}},react()],server:{host:'127.0.0.1',port:5173,strictPort:true},define:{'import.meta.env.VITE_ENC_SECRET':JSON.stringify('synthetic-phase3-test-only')}});
