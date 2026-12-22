import { createEmailModel, EmailModelError } from "./openai-email-agent.js";
import { brandIcon, brandMarkup, brandStyles } from "./brand.js";
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extractAlert, extractResumeDocument, extractSkills, htmlToText, PDF_MAX, rankJobs, RESUME_MAX, summarizeEmail } from "./career.js";

import { buildRawMessage, isAddress, validateDraft, type MailDraft } from "./mail-send.js";

const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const DRAFT_TTL = 10 * 60_000;
const SEND_WINDOW = 60 * 60_000;
const SEND_LIMIT = 3;
const READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const STATE_TTL = 5 * 60_000;
const SESSION_TTL = 55 * 60_000;
const LIMIT = 500;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c] ?? c));
const secret = () => randomBytes(32).toString("base64url");

type OAuthConfig = { clientId: string; clientSecret: string; redirectUri: string };
type Pending = { state: string; verifier: string; expires: number; upgradeSessionId?: string; agentReturn?:boolean; summaryReturn?:boolean };
type ApprovedDraft = MailDraft & { id:string; expires:number };
type Session = { token: string; email: string; expires: number; windowStart: number; requests: number; canSend:boolean; draft?:ApprovedDraft; aiRun?:{request:string;query:string;focus:string;pages:number;zone?:string;browser?:boolean;fast?:boolean;candidate?:string;recovered?:boolean;initialQuery?:string}; };
type GoogleHeader = { name?: string; value?: string };
type GooglePart = { mimeType?: string; filename?: string; body?: { data?: string }; parts?: GooglePart[]; headers?: GoogleHeader[] };
type GoogleMessage = { id?: string; snippet?: string; payload?: GooglePart };
type GoogleToken = { access_token?: string; expires_in?: number; scope?: string; token_type?: string };

function cookie(req: IncomingMessage, name: string): string {
  const value = (req.headers.cookie ?? "").split(";").map(x => x.trim()).find(x => x.startsWith(name + "="))?.slice(name.length + 1) ?? "";
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : "";
}

function setCookie(res: ServerResponse, name: string, value: string, maxAge: number) {
  const old = res.getHeader("Set-Cookie");
  const values = Array.isArray(old) ? old.map(String) : old ? [String(old)] : [];
  res.setHeader("Set-Cookie", [...values, name + "=" + value + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAge]);
}

function page(res: ServerResponse, status: number, content: string, summaryAgent=false) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store, private",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'"+(summaryAgent?"; script-src 'self'; connect-src 'self'":"")
  });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MOT AI · Gmail assistant</title>${brandIcon}<style>
  *{box-sizing:border-box}body{font:16px/1.55 system-ui,sans-serif;background:#f4f6fa;color:#18263b;margin:0}main{max-width:820px;margin:auto;padding:36px 22px}header{border-bottom:1px solid #d7dfeb;padding-bottom:15px;margin-bottom:28px}h1{font-size:1.8rem;line-height:1.2;margin:0 0 12px}h2{font-size:1.25rem;margin-top:25px}a{color:#174c9a}form{margin:12px 0}button,.button{background:#174c9a;color:white;border:0;border-radius:7px;padding:10px 16px;font:inherit;cursor:pointer;text-decoration:none;display:inline-block}button.secondary{background:#e7edf5;color:#23405f}section,article{background:white;border:1px solid #dbe2ed;border-radius:12px;padding:20px;margin:12px 0}p{margin:8px 0}small,.muted{color:#536478}.nav{display:flex;flex-wrap:wrap;gap:10px;align-items:center}textarea{display:block;width:100%;font:inherit;padding:12px;border:1px solid #a8b6c9;border-radius:7px;resize:vertical}details{margin:14px 0}summary{cursor:pointer;font-weight:600}ul{padding-left:24px}input{font:inherit;width:min(100%,420px);padding:10px;border:1px solid #a8b6c9;border-radius:7px}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}label{display:block;font-weight:600}.notice{border-left:4px solid #174c9a;padding:9px 14px;background:#e8effa}.message-title{font-weight:650;overflow-wrap:anywhere}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #e1a822;outline-offset:3px}
  ${brandStyles}</style><main><header>${brandMarkup}<h1>Gmail assistant</h1><p class="muted">Private Gmail connection · Test version</p></header>${content}<footer style="border-top:1px solid #d7dfeb;margin-top:24px;padding:16px 0"><a href="/privacy">Privacy notice</a> · <a href="/terms">Beta terms</a> · <a href="/">Guest tools</a></footer></main>${summaryAgent?'<script type="module" src="/assets/gmail-summary.js"></script>':""}</html>`);
}

function redirect(res: ServerResponse, target: string) {
  res.writeHead(303, { Location: target, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  res.end();
}

async function json<T>(fetcher: typeof fetch, url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetcher(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!response.ok || !response.body) throw new Error("Google request failed");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 3_000_000) { await reader.cancel(); throw new Error("Response too large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T;
}

function header(message: GoogleMessage, name: string) {
  return message.payload?.headers?.find(h => h.name?.toLowerCase() === name.toLowerCase())?.value?.slice(0, 1000) ?? "";
}

function plainText(part?: GooglePart, depth = 0): string {
  if (!part || depth > 8 || part.filename) return "";
  if (part.mimeType?.toLowerCase() === "text/plain" && part.body?.data) {
    return Buffer.from(part.body.data, "base64url").toString("utf8").slice(0, 24000);
  }
  for (const child of (part.parts ?? []).slice(0, 30)) {
    const body = plainText(child, depth + 1);
    if (body) return body;
  }
  return "";
}

function htmlBody(part?: GooglePart, depth = 0): string {
  if (!part || depth > 8 || part.filename) return "";
  if (part.mimeType?.toLowerCase() === "text/html" && part.body?.data) {
    return Buffer.from(part.body.data, "base64url").toString("utf8").slice(0, 300000);
  }
  for (const child of (part.parts ?? []).slice(0, 30)) {
    const value = htmlBody(child, depth + 1);
    if (value) return value;
  }
  return "";
}

async function resumeForm(req: IncomingMessage) {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.startsWith("multipart/form-data;")) throw new Error("Invalid resume form");
  const maxBytes = PDF_MAX + 250000;
  if (Number(req.headers["content-length"] ?? 0) > maxBytes) throw new Error("Upload too large");
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new Error("Upload too large");
    chunks.push(buffer);
  }
  const data = await new Response(new Uint8Array(Buffer.concat(chunks)), {headers:{"Content-Type":contentType}}).formData();
  const text = data.get("resume");
  const pdf = data.get("pdf");
  if (typeof text === "string" && text.trim()) {
    const normalized = text.trim();
    if (normalized.length > RESUME_MAX) throw new Error("Résumé text is too long");
    if (normalized.length < 30) throw new Error("Add at least 30 characters of résumé text");
    return { text: normalized, limited:false, source:"Pasted résumé text" };
  }
  if (!pdf || typeof pdf === "string" || !pdf.size || pdf.size > PDF_MAX) throw new Error("Provide a PDF, DOCX or TXT file of up to 4 MB or paste résumé text");
  const result = await extractResumeDocument(new Uint8Array(await pdf.arrayBuffer()),pdf.name);
  return { ...result, source:"Extracted résumé document text" };
}

async function form(req: IncomingMessage, maxBytes=2048) {
  if (!req.headers["content-type"]?.startsWith("application/x-www-form-urlencoded")) throw new Error("Invalid form");
  if(Number(req.headers["content-length"]??0)>maxBytes)throw new Error("Form too large");
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > maxBytes) throw new Error("Form too large");
    chunks.push(bytes);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

// Recognize a small set of natural-language summary requests; preserve raw Gmail operators.
export function normalizeMailQuery(input:string):string {
  const text=input.trim();
  const match=text.match(/^(?:please\s+)?summari[sz]e\s+(?:(?:the|my|an?|any)\s+)?(?:(?:latest|most recent|recent)\s+)?(?:e-?mails?|messages?)\b\s*(.*)$/i);
  if(!match)return text;
  let query=match[1].trim().replace(/[?]$/,"").trim();
  if(!query)return "in:anywhere";
  const from=query.match(/^from\s+(.+?)(?:\s+(?:about|regarding|with subject)\s+(.+))?$/i);
  if(from){
    const sender=from[1].trim();
    if(/^[^\s"{}:]+@[^\s"{}:]+$/.test(sender))return "from:"+sender+(from[2]?" "+from[2]:"");
    // A display-name search uses Gmail's quoted from filter.
    if(!/["{}:]/.test(sender))return 'from:"'+sender+'"'+(from[2]?" "+from[2]:"");
  }
  const subject=query.match(/^(?:about|regarding|with subject|subject)\s+(.+)$/i);
  return subject?subject[1].trim():query;
}

/** Translate common summary requests into Gmail search filters. Raw Gmail queries still work. */
export function summaryMailQuery(input:string):string {
  let query=input.trim().replace(/^(?:please\s+|can you\s+|could you\s+)*/i,"").replace(/^summari[sz]e\s+/i,"").replace(/[?]$/,"").trim();
  query=query.replace(/^(?:(?:all|every|the|my|any|an?|most recent|latest|recent)\s+)+/i,"");
  const unread=/^unread\s+/i.test(query);
  if(unread)query=query.replace(/^unread\s+/i,"");
  query=query.replace(/^(?:e-?mails?|mails?|messages?)\b\s*/i,"").replace(/^i received\s*/i,"").trim();
  let date="";
  if(/\btoday$/i.test(query)){date="newer_than:1d";query=query.replace(/\btoday$/i,"").trim();}
  else if(/\blast week$/i.test(query)){date="newer_than:7d";query=query.replace(/\blast week$/i,"").trim();}
  else if(/\byesterday$/i.test(query)){date="newer_than:2d older_than:1d";query=query.replace(/\byesterday$/i,"").trim();}
  const filter=query?normalizeMailQuery("summarize email "+query):"";
  return [unread?"is:unread":"",filter,date].filter(Boolean).join(" ")||"in:anywhere";
}

/** Resolve calendar dates in the user's time zone; Gmail accepts epoch-second search boundaries. */
function mailDateFilter(when:string,zone:string,now:Date):string {
  if(!when)return "";
  let format:Intl.DateTimeFormat,weekday:Intl.DateTimeFormat;
  try{format=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});weekday=new Intl.DateTimeFormat("en-US",{timeZone:zone,weekday:"short"});}
  catch{format=new Intl.DateTimeFormat("en-CA",{timeZone:"UTC",year:"numeric",month:"2-digit",day:"2-digit"});weekday=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"short"});}
  const day=(ms:number)=>format.format(new Date(ms));
  const midnight=(end:number)=>{
    const label=day(end);let lo=Math.floor(end/1000)-36*3600,hi=Math.floor(end/1000);
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(day(mid*1000)===label)hi=mid;else lo=mid+1;}
    return lo;
  };
  const today=midnight(now.getTime());
  const previous=(seconds:number,days:number)=>{for(let i=0;i<days;i++)seconds=midnight(seconds*1000-1000);return seconds;};
  const days=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].indexOf(weekday.format(now));
  const monday=previous(today,Math.max(days,0));
  if(when==="yesterday"||when==="yesterdays")return "after:"+previous(today,1)+" before:"+today;
  if(when==="this week")return "after:"+monday;
  if(when==="last week")return "after:"+previous(monday,7)+" before:"+monday;
  if(/^(?:past|last) (?:7 days|seven days)$|^past week$/.test(when))return "newer_than:7d";
  return "after:"+today;
}

/** Resolve common mailbox intents before asking a model to generate a search. */
export function simpleMailPlan(input:string,zone="UTC",now=new Date()):{query:string;focus:string}|null{
  let request=input.toLowerCase().trim().replace(/[’']/g,"").replace(/[?.!]+$/,"").replace(/\b(?:summerize|summarise|summarize)\b/g,"summarize").replace(/\s+/g," ");
  request=request.replace(/^(?:please )/,"").replace(/^(?:can|could|would) you /,"");
  const date=request.match(/\b(today|yesterday|this week|last week|past week|(?:last|past) (?:7|seven) days)$/);
  const when=date?.[1]||"";
  const body=(date?request.slice(0,date.index):request).trim().replace(/\s+(?:from|in|during|over|for)(?: the)?$/,"");
  const intent=body.replace(/^(?:summarize(?: me)?|tell me (?:what(?:s| is) in|about)|tell me|what(?:s| is) in|what (?:are|were|is|was)|show(?: me)?|find(?: me)?|list(?: me)?|give me|which(?: are| were)?) /,"").replace(/^(?:(?:all|every|the|my|any|recent|latest) )+/,"").trim();
  const dateQuery=mailDateFilter(when,zone,now);
  const join=(...parts:string[])=>parts.filter(Boolean).join(" ");
  if(/^(?:(?:linkedin )?(?:job alerts?|job alert e-?mails?) (?:from linkedin)|linkedin (?:job alerts?|job alert e-?mails?|job notifications?|jobs?|job e-?mails?))$/.test(intent)){
    return {query:join("from:linkedin.com {subject:job subject:jobs subject:alert}",dateQuery),focus:"LinkedIn job alert subjects, roles, employers and locations where provided"};
  }
  if(/^(?:important|priority|starred|unread)(?: (?:e-?mails?|mails?|messages?))?$/.test(intent)){
    const flag=intent.split(" ")[0];
    const filter=flag==="important"||flag==="priority"?"{is:important is:starred}":flag==="starred"?"is:starred":"is:unread";
    return {query:join(filter,dateQuery),focus:flag==="important"||flag==="priority"?"Gmail-marked important or starred messages, key actions and dates":"Key points, actions, dates"};
  }
  const match=request.match(/^(?:summarize(?: me)?|tell me (?:what(?:s| is) in|about)|what(?:s| is) in|show me) (?:all |every |the |my )*(?:(todays|yesterdays) )?(?:(unread) )?(e-?mails?|mails?|messages?|inbox)(?: (?:i received )?(today|yesterday|this week|last week|past week|(?:last|past) (?:7|seven) days))?$/);
  if(match)return {query:join(match[2]?"is:unread":"",match[3]==="inbox"?"in:inbox":"",mailDateFilter(match[1]||match[4]||"",zone,now)),focus:"Key points, actions, dates"};
  if(/^(?:e-?mails?|mails?|messages?|inbox)$/.test(intent))return {query:join(intent==="inbox"?"in:inbox":"",dateQuery),focus:"Key points, actions, dates"};
  return null;
}

/** Build a conservative candidate search independent of model-generated Gmail syntax.
 * Candidate messages are evidence for the AI to evaluate, not established answers.
 * Explicit search operators or unrecognized dates must not be silently widened.
 */
export function candidateMailQuery(input:string,zone="UTC",now=new Date()):string|null {
  let text=input.toLowerCase().trim().replace(/[’']/g,"").replace(/[?.!]+$/,"");
  if(/\b(?:from|to|cc|bcc|subject|after|before|older|newer|older_than|newer_than|label|in|is|has|category|filename|deliveredto|list|rfc822msgid|larger|smaller):/i.test(text))return /^-?(?:from|to|cc|bcc|subject|after|before|older|newer|older_than|newer_than|label|in|is|has|category|filename|deliveredto|list|rfc822msgid|larger|smaller):/i.test(text)?input.trim():null;
  // Avoid silently ignoring user-specified dates we cannot parse confidently.
  const relative=text.match(/\b(today|yesterday|this week|last week|past week|(?:last|past) (?:7|seven) days)\b/);
  const numeric=text.match(/\b(?:last|past) (\d{1,3}) days?\b/);
  let date="";
  if(relative){date=mailDateFilter(relative[0],zone,now);text=text.replace(relative[0]," ");}
  else if(numeric&&Number(numeric[1])>=1&&Number(numeric[1])<=365){date="newer_than:"+Number(numeric[1])+"d";text=text.replace(numeric[0]," ");}
  if(/\b(?:before|after|between|since|on)\s+(?:\d|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)/i.test(text)||/\b(?:this|last|next) (?:month|year)\b/.test(text))return null;
  const flags:string[]=[];
  if(/\bunread\b/.test(text))flags.push("is:unread");
  if(/\bstarred\b/.test(text))flags.push("is:starred");
  if(/\bin(?: my| the)? inbox\b/.test(text))flags.push("in:inbox");
  if(/\b(?:spam|trash|deleted)\b/.test(text))return null;
  // Keep actual sender constraints when reliably parseable.
  const address=text.match(/\b(?:from|by)\s+([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/i);
  const sender=address??text.match(/\bfrom\s+([a-z0-9][a-z0-9 ._-]{1,70}?)(?=\s+(?:about|regarding|with|on|in|this|last|past|today|yesterday)\b|$)/i);
  if(sender){const value=sender[1].trim();if(!/[{}":]/.test(value)&&!/\b(?:the last|last|past|this|my inbox)\b/.test(value)){flags.push("from:"+ (address?value:'"'+value+'"'));text=text.replace(sender[0]," ");}}
  // Do not treat question words or generic mailbox/action words as required search terms.
  const stop=new Set(("a an and are as at about all any be been being by can could did do does email e emails mail mails message messages find for from get give had has have how i if in is it latest list me my of on or our please recent receive received receiving say said saying see send should show summarize summarise summerize tell that the their them there these they this those to was were what when where which who why will with would you your inbox important priority urgent action actions reply replies respond response follow up attention need needs needing require required pending unread starred any every read check today yesterday week days past last new updates update task tasks").split(" "));
  const words=[...new Set((text.match(/[\p{L}\p{N}][\p{L}\p{N}._-]{1,39}/gu)??[]).filter(w=>!stop.has(w)&&!w.includes("@")&&!/^\d+$/.test(w)))].slice(0,5);
  const terms=words.length===1?'"'+words[0]+'"':words.length>1?"{"+words.map(w=>'"'+w+'"').join(" ")+"}":"";
  // The time/sender/label scope is preserved; the model judges relevance from retrieved text.
  const scoped=[...flags,date,terms].filter(Boolean).join(" ");
  if(scoped)return scoped;
  // Generic triage needs candidate messages, not a literal search for "important" or "reply".
  if(/\b(?:e-?mails?|mails?|messages?|inbox|attention|reply|replies|respond|urgent|important)\b/i.test(input))return "newer_than:30d";
  return null;
}

export function createGmailHandler(config: OAuthConfig, fetcher: typeof fetch = fetch, emailModel=createEmailModel(), browserMode=process.env.EMAIL_MODEL_PROVIDER==="browser") {
  let origin = "";
  try {
    const uri = new URL(config.redirectUri);
    if (uri.protocol === "https:" && uri.pathname === "/auth/google/callback" && !uri.search && !uri.hash && !uri.username && !uri.password) origin = uri.origin;
  } catch { /* disabled until valid configuration is supplied */ }
  const enabled = Boolean(origin && config.clientId && config.clientSecret);
  const pending = new Map<string, Pending>();
  const sessions = new Map<string, Session>();
  const sendQuota = new Map<string,{start:number;count:number}>();
  let matchingRequests = 0;
  let aiActive=0, aiDay=Math.floor(Date.now()/86400000), aiCalls=0;
  const aiSessions=new Set<Session>();
  function sweep() {
    const now = Date.now();
    for (const [key, value] of pending) if (value.expires <= now) pending.delete(key);
    for (const [key, value] of sessions) {
      if (value.expires <= now) sessions.delete(key);
      else if(value.draft && value.draft.expires<=now)delete value.draft;
    }
    for(const [key,q] of sendQuota)if(now-q.start>=SEND_WINDOW)sendQuota.delete(key);
  }
  const cleanup = setInterval(sweep, 60_000);
  cleanup.unref();

  const clearSession = (req: IncomingMessage, res: ServerResponse) => {
    const key=cookie(req, "__Host-cea_session");
    sessions.delete(key);
    pending.delete(cookie(req,"__Host-cea_state"));
    setCookie(res,"__Host-cea_state","",0);
    for(const [id,attempt] of pending)if(attempt.upgradeSessionId===key)pending.delete(id);
    setCookie(res, "__Host-cea_session", "", 0);
  };

  function gmail<T>(session: Session, path: string) {
    return json<T>(fetcher, "https://gmail.googleapis.com/gmail/v1/users/me/" + path, {
      headers: { Authorization: "Bearer " + session.token }
    });
  }

  const modelName=browserMode?"Qwen · on-device":emailModel.provider||"AI model";
  const nav = (session: Session) => `<section><small>Connected as</small><p><strong>${escape(session.email)}</strong></p><div class="nav"><a class="button" href="/gmail/agent">AI email agent</a><a class="button" href="/gmail">Inbox</a><a class="button" href="/gmail/alerts">LinkedIn job alerts</a><a class="button" href="/gmail/match">Match résumé</a><a class="button" href="/gmail/compose">Compose email</a><a href="/account">My account</a></div><form method="post" action="/gmail/disconnect"><button class="secondary">Sign out of Gmail</button></form><small>${session.canSend?"Read and send enabled. Each message requires a review and explicit approval.":"Read-only access. Sending requires separate permission."} Messages cannot be deleted or edited.</small></section>`;
  const login = () => `<section><h2>Connect your Gmail</h2><p>Search your own mailbox by sender, subject, date or keyword, and open any matching email for its summary. Also read existing LinkedIn job-alert emails. Sending requires a separate consent step and message approval. Gmail access expires within an hour; sign in again after a restart or expiration.</p><form method="post" action="/auth/google"><button>Connect Gmail</button></form><p class="muted">This is a limited test, not a public ChatGPT app. Access is kept in memory and emails are retrieved only when requested. See the <a href="/privacy">privacy notice</a> before connecting. <a href="https://myaccount.google.com/connections" rel="noreferrer">Manage Google account permissions</a>.</p></section>`;

  const aiWelcome=(session?:Session)=>browserMode?`<section><h2>AI Email Agent</h2><p>The free Qwen model runs in your browser. <a href="/#summary">Open the email chat</a>.</p></section>`:`<section><h2>AI Email Agent</h2><p><strong>Assistant:</strong> What would you like me to find and summarize in your Gmail?</p><p class="muted">Example: “Summarize every email”, “What emails need a reply?” or “Summarize emails about interviews from last week”.</p>${!emailModel.enabled?`<p class="notice">${escape(modelName)} not connected. The project administrator must enable the configured model before AI requests can run.</p>`:""}${session?`<form method="post" action="/gmail/search"><label for="ai-q">Message the agent</label><textarea id="ai-q" name="q" rows="4" maxlength="200" placeholder="Summarize every email in my inbox" required></textarea><input type="hidden" name="action" value="ai-summary"><label><input style="width:auto" type="checkbox" name="aiConsent" value="yes" required> Allow the requested email text and search request to be processed by ${escape(modelName)} for this run. <a href="/privacy">Privacy notice</a></label><button ${emailModel.enabled?"":"disabled"}>Send message</button></form><p class="muted">Read-only. The AI beta processes up to ${modelName==="Qwen · Ollama"?200:500} matching messages per request, with bounded text per message. The agent cannot send, edit or delete messages. <a href="/gmail">Use the local summary instead</a>.</p>`:`<form method="post" action="/auth/google"><input type="hidden" name="return" value="agent"><button>Connect Gmail to chat</button></form><p class="muted">Connect your own authorized Google test account first. The agent cannot access anyone else's mailbox.</p>`}</section>`;
  const searchForm = (query="") => `<section><h2>Find and summarize any email</h2><p>Search your mailbox (including archived and sent mail) by sender, subject, date, or keyword. Enter a request like “Summarize the email from recruiter@example.com about interview” or use Gmail search operators such as <code>from:</code>, <code>subject:</code>, <code>after:</code> or <code>in:anywhere</code> (includes Spam and Trash).</p><form method="post" action="/gmail/search"><label for="q">Email to summarize</label><input id="q" name="q" maxlength="200" value="${escape(query)}" placeholder="Summarize email from..." required> <button name="action" value="summary">Ask for summaries</button> <button class="secondary" name="action" value="search">Find emails</button></form><form method="post" action="/gmail/search"><input type="hidden" name="q" value="Summarize every email"><button name="action" value="summary">Summarize all emails</button></form><small>Ask for summaries automatically processes every matching email in batches. Only your connected mailbox is searched.</small></section>`;
  async function listing(res: ServerResponse, session: Session, query: string, title: string, pageToken="",displayQuery="") {
    const params = new URLSearchParams({ maxResults: "10", q: query });
    if(pageToken)params.set("pageToken",pageToken);
    const result = await gmail<{ messages?: { id?: string }[]; nextPageToken?:string }>(session, "messages?" + params);
    const ids = (result.messages ?? []).map(x => x.id ?? "").filter(x => ID.test(x)).slice(0, 10);
    const messages = await Promise.allSettled(ids.map(id => gmail<GoogleMessage>(session, "messages/" + encodeURIComponent(id) + "?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date")));
    const next = typeof result.nextPageToken==="string"&&validPageToken(result.nextPageToken)?result.nextPageToken:"";
    const more = next?`<form method="post" action="/gmail/search"><input type="hidden" name="q" value="${escape(displayQuery||query)}"><input type="hidden" name="pageToken" value="${escape(next)}"><button>More matching emails</button></form>`:"";
    page(res, 200, nav(session) + searchForm(displayQuery) + `<h2>${escape(title)}</h2>` +
      (messages.length ? messages.map((entry, i) => {if(entry.status!=="fulfilled")return "";const item=entry.value;return `<article><a class="message-title" href="/gmail/message/${encodeURIComponent(ids[i])}">${escape(header(item,"Subject") || "(No subject)")}</a><p><small>${escape(header(item,"From"))} · ${escape(header(item,"Date"))}</small></p><p>${escape((item.snippet ?? "").slice(0, 600))}</p><a class="button" href="/gmail/message/${encodeURIComponent(ids[i])}">Summarize this email</a></article>`;}).join("") : "<p>No matching messages. Try a different sender or keyword.</p>")+(messages.some(m=>m.status==="rejected")?"<p class='notice'>Some matching messages could not be loaded.</p>":"")+more);
  }
  function validPageToken(token:string){return token.length<=1000&&!/[\x00-\x20\x7f]/.test(token);}

  const sendConsent=()=>`<section><h2>Enable email sending</h2><p>Continue with the same Google account to grant Gmail send permission. This never sends email by itself. Each message must be composed, reviewed and approved by you.</p><form method="post" action="/gmail/authorize-send"><button>Authorize email sending</button></form><p class="muted">You can remain read-only or revoke access in your Google account. <a href="/gmail">Back to inbox</a></p></section>`;
  const composeForm=()=>`<section><h2>Compose email</h2><p>Write a single plain-text email. You will review the exact message before sending. Up to three send attempts per Gmail account per hour in this beta.</p><form method="post" action="/gmail/review"><label for="to">Recipient email</label><input type="email" id="to" name="to" maxlength="254" placeholder="name@example.com" required><label for="subject">Subject</label><input id="subject" name="subject" maxlength="200" required><label for="body">Message</label><textarea id="body" name="body" rows="10" maxlength="6000" required></textarea><button style="margin-top:14px">Review email</button></form><p class="muted">No attachments, bulk sending, or automated replies. A draft stays in this short-lived session for up to ten minutes and is not stored in the database.</p></section>`;
  const reviewForm=(session:Session)=>{
    const draft=session.draft!;
    return `<section><h2>Review email before sending</h2><p><strong>From:</strong> ${escape(session.email)}</p><p><strong>To:</strong> ${escape(draft.to)}</p><p><strong>Subject:</strong> ${escape(draft.subject)}</p><pre>${escape(draft.body)}</pre><form method="post" action="/gmail/send"><input type="hidden" name="approval" value="${escape(draft.id)}"><label><input style="width:auto" type="checkbox" name="confirm" value="yes" required> I have reviewed this email and approve sending it to the shown recipient.</label><button>Approve &amp; send email</button></form><form method="post" action="/gmail/cancel"><button class="secondary">Cancel draft</button></form></section>`;
  };
  const matchForm = () => `<section><h2>Match a résumé to LinkedIn job alerts</h2><p>Compare the actual résumé text against up to ten recent job-alert emails. Upload a text-based PDF, DOCX or TXT (up to 4 MB; PDF first 30 pages) or paste résumé text instead. Scanned PDFs require OCR before upload.</p><form method="post" action="/gmail/match" enctype="multipart/form-data"><label for="pdf">Résumé document (optional)</label><input id="pdf" name="pdf" type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"><label for="resume" style="margin-top:16px">Or paste résumé text (takes priority)</label><textarea id="resume" name="resume" rows="7" maxlength="50000" placeholder="Paste actual work experience, skills, projects, and education"></textarea><p class="muted">The résumé and email content are processed on this server for this request. No external AI service receives them. Results are evidence-based previews, not hiring predictions or verified live vacancies.</p><button>Match résumé</button></form></section>`;
  const bullets = (items:string[],empty:string) => items.length ? "<ul>"+items.map(item=>"<li>"+escape(item)+"</li>").join("")+"</ul>" : "<p class='muted'>"+escape(empty)+"</p>";
  const summaryBox = (text:string, subject:string, excerpt:boolean) => {
    const summary=summarizeEmail(text,subject);
    return `<section><h2>Email summary · local NLP</h2>${excerpt?"<p class='notice'>Only a short email preview was available. The summary is incomplete.</p>":""}<h3>Key points</h3>${bullets(summary.bullets,"Not enough readable text.")}<h3>Possible actions mentioned</h3>${bullets(summary.actionLines,"No explicit action detected.")}<h3>Dates and times mentioned</h3>${bullets(summary.dateLines,"No explicit date or time detected.")}<small>${escape(summary.note)}</small></section>`;
  };

  function summaryAgentPage(res:ServerResponse,session:Session,request:string,ai=false){
    page(res,200,nav(session)+(ai?aiWelcome(session):searchForm(request))+`<section id="summary-agent"><h2>${ai?"AI Email Agent · "+escape(modelName):"Local email summary"}</h2><p><strong>You:</strong> ${escape(request)}</p><p><strong>Assistant:</strong> I will search your connected mailbox and summarize each matching message.</p><input type="hidden" id="agent-mode" value="${ai?"ai":"local"}"><input type="hidden" id="agent-query" value="${escape(request)}"><p class="muted">Automatically reads matching messages in batches of ten, including archived and sent mail. Spam and Trash are excluded unless explicitly requested with in:anywhere. Keep this page open. No emails are sent, edited or deleted.</p><p role="status" aria-live="polite" id="agent-status">Starting…</p><div class="nav"><button type="button" id="agent-pause" class="secondary">Pause</button><button type="button" id="agent-resume" hidden>Resume / retry</button></div><noscript>JavaScript is required to run all batches. Use Find emails to browse individual messages.</noscript></section><div id="agent-results"></div>`,true);
  }

  async function summaryBatch(req:IncomingMessage,res:ServerResponse,session:Session){
    const fields=await form(req,6144);
    const request=(fields.get("q")??"").trim(), token=fields.get("pageToken")??"", browser=fields.get("mode")==="browser", ai=fields.get("mode")==="ai"||browser;
    const respond=(status:number,data:unknown)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(data));};
    if(!request||request.length>200||!validPageToken(token)){respond(400,{error:"Invalid summary request"});return;}
    const zone=(fields.get("zone")??"UTC").slice(0,80);
    const simple=simpleMailPlan(request,zone);
    let query=simple?simple.query:summaryMailQuery(request),focus="",stage="gmail_search";
    if(ai){
      if((browser?!browserMode:browserMode||!emailModel.enabled)||!session.aiRun||Boolean(session.aiRun.browser)!==browser||session.aiRun.request!==request){respond(403,{error:"Start an AI request and consent to AI processing first."});return;}
      if(aiActive>=2||aiSessions.has(session)){respond(429,{error:"AI agent is busy; resume shortly."});return;}
      const day=Math.floor(Date.now()/86400000);if(day!==aiDay){aiDay=day;aiCalls=0;}
      if(aiCalls>=100||session.aiRun.pages>=(browser?(session.aiRun.fast?20:50):100)){respond(429,{error:"AI beta processing limit reached."});return;}
      aiActive++;aiSessions.add(session);aiCalls++;session.aiRun.pages++;
    }
    try{
    if(ai){
      const run=session.aiRun!;
      if(!run.focus&&!browser){stage="model_plan";const plan=simpleMailPlan(request,run.zone)||await emailModel.plan(request);run.query=plan.query;run.candidate=candidateMailQuery(request,run.zone)??undefined;run.focus=plan.focus||"Key points, actions, dates";}
      query=run.query;focus=run.focus;
    }
    stage="gmail_search";
    const fast=browser&&session.aiRun?.fast===true;
    const batchSize=ai?(fast?10:browser?4:modelName==="Qwen · Ollama"?2:5):10;
    const params=new URLSearchParams({maxResults:String(batchSize),q:query});
    if(/(?:^|\s)in:anywhere(?:\s|$)/i.test(request))params.set("includeSpamTrash","true");
    if(token)params.set("pageToken",token);
    type SearchResult={messages?:{id?:string}[];nextPageToken?:string;resultSizeEstimate?:number};
    const search=async()=>{const result=await gmail<SearchResult>(session,"messages?"+params);
      if(!result||typeof result!=="object"||(result.messages!==undefined&&!Array.isArray(result.messages)))throw Error("Invalid Gmail search response");
      return result;};
    let result=await search();
    const run=ai?session.aiRun:undefined;
    // Recover once, without changing a pagination query or sending mailbox content to another service.
    if(run&&!fast&&!token&&run.pages===1&&!(result.messages?.length)&&run.candidate!==undefined&&run.candidate!==query){
      run.initialQuery=query;run.recovered=true;query=run.candidate;run.query=query;params.set("q",query);result=await search();
    }
    let mailboxHasMessages:boolean|undefined;
    if(!token&&!(result.messages?.length)){
      const check=await gmail<SearchResult>(session,"messages?"+new URLSearchParams({maxResults:"1"}));
      mailboxHasMessages=Array.isArray(check.messages)&&check.messages.length>0;
      console.info("Mailbox search returned zero results; mailbox "+(mailboxHasMessages?"nonempty":"empty")+"; candidate retry "+(run?.recovered?"yes":"no"));
    }
    const diagnostic={query,recovered:run?.recovered??false,initialQuery:run?.initialQuery,mailboxHasMessages};
    const ids=(result.messages??[]).map(x=>x.id??"").filter(x=>ID.test(x)).slice(0,10);
    const messages=await Promise.allSettled(ids.map(id=>gmail<GoogleMessage>(session,"messages/"+encodeURIComponent(id)+"?format=full")));
    const inputs=messages.flatMap((record,i)=>{
      if(record.status!=="fulfilled")return [];
      const msg=record.value;
      return [{id:ids[i],subject:header(msg,"Subject"),sender:header(msg,"From"),date:header(msg,"Date"),body:plainText(msg.payload)||htmlToText(htmlBody(msg.payload))||msg.snippet||""}];
    });
    if(browser){
      const summaries=messages.map((record,i)=>{
        const id=ids[i];
        if(record.status!=="fulfilled")return {id,error:"Could not load this message. Open the source to retry."};
        const msg=record.value,full=plainText(msg.payload)||htmlToText(htmlBody(msg.payload)),body=full||msg.snippet||"";
        const subject=header(msg,"Subject")||"(No subject)";
        // Extractive evidence is immediate. Avoid repeating explicit credential/verification-code lines.
        const safeBody=body.split(/\n/).filter(line=>!/(?:one.time (?:password|code)|verification code|security code|password\s*[:=]|\bOTP\b)/i.test(line)).join("\n");
        const summary=summarizeEmail(safeBody,subject,fast?3:2);
        const metadata={id,subject,sender:header(msg,"From"),date:header(msg,"Date"),excerpt:!full};
        if(fast)return {...metadata,...summary};
        return {...metadata,...summary,body:safeBody.slice(0,1300),excerpt:!full||safeBody.length>1300};
      });
      const next=typeof result.nextPageToken==="string"&&validPageToken(result.nextPageToken)?result.nextPageToken:"";
      respond(200,{summaries,nextPageToken:next,estimate:result.resultSizeEstimate??null,...diagnostic,fast});return;
    }
    stage="model_summary";
    const modelResults=ai&&inputs.length?await emailModel.summarize("User request: "+request+"\nSearch focus: "+focus,inputs):undefined;
    const summaries=messages.map((record,i)=>{
      const id=ids[i];
      if(record.status!=="fulfilled")return {id,error:"Could not load this message. Open the source to retry."};
      const message=record.value;
      const body=plainText(message.payload)||htmlToText(htmlBody(message.payload));
      const metadata={id,subject:header(message,"Subject")||"(No subject)",sender:header(message,"From"),date:header(message,"Date"),excerpt:!body};
      if(ai){const summary=modelResults?.get(id);return summary?{...metadata,...summary}:{...metadata,error:modelName+" did not return a summary for this message."};}
      return {...metadata,...summarizeEmail(body||message.snippet||"",header(message,"Subject"))};
    });
    const next=typeof result.nextPageToken==="string"&&validPageToken(result.nextPageToken)?result.nextPageToken:"";
    respond(200,{summaries,nextPageToken:next,estimate:result.resultSizeEstimate??null,...diagnostic,answer:ai?modelResults?.answer:undefined});
    }catch(error){
      const category=error instanceof EmailModelError?error.code:stage.startsWith("model")?"model_response":"gmail_request";
      // Only fixed diagnostic labels; never log raw errors, email content, prompts or secrets.
      console.warn("Email summary failed: "+stage+" / "+category);
      const message=error instanceof EmailModelError?error.message:stage.startsWith("model")?modelName+" returned an invalid response. Try a narrower search or retry.":"Gmail could not load the matching messages. Reconnect Gmail and try again.";
      respond(502,{error:message,stage,category});
    }
    finally{if(ai){aiActive--;aiSessions.delete(session);}}
  }

  async function matchResume(req:IncomingMessage,res:ServerResponse,session:Session) {
    if(matchingRequests>=3){page(res,503,nav(session)+"<p>Matching is busy. Try again shortly.</p>");return;}
    matchingRequests++;
    try {
      let candidate;
      try {candidate=await resumeForm(req);} catch(error) {
        page(res,400,nav(session)+"<p class='notice'>"+escape(error instanceof Error?error.message:"Could not read résumé.")+"</p>"+matchForm());return;
      }
      const params=new URLSearchParams({maxResults:"10",q:"from:linkedin.com {subject:job subject:jobs subject:alert}"});
      const results=await gmail<{messages?:{id?:string}[]}>(session,"messages?"+params);
      const ids=(results.messages??[]).map(x=>x.id??"").filter(x=>ID.test(x)).slice(0,10);
      // Request the actual alert bodies, but tolerate unavailable individual messages.
      const loaded=await Promise.allSettled(ids.map(id=>gmail<GoogleMessage>(session,"messages/"+encodeURIComponent(id)+"?format=full")));
      const jobs=loaded.flatMap((result,i)=>{
        if(result.status!=="fulfilled")return [];
        const message=result.value, html=htmlBody(message.payload);
        return extractAlert({id:ids[i],subject:header(message,"Subject"),date:header(message,"Date"),html,text:plainText(message.payload)||htmlToText(html)||message.snippet||""});
      });
      const ranked=rankJobs(candidate.text,jobs);
      const unavailable=loaded.filter(x=>x.status==="rejected").length;
      const missing="Not explicitly stated in the alert";
      const render=(job:ReturnType<typeof rankJobs>[number])=>`<article><h3>${job.url?`<a href="${escape(job.url)}" rel="noreferrer">${escape(job.title)}</a>`:escape(job.title)}</h3><p><strong>${escape(job.classification)}</strong></p><p><small>${escape(job.sourceKind==="job"?"Job link extracted from alert":"Alert only; no individual job link")} · ${escape(job.sourceDate)}</small></p><p><strong>Company:</strong> ${escape(job.company??missing)}<br><strong>Location:</strong> ${escape(job.location??missing)}<br><strong>Salary:</strong> ${escape(job.salary??missing)}<br><strong>Experience:</strong> ${escape(job.requiredExperience??missing)}</p><p><strong>Matching named skills:</strong> ${escape(job.matches.join(", ")||"None detected")}</p><p><strong>Skills mentioned but not found in résumé:</strong> ${escape(job.missing.join(", ")||"None detected")}</p><p><small>${escape(job.experienceComparison)}</small></p><details><summary>Alert evidence</summary><pre>${escape(job.context||"No readable job details")}</pre></details><p><a href="/gmail/message/${encodeURIComponent(job.sourceId)}">Open source email</a></p></article>`;
      const profileSkills=extractSkills(candidate.text);
      page(res,200,nav(session)+`<section><h2>Résumé match results</h2><p><strong>${escape(candidate.source)}</strong> · ${candidate.text.length.toLocaleString()} readable characters</p>${candidate.limited?"<p class='notice'>Text was shortened at the extraction limit.</p>":""}<p>Detected named skills: ${escape(profileSkills.join(", ")||"No supported skill names detected; manually review the résumé.")}</p><details><summary>Review extracted résumé text</summary><pre>${escape(candidate.text)}</pre></details><p>Analyzed ${loaded.length-unavailable} of ${ids.length} recent alerts. Found ${ranked.filter(x=>x.sourceKind==="job").length} distinct listing links and ${ranked.filter(x=>x.sourceKind==="alert").length} alert-only entries.</p>${unavailable?"<p class='notice'>Some alerts were unavailable and were not ranked.</p>":""}<p class="muted">The ranking uses named skill overlap, visible role-title words and explicitly stated experience. It does not verify actual vacancies, infer age, or invent missing details. Older alerts and snippets may be incomplete.</p><a href="/gmail/match">Analyze another résumé</a></section>`+(ranked.length?ranked.slice(0,15).map(render).join(""):"<p>No LinkedIn job alerts available. Set up LinkedIn email alerts and try again.</p>"));
    } finally{matchingRequests--;}
  }

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname;
    if (!["/auth/google", "/auth/google/callback", "/gmail", "/gmail/search", "/gmail/agent", "/gmail/chat-status", "/gmail/chat-start", "/gmail/summary-batch", "/gmail/disconnect", "/gmail/alerts", "/gmail/match", "/gmail/compose", "/gmail/authorize-send", "/gmail/review", "/gmail/send", "/gmail/cancel"].includes(path) && !path.startsWith("/gmail/message/")) return false;
    sweep();
    if(path==="/gmail/chat-status"&&req.method==="GET"){
      const session=sessions.get(cookie(req,"__Host-cea_session"));
      res.writeHead(200,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff"});
      res.end(JSON.stringify({connected:Boolean(session),configured:browserMode||emailModel.enabled,gmailEnabled:enabled,provider:modelName,account:session?.email??null,mailboxVersion:"mail-search-v3",maxEmails:browserMode||modelName==="Qwen · Ollama"?200:500}));return true;
    }
    if (!enabled) { page(res, 503, "<section><h2>Gmail configuration incomplete</h2><p>The server needs a valid Google OAuth client and HTTPS callback URL.</p></section>"); return true; }
    if (req.method === "POST" && req.headers.origin !== origin) {
      page(res, 403, "<p>Request rejected. Return to <a href='/gmail'>Gmail</a>.</p>"); return true;
    }
    try {
      if ((path === "/auth/google" || path === "/gmail/authorize-send") && req.method === "POST") {
        const upgrade=path==="/gmail/authorize-send";
        const upgradeSessionId=upgrade?cookie(req,"__Host-cea_session"):undefined;
        if(upgrade&&(!upgradeSessionId||!sessions.has(upgradeSessionId))){page(res,401,login());return true;}
        if (pending.size >= LIMIT || (!upgrade&&sessions.size >= LIMIT)) { page(res, 503, "<p>Test capacity reached. Try again later.</p>"); return true; }
        pending.delete(cookie(req, "__Host-cea_state"));
        const key = secret(), state = secret(), verifier = secret();
        const returnTarget=!upgrade?(await form(req).catch(()=>new URLSearchParams())).get("return"):null;
        const agentReturn=returnTarget==="agent",summaryReturn=returnTarget==="summary";
        pending.set(key, { state, verifier, expires: Date.now() + STATE_TTL, upgradeSessionId, agentReturn, summaryReturn });
        setCookie(res, "__Host-cea_state", key, STATE_TTL / 1000);
        const params = new URLSearchParams({
          client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code",
          scope: upgrade?READ_SCOPE+" "+SEND_SCOPE:READ_SCOPE, access_type: "online", prompt: upgrade?"consent select_account":"select_account", include_granted_scopes:"false",
          state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256"
        });
        redirect(res, "https://accounts.google.com/o/oauth2/v2/auth?" + params);
        return true;
      }
      if (path === "/auth/google/callback" && req.method === "GET") {
        const key = cookie(req, "__Host-cea_state");
        const attempt = pending.get(key);
        pending.delete(key);
        setCookie(res, "__Host-cea_state", "", 0);
        if (!attempt || attempt.expires <= Date.now() || url.searchParams.get("state") !== attempt.state) {
          page(res, 400, "<p>Invalid or expired sign-in request. <a href='/gmail'>Start again</a>.</p>");
          return true;
        }
        const code = url.searchParams.get("code");
        if (!code || code.length > 4096 || url.searchParams.has("error")) {
          page(res, 400, "<p>Google authorization was not completed. <a href='/gmail'>Try again</a>.</p>");
          return true;
        }
        const upgradeSession=attempt.upgradeSessionId?sessions.get(attempt.upgradeSessionId):undefined;
        if(attempt.upgradeSessionId&&(!upgradeSession||cookie(req,"__Host-cea_session")!==attempt.upgradeSessionId)){
          page(res,400,"<p>The original Gmail session has ended. <a href='/gmail'>Reconnect Gmail</a>.</p>");return true;
        }
        if (!upgradeSession && sessions.size >= LIMIT) { page(res, 503, "<p>Test capacity reached. Try again later.</p>"); return true; }
        const data = await json<GoogleToken>(fetcher, "https://oauth2.googleapis.com/token", {
          method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, grant_type: "authorization_code", code_verifier: attempt.verifier })
        });
        if (!data.access_token || data.token_type?.toLowerCase() !== "bearer" || !data.scope?.split(/\s+/).includes(READ_SCOPE) || !Number.isFinite(data.expires_in) || Number(data.expires_in) <= 0) {
          throw new Error("Missing Gmail read authorization");
        }
        const user: Session = { token: data.access_token, email: "", expires: Date.now() + Math.min(SESSION_TTL, Number(data.expires_in) * 1000), windowStart: Date.now(), requests: 0, canSend: Boolean(upgradeSession&&data.scope.split(/\s+/).includes(SEND_SCOPE)) };
        const profile = await gmail<{ emailAddress?: string }>(user, "profile");
        if (!profile.emailAddress || !isAddress(profile.emailAddress)) throw new Error("Missing Gmail account");
        user.email = profile.emailAddress;
        if(upgradeSession&&(!attempt.upgradeSessionId||sessions.get(attempt.upgradeSessionId)!==upgradeSession||upgradeSession.expires<=Date.now())){
          page(res,400,"<p>The original Gmail session has ended. <a href='/gmail'>Reconnect Gmail</a>.</p>");return true;
        }
        if(upgradeSession && upgradeSession.email.toLowerCase()!==user.email.toLowerCase()){
          page(res,403,"<p>The selected Google account differs from the connected inbox. No send permission was enabled. <a href='/gmail/compose'>Try again</a>.</p>");return true;
        }
        if(upgradeSession&&!user.canSend){
          page(res,403,"<p>Gmail send permission was not granted. Your read-only connection remains active. <a href='/gmail/compose'>Try again</a>.</p>");return true;
        }
        clearSession(req, res);
        const sessionId = secret();
        sessions.set(sessionId, user);
        setCookie(res, "__Host-cea_session", sessionId, Math.floor((user.expires - Date.now()) / 1000));
        redirect(res, upgradeSession?"/gmail/compose":attempt.summaryReturn?"/#summary":attempt.agentReturn?"/gmail/agent":"/gmail");
        return true;
      }
      if (path === "/gmail/disconnect" && req.method === "POST") {
        clearSession(req, res);
        redirect(res, "/gmail");
        return true;
      }
      const session = sessions.get(cookie(req, "__Host-cea_session"));
      if (!session) {
        if(path==="/gmail/agent"&&req.method==="GET"){page(res,200,aiWelcome());return true;}
        page(res, path === "/gmail" && req.method === "GET" ? 200 : 401, login()); return true;
      }
      if (Date.now() - session.windowStart > 60_000) { session.windowStart = Date.now(); session.requests = 0; }
      if (++session.requests > 12) { page(res, 429, "<p>Too many requests. Wait a minute and try again.</p>"); return true; }
      if(path==="/gmail/chat-start"&&req.method==="POST"){
        const data=await form(req,6144),request=(data.get("q")??"").trim();
        const reply=(status:number,body:unknown)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(body));};
        const browser=data.get("mode")==="browser";
        if((browser?!browserMode:browserMode||!emailModel.enabled)||data.get("aiConsent")!=="yes"){reply(403,{error:"An AI model must be configured and consent is required."});return true;}
        if(!request||request.length>200){reply(400,{error:"Enter a request of 1–200 characters."});return true;}
        if(aiSessions.has(session)){reply(429,{error:"The previous request is still processing. Try again shortly."});return true;}
        const zone=(data.get("zone")??"UTC").slice(0,80);
        const proposed=(data.get("query")??"").trim();
        if(browser&&(proposed.length>300||/[\x00-\x1f]/.test(proposed)||(/(?:in:(?:spam|trash|anywhere)|is:(?:spam|trash))/i.test(proposed)&&!/(?:spam|trash|in:anywhere)/i.test(request)))){reply(400,{error:"The proposed Gmail filter is invalid. Try a different request."});return true;}
        const quickPlan=browser?simpleMailPlan(request,zone):null;
        const plan=quickPlan?.focus.startsWith("Gmail-marked important or starred")?null:quickPlan;
        const candidate=browser?candidateMailQuery(request,zone):null;
        const auto=browser&&data.get("auto")==="yes"&&!data.has("query");
        const useCandidate=browser&&data.get("candidate")==="yes";
        // A real Gmail search can be used as-is; other questions still use the model for reasoning.
        const direct=Boolean(browser&&candidate!==null&&/^(?:-?(?:from|to|subject|after|before|newer_than|older_than|is|has|in|label|category):)/i.test(request));
        const scoped=Boolean(auto&&!plan&&!direct&&candidate!==null&&/\b(?:after|before|newer_than|from|is|in):/i.test(candidate));
        if(scoped){
          // Date, sender, inbox and label scopes should not depend on an LLM guessing Gmail syntax.
          // If keywords overconstrain an explicit date window, search that same window without them.
          const scope=candidate!.replace(/\{(?:"[^"]+"\s*)+\}|(?<!:)\s+"[^"]+"$/g,"").trim();
          const alternate=scope!==candidate&&/\b(?:after|before|newer_than|from|is|in):/i.test(scope)?scope:undefined;
          session.aiRun={request,query:candidate!,focus:request,pages:0,zone,browser,fast:false,candidate:alternate};
          reply(200,{ok:true,needsModel:true,prepared:true,candidateAvailable:true,query:candidate});return true;
        }
        if(auto&&!plan&&!direct){session.aiRun=undefined;reply(200,{ok:true,needsModel:true,candidateAvailable:candidate!==null});return true;}
        if(useCandidate&&candidate===null){reply(400,{error:"Could not derive a safe candidate search. Please specify a date, sender or topic."});return true;}
        const fast=Boolean(auto&&(plan||direct));
        const query=browser?(plan?.query??((useCandidate||direct)?candidate!:proposed)):"";
        session.aiRun={request,query,focus:browser?(plan?.focus??request):"",pages:0,zone,browser,fast,candidate:candidate??undefined};reply(200,{ok:true,fast,focus:plan?.focus,query:browser?query:undefined});return true;
      }else if(path==="/gmail/agent"&&req.method==="GET"){page(res,200,nav(session)+aiWelcome(session));}
      else if(path==="/gmail/summary-batch"&&req.method==="POST"){
        await summaryBatch(req,res,session);
      }else if(path==="/gmail/compose"&&req.method==="GET"){
        page(res,200,nav(session)+(session.canSend?composeForm():sendConsent()));
      }else if(path==="/gmail/review"&&req.method==="POST"){
        if(!session.canSend){page(res,403,nav(session)+sendConsent());return true;}
        let draft:MailDraft|null=null;
        try{draft=validateDraft(await form(req,100000));}catch{}
        if(!draft){page(res,400,nav(session)+"<p class='notice'>Enter one valid email address, a subject (up to 200 characters), and a message (up to 6,000 characters). No email was sent.</p>"+composeForm());return true;}
        session.draft={...draft,id:secret(),expires:Date.now()+DRAFT_TTL};
        page(res,200,nav(session)+reviewForm(session));
      }else if(path==="/gmail/cancel"&&req.method==="POST"){
        delete session.draft;redirect(res,"/gmail/compose");
      }else if(path==="/gmail/send"&&req.method==="POST"){
        if(!session.canSend){page(res,403,nav(session)+sendConsent());return true;}
        let approval="",confirm="";
        try{const data=await form(req);approval=data.get("approval")??"";confirm=data.get("confirm")??"";}catch{}
        const draft=session.draft;
        if(!draft||draft.id!==approval||draft.expires<=Date.now()||confirm!=="yes"||session.expires<=Date.now()||sessions.get(cookie(req,"__Host-cea_session"))!==session){
          page(res,400,nav(session)+"<p>Review and approve a current draft before sending. No email was sent by this request.</p>"+composeForm());return true;
        }
        // Consume the one-time approval before the asynchronous call to prevent duplicate sends.
        delete session.draft;
        const key=createHash("sha256").update(session.email.toLowerCase()).digest("hex");
        const q=sendQuota.get(key)??{start:Date.now(),count:0};
        if(q.count>=SEND_LIMIT||(!sendQuota.has(key)&&sendQuota.size>=2000)){
          page(res,429,nav(session)+"<p>Sending limit reached. Try again later; no email was sent.</p>");return true;
        }
        q.count++;sendQuota.set(key,q);
        try{
          const raw=buildRawMessage(session.email,draft);
          const sent=await json<{id?:string}>(fetcher,"https://gmail.googleapis.com/gmail/v1/users/me/messages/send",{
            method:"POST",headers:{Authorization:"Bearer "+session.token,"Content-Type":"application/json"},body:JSON.stringify({raw})
          });
          if(!sent.id)throw new Error("Send not confirmed");
          page(res,200,nav(session)+"<section><h2>Email sent</h2><p>Gmail confirmed the approved message was sent.</p><p><strong>To:</strong> "+escape(draft.to)+"</p><p><strong>Subject:</strong> "+escape(draft.subject)+"</p><a href='/gmail/compose'>Compose another email</a></section>");
        }catch{
          // A timeout may occur after Gmail accepted the message; never retry automatically.
          page(res,502,nav(session)+"<section><h2>Sending was not confirmed</h2><p>Check Sent in Gmail before trying again. This service will not automatically retry.</p><a href='/gmail/compose'>Compose again</a></section>");
        }
      }else if (path === "/gmail" && req.method === "GET") {
        await listing(res, session, "in:inbox", "Recent inbox messages");
      } else if (path === "/gmail/alerts" && req.method === "GET") {
        await listing(res, session, "from:linkedin.com {subject:job subject:jobs subject:alert}", "LinkedIn job-alert emails");
      } else if(path==="/gmail/match" && req.method==="GET"){
        page(res,200,nav(session)+matchForm());
      } else if(path==="/gmail/match" && req.method==="POST"){
        await matchResume(req,res,session);
      } else if (path === "/gmail/search" && req.method === "POST") {
        const fields=await form(req,6144);
        const query = fields.get("q")?.trim() ?? "";
        const pageToken=fields.get("pageToken")??"";
        if (!query || query.length > 200 || !validPageToken(pageToken)) { page(res, 400, "<p>Enter a search of 1–200 characters. <a href='/gmail'>Back</a>.</p>"); return true; }
        if(fields.get("action")==="ai-summary"){
          if(browserMode||!emailModel.enabled||fields.get("aiConsent")!=="yes"){page(res,403,nav(session)+aiWelcome(session));return true;}
          session.aiRun={request:query,query:"",focus:"",pages:0};summaryAgentPage(res,session,query,true);
        }else if(fields.get("action")==="summary")summaryAgentPage(res,session,query);
        else await listing(res, session, normalizeMailQuery(query), "Matching emails", pageToken, query);
      } else if (path.startsWith("/gmail/message/") && req.method === "GET") {
        const id = path.slice("/gmail/message/".length);
        if (!ID.test(id)) { page(res, 400, "<p>Invalid message ID.</p>"); return true; }
        const message = await gmail<GoogleMessage>(session, "messages/" + encodeURIComponent(id) + "?format=full");
        const text = plainText(message.payload) || htmlToText(htmlBody(message.payload));
        const readable = text || message.snippet || "";
        page(res, 200, nav(session) + searchForm() + summaryBox(readable,header(message,"Subject"),!text) + `<article><h2>${escape(header(message,"Subject") || "(No subject)")}</h2><p><small>${escape(header(message,"From"))} · ${escape(header(message,"Date"))}</small></p>${text ? "<h3>Email text (up to 24,000 characters)</h3>" : "<h3>Email preview (plain text unavailable)</h3>"}<pre>${escape(text || message.snippet || "No plain-text body available.")}</pre></article><p class="muted">Attachments and original HTML are not displayed. Local extractive summary is available; generative AI is not enabled in this test.</p>`);
      } else {
        page(res, 405, "<p>Method not allowed. <a href='/gmail'>Back</a>.</p>");
      }
    } catch {
      // Do not log Google errors, codes, tokens, email text or search contents.
      if (!res.headersSent) page(res, 502, "<section><h2>Gmail request unsuccessful</h2><p>Google did not return the expected response. Check Gmail API access and OAuth test-user settings, or sign out and reconnect.</p><a href='/gmail'>Back to Gmail</a></section>");
      else res.end();
    }
    return true;
  }
  return { handle, clearSession, close: () => { clearInterval(cleanup); pending.clear(); sessions.clear(); sendQuota.clear(); } };
}

