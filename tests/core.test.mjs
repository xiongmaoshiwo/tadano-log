import {test} from "node:test";
import assert from "node:assert/strict";
import {normalizeTags,safeUrl,validatePost,filterPosts,createDemoStore,validateImage} from "../assets/core.js";

test("tag normalization, duplicate removal and invalid tags",()=>{
  assert.deepEqual(normalizeTags("#AI #植物 #AI"),["AI","植物"]);
  assert.throws(()=>normalizeTags("a/b"));
  assert.throws(()=>normalizeTags(Array.from({length:11},(_,i)=>"a"+i).join(" ")));
});
test("URL protocol and credentials",()=>{
  assert.equal(safeUrl("https://example.com"),"https://example.com/");
  assert.throws(()=>safeUrl("javascript:alert(1)"));
  assert.throws(()=>safeUrl("https://name:password@example.com"));
  assert.throws(()=>safeUrl("http://example.com/a.png",{image:true}));
  assert.throws(()=>safeUrl("data:image/png;base64,YQ==",{image:true}));
  assert.equal(safeUrl("data:image/png;base64,YQ==",{image:true,demo:true}),"data:image/png;base64,YQ==");
});
test("post validation",()=>{
  assert.equal(validatePost({body:" hi ",tags:"#AI"}).body,"hi");
  assert.throws(()=>validatePost({body:"  "}));
  assert.throws(()=>validatePost({body:"a".repeat(1001)}));
});
test("image size and mime",()=>{
  assert.equal(validateImage({type:"image/png",size:8}),"png");
  assert.throws(()=>validateImage({type:"image/svg+xml",size:8}));
  assert.throws(()=>validateImage({type:"image/png",size:6*1024*1024}));
});
test("pagination + search + tags",()=>{
  const p=Array.from({length:13},(_,i)=>({id:String(i),body:i%2?"AI log":"plant",tags:i%2?["AI"]:["植物"],created_at:new Date(i*1000).toISOString()}));
  const res=filterPosts(p,{page:2,size:5});
  assert.equal(res.count,13);assert.equal(res.items.length,5);assert.equal(res.items[0].id,"7");
  assert.equal(filterPosts(p,{query:"aI",tag:"AI"}).count,6);
});
test("demo CRUD, timestamps and audit log",async()=>{
  const memory=new Map();
  const store=createDemoStore({getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)});
  const post=await store.create(validatePost({body:"first",tags:"#test"}));
  const edited=await store.update(post.id,validatePost({body:"second",tags:"#test"}));
  assert.equal(edited.created_at,post.created_at);
  assert.equal((await store.list({tag:"test"})).items[0].body,"second");
  await store.remove(post.id);
  assert.equal((await store.list({tag:"test"})).count,0);
  const logs=await store.logs();
  assert.deepEqual(logs.map(x=>x.operation),["DELETE","UPDATE","INSERT"]);
  assert.equal(logs[1].before_body,"first");
});

test("existing posts migrate to persistent reusable tag catalog; removal does not modify posts",async()=>{
  const memory=new Map();
  const time=new Date().toISOString();
  const original={id:"existing",body:"以前の記録",tags:["植物"],created_at:time,updated_at:time};
  memory.set("tadano-log-demo-v1",JSON.stringify({posts:[original],logs:[]}));
  const storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)};
  let store=createDemoStore(storage);
  assert.deepEqual(await store.catalog(),["植物"]);
  await store.addTag("#ランニング");
  await store.addTag("ランニング");
  let newPost=await store.create(validatePost({body:"今日の記録",tags:"#ランニング"}));
  store=createDemoStore(storage);
  assert.deepEqual((await store.catalog()).sort(),["ランニング","植物"].sort());
  await store.removeTag("ランニング");
  assert.deepEqual(await store.catalog(),["植物"]);
  assert.equal((await store.list({tag:"ランニング"})).items[0].id,newPost.id);
  assert.equal((await store.list({tag:"植物"})).items[0].body,"以前の記録");
  await store.addTag("ランニング");
  assert.ok((await store.catalog()).includes("ランニング"));
  await assert.rejects(store.addTag("AI 植物"));
});
