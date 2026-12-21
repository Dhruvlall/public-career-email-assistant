import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { createGmailHandler, normalizeMailQuery } from "../dist/gmail.js";

const origin = "https://example.test";
const scope = "https://www.googleapis.com/auth/gmail.readonly";
const grants = new Map();
const seen = [];
const fakeFetch = async (input, init) => {
  const u = new URL(input);
  if (u.hostname === "oauth2.googleapis.com" && u.pathname === "/token") {
    const params = init.body;
    const code = params.get("code");
    const challenge = grants.get(code);
    assert.ok(challenge && challenge === createHash("sha256").update(params.get("code_verifier")).digest("base64url"));
    grants.delete(code);
    return Response.json({ access_token: "token-" + code, token_type: "Bearer", scope, expires_in: 3600 });
  }
  assert.equal(u.hostname, "gmail.googleapis.com");
  const auth = init.headers.Authorization;
  assert.ok(auth === "Bearer token-alice" || auth === "Bearer token-bob");
  const who = auth.endsWith("alice") ? "alice" : "bob";
  seen.push({who, path:u.pathname, query:u.searchParams.get("q"), pageToken:u.searchParams.get("pageToken")});
  if (u.pathname.endsWith("/profile")) return Response.json({emailAddress: who+"@example.test"});
  if (u.pathname.endsWith("/messages")) return Response.json({messages:[{id:who}],nextPageToken:u.searchParams.has("pageToken")?undefined:"test-pagination-token"});
  if (!u.pathname.endsWith("/messages/"+who)) return new Response("not found", {status:404});
  return Response.json({id:who, snippet:"<script>no</script>", payload:{mimeType:"text/plain",body:{data:Buffer.from(who+" private email").toString("base64url")},headers:[{name:"Subject",value:who+" subject <img>"}]}});
};
test("OAuth state, PKCE, isolated inboxes, read-only routes and logout", async () => {
  const handler = createGmailHandler({ clientId:"fake-id",clientSecret:"fake-secret", redirectUri:origin+"/auth/google/callback" },fakeFetch);
  const server = createServer(async (req,res)=> { if (!await handler.handle(req,res,new URL(req.url,origin))) {res.statusCode=404;res.end();} });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const base = "http://127.0.0.1:"+server.address().port;
  const request = (path, options={})=>fetch(base+path,{redirect:"manual",...options});
  const start = async () => {
    const r = await request("/auth/google",{method:"POST", headers:{origin}});
    assert.equal(r.status,303);
    const cookies=r.headers.getSetCookie();
    assert.match(cookies[0], /Secure; SameSite=Lax/);
    const location=new URL(r.headers.get("location"));
    assert.equal(location.searchParams.get("scope"),scope);
    assert.equal(location.searchParams.get("access_type"),"online");
    assert.equal(location.searchParams.get("code_challenge_method"),"S256");
    return {cookie:cookies[0].split(";")[0],state:location.searchParams.get("state"),challenge:location.searchParams.get("code_challenge")};
  };
  const finish = async (who,attempt) => {
    grants.set(who,attempt.challenge);
    const r=await request("/auth/google/callback?code="+who+"&state="+attempt.state,{headers:{cookie:attempt.cookie}});
    assert.equal(r.status,303);
    assert.equal(r.headers.get("location"),"/gmail");
    const c=r.headers.getSetCookie().find(x=>x.startsWith("__Host-cea_session=")&&!x.includes("Max-Age=0"));
    assert.ok(c);
    assert.ok(!c.includes("token-"+who));
    return c.split(";")[0];
  };
  try {
    assert.equal((await request("/gmail")).status,200);
    assert.equal((await request("/gmail/message/alice")).status,401);
    assert.equal((await request("/auth/google",{method:"POST",headers:{origin:"https://wrong.test"}})).status,403);
    const first=await start();
    assert.equal((await request("/auth/google/callback?state=bad&code=alice",{headers:{cookie:first.cookie}})).status,400);
    assert.equal((await request("/auth/google/callback?state="+first.state+"&code=alice",{headers:{cookie:first.cookie}})).status,400);
    const a=await start(), b=await start();
    const alice=await finish("alice",a), bob=await finish("bob",b);
    assert.notEqual(alice,bob);
    const alicePage=await (await request("/gmail",{headers:{cookie:alice}})).text();
    assert.match(alicePage,/alice@example.test/);
    assert.doesNotMatch(alicePage,/bob@example.test/);
    assert.match(alicePage,/&lt;img&gt;/);
    assert.doesNotMatch(alicePage,/<script>/);
    const search=await request("/gmail/search",{method:"POST",headers:{origin,cookie:alice},body:new URLSearchParams({q:"Summarize the email from recruiter@example.test about interview"})});
    assert.equal(search.status,200);
    const results=await search.text();
    assert.match(results,/Summarize this email/);
    assert.match(results,/More matching emails/);
    assert.ok(seen.some(x=>x.who==="alice"&&x.query==="from:recruiter@example.test interview"));
    const next=await request("/gmail/search",{method:"POST",headers:{origin,cookie:alice},body:new URLSearchParams({q:"Summarize the email from recruiter@example.test about interview",pageToken:"test-pagination-token"})});
    assert.equal(next.status,200);
    assert.ok(seen.some(x=>x.who==="alice"&&x.query==="from:recruiter@example.test interview"&&x.pageToken==="test-pagination-token"));
    assert.doesNotMatch(await next.text(),/More matching emails/);
    assert.equal((await request("/gmail/search",{method:"POST",headers:{origin,cookie:alice},body:new URLSearchParams({q:"interview",pageToken:"bad token"})})).status,400);
    const bobPage=await (await request("/gmail/alerts",{headers:{cookie:bob}})).text();
    assert.match(bobPage,/bob@example.test/);
    assert.doesNotMatch(bobPage,/alice@example.test/);
    const detail = await (await request("/gmail/message/alice",{headers:{cookie:alice}})).text();
    assert.match(detail,/alice private email/);
    assert.match(detail,/Email summary/);
    assert.equal((await request("/gmail/match")).status,401);
    assert.equal((await request("/gmail/match",{headers:{cookie:alice}})).status,200);
    const resumeForm=new FormData();
    resumeForm.set("resume","Senior analyst with 25+ years of IT experience. Python and SQL.");
    assert.equal((await request("/gmail/match",{method:"POST",headers:{cookie:alice,origin:"https://wrong.test"},body:resumeForm})).status,403);
    const matchResult=await request("/gmail/match",{method:"POST",headers:{cookie:alice,origin},body:resumeForm});
    assert.equal(matchResult.status,200);
    const matchPage=await matchResult.text();
    assert.match(matchPage,/Résumé match results/);
    assert.match(matchPage,/25\+ years/);
    assert.doesNotMatch(matchPage,/bob private email/);
    const cross = await request("/gmail/message/alice",{headers:{cookie:bob}});
    assert.equal(cross.status,502);
    assert.doesNotMatch(await cross.text(),/alice private email/);
    assert.equal((await request("/gmail/send",{method:"POST",headers:{origin,cookie:alice}})).status,403);
    assert.equal((await request("/gmail/disconnect",{method:"POST",headers:{origin:"https://wrong.test",cookie:alice}})).status,403);
    assert.equal((await request("/gmail/disconnect",{method:"POST",headers:{origin,cookie:alice}})).status,303);
    assert.equal((await request("/gmail/message/alice",{headers:{cookie:alice}})).status,401);
    assert.equal((await request("/gmail/message/bob",{headers:{cookie:bob}})).status,200);
  } finally {handler.close();await new Promise(r=>server.close(r));}
});

test("summary search understands common requests and preserves native Gmail queries",()=>{
  assert.equal(normalizeMailQuery("Summarize the email from recruiter@example.com about interview"),"from:recruiter@example.com interview");
  assert.equal(normalizeMailQuery("Summarise my latest email from Jane Doe"),'from:"Jane Doe"');
  assert.equal(normalizeMailQuery("Summarize email about interview"),"interview");
  assert.equal(normalizeMailQuery("subject:meeting after:2026/12/01"),"subject:meeting after:2026/12/01");
});
