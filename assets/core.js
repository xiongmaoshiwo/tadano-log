export const MAX_BODY=1000, MAX_IMAGE_SIZE=5*1024*1024;
const MAX_TAGS=10;
export function normalizeTags(value){
  const pieces=String(value??"").normalize("NFC").split(/[\s,、]+/u);
  const tags=[];
  for(const piece of pieces){
    if(!piece)continue;
    const tag=piece.replace(/^#+/,"").trim();
    if(!tag)continue;
    if(!/^[\p{L}\p{N}_-]{1,30}$/u.test(tag))throw new Error("タグは30文字までの文字・数字・_・-で入力してください。");
    if(!tags.includes(tag)) tags.push(tag);
  }
  if(tags.length>MAX_TAGS)throw new Error("タグは最大10個まで設定できます。");
  return tags;
}
export function normalizeTag(value){
  const tags=normalizeTags(value);
  if(tags.length!==1)throw new Error("タグは1個ずつ登録してください。");
  return tags[0];
}
export function safeUrl(value,{image=false,demo=false}={}){
  const raw=String(value??"").trim();
  if(!raw)return null;
  if(image&&demo&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(raw))return raw;
  if(raw.length>2048)throw new Error("URLは2048文字以内にしてください。");
  let url;
  try{url=new URL(raw);}catch{throw new Error("正しいURLを入力してください。");}
  if(url.username||url.password||!(image?url.protocol==="https:":["https:","http:"].includes(url.protocol)))throw new Error(image?"画像URLはHTTPSを使用してください。":"リンクURLはHTTPまたはHTTPSを使用してください。");
  return url.href;
}
// The public timeline uses an optional editorial timestamp, not the immutable audit time.
export function postTime(post){return post.timeline_at??post.posted_at??post.created_at;}
export function tokyoDateTimeInput(iso=new Date()){
  const date=new Date(iso);
  if(!Number.isFinite(date.getTime()))return "";
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date);
  const v=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return `${v.year.padStart(4,"0")}-${v.month}-${v.day}T${v.hour}:${v.minute}`;
}
export function parseTokyoDateTime(value){
  const input=String(value??"");
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input))throw new Error("投稿日時を入力してください。");
  const date=new Date(input+":00+09:00");
  if(!Number.isFinite(date.getTime())||tokyoDateTimeInput(date)!==input)throw new Error("正しい投稿日時を入力してください。");
  return date.toISOString();
}
// Convert only safe HTTP(S) links to anchors; keep the rest as literal text.
export function bodyLinkParts(body){
  const source=String(body??""),parts=[];
  let cursor=0;
  for(const match of source.matchAll(/https?:\/\/[^\s<>"'「」『』【】（）]+/gu)){
    const raw=match[0];let url=raw.replace(/[.,!?;:、。！？]+$/u,"");
    while(url.endsWith(")")&&(url.match(/\)/g)||[]).length>(url.match(/\(/g)||[]).length)url=url.slice(0,-1);
    let href;try{href=safeUrl(url);}catch{continue;}
    if(!href)continue;
    if(match.index>cursor)parts.push({text:source.slice(cursor,match.index)});
    parts.push({text:url,href});
    cursor=match.index+url.length;
  }
  if(cursor<source.length)parts.push({text:source.slice(cursor)});
  return parts;
}
export function validatePost(input,{demo=false}={}){
  const body=String(input.body??"").trim();
  if(!body||body.length>MAX_BODY)throw new Error("本文は1〜1000文字で入力してください。");
  const post={body,tags:normalizeTags(input.tags),image_url:safeUrl(input.image_url,{image:true,demo}),link_url:safeUrl(input.link_url)};
  if(input.posted_at!==undefined){
    const date=new Date(input.posted_at);
    if(!input.posted_at||!Number.isFinite(date.getTime()))throw new Error("正しい投稿日時を入力してください。");
    post.posted_at=date.toISOString();
  }
  return post;
}
export function validateImage(file){
  if(!file)return null;
  const extensions={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif"};
  if(!extensions[file.type])throw new Error("画像はJPEG・PNG・WebP・GIFに対応しています。");
  if(file.size>MAX_IMAGE_SIZE||file.size===0)throw new Error("画像は5MB以下にしてください。");
  return extensions[file.type];
}
export function sortPosts(a,b){return new Date(postTime(b)).getTime()-new Date(postTime(a)).getTime()||b.id.localeCompare(a.id);}
export function filterPosts(posts,{tag="",query="",page=1,size=10}={}){
  const q=query.toLocaleLowerCase();
  const items=posts.filter(p=>(!tag||p.tags.includes(tag))&&(!q||p.body.toLocaleLowerCase().includes(q))).sort(sortPosts);
  return {items:items.slice((page-1)*size,page*size),count:items.length};
}
const storageKey="tadano-log-demo-v1";
const makeId=()=>globalThis.crypto?.randomUUID?.()??`demo-${Date.now()}-${Math.random().toString(36).slice(2)}`;
function sampleData(){
  const now=Date.now();
  const sample=(offset,body,tags)=>{const time=new Date(now-offset*3600000).toISOString();return {id:makeId(),body,tags,created_at:time,updated_at:time,image_url:null,image_path:null,link_url:null};};
  return {posts:[
    sample(0,"ここから、日々の小さな記録を残していく。いつか読み返すのが楽しみ。",["日常"]),
    sample(5,"勉強したことや試したことを、短いログにまとめてみる。",["技術","AI"]),
    sample(27,"今日は少し立ち止まって、植物を観察する時間を。",["植物"])
  ],logs:[]};
}
export function createDemoStore(storage){
  function read(){
    const saved=storage.getItem(storageKey);
    const data=saved?JSON.parse(saved):sampleData();
    // 旧版の投稿は維持したまま、そのタグを初回だけ登録済みタグへ移行。
    if(!Array.isArray(data.catalog)){data.catalog=[...new Set(data.posts.flatMap(p=>p.tags??[]))];write(data);}
    return data;
  }
  function write(data){try{storage.setItem(storageKey,JSON.stringify(data));}catch{throw new Error("ブラウザの保存容量を超えました。画像を小さくするか、不要なデータを削除してください。");}}
  const record=(data,op,post,before=null)=>{data.logs.unshift({id:makeId(),operation:op,created_at:new Date().toISOString(),post_id:post.id,body:post.body,before_body:before?.body??null});};
  return {
    supportsPostTime:true,
    async list(options){return filterPosts(read().posts,options);},
    async tags(){return [...new Set(read().posts.flatMap(p=>p.tags))].sort((a,b)=>a.localeCompare(b,"ja"));},
    async catalog(){return [...read().catalog].sort((a,b)=>a.localeCompare(b,"ja"));},
    async addTag(value){const tag=normalizeTag(value),data=read();if(!data.catalog.includes(tag)){data.catalog.push(tag);write(data);}return tag;},
    async removeTag(value){const tag=normalizeTag(value),data=read();data.catalog=data.catalog.filter(t=>t!==tag);write(data);},
    async create(post){const data=read(),time=new Date().toISOString(),p={...post,id:makeId(),created_at:time,updated_at:time};data.posts.push(p);record(data,"INSERT",p);write(data);return p;},
    async update(id,post){const data=read(),index=data.posts.findIndex(p=>p.id===id);if(index<0)throw new Error("投稿が見つかりません。");const before=data.posts[index],p={...before,...post,updated_at:new Date().toISOString()};data.posts[index]=p;record(data,"UPDATE",p,before);write(data);return p;},
    async remove(id){const data=read(),p=data.posts.find(p=>p.id===id);if(!p)throw new Error("投稿が見つかりません。");data.posts=data.posts.filter(p=>p.id!==id);record(data,"DELETE",p);write(data);},
    async logs(){return read().logs.slice(0,100);},
    async upload(file){validateImage(file);const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error("画像の読み取りに失敗しました。"));reader.readAsDataURL(file);});return {url,path:null};}
  };
}
export async function createSupabaseStore(config){
  const {createClient}=await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
  const client=createClient(config.supabaseUrl,config.supabaseKey,{auth:{flowType:"implicit",detectSessionInUrl:true}});
  const unwrap=({data,error})=>{if(error)throw new Error(error.message);return data;};
  // Compatibility with older deployments before migration_003 is applied.
  const {error:probeError}=await client.from("posts").select("timeline_at").limit(0);
  const supportsPostTime=!probeError;
  if(probeError&&!(["42703","PGRST204"].includes(probeError.code)&&probeError.message.includes("timeline_at")))throw new Error(probeError.message);
  const columns="id,body,tags,image_url,image_path,link_url,created_at,updated_at"+(supportsPostTime?",posted_at,timeline_at":"");
  const orderColumn=supportsPostTime?"timeline_at":"created_at";
  return {
    client,supportsPostTime,
    async isAdmin(){return !!unwrap(await client.rpc("is_log_admin"));},
    async list({tag,query,page,size}){
      let builder=client.from("posts").select(columns,{count:"exact"}).order(orderColumn,{ascending:false}).order("id",{ascending:false});
      if(tag)builder=builder.contains("tags",[tag]);
      if(query)builder=builder.ilike("body","%"+query.replace(/[\\%_]/g,"\\$&")+"%");
      const result=await builder.range((page-1)*size,page*size-1);
      return {items:unwrap(result),count:result.count??0};
    },
    async tags(){return unwrap(await client.rpc("list_log_tags")).map(row=>row.tag);},
    async catalog(){return unwrap(await client.from("log_tags").select("tag").order("tag")).map(row=>row.tag);},
    async addTag(value){const tag=normalizeTag(value);const result=await client.from("log_tags").insert({tag});if(result.error&&result.error.code!=="23505")unwrap(result);return tag;},
    async removeTag(value){const tag=normalizeTag(value);unwrap(await client.from("log_tags").delete().eq("tag",tag));},
    async create(post){return unwrap(await client.from("posts").insert(post).select(columns).single());},
    async update(id,post){return unwrap(await client.from("posts").update(post).eq("id",id).select(columns).single());},
    async remove(id){unwrap(await client.from("posts").delete().eq("id",id).select("id").single());},
    async logs(){return unwrap(await client.from("post_logs").select("id,operation,created_at,post_id,body,before_body").order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100));},
    async upload(file){
      const ext=validateImage(file);
      const path=`${crypto.randomUUID()}.${ext}`;
      unwrap(await client.storage.from("post-images").upload(path,file,{contentType:file.type,upsert:false}));
      return {url:client.storage.from("post-images").getPublicUrl(path).data.publicUrl,path};
    }
  };
}

// Never store or log a password. Supabase Auth handles password hashing and verification.
export function validateNewPassword(password,confirmation){
  if(typeof password!=="string"||[...password].length<12)throw new Error("パスワードは12文字以上にしてください。");
  if(new TextEncoder().encode(password).length>72)throw new Error("パスワードが長すぎます。72バイト以内にしてください。");
  if(password!==confirmation)throw new Error("確認用のパスワードが一致していません。");
  return password;
}
