import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import { createGmailHandler,summaryMailQuery,simpleMailPlan } from "../dist/gmail.js";
test("every email request searches the entire ordinary mailbox",()=>{
 assert.equal(summaryMailQuery("Summarize every email"),"in:anywhere");
 assert.equal(summaryMailQuery("Summarize every mail"),"in:anywhere");
 assert.equal(summaryMailQuery("Summarize every unread email"),"is:unread");
});
test("authorized summary batches preserve Gmail page tokens and return per-email summaries",async()=>{
 const origin="https://example.test",scope="https://www.googleapis.com/auth/gmail.readonly";
 const calls=[];
 const fetcher=async(input)=>{
   const url=new URL(String(input));calls.push(url);
   if(url.hostname==="oauth2.googleapis.com")return Response.json({access_token:"mock",token_type:"Bearer",expires_in:3600,scope});
   if(url.pathname.endsWith("/profile"))return Response.json({emailAddress:"test@example.test"});
   if(url.pathname.endsWith("/messages")){
     const page=url.searchParams.get("pageToken");
     return Response.json(page?{messages:[{id:"second"}]}:{messages:[{id:"first"}],nextPageToken:"next"});
   }
   if(/\/messages\/(first|second)$/.test(url.pathname))return Response.json({payload:{mimeType:"text/plain",headers:[{name:"Subject",value:"Meeting"}],body:{data:Buffer.from("Please attend the project meeting tomorrow. Bring the project report.").toString("base64url")}}});
   throw new Error("Unexpected "+url);
 };
 const handler=createGmailHandler({clientId:"client",clientSecret:"secret",redirectUri:origin+"/auth/google/callback"},fetcher);
 const server=createServer((req,res)=>void handler.handle(req,res,new URL(req.url,"http://localhost")));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const base="http://127.0.0.1:"+server.address().port;
 const post=(path,body,cookie="")=>fetch(base+path,{method:"POST",headers:{origin,cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(body),redirect:"manual"});
 try {
   const ui=await fetch(base+"/gmail/agent"); assert.equal(ui.status,200); assert.match(await ui.text(),/AI Email Agent/);
   const unauthorized=await post("/gmail/summary-batch",{q:"Summarize every email"});assert.equal(unauthorized.status,401);
   const login=await post("/auth/google",{});
   const stateCookie=login.headers.getSetCookie().find(c=>c.startsWith("__Host-cea_state=")).split(";")[0];
   const state=new URL(login.headers.get("location")).searchParams.get("state");
   const callback=await fetch(base+"/auth/google/callback?code=mock&state="+state,{headers:{cookie:stateCookie},redirect:"manual"});
   const session=callback.headers.getSetCookie().find(c=>c.startsWith("__Host-cea_session=")&&!c.startsWith("__Host-cea_session=;")).split(";")[0];
   const first=await post("/gmail/summary-batch",{q:"Summarize every email"},session);
   assert.equal(first.status,200);const data=await first.json();
   assert.equal(data.summaries[0].id,"first");assert.ok(data.summaries[0].bullets.length);assert.equal(data.nextPageToken,"next");
   const next=await post("/gmail/summary-batch",{q:"Summarize every email",pageToken:data.nextPageToken},session);
   assert.equal(next.status,200);const result=await next.json();
   assert.equal(result.summaries[0].id,"second");assert.equal(result.nextPageToken,"");
   assert.ok(calls.some(u=>u.searchParams.get("pageToken")==="next"));
   assert.ok(!calls.some(u=>u.pathname.endsWith("/send")));
 } finally{handler.close();await new Promise(resolve=>server.close(resolve));}
});

test("simple mailbox requests use a calendar-day filter without model planning",()=>{
 const now=new Date("2026-12-21T19:00:00Z");
 assert.equal(simpleMailPlan("Summerize me all the mail today","Asia/Kolkata",now).query,"after:"+Date.parse("2026-12-21T18:30:00Z")/1000);
 assert.equal(simpleMailPlan("Summarize every unread email").query,"is:unread");
 assert.equal(simpleMailPlan("Summarize emails from my recruiter today"),null);
});
