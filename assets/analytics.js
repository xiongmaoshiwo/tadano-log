// Anonymous daily tokens; no names, email, IP, device fingerprint or referrer collected.
export const OWNER_KEY = "yama-log-analytics-owner";
export const OPTOUT_KEY = "yama-log-analytics-optout";
export const DAILY_KEY = "yama-log-analytics-daily";
export function tokyoDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  const p = Object.fromEntries(parts.map(e=>[e.type,e.value]));
  return p.year+"-"+p.month+"-"+p.day;
}
export function getDailyVisitor(storage, randomId, day=tokyoDay()) {
  const existing=JSON.parse(storage.getItem(DAILY_KEY)||"null");
  if(existing?.day===day && typeof existing.id==="string")return existing.id;
  const id=randomId();
  storage.setItem(DAILY_KEY,JSON.stringify({day,id}));
  return id;
}
export function excluded(storage){
  try{return storage.getItem(OWNER_KEY)==="1" || storage.getItem(OPTOUT_KEY)==="1";}catch{return true;}
}
export async function markOwner(store,storage){
  // Call only after the authenticated DB admin check succeeded.
  try {
    storage.setItem(OWNER_KEY,"1");
    const daily=JSON.parse(storage.getItem(DAILY_KEY)||"null");
    if(daily?.day===tokyoDay() && daily.id){
      const result=await store.client.rpc("exclude_my_log_views",{p_visitor:daily.id});
      if(result?.error)return;
    }
    storage.removeItem(DAILY_KEY);
  }catch{/* private analytics must never break login */}
}
export function segmentVisible(rect, viewportHeight, viewportWidth){
  const y=Math.max(0,Math.min(rect.bottom,viewportHeight)-Math.max(rect.top,0));
  const x=Math.max(0,Math.min(rect.right,viewportWidth)-Math.max(rect.left,0));
  return y>=Math.min(80,rect.height) && x>=Math.min(60,rect.width) && x>0 && y>0;
}
export async function startPublicAnalytics(store,storage,doc=document,win=window){
  // No demo/local tracking, and always fail closed on storage/session errors.
  const privacy=doc.getElementById("analytics-privacy"), opt=doc.getElementById("analytics-optout");
  if(!privacy||!opt)return;
  privacy.hidden=false;
  try{
    opt.checked=excluded(storage);
    if(storage.getItem(OWNER_KEY)==="1")opt.disabled=true;
    opt.addEventListener("change",()=>{
      try{if(opt.checked)storage.setItem(OPTOUT_KEY,"1");else storage.removeItem(OPTOUT_KEY);}catch{}
    });
    const {data,error}=await store.client.auth.getSession();
    if(error)return;
    if(data.session && await store.isAdmin()){
      await markOwner(store,storage);
      opt.checked=true;opt.disabled=true;return;
    }
    if(excluded(storage))return;
    if(!win.crypto?.randomUUID)return;
    const visit=win.crypto.randomUUID();
    let day=tokyoDay(), visitor=getDailyVisitor(storage,()=>win.crypto.randomUUID(),day);
    let paged=false,disabled=false,busy=false;
    const seen=new Set(),began=new Map();
    let visibleSince=null;
    const clear=()=>{visibleSince=null;began.clear();};
    const record=async(post=null)=>{
      if(excluded(storage)||disabled)return false;
      const args={p_visitor:visitor,p_visit:visit,p_post:post};
      const {error}=await store.client.rpc("record_log_view",args);
      if(error){disabled=true;return false;}
      return true;
    };
    const check=async()=>{
      if(busy||disabled||excluded(storage)||doc.hidden){clear();return;}
      busy=true;
      try{
        const now=win.performance.now();
        const current=tokyoDay();
        if(current!==day){day=current;visitor=getDailyVisitor(storage,()=>win.crypto.randomUUID(),day);paged=false;seen.clear();clear();}
        if(visibleSince===null)visibleSince=now;
        if(!paged && now-visibleSince>=1000){paged=await record();if(!paged)return;}
        if(!paged)return;
        for(const el of doc.querySelectorAll("#feed .post[data-post-id]")){
          const id=el.dataset.postId;
          if(seen.has(id))continue;
          if(!segmentVisible(el.getBoundingClientRect(),win.innerHeight,win.innerWidth)){began.delete(id);continue;}
          if(!began.has(id)){began.set(id,now);continue;}
          if(now-began.get(id)>=1000){
            seen.add(id);began.delete(id);
            if(!await record(id))break;
          }
        }
      }catch{disabled=true;}finally{busy=false;}
    };
    const timer=win.setInterval(()=>{if(disabled||excluded(storage)){win.clearInterval(timer);return;}void check();},250);
    doc.addEventListener("visibilitychange",clear);
    win.addEventListener("pagehide",()=>{clear();},{passive:true});
  }catch{/* analytics never interrupts rendering */}
}
