import {MAX_BODY,normalizeTag,validatePost,validateImage,safeUrl,createDemoStore,createSupabaseStore,postTime,tokyoDateTimeInput,parseTokyoDateTime,bodyLinkParts,validateNewPassword} from "./core.js?v=20261227-6";
import {startPublicAnalytics,markOwner,OWNER_KEY} from "./analytics.js?v=20261227-6";
const $=id=>document.getElementById(id);
const config=window.LOG_CONFIG??{};
const adminView=document.body.dataset.view==="admin";
const local=["localhost","127.0.0.1","[::1]"].includes(location.hostname);
const configured=!!(config.supabaseUrl&&config.supabaseKey);
const demo=local&&config.demoEnabled===true&&(!configured||new URLSearchParams(location.search).get("demo")==="1");
const size=Math.max(1,Math.min(50,Number(config.pageSize)||10));
const allowedQuery=new URLSearchParams(location.search);
const state={tag:allowedQuery.get("tag")??"",query:allowedQuery.get("q")??"",page:Math.max(1,Math.floor(Number(allowedQuery.get("page"))||1)),count:0,tags:[],catalog:[],selectedTags:[],editing:null,authorized:false};
let store, revision=0, busy=false, tagBusy=false, timeMode="now";
function element(name,cls,text){const e=document.createElement(name);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function message(text="",error=false){$("status").textContent=text;$("status").classList.toggle("error",error);}
function formError(text=""){const e=$("form-error");e.textContent=text;e.hidden=!text;}
function dateLabel(iso){
  const date=new Date(iso);if(Number.isNaN(date.getTime()))return "日時不明";
  const tz="Asia/Tokyo",year=new Intl.DateTimeFormat("ja-JP",{timeZone:tz,year:"numeric"});
  const stamp=new Intl.DateTimeFormat("ja-JP",{timeZone:tz,month:"long",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(date);
  return year.format(date)+stamp;
}
function safeDisplayUrl(value,options){try{return safeUrl(value,options);}catch{return null;}}
function updateLocation(){const url=new URL(location.href);for(const [key,value] of [["tag",state.tag],["q",state.query],["page",state.page>1?String(state.page):""]]){if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);}history.replaceState(null,"",url);}
function makeButton(text,cls,onClick){const button=element("button",cls,text);button.type="button";button.addEventListener("click",onClick);return button;}
function pickTag(tag){state.tag=state.tag===tag?"":tag;state.page=1;refresh();}
function renderTags(){
  const root=$("tags");root.replaceChildren();
  for(const tag of ["",...new Set([...state.tags,...(state.tag?[state.tag]:[])])]){
    const button=makeButton(tag?"#"+tag:"すべて","tag"+(state.tag===tag?" active":""),()=>pickTag(tag));button.setAttribute("aria-pressed",String(state.tag===tag));root.append(button);
  }
}
function renderPost(post){
  const article=element("article","post");article.dataset.postId=post.id;
  const header=element("div","post-head"),dateWrap=element("div");
  const time=postTime(post);const date=element("time","post-date",dateLabel(time));date.dateTime=time;dateWrap.append(date);
  header.append(dateWrap);
  if(adminView&&state.authorized){
    const actions=element("div","post-actions");
    actions.append(makeButton("編集","text-button",()=>startEdit(post)),makeButton("削除","text-button danger",()=>deletePost(post)));header.append(actions);
  }
  article.append(header);
  const image=safeDisplayUrl(post.image_url,{image:true,demo});
  if(image){
    const img=element("img","post-image");img.src=image;img.alt="添付画像";img.loading="lazy";img.referrerPolicy="no-referrer";
    img.addEventListener("error",()=>img.replaceWith(element("p","status","画像を読み込めませんでした。")),{once:true});article.append(img);
  }
  const body=element("p","post-body");
  for(const part of bodyLinkParts(post.body)){
    if(part.href){const a=element("a","",part.text);a.href=part.href;a.target="_blank";a.rel="noopener noreferrer";body.append(a);}
    else body.append(document.createTextNode(part.text));
  }
  article.append(body);
  const link=safeDisplayUrl(post.link_url,{});
  if(link){
    const a=element("a","post-link",link);a.href=link;a.target="_blank";a.rel="noopener noreferrer";article.append(a);
  }
  if(post.tags?.length){const tags=element("div","post-tags");for(const tag of post.tags)tags.append(makeButton("#"+tag,"post-tag",()=>pickTag(tag)));article.append(tags);}
  return article;
}
function renderPagination(){
  const nav=$("pagination");nav.replaceChildren();
  const pages=Math.max(1,Math.ceil(state.count/size));nav.hidden=pages<=1;
  if(pages<=1)return;
  const go=page=>{state.page=page;refresh();document.querySelector(".timeline-section").scrollIntoView({block:"start"});};
  const prev=makeButton("← 前のページ","secondary",()=>go(state.page-1));prev.disabled=state.page<=1;
  const next=makeButton("次のページ →","secondary",()=>go(state.page+1));next.disabled=state.page>=pages;
  nav.append(prev,element("span","",`${state.page} / ${pages}`),next);
}
async function refresh(){
  if(!store)return;
  const token=++revision;
  message("読み込み中…");
  try{
    const [result,tags]=await Promise.all([store.list({tag:state.tag,query:state.query,page:state.page,size}),store.tags()]);
    if(token!==revision)return;
    state.count=result.count;state.tags=tags;
    const last=Math.max(1,Math.ceil(state.count/size));
    if(state.page>last){state.page=last;return refresh();}
    const root=$("feed");root.replaceChildren(...result.items.map(renderPost));$("result-count").textContent=`${state.count}件`;
    message(state.count===0?"該当するログはありません。":"");renderTags();renderPagination();updateLocation();
  }catch(error){
    if(token!==revision)return;
    $("feed").replaceChildren();$("pagination").hidden=true;$("result-count").textContent="";
    message("読み込めませんでした。再読み込みしてください。 "+error.message,true);
  }
}
function setupSearch(){
  $("search").value=state.query;
  if($("search-toggle")){
    const toggle=$("search-toggle"),form=$("search-form");
    const setSearch=open=>{form.hidden=!open;toggle.setAttribute("aria-expanded",String(open));};
    setSearch(Boolean(state.query));
    toggle.addEventListener("click",()=>{setSearch(form.hidden);if(!form.hidden)$("search").focus();});
  }
  $("search-form").addEventListener("submit",e=>{e.preventDefault();state.query=$("search").value.trim().slice(0,100);state.page=1;refresh();});
  $("search").addEventListener("search",()=>{if(!$("search").value){state.query="";state.page=1;refresh();}});
}
function updateCount(){$("character-count").textContent=`${$("body").value.length} / ${MAX_BODY}`;}
function tagFeedback(text="",error=false){const el=$("tag-feedback");el.textContent=text;el.classList.toggle("error",error);}
function toggleSelectedTag(tag){
  if(busy||tagBusy)return;
  if(state.selectedTags.includes(tag))state.selectedTags=state.selectedTags.filter(t=>t!==tag);
  else if(state.selectedTags.length<10)state.selectedTags.push(tag);
  else {tagFeedback("1件の投稿には最大10個まで付けられます。",true);return;}
  tagFeedback();renderTagPicker();
}
function renderTagPicker(){
  const list=$("tag-picker"),catalog=$("tag-catalog");
  const choices=[...new Set([...state.catalog,...state.selectedTags])];
  list.replaceChildren();catalog.replaceChildren();
  $("tag-empty").hidden=choices.length>0;$("tag-selected-count").textContent=state.selectedTags.length+" / 10";
  for(const tag of choices){
    const selected=state.selectedTags.includes(tag),historic=!state.catalog.includes(tag);
    const button=makeButton("#"+tag,"tag"+(selected?" active":"")+(historic?" historic":""),()=>toggleSelectedTag(tag));
    button.setAttribute("aria-pressed",String(selected));
    if(historic)button.title="過去の投稿に付いていたタグ（未登録）";
    button.disabled=busy||tagBusy;list.append(button);
  }
  for(const tag of state.catalog){
    const row=element("div","catalog-row"),del=makeButton("削除","text-button danger",()=>removeRegisteredTag(tag));
    del.setAttribute("aria-label","#"+tag+" の登録を削除");del.disabled=busy||tagBusy;
    row.append(element("span","","#"+tag),del);catalog.append(row);
  }
  if(!state.catalog.length)catalog.append(element("p","small muted","登録済みのタグはありません。"));
  $("register-tag").disabled=busy||tagBusy;$("tag-input").disabled=busy||tagBusy;
}
async function refreshCatalog(){
  try{state.catalog=await store.catalog();renderTagPicker();}
  catch(error){tagFeedback("タグ一覧を取得できませんでした。 "+error.message,true);}
}
async function registerTag(){
  if(!state.authorized||busy||tagBusy)return;
  let tag;
  try{tag=normalizeTag($("tag-input").value);}catch(error){tagFeedback(error.message,true);return;}
  tagBusy=true;renderTagPicker();
  try{
    await store.addTag(tag);
    if(!state.catalog.includes(tag))state.catalog.push(tag);
    state.catalog.sort((a,b)=>a.localeCompare(b,"ja"));
    $("tag-input").value="";
    if(!state.selectedTags.includes(tag)&&state.selectedTags.length<10)state.selectedTags.push(tag);
    tagFeedback("#"+tag+" を登録しました。");
  }catch(error){tagFeedback("登録できませんでした。 "+error.message,true);}
  finally{tagBusy=false;renderTagPicker();}
}
async function removeRegisteredTag(tag){
  if(!state.authorized||busy||tagBusy)return;
  if(!confirm("#"+tag+" を登録済みタグから削除しますか？ 過去の投稿に付けたタグは残ります。"))return;
  tagBusy=true;renderTagPicker();
  try{
    await store.removeTag(tag);state.catalog=state.catalog.filter(t=>t!==tag);state.selectedTags=state.selectedTags.filter(t=>t!==tag);
    tagFeedback("#"+tag+" の登録を削除しました。");
  }catch(error){tagFeedback("削除できませんでした。 "+error.message,true);}
  finally{tagBusy=false;renderTagPicker();}
}
function updateTimeControls(){
  const available=store.supportsPostTime;
  $("post-time").disabled=!available||busy;
  $("now-time").disabled=!available||busy;
  $("time-help").textContent=available?"指定した日時の新しい順に表示します。":"日時変更はデータベースの更新後に利用できます。";
}
function setNow(){timeMode="now";$("post-time").value=tokyoDateTimeInput();}
function startEdit(post){
  if(busy)return;
  state.editing=post;timeMode="original";$("post-time").value=tokyoDateTimeInput(postTime(post));
  $("composer-title").textContent="ログを編集";$("submit-post").textContent="変更を保存";$("cancel-edit").hidden=false;
  $("body").value=post.body;$("tag-input").value="";state.selectedTags=[...post.tags];tagFeedback();renderTagPicker();
  $("image-url").value=post.image_url?.startsWith("data:")?"":post.image_url??"";
  $("link-url").value=post.link_url??"";$("image-file").value="";$("remove-image-field").hidden=!post.image_url;$("remove-image").checked=false;
  $("attachments").open=Boolean(post.image_url);
  updateCount();formError();document.querySelector(".composer").scrollIntoView({block:"start"});$("body").focus();
}
function resetComposer(){
  state.editing=null;state.selectedTags=[];$("post-form").reset();setNow();tagFeedback();renderTagPicker();$("composer-title").textContent="新しいログ";$("submit-post").textContent="投稿する";$("cancel-edit").hidden=true;$("attachments").open=false;$("remove-image-field").hidden=true;updateCount();formError();
}
function setBusy(value){busy=value;$("submit-post").disabled=value;$("cancel-edit").disabled=value;updateTimeControls();renderTagPicker();}
async function submitPost(e){
  e.preventDefault();if(busy||tagBusy||!state.authorized)return;
  formError();setBusy(true);
  try{
    const existing=state.editing, file=$("image-file").files[0];
    let imageUrl=$("image-url").value.trim();
    // Keep a local demo upload if editing without replacing it.
    if(demo&&existing?.image_url?.startsWith("data:")&&!imageUrl&&!file&&!$("remove-image").checked)imageUrl=existing.image_url;
    if($("remove-image").checked)imageUrl="";
    let posted_at;
    if(store.supportsPostTime){
      if(timeMode==="now")posted_at=new Date().toISOString();
      else if(timeMode==="custom")posted_at=parseTokyoDateTime($("post-time").value);
    }
    let post=validatePost({body:$("body").value,tags:state.selectedTags.join(" "),image_url:imageUrl,link_url:$("link-url").value,posted_at},{demo});
    post.image_path=existing?.image_url===post.image_url?existing.image_path??null:null;
    if(file){validateImage(file);const upload=await store.upload(file);post.image_url=upload.url;post.image_path=upload.path;}
    if(existing)await store.update(existing.id,post);else await store.create(post);
    resetComposer();state.page=1;state.tag="";state.query="";$("search").value="";await refresh();if(!$("logs-panel").hidden)await refreshLogs();
  }catch(error){formError(error.message);}finally{setBusy(false);}
}
async function deletePost(post){
  if(busy||!state.authorized||!confirm("このログを削除しますか？ 公開画面から削除され、管理者の操作履歴に記録されます。"))return;
  setBusy(true);
  try{await store.remove(post.id);if(state.editing?.id===post.id)resetComposer();await refresh();if(!$("logs-panel").hidden)await refreshLogs();}catch(error){message("削除できませんでした。 "+error.message,true);}finally{setBusy(false);}
}
async function refreshLogs(){
  const target=$("logs-list");target.replaceChildren(element("p","muted small","読み込み中…"));
  try{
    const logs=await store.logs();target.replaceChildren();
    if(!logs.length)target.append(element("p","muted small","操作履歴はまだありません。"));
    for(const log of logs){
      const row=element("div","log-row"),title=element("strong","",({INSERT:"投稿",UPDATE:"編集",DELETE:"削除"})[log.operation]??log.operation);
      row.append(title,document.createTextNode("　"),element("time","",dateLabel(log.created_at)),element("p","",log.body));
      if(log.operation==="UPDATE"&&log.before_body!==null)row.append(element("p","","変更前："+log.before_body));
      target.append(row);
    }
  }catch(error){target.replaceChildren(element("p","error",error.message));}
}
let analyticsRevision=0;
const analyticsNumber=value=>Number(value??0).toLocaleString("ja-JP");
async function refreshAnalytics(){
  if(!state.authorized||!$("analytics-panel").open)return;
  const token=++analyticsRevision, status=$("analytics-status"),results=$("analytics-results");
  results.hidden=true;status.textContent="読み込み中…";
  if(demo){status.textContent="ローカルデモではアクセスを集計しません。";return;}
  try{
    const days=Number($("analytics-days").value);
    const {data,error}=await store.client.rpc("get_log_analytics",{p_days:days});
    if(token!==analyticsRevision)return;
    if(error)throw error;
    const sum=data.summary;
    $("analytics-views").textContent=analyticsNumber(sum.views);
    $("analytics-visitors").textContent=analyticsNumber(sum.visitors);
    $("analytics-post-views").textContent=analyticsNumber(sum.post_views);
    $("analytics-total").textContent=analyticsNumber(sum.total_views);
    const daily=$("analytics-daily");daily.replaceChildren();
    const max=Math.max(1,...data.days.map(day=>Number(day.views)||0));
    for(const day of [...data.days].reverse()){
      const row=element("div","analytics-day"), track=element("div","analytics-track");
      const bar=element("span","analytics-bar");bar.style.width=(Math.min(100,(Number(day.views)||0)/max*100))+"%";
      track.append(bar);
      row.append(element("time","",day.day),track,element("span","analytics-day-count",analyticsNumber(day.views)+" 回"),element("span","small muted",analyticsNumber(day.visitors)+" ブラウザ"));
      daily.append(row);
    }
    const posts=$("analytics-posts");posts.replaceChildren();
    for(const post of data.posts){
      const row=element("div","analytics-post-row");
      const text=element("div","analytics-post-text");text.append(element("div","small muted",dateLabel(post.posted_at)),element("p","",post.body));
      const count=element("div","analytics-post-count");count.append(element("strong","",analyticsNumber(post.views)+" 回"),element("span","small muted","累計 "+analyticsNumber(post.total_views)));
      row.append(text,count);posts.append(row);
    }
    if(!data.posts.length)posts.append(element("p","small muted","投稿はまだありません。"));
    status.textContent="日本時間・集計開始からの記録（投稿別は最大100件）";results.hidden=false;
  }catch(error){
    if(token===analyticsRevision)status.textContent=error.code==="PGRST202"?"アクセス解析はデータベースの設定後に利用できます。":"集計を取得できませんでした。再度更新してください。";
  }
}
function showAdmin(){
  state.authorized=true;$("auth-panel").hidden=true;$("workspace").hidden=false;$("session-name").textContent=demo?"デモ管理者":"管理者";$("password-settings").hidden=demo;setNow();updateTimeControls();renderTagPicker();refreshCatalog();refresh();
}
async function authStatus(){
  if(demo){$("auth-message").textContent="ローカルデモでは実際のログインをせずに試せます。";$("login").textContent="デモ管理者として開く";$("login").hidden=false;return;}
  const {data,error}=await store.client.auth.getSession();
  if(error){$("auth-message").textContent="認証を確認できませんでした。 "+error.message;return;}
  if(!data.session){
    $("auth-message").textContent="登録したメールアドレスとパスワードでログインしてください。";
    $("password-login-form").hidden=false;$("email-recovery").hidden=false;$("auth-logout").hidden=true;return;
  }
  $("password-login-form").hidden=true;$("email-recovery").hidden=true;$("auth-logout").hidden=false;
  if(await store.isAdmin()){
    try{await markOwner(store,localStorage);}catch{}
    try{$("analytics-owner").textContent=localStorage.getItem(OWNER_KEY)==="1"?"このブラウザの閲覧は集計対象外です。別端末は一度管理者としてログインしてください。":"管理者としてログイン中の閲覧は集計対象外です。";}catch{}
    showAdmin();return;
  }
  $("auth-message").textContent="ログインしましたが、管理者権限がありません。初回セットアップ中の場合はSupabaseで管理者UUIDを登録してください。";
}
function setupAdmin(){
  $("analytics-panel").addEventListener("toggle",()=>{if($("analytics-panel").open)refreshAnalytics();});
  $("analytics-days").addEventListener("change",refreshAnalytics);
  $("analytics-refresh").addEventListener("click",refreshAnalytics);
  $("post-time").addEventListener("input",()=>{timeMode="custom";});
  $("now-time").addEventListener("click",setNow);
  setInterval(()=>{if(state.authorized&&timeMode==="now"&&!busy&&document.activeElement!==$("post-time"))$("post-time").value=tokyoDateTimeInput();},15000);
  $("body").addEventListener("input",updateCount);
  $("register-tag").addEventListener("click",registerTag);
  $("tag-input").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();registerTag();}});
  $("post-form").addEventListener("submit",submitPost);
  $("cancel-edit").addEventListener("click",resetComposer);
  $("toggle-logs").addEventListener("click",()=>{const panel=$("logs-panel");panel.hidden=!panel.hidden;$("toggle-logs").setAttribute("aria-expanded",String(!panel.hidden));if(!panel.hidden)refreshLogs();});
  $("login").addEventListener("click",()=>{if(demo)showAdmin();});
  $("password-login-form").addEventListener("submit",async event=>{
    event.preventDefault();if(demo||!store?.client)return;
    const button=$("password-login"),field=$("admin-password");
    if(button.disabled)return;
    button.disabled=true;button.textContent="ログイン中…";
    try{
      const {error}=await store.client.auth.signInWithPassword({email:$("admin-email").value.trim(),password:field.value});
      if(error)throw error;
      field.value="";
      await authStatus();
    }catch(error){
      $("auth-message").textContent=error.status===429?"ログイン試行が多すぎます。少し時間を置いて再度お試しください。":"ログインできませんでした。メールアドレスとパスワードを確認してください。初回設定は下の項目から行えます。";
    }finally{field.value="";button.disabled=false;button.textContent="ログイン";}
  });
  $("email-recovery").addEventListener("toggle",()=>{if($("email-recovery").open&&!$("recovery-email").value)$("recovery-email").value=$("admin-email").value;});
  $("password-settings-form").addEventListener("submit",async event=>{
    event.preventDefault();if(demo||!state.authorized||!store?.client)return;
    const button=$("save-password"),feedback=$("password-feedback"),first=$("new-password"),second=$("confirm-password");
    if(button.disabled)return;
    feedback.classList.remove("error");feedback.textContent="";
    let password;
    try{password=validateNewPassword(first.value,second.value);}catch(error){feedback.classList.add("error");feedback.textContent=error.message;return;}
    button.disabled=true;button.textContent="設定中…";
    try{
      if(!await store.isAdmin())throw new Error("管理者権限を確認できませんでした。");
      const {error}=await store.client.auth.updateUser({password});
      if(error)throw error;
      feedback.textContent="設定しました。次回からメールアドレスとこのパスワードでログインできます。";
    }catch(error){
      feedback.classList.add("error");
      feedback.textContent=["reauthentication_needed","reauthentication_not_valid","session_not_found"].includes(error.code)?"本人確認のため、メールリンクでログインし直してから再度お試しください。":"設定できませんでした。 "+error.message;
    }finally{password=undefined;first.value="";second.value="";button.disabled=false;button.textContent="パスワードを設定";}
  });
  $("email-login-form").addEventListener("submit",async event=>{
    event.preventDefault();if(demo||!store?.client)return;
    const email=$("recovery-email").value.trim();
    const button=$("send-login-link");if(button.disabled)return;
    button.disabled=true;button.textContent="送信中…";
    try{
      const redirect=new URL("admin.html",location.href);
      redirect.search="";redirect.hash="";
      const {error}=await store.client.auth.signInWithOtp({
        email,options:{shouldCreateUser:false,emailRedirectTo:redirect.href}
      });
      if(error)throw error;
      $("auth-message").textContent="ログインリンクを送信しました。メールを確認し、リンクが開いたブラウザでパスワード設定を行ってください。";
      button.textContent="送信済み（60秒待機）";
      setTimeout(()=>{button.disabled=false;button.textContent="ログインリンクを再送";},60000);
    }catch(error){
      $("auth-message").textContent="送信できませんでした。登録アドレスと時間を置いてから試してください。 "+error.message;
      button.disabled=false;button.textContent="ログインリンクを送信";
    }
  });
  const signOut=async()=>{try{if(!demo){const {error}=await store.client.auth.signOut();if(error)throw error;}location.href=demo&&configured?"./admin.html?demo=1":"./admin.html";}catch(error){if(state.authorized)message(error.message,true);else $("auth-message").textContent=error.message;}};
  $("logout").addEventListener("click",signOut);$("auth-logout").addEventListener("click",signOut);
}
async function init(){
  try{
    if(!configured&&!demo)throw new Error("Supabaseが未設定です。READMEの手順で設定してください。");
    if(demo){$("demo-notice").hidden=false;store=createDemoStore(localStorage);if(configured){for(const link of document.querySelectorAll('a[href="./"],a[href="./admin.html"]')){const url=new URL(link.href);url.searchParams.set("demo","1");link.href=url.href;}}}
    else store=await createSupabaseStore(config);
    setupSearch();
    if(adminView){setupAdmin();await authStatus();if(demo)window.addEventListener("storage",event=>{if(event.key==="tadano-log-demo-v1"&&state.authorized){refreshCatalog();refresh();}});}
    else{await refresh();if(demo)window.addEventListener("storage",event=>{if(event.key==="tadano-log-demo-v1")refresh();});else if(!local){try{void startPublicAnalytics(store,localStorage);}catch{}}}
  }catch(error){if(adminView)$("auth-message").textContent=error.message;else message(error.message,true);}
}
init();
