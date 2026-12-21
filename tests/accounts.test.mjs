import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {newDb} from "pg-mem";
import {createAccountStore,createAccountsHandler} from "../dist/accounts.js";

const origin="https://app.example.test";
const config={clientId:"test-client",clientSecret:"test-secret",redirectUri:origin+"/auth/google/callback"};

test("account OAuth uses basic identity, verifies PKCE and nonce, and isolates durable accounts",async()=>{
  const db=newDb({autoCreateForeignKeyIndices:true});
  const {Pool}=db.adapters.createPg();
  const pool=new Pool(), store=createAccountStore(pool);
  const grants=new Map(), identities=new Map();
  const fakeFetch=async(url,init)=>{
    assert.equal(url,"https://oauth2.googleapis.com/token");
    const code=init.body.get("code"), grant=grants.get(code);
    assert.ok(grant);
    assert.equal(createHash("sha256").update(init.body.get("code_verifier")).digest("base64url"),grant.challenge);
    grants.delete(code);
    return Response.json({id_token:code});
  };
  const verify=async(code)=>{const identity=identities.get(code);assert.ok(identity);return identity;};
  let resets=0;
  const newHandler=()=>createAccountsHandler(config,store,()=>{resets++;},fakeFetch,verify);
  let handler=newHandler();
  const server=createServer(async(req,res)=>{if(!await handler.handle(req,res,new URL(req.url,origin))){res.statusCode=404;res.end();}});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const base="http://127.0.0.1:"+server.address().port;
  const request=(path,opts={})=>fetch(base+path,{redirect:"manual",...opts});
  const cookie=(r,name)=>r.headers.getSetCookie().find(v=>v.startsWith(name+"=")&&!v.includes("Max-Age=0"))?.split(";")[0];
  const start=async()=>{
    const response=await request("/account/signin",{method:"POST",headers:{origin}});
    assert.equal(response.status,303);
    const u=new URL(response.headers.get("location"));
    assert.equal(u.searchParams.get("scope"),"openid email");
    assert.equal(u.searchParams.get("include_granted_scopes"),"false");
    assert.equal(u.searchParams.get("code_challenge_method"),"S256");
    assert.ok(u.searchParams.get("state").startsWith("account."));
    assert.match(response.headers.getSetCookie()[0],/HttpOnly; SameSite=Lax/);
    return {state:u.searchParams.get("state"),nonce:u.searchParams.get("nonce"),challenge:u.searchParams.get("code_challenge"),cookie:cookie(response,"__Host-cea_account_state")};
  };
  const finish=async(name,attempt,patch={})=>{
    const code=name+"-"+attempt.nonce;
    grants.set(code,attempt);
    identities.set(code,{sub:name,email:name+"@example.test",email_verified:true,nonce:attempt.nonce,...patch});
    return request("/auth/google/callback?state="+attempt.state+"&code="+code,{headers:{cookie:attempt.cookie}});
  };
  const signin=async(name,attempt)=>{
    const response=await finish(name,attempt);
    assert.equal(response.status,303);
    return cookie(response,"__Host-cea_account");
  };
  const post=(path,sid,body={},requestOrigin=origin)=>request(path,{method:"POST",headers:{origin:requestOrigin,cookie:sid,"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams(body)});
  try {
    assert.equal((await request("/health/account")).status,200);
    const loginPage=await request("/account");
    assert.equal(loginPage.status,200);
    assert.equal(loginPage.headers.get("referrer-policy"),"same-origin");
    assert.equal((await request("/account/signin",{method:"POST",headers:{origin:"null"}})).status,403);
    assert.equal((await request("/account/signin",{method:"POST",headers:{origin:"https://wrong.test"}})).status,403);
    const wrong=await start();
    assert.equal((await finish("bad",wrong,{nonce:"wrong"})).status,503);
    assert.equal((await finish("bad",wrong)).status,400);
    const alice=await signin("alice",await start()),bob=await signin("bob",await start());
    assert.ok(alice&&bob&&alice!==bob);
    assert.equal(resets,2);
    assert.equal((await post("/account/preferences",alice,{role:"Cloud architect",location:"Delhi"})).status,303);
    assert.equal((await post("/account/preferences",bob,{role:"Graphic design",location:"Mumbai"})).status,303);
    assert.equal((await post("/account/preferences",alice,{role:"Injected"},"https://wrong.test")).status,403);
    const a=await(await request("/account",{headers:{cookie:alice}})).text();
    assert.match(a,/alice@example.test/);assert.match(a,/Cloud architect/);assert.doesNotMatch(a,/Graphic design|bob@example.test/);
    const b=await(await request("/account",{headers:{cookie:bob}})).text();
    assert.match(b,/bob@example.test/);assert.match(b,/Graphic design/);assert.doesNotMatch(b,/Cloud architect|alice@example.test/);
    // Replace the in-memory handler to simulate an application restart.
    handler=newHandler();
    assert.match(await(await request("/account",{headers:{cookie:alice}})).text(),/Cloud architect/);
    const same=await signin("alice",await start());
    assert.match(await(await request("/account",{headers:{cookie:same}})).text(),/Cloud architect/);
    const stored=await pool.query("SELECT token_hash FROM cea_account_sessions");
    assert.ok(stored.rows.every(x=>/^[0-9a-f]{64}$/.test(x.token_hash)));
    assert.equal((await post("/account/delete",alice,{})).status,400);
    assert.equal((await post("/account/delete",alice,{confirm:"yes"})).status,303);
    assert.match(await(await request("/account",{headers:{cookie:same}})).text(),/Continue with Google/);
    assert.equal((await pool.query("SELECT * FROM cea_accounts")).rows.length,1);
    assert.match(await(await request("/account",{headers:{cookie:bob}})).text(),/Graphic design/);
    assert.equal((await post("/account/signout",bob)).status,303);
    assert.match(await(await request("/account",{headers:{cookie:bob}})).text(),/Continue with Google/);
  }finally{await new Promise(r=>server.close(r));await pool.end();}
});
