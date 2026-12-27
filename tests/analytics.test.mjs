import {test} from "node:test";
import assert from "node:assert/strict";
import {tokyoDay,getDailyVisitor,excluded,segmentVisible,markOwner,OWNER_KEY,OPTOUT_KEY,DAILY_KEY} from "../assets/analytics.js";
function memory(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
test("daily anonymous ID rotates on JST date boundary",()=>{
 const s=memory();let id=0;const next=()=>String(++id);
 assert.equal(tokyoDay(new Date("2026-12-31T14:59:00Z")),"2026-12-31");
 assert.equal(tokyoDay(new Date("2026-12-31T15:00:00Z")),"2027-01-01");
 assert.equal(getDailyVisitor(s,next,"2026-12-31"),"1");
 assert.equal(getDailyVisitor(s,next,"2026-12-31"),"1");
 assert.equal(getDailyVisitor(s,next,"2027-01-01"),"2");
});
test("owner and opt-out exclusion; storage failure is excluded",()=>{
 const s=memory();assert.equal(excluded(s),false);
 s.setItem(OPTOUT_KEY,"1");assert.equal(excluded(s),true);
 s.removeItem(OPTOUT_KEY);s.setItem(OWNER_KEY,"1");assert.equal(excluded(s),true);
 assert.equal(excluded({getItem:()=>{throw new Error("blocked")}}),true);
});
test("post visibility supports short and tall posts",()=>{
 assert.equal(segmentVisible({top:0,bottom:100,height:100,left:0,right:300,width:300},800,400),true);
 assert.equal(segmentVisible({top:-1950,bottom:50,height:2000,left:0,right:300,width:300},800,400),false);
 assert.equal(segmentVisible({top:-1700,bottom:300,height:2000,left:0,right:300,width:300},800,400),true);
});
test("owner flag persists and only today's temporary ID is sent for exclusion",async()=>{
 const s=memory();s.setItem(DAILY_KEY,JSON.stringify({day:tokyoDay(),id:"example-visitor"}));
 const calls=[];await markOwner({client:{rpc:async(...args)=>calls.push(args)}},s);
 assert.equal(s.getItem(OWNER_KEY),"1");assert.equal(s.getItem(DAILY_KEY),null);
 assert.deepEqual(calls,[["exclude_my_log_views",{p_visitor:"example-visitor"}]]);
});

test("failed owner exclusion preserves today's ID for retry",async()=>{
 const s=memory();s.setItem(DAILY_KEY,JSON.stringify({day:tokyoDay(),id:"example-visitor"}));
 await markOwner({client:{rpc:async()=>({error:{message:"offline"}})}},s);
 assert.equal(s.getItem(OWNER_KEY),"1");
 assert.ok(s.getItem(DAILY_KEY));
});
