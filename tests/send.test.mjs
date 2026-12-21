import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {createGmailHandler} from "../dist/gmail.js";
import {buildRawMessage,validateDraft,isAddress} from "../dist/mail-send.js";

const origin="https://example.test", read="https://www.googleapis.com/auth/gmail.readonly", send="https://www.googleapis.com/auth/gmail.send";
test("plain text MIME validates single recipient, prevents header injection and retains Unicode",()=>{
  assert.equal(isAddress("recipient@example.com"),true);
  for(const address of ["a@example.com,b@test.com","a@example.com\r\nBcc: b@example.com","a..b@example.com","a@example"])assert.equal(isAddress(address),false);
  const d={to:"recipient@example.com",subject:"Interview résumé",body:"Hello,\nThank you."};
  assert.equal(validateDraft(new URLSearchParams({...d,subject:"Subject\r\nBcc: thief@example.com"})),null);
  const raw=Buffer.from(buildRawMessage("alice@example.com",d),"base64url").toString("utf8");
  assert.match(raw,/^From: alice@example\.com\r\nTo: recipient@example\.com/);
  const subject=raw.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)[1];
  assert.equal(Buffer.from(subject,"base64").toString("utf8"),d.subject);
  const body=raw.split("\r\n\r\n")[1];
  assert.equal(Buffer.from(body,"base64").toString("utf8"),d.body.replace(/\n/g,"\r\n"));
});
test("send permission is scoped to original account; reviewed drafts are isolated, one-time and cancelable",async()=>{
  const grants=new Map(),sent=[];
  const fakeFetch=async(url,init)=>{
    const u=new URL(url);
    if(u.hostname==="oauth2.googleapis.com"){
      const code=init.body.get("code"),grant=grants.get(code);assert.ok(grant);
      assert.equal(createHash("sha256").update(init.body.get("code_verifier")).digest("base64url"),grant.challenge);
      grants.delete(code);
      return Response.json({access_token:"token-"+code,token_type:"Bearer",scope:grant.scope,expires_in:3600});
    }
    assert.equal(u.hostname,"gmail.googleapis.com");
    const token=init.headers.Authorization.slice("Bearer token-".length);
    const who=token.split("-")[0];
    if(u.pathname.endsWith("/profile"))return Response.json({emailAddress:who+"@example.test"});
    if(u.pathname.endsWith("/messages/send")){
      assert.equal(init.method,"POST");
      sent.push({who,raw:JSON.parse(init.body).raw});
      if(sent.length===2)return new Response("simulated unknown outcome",{status:503});
      return Response.json({id:"sent-"+sent.length});
    }
    if(u.pathname.endsWith("/messages"))return Response.json({messages:[]});
    return new Response("not found",{status:404});
  };
  const handler=createGmailHandler({clientId:"id",clientSecret:"secret",redirectUri:origin+"/auth/google/callback"},fakeFetch);
  const server=createServer(async(req,res)=>{if(!await handler.handle(req,res,new URL(req.url,origin))){res.statusCode=404;res.end();}});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const base="http://127.0.0.1:"+server.address().port;
  const request=(path,options={})=>fetch(base+path,{redirect:"manual",...options});
  const cookie=(r,name)=>r.headers.getSetCookie().find(v=>v.startsWith(name+"=")&&!v.includes("Max-Age=0"))?.split(";")[0];
  let seq=0;
  const start=async(session)=>{
    const response=await request(session?"/gmail/authorize-send":"/auth/google",{method:"POST",headers:{origin,...(session?{cookie:session}:{})}});
    assert.equal(response.status,303);
    const u=new URL(response.headers.get("location"));
    assert.equal(u.searchParams.get("scope"),session?read+" "+send:read);
    assert.equal(u.searchParams.get("include_granted_scopes"),"false");
    return {state:u.searchParams.get("state"),challenge:u.searchParams.get("code_challenge"),cookie:cookie(response,"__Host-cea_state")};
  };
  const finish=async(who,attempt,scope,session)=>{
    const code=who+"-"+ ++seq;
    grants.set(code,{challenge:attempt.challenge,scope});
    return request("/auth/google/callback?state="+attempt.state+"&code="+code,{headers:{cookie:attempt.cookie+(session?"; "+session:"")}});
  };
  const connect=async(who)=>cookie(await finish(who,await start(),read),"__Host-cea_session");
  const post=(path,session,body={},source=origin)=>request(path,{method:"POST",headers:{origin:source,cookie:session,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(body)});
  const review=async(session,draft)=>{
    const response=await post("/gmail/review",session,draft);
    assert.equal(response.status,200);
    const html=await response.text();assert.match(html,/Review email before sending/);
    const approval=html.match(/name="approval" value="([A-Za-z0-9_-]+)"/)?.[1];assert.ok(approval);return {html,approval};
  };
  try{
    let alice=await connect("alice"),bob=await connect("bob");
    assert.match(await(await request("/gmail/compose",{headers:{cookie:alice}})).text(),/Authorize email sending/);
    const draft={to:"recruiter@example.test",subject:"Hello",body:"Exact reviewed text <test>"};
    assert.equal((await post("/gmail/review",alice,draft)).status,403);
    assert.equal((await finish("bob",await start(alice),read+" "+send,alice)).status,403);
    assert.equal((await finish("alice",await start(alice),read,alice)).status,403);
    const upgraded=await finish("alice",await start(alice),read+" "+send,alice);
    assert.equal(upgraded.status,303);
    assert.equal(upgraded.headers.get("location"),"/gmail/compose");
    alice=cookie(upgraded,"__Host-cea_session");
    bob=cookie(await finish("bob",await start(bob),read+" "+send,bob),"__Host-cea_session");
    assert.match(await(await request("/gmail/compose",{headers:{cookie:alice}})).text(),/Review email/);
    const {approval,html}=await review(alice,draft);
    assert.match(html,/Exact reviewed text &lt;test&gt;/);
    assert.equal(sent.length,0);
    assert.equal((await post("/gmail/send",bob,{approval,confirm:"yes"})).status,400);
    assert.equal((await post("/gmail/send",alice,{approval,confirm:"yes"},"https://evil.test")).status,403);
    assert.equal((await post("/gmail/send",alice,{approval})).status,400);
    assert.equal(sent.length,0);
    const sentResponse=await post("/gmail/send",alice,{approval,confirm:"yes",to:"injected@example.test",subject:"Injected",body:"Injected"});
    assert.equal(sentResponse.status,200);
    assert.match(await sentResponse.text(),/Email sent/);
    assert.equal(sent.length,1);assert.equal(sent[0].who,"alice");
    const mime=Buffer.from(sent[0].raw,"base64url").toString("utf8");
    assert.match(mime,/To: recruiter@example\.test/);assert.doesNotMatch(mime,/injected@example.test/);
    assert.equal(Buffer.from(mime.split("\r\n\r\n")[1],"base64").toString("utf8"),draft.body);
    assert.equal((await post("/gmail/send",alice,{approval,confirm:"yes"})).status,400);
    assert.equal(sent.length,1);
    const canceled=await review(alice,draft);
    assert.equal((await post("/gmail/cancel",alice)).status,303);
    assert.equal((await post("/gmail/send",alice,{approval:canceled.approval,confirm:"yes"})).status,400);
    assert.equal(sent.length,1);
    const uncertain=await review(alice,draft);
    const failed=await post("/gmail/send",alice,{approval:uncertain.approval,confirm:"yes"});
    assert.equal(failed.status,502);
    assert.match(await failed.text(),/Check Sent in Gmail before trying again/);
    assert.equal((await post("/gmail/send",alice,{approval:uncertain.approval,confirm:"yes"})).status,400);
    assert.equal(sent.length,2);
  }finally{handler.close();await new Promise(r=>server.close(r));}
});
