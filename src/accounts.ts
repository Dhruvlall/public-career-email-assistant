import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { OAuth2Client } from "google-auth-library";
import { Pool } from "pg";
import { brandIcon, brandMarkup, brandStyles } from "./brand.js";

const secret = () => randomBytes(32).toString("base64url");
const digest = (value:string) => createHash("sha256").update(value).digest("hex");
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const SESSION_TTL = 7*24*60*60*1000;
const STATE_TTL = 5*60*1000;
const escape = (value:unknown) => String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));
const SESSION_COOKIE="__Host-cea_account", STATE_COOKIE="__Host-cea_account_state";
type Identity={sub:string;email:string;email_verified:boolean;nonce?:string};
type Account = { id:string; email:string; role:string; location:string };
type Attempt = {state:string;nonce:string;verifier:string;expires:number};
type AccountStore = {
  ready():Promise<void>;
  ping():Promise<void>;
  login(identity:Identity,tokenHash:string,expires:Date):Promise<void>;
  find(tokenHash:string):Promise<Account|undefined>;
  save(tokenHash:string,role:string,location:string):Promise<boolean>;
  logout(tokenHash:string):Promise<void>;
  remove(tokenHash:string):Promise<boolean>;
};
type Config = {clientId:string;clientSecret:string;redirectUri:string};
type ResetGmail=(req:IncomingMessage,res:ServerResponse)=>void;

export function createAccountStore(pool:Pool):AccountStore {
  let initialized:Promise<void>|undefined;
  const ready=()=>initialized??= (async()=>{
    await pool.query(`CREATE TABLE IF NOT EXISTS cea_accounts (
      id TEXT PRIMARY KEY,
      google_sub TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS cea_account_sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES cea_accounts(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    )`);
    await pool.query("CREATE INDEX IF NOT EXISTS cea_account_sessions_expiry ON cea_account_sessions(expires_at)");
  })().catch(error=>{ initialized=undefined; throw error; });
  return {
    ready,
    async ping(){await ready();await pool.query("SELECT 1");},
    async login(identity,tokenHash,expires){
      await ready();
      const client=await pool.connect();
      try {
        await client.query("BEGIN");
        const result=await client.query<{id:string}>("INSERT INTO cea_accounts(id,google_sub,email) VALUES($1,$2,$3) ON CONFLICT(google_sub) DO UPDATE SET email=EXCLUDED.email RETURNING id",[secret(),identity.sub,identity.email]);
        await client.query("DELETE FROM cea_account_sessions WHERE expires_at <= NOW()");
        await client.query("INSERT INTO cea_account_sessions(token_hash,account_id,expires_at) VALUES($1,$2,$3)",[tokenHash,result.rows[0].id,expires]);
        await client.query("COMMIT");
      }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
      finally{client.release();}
    },
    async find(tokenHash){
      await ready();
      return (await pool.query<Account>("SELECT a.id,a.email,a.role,a.location FROM cea_accounts a JOIN cea_account_sessions s ON s.account_id=a.id WHERE s.token_hash=$1 AND s.expires_at > NOW()",[tokenHash])).rows[0];
    },
    async save(tokenHash,role,location){
      await ready();
      return (await pool.query("UPDATE cea_accounts SET role=$2,location=$3 WHERE id=(SELECT account_id FROM cea_account_sessions WHERE token_hash=$1 AND expires_at>NOW())",[tokenHash,role,location])).rowCount===1;
    },
    async logout(tokenHash){await ready();await pool.query("DELETE FROM cea_account_sessions WHERE token_hash=$1",[tokenHash]);},
    async remove(tokenHash){
      await ready();
      return (await pool.query("DELETE FROM cea_accounts WHERE id=(SELECT account_id FROM cea_account_sessions WHERE token_hash=$1 AND expires_at>NOW())",[tokenHash])).rowCount===1;
    }
  };
}
export function makeAccountStore(url:string) {
  const pool=new Pool({connectionString:url,max:5,connectionTimeoutMillis:5000,query_timeout:7000,idleTimeoutMillis:30000});
  pool.on("error",()=>console.warn("Account database connection interrupted"));
  return createAccountStore(pool);
}

function cookie(req:IncomingMessage,name:string) {
  const value=(req.headers.cookie??"").split(";").map(v=>v.trim()).find(v=>v.startsWith(name+"="))?.slice(name.length+1)??"";
  return TOKEN.test(value)?value:"";
}
function setCookie(res:ServerResponse,name:string,value:string,maxAge:number) {
  const old=res.getHeader("Set-Cookie");
  const values=Array.isArray(old)?old.map(String):old?[String(old)]:[];
  res.setHeader("Set-Cookie",[...values,name+"="+value+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+maxAge]);
}
function redirect(res:ServerResponse,target:string) {
  res.writeHead(303,{Location:target,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"});res.end();
}
function page(res:ServerResponse,status:number,body:string) {
  res.writeHead(status,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store, private","Referrer-Policy":"same-origin","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'"});
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your account · MOT AI</title>${brandIcon}<style>*{box-sizing:border-box}body{margin:0;background:#f3f7f3;color:#152d31;font:16px/1.6 system-ui,sans-serif}header,main{max-width:760px;margin:auto;padding:20px}header{padding-top:28px}a{color:#176b59;font-weight:650}h1{font-size:2rem;letter-spacing:-.04em;line-height:1.2}h2{font-size:1.2rem;margin-top:0}section{background:white;border:1px solid #d9e3dd;border-radius:12px;padding:24px;margin:14px 0}input:not([type=checkbox]){font:inherit;width:100%;padding:10px;border:1px solid #b6c9bf;background:#fbfdfb;border-radius:8px}label{display:block;font-weight:600;margin:10px 0}button{font:inherit;font-weight:650;padding:10px 15px;background:#176b59;color:white;cursor:pointer;border:0;border-radius:7px;margin-top:8px}button.danger{background:#a52b2b}p{overflow-wrap:anywhere}small{color:#526866}code{overflow-wrap:anywhere}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #90cabb;outline-offset:2px}${brandStyles}</style></head><body><header>${brandMarkup}</header><main>${body}<footer style="border-top:1px solid #d9e3dd;padding:16px 0;margin-top:22px"><a href="/privacy">Privacy notice</a> · <a href="/terms">Beta terms</a></footer></main></body></html>`);
}
async function readForm(req:IncomingMessage){
  if(!req.headers["content-type"]?.startsWith("application/x-www-form-urlencoded"))throw new Error("invalid form");
  if(Number(req.headers["content-length"]??0)>4096)throw new Error("invalid form");
  let n=0;const chunks:Buffer[]=[];
  for await (const chunk of req){const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);n+=b.length;if(n>4096)throw new Error("invalid form");chunks.push(b);}
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}
const loginPage=`<section><h1>Your account</h1><p>Sign in with your own Google account to save your preferred role and location. We request basic identity only, not access to your inbox.</p><form method="post" action="/account/signin"><button>Continue with Google</button></form><p><small>We store your Google account identifier, verified email, optional career preferences and hashed session identifiers. Guest résumé and email text are not saved. You can delete your account here. Gmail beta permissions remain separate. See the <a href="/privacy">privacy notice</a>.</small></p><p><a href="/">Continue as a guest</a></p></section>`;
const profilePage=(a:Account)=>`<section><h1>Your account</h1><p>Signed in as <strong>${escape(a.email)}</strong></p><p>Save optional career preferences. These are private to your account and can be edited or removed. They are not yet used automatically in guest matching.</p><form method="post" action="/account/preferences"><label for="role">Preferred role</label><input id="role" name="role" maxlength="120" value="${escape(a.role)}"><label for="location">Preferred location</label><input id="location" name="location" maxlength="120" value="${escape(a.location)}"><button>Save preferences</button></form><p><a href="/">Open guest tools</a> · <a href="/gmail">Connect Gmail separately (beta)</a></p><form method="post" action="/account/signout"><button>Sign out</button></form></section><section><h2>Delete account</h2><p>Delete your account, preferences, and all workspace sessions. This does not revoke grants in Google or delete any mail. <a href="https://myaccount.google.com/connections" rel="noreferrer">Manage Google permissions</a>.</p><form method="post" action="/account/delete"><label><input type="checkbox" name="confirm" value="yes" required> I want to permanently delete my account.</label><button class="danger">Delete account</button></form></section>`;

export function createAccountsHandler(config:Config,store:AccountStore|undefined,resetGmail:ResetGmail,fetcher:typeof fetch=fetch,verify?:(token:string)=>Promise<Identity>) {
  let origin="";
  try {const uri=new URL(config.redirectUri);if(uri.protocol==="https:"&&uri.pathname==="/auth/google/callback"&&!uri.search&&!uri.hash&&!uri.username&&!uri.password)origin=uri.origin;}catch{}
  const enabled=Boolean(origin&&config.clientId&&config.clientSecret&&store);
  const client=new OAuth2Client(config.clientId);
  const verifyToken=verify??(async(token)=>{
    const ticket=await client.verifyIdToken({idToken:token,audience:config.clientId});
    const payload=ticket.getPayload();
    if(!payload)throw new Error("identity unavailable");
    return {sub:payload.sub,email:payload.email??"",email_verified:payload.email_verified===true,nonce:payload.nonce};
  });
  const pending=new Map<string,Attempt>();

  async function handle(req:IncomingMessage,res:ServerResponse,url:URL):Promise<boolean>{
    const path=url.pathname;
    const callback=path==="/auth/google/callback"&&(url.searchParams.get("state")??"").startsWith("account.");
    if(!callback&&!["/account","/account/signin","/account/preferences","/account/signout","/account/delete","/health/account"].includes(path))return false;
    if(path==="/health/account"){
      let status="disabled";
      if(enabled){try{await store!.ping();status="ready";}catch{status="unavailable";}}
      res.writeHead(status==="ready"?200:503,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify({status}));return true;
    }
    if(!enabled){page(res,503,"<section><h1>Account registration is not available yet</h1><p>Continue using the guest tools.</p><p><a href='/'>Back to workspace</a></p></section>");return true;}
    if(req.method==="POST"&&req.headers.origin!==origin){page(res,403,"<p>Request rejected. <a href='/account'>Return to account</a>.</p>");return true;}
    const db=store!;
    for(const [k,a] of pending)if(a.expires<=Date.now())pending.delete(k);
    try {
      if(path==="/account/signin"&&req.method==="POST"){
        await db.ready();
        req.resume();
        pending.delete(cookie(req,STATE_COOKIE));
        if(pending.size>=500){page(res,503,"<p>Sign-in is busy. Try again shortly.</p>");return true;}
        const key=secret(),state="account."+secret(),nonce=secret(),verifier=secret();
        pending.set(key,{state,nonce,verifier,expires:Date.now()+STATE_TTL});
        setCookie(res,STATE_COOKIE,key,STATE_TTL/1000);
        const params=new URLSearchParams({client_id:config.clientId,redirect_uri:config.redirectUri,response_type:"code",scope:"openid email",state,nonce,code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256",access_type:"online",prompt:"select_account",include_granted_scopes:"false"});
        redirect(res,"https://accounts.google.com/o/oauth2/v2/auth?"+params);return true;
      }
      if(callback&&req.method==="GET"){
        const key=cookie(req,STATE_COOKIE),attempt=pending.get(key);pending.delete(key);setCookie(res,STATE_COOKIE,"",0);
        const code=url.searchParams.get("code"),state=url.searchParams.get("state");
        if(!attempt||attempt.state!==state||attempt.expires<=Date.now()||!code||code.length>2048||url.searchParams.has("error")){page(res,400,"<p>Sign-in could not be completed. <a href='/account'>Try again</a>.</p>");return true;}
        const response=await fetcher("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:config.clientId,client_secret:config.clientSecret,redirect_uri:config.redirectUri,grant_type:"authorization_code",code_verifier:attempt.verifier}),redirect:"error",signal:AbortSignal.timeout(15000)});
        if(!response.ok)throw new Error("identity exchange failed");
        const data=await response.json() as {id_token?:string};
        if(!data.id_token||data.id_token.length>16000)throw new Error("identity unavailable");
        const identity=await verifyToken(data.id_token);
        if(identity.nonce!==attempt.nonce||!identity.email_verified||!identity.sub||identity.sub.length>255||!identity.email||identity.email.length>320)throw new Error("invalid identity");
        const old=cookie(req,SESSION_COOKIE);if(old)await db.logout(digest(old));
        // Switching application accounts also clears any old Gmail beta session.
        resetGmail(req,res);
        const token=secret();await db.login(identity,digest(token),new Date(Date.now()+SESSION_TTL));
        setCookie(res,SESSION_COOKIE,token,SESSION_TTL/1000);redirect(res,"/account");return true;
      }
      const raw=cookie(req,SESSION_COOKIE),hash=raw?digest(raw):"";
      const account=hash?await db.find(hash):undefined;
      if(path==="/account"&&req.method==="GET"){page(res,200,account?profilePage(account):loginPage);return true;}
      if(!account){page(res,401,loginPage);return true;}
      if(path==="/account/preferences"&&req.method==="POST"){
        const form=await readForm(req),role=(form.get("role")??"").trim(),location=(form.get("location")??"").trim();
        if(role.length>120||location.length>120){page(res,400,"<p>Preferences must be 120 characters or fewer. <a href='/account'>Back</a></p>");return true;}
        if(!await db.save(hash,role,location)){page(res,401,loginPage);return true;}
        redirect(res,"/account");return true;
      }
      if(path==="/account/signout"&&req.method==="POST"){
        req.resume();
        await db.logout(hash);resetGmail(req,res);setCookie(res,SESSION_COOKIE,"",0);redirect(res,"/account");return true;
      }
      if(path==="/account/delete"&&req.method==="POST"){
        const form=await readForm(req);
        if(form.get("confirm")!=="yes"){page(res,400,"<p>Confirm account deletion first. <a href='/account'>Back</a>.</p>");return true;}
        if(!await db.remove(hash)){page(res,401,loginPage);return true;}
        resetGmail(req,res);setCookie(res,SESSION_COOKIE,"",0);redirect(res,"/account");return true;
      }
      page(res,405,"<p>Method not allowed. <a href='/account'>Back</a>.</p>");
    } catch {if(!res.headersSent)page(res,503,"<p>The account service could not complete this request. <a href='/account'>Try again</a> or <a href='/'>use guest tools</a>.</p>");else res.end();}
    return true;
  }
  return {handle};
}
