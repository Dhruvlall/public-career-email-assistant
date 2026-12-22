import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import { createGmailHandler,summaryMailQuery,simpleMailPlan,candidateMailQuery } from "../dist/gmail.js";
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
     if(["subject:impossible", "from:nobody@example.test"].includes(url.searchParams.get("q")))return Response.json({resultSizeEstimate:0});
     return Response.json(page?{messages:[{id:"second"}]}:{messages:[{id:"first"}],nextPageToken:"next"});
   }
   if(/\/messages\/(first|second)$/.test(url.pathname))return Response.json({payload:{mimeType:"text/plain",headers:[{name:"Subject",value:"Meeting"}],body:{data:Buffer.from("Please attend the project meeting tomorrow. Bring the project report.").toString("base64url")}}});
   throw new Error("Unexpected "+url);
 };
 const handler=createGmailHandler({clientId:"client",clientSecret:"secret",redirectUri:origin+"/auth/google/callback"},fetcher,undefined,true);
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
   for(const request of ["what are important mails this week","what were the linkedin job alerts"]){
     const start=await post("/gmail/chat-start",{q:request,aiConsent:"yes",zone:"Asia/Kolkata",mode:"browser",auto:"yes"},session);
     assert.equal(start.status,200);const plan=await start.json();if(request.includes("important")){assert.equal(plan.prepared,true);assert.equal(plan.needsModel,true);assert.match(plan.query,/^after:/);}else assert.equal(plan.fast,true);
     const batch=await post("/gmail/summary-batch",{q:request,mode:"browser",zone:"Asia/Kolkata"},session);
     assert.equal(batch.status,200);const result=await batch.json();
     assert.equal(result.query,plan.query);assert.ok(result.summaries[0].bullets.length);
     assert.ok(calls.some(u=>u.pathname.endsWith("/messages")&&u.searchParams.get("q")===plan.query));
   }
   const status=await fetch(base+"/gmail/chat-status",{headers:{cookie:session}});const connection=await status.json();
   assert.equal(connection.account,"test@example.test");assert.equal(connection.mailboxVersion,"mail-search-v3");
   const request="What did the recruiter say about interview?";
   const auto=await post("/gmail/chat-start",{q:request,aiConsent:"yes",zone:"UTC",mode:"browser",auto:"yes"},session);
   assert.equal((await auto.json()).needsModel,true);
   const bad=await post("/gmail/chat-start",{q:request,aiConsent:"yes",zone:"UTC",mode:"browser",query:"subject:impossible"},session);
   assert.equal(bad.status,200);
   const recovered=await post("/gmail/summary-batch",{q:request,mode:"browser",zone:"UTC"},session);
   assert.equal(recovered.status,200);const retry=await recovered.json();
   assert.equal(retry.recovered,true);assert.equal(retry.initialQuery,"subject:impossible");
   assert.equal(retry.query,candidateMailQuery(request,"UTC"));assert.ok(retry.summaries.length);
   assert.ok(calls.some(u=>u.searchParams.get("q")==="subject:impossible"));
   assert.ok(calls.some(u=>u.searchParams.get("q")===retry.query));
   const raw="from:nobody@example.test";
   const startEmpty=await post("/gmail/chat-start",{q:raw,aiConsent:"yes",zone:"UTC",mode:"browser",auto:"yes"},session);
   assert.equal(startEmpty.status,200);assert.equal((await startEmpty.json()).fast,true);
   const empty=await post("/gmail/summary-batch",{q:raw,mode:"browser",zone:"UTC"},session);
   assert.equal(empty.status,200);const diagnostics=await empty.json();assert.equal(diagnostics.mailboxHasMessages,true);assert.equal(diagnostics.summaries.length,0);assert.equal(diagnostics.query,raw);
   assert.ok(!calls.some(u=>u.pathname.endsWith("/send")));
 } finally{handler.close();await new Promise(resolve=>server.close(resolve));}
});

test("simple mailbox requests use a calendar-day filter without model planning",()=>{
 const now=new Date("2026-12-21T19:00:00Z");
 assert.equal(simpleMailPlan("Summerize me all the mail today","Asia/Kolkata",now).query,"after:"+Date.parse("2026-12-21T18:30:00Z")/1000);
 assert.equal(simpleMailPlan("Summarize every unread email").query,"is:unread");
 assert.equal(simpleMailPlan("Summarize emails from my recruiter today"),null);
});


test("natural mailbox requests use real Gmail filters without model planning",()=>{
 const now=new Date("2026-12-22T04:30:00Z");
 const weekStart=Date.parse("2026-12-20T18:30:00Z")/1000;
 const previousWeek=Date.parse("2026-12-13T18:30:00Z")/1000;
 assert.equal(simpleMailPlan("what are important mails this week","Asia/Kolkata",now).query,"{is:important is:starred} after:"+weekStart);
 assert.equal(simpleMailPlan("what were the linkedin job alerts","Asia/Kolkata",now).query,"from:linkedin.com {subject:job subject:jobs subject:alert}");
 assert.equal(simpleMailPlan("Show me unread messages last week","Asia/Kolkata",now).query,"is:unread after:"+previousWeek+" before:"+weekStart);
 assert.equal(simpleMailPlan("Find LinkedIn job alerts from the last 7 days","UTC",now).query,"from:linkedin.com {subject:job subject:jobs subject:alert} newer_than:7d");
 assert.equal(simpleMailPlan("Find LinkedIn job alerts from last 7 days","UTC",now).query,"from:linkedin.com {subject:job subject:jobs subject:alert} newer_than:7d");
 assert.equal(simpleMailPlan("What did my recruiter say about tomorrow?","UTC",now),null);
});

test("candidate retrieval excludes generic question words, preserves explicit dates and senders",()=>{
 const now=new Date("2026-12-22T04:30:00Z");
 const week=Date.parse("2026-12-20T18:30:00Z")/1000;
 assert.equal(candidateMailQuery("Which emails need a reply this week?","Asia/Kolkata",now),"after:"+week);
 assert.equal(candidateMailQuery("What did the recruiter say about interview?","UTC",now),'{"recruiter" "interview"}');
 assert.equal(candidateMailQuery("What did I receive from recruiter@example.com about interview?","UTC",now),'from:recruiter@example.com "interview"');
 assert.equal(candidateMailQuery("from:nobody@example.test","UTC",now),"from:nobody@example.test");
 assert.equal(candidateMailQuery("Tell me what happened before 15 December","UTC",now),null);
});
