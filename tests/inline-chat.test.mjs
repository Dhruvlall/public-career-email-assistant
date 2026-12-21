import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createGmailHandler } from "../dist/gmail.js";
import { homepage } from "../dist/public-page.js";
test("homepage embeds the AI chat and removes pasted email fields",()=>{
 assert.match(homepage,/id="chat-thread"/);
 assert.match(homepage,/id="chat-input"/);
 assert.match(homepage,/inline-email-chat\.js/);
 assert.doesNotMatch(homepage,/id="email"|id="subject"/);
});
test("inline agent requires session and consent, returns home after OAuth and summarizes in place",async()=>{
 const origin="https://example.test",scope="https://www.googleapis.com/auth/gmail.readonly";
 const fetcher=async(input)=>{
   const url=new URL(String(input));
   if(url.hostname==="oauth2.googleapis.com")return Response.json({access_token:"mock",token_type:"Bearer",expires_in:3600,scope});
   if(url.pathname.endsWith("/profile"))return Response.json({emailAddress:"test@example.test"});
   if(url.pathname.endsWith("/messages"))return Response.json({messages:[{id:"first"}]});
   if(url.pathname.endsWith("/messages/first"))return Response.json({payload:{mimeType:"text/plain",headers:[{name:"Subject",value:"Meeting"}],body:{data:Buffer.from("Review the project report.").toString("base64url")}}});
   throw new Error("Unexpected "+url);
 };
 const model={enabled:true,plan:async()=>({query:"",focus:"key points"}),summarize:async(_focus,messages)=>new Map(messages.map(m=>[m.id,{id:m.id,bullets:["Review the report"],actionLines:[],dateLines:[]}]))};
 const handler=createGmailHandler({clientId:"client",clientSecret:"secret",redirectUri:origin+"/auth/google/callback"},fetcher,model);
 const server=createServer((req,res)=>void handler.handle(req,res,new URL(req.url,"http://localhost")));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const base="http://127.0.0.1:"+server.address().port;
 const post=(path,body,cookie="")=>fetch(base+path,{method:"POST",headers:{origin,cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(body),redirect:"manual"});
 try{
   assert.equal((await (await fetch(base+"/gmail/chat-status")).json()).connected,false);
   assert.equal((await post("/gmail/chat-start",{q:"Summarize every email",aiConsent:"yes"})).status,401);
   const login=await post("/auth/google",{return:"summary"});
   const cookie=login.headers.getSetCookie().find(c=>c.startsWith("__Host-cea_state=")).split(";")[0];
   const state=new URL(login.headers.get("location")).searchParams.get("state");
   const callback=await fetch(base+"/auth/google/callback?code=mock&state="+state,{headers:{cookie},redirect:"manual"});
   assert.equal(callback.headers.get("location"),"/#summary");
   const session=callback.headers.getSetCookie().find(c=>c.startsWith("__Host-cea_session=")&&!c.startsWith("__Host-cea_session=;")).split(";")[0];
   assert.equal((await (await fetch(base+"/gmail/chat-status",{headers:{cookie:session}})).json()).connected,true);
   assert.equal((await post("/gmail/chat-start",{q:"Summarize every email"},session)).status,403);
   assert.equal((await post("/gmail/chat-start",{q:"Summarize every email",aiConsent:"yes"},session)).status,200);
   const batch=await post("/gmail/summary-batch",{q:"Summarize every email",mode:"ai"},session);
   assert.equal(batch.status,200);assert.deepEqual((await batch.json()).summaries[0].bullets,["Review the report"]);
 } finally{handler.close();await new Promise(resolve=>server.close(resolve));}
});


test("browser Qwen requires session and consent, returns only authorized email text and never invokes server model",async()=>{
 const origin="https://example.test",scope="https://www.googleapis.com/auth/gmail.readonly";
 const fetcher=async(input)=>{
   const url=new URL(String(input));
   if(url.hostname==="oauth2.googleapis.com")return Response.json({access_token:"mock",token_type:"Bearer",expires_in:3600,scope});
   if(url.pathname.endsWith("/profile"))return Response.json({emailAddress:"test@example.test"});
   if(url.pathname.endsWith("/messages"))return Response.json({messages:[{id:"first"}]});
   if(url.pathname.endsWith("/messages/first"))return Response.json({payload:{mimeType:"text/plain",headers:[{name:"Subject",value:"Meeting"}],body:{data:Buffer.from("Review the project report.").toString("base64url")}}});
   throw new Error("Unexpected "+url);
 };
 const model={enabled:true,plan:async()=>{throw Error("Unexpected server model")},summarize:async()=>{throw Error("Unexpected server model")}};
 const handler=createGmailHandler({clientId:"client",clientSecret:"secret",redirectUri:origin+"/auth/google/callback"},fetcher,model,true);
 const server=createServer((req,res)=>void handler.handle(req,res,new URL(req.url,"http://localhost")));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const base="http://127.0.0.1:"+server.address().port;
 const post=(path,body,cookie="")=>fetch(base+path,{method:"POST",headers:{origin,cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(body),redirect:"manual"});
 try{
   assert.equal((await (await fetch(base+"/gmail/chat-status")).json()).connected,false);
   assert.equal((await post("/gmail/chat-start",{q:"Summarize every email",aiConsent:"yes",mode:"browser",query:""})).status,401);
   const login=await post("/auth/google",{return:"summary"});
   const cookie=login.headers.getSetCookie().find(c=>c.startsWith("__Host-cea_state=")).split(";")[0];
   const state=new URL(login.headers.get("location")).searchParams.get("state");
   const callback=await fetch(base+"/auth/google/callback?code=mock&state="+state,{headers:{cookie},redirect:"manual"});
   assert.equal(callback.headers.get("location"),"/#summary");
   const session=callback.headers.getSetCookie().find(c=>c.startsWith("__Host-cea_session=")&&!c.startsWith("__Host-cea_session=;")).split(";")[0];
   assert.equal((await (await fetch(base+"/gmail/chat-status",{headers:{cookie:session}})).json()).connected,true);
   assert.equal((await post("/gmail/chat-start",{q:"Summarize every email",mode:"browser"},session)).status,403);
   assert.equal((await post("/gmail/chat-start",{q:"Summarize every email",aiConsent:"yes",mode:"browser",query:""},session)).status,200);
   const blocked=await post("/gmail/summary-batch",{q:"Summarize every email",mode:"ai"},session);assert.equal(blocked.status,403);
   const batch=await post("/gmail/summary-batch",{q:"Summarize every email",mode:"browser"},session);
   assert.equal(batch.status,200);const result=await batch.json();assert.equal(result.summaries[0].body,"Review the project report.");assert.equal(result.summaries[0].id,"first");assert.equal(result.summaries[0].token,undefined);
   const quick=await post("/gmail/chat-start",{q:"Summarize my inbox",aiConsent:"yes",mode:"browser",auto:"yes"},session);
   assert.equal(quick.status,200);assert.equal((await quick.json()).fast,true);
   const fastBatch=await post("/gmail/summary-batch",{q:"Summarize my inbox",mode:"browser"},session);
   assert.equal(fastBatch.status,200);const fastData=await fastBatch.json();assert.equal(fastData.fast,true);assert.equal(fastData.query,"in:inbox");assert.equal(fastData.summaries[0].body,undefined);assert.deepEqual(fastData.summaries[0].bullets,["Review the project report."]);
   const detailed=await post("/gmail/chat-start",{q:"Draft a reply to the meeting",aiConsent:"yes",mode:"browser",auto:"yes"},session);
   assert.equal(detailed.status,200);assert.equal((await detailed.json()).needsModel,true);
   assert.equal((await post("/gmail/summary-batch",{q:"Draft a reply to the meeting",mode:"browser"},session)).status,403);
 } finally{handler.close();await new Promise(resolve=>server.close(resolve));}
});

