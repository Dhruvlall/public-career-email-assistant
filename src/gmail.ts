import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extractAlert, extractPdf, extractSkills, htmlToText, PDF_MAX, rankJobs, RESUME_MAX, summarizeEmail } from "./career.js";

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
type Pending = { state: string; verifier: string; expires: number };
type Session = { token: string; email: string; expires: number; windowStart: number; requests: number };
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

function page(res: ServerResponse, status: number, content: string) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store, private",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'"
  });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Career &amp; Email Assistant</title><style>
  *{box-sizing:border-box}body{font:16px/1.55 system-ui,sans-serif;background:#f4f6fa;color:#18263b;margin:0}main{max-width:820px;margin:auto;padding:36px 22px}header{border-bottom:1px solid #d7dfeb;padding-bottom:15px;margin-bottom:28px}h1{font-size:1.8rem;line-height:1.2;margin:0 0 12px}h2{font-size:1.25rem;margin-top:25px}a{color:#174c9a}form{margin:12px 0}button,.button{background:#174c9a;color:white;border:0;border-radius:7px;padding:10px 16px;font:inherit;cursor:pointer;text-decoration:none;display:inline-block}button.secondary{background:#e7edf5;color:#23405f}section,article{background:white;border:1px solid #dbe2ed;border-radius:12px;padding:20px;margin:12px 0}p{margin:8px 0}small,.muted{color:#536478}.nav{display:flex;flex-wrap:wrap;gap:10px;align-items:center}textarea{display:block;width:100%;font:inherit;padding:12px;border:1px solid #a8b6c9;border-radius:7px;resize:vertical}details{margin:14px 0}summary{cursor:pointer;font-weight:600}ul{padding-left:24px}input{font:inherit;width:min(100%,420px);padding:10px;border:1px solid #a8b6c9;border-radius:7px}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}label{display:block;font-weight:600}.notice{border-left:4px solid #174c9a;padding:9px 14px;background:#e8effa}.message-title{font-weight:650;overflow-wrap:anywhere}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #e1a822;outline-offset:3px}
  </style><main><header><h1>Career &amp; Email Assistant</h1><p class="muted">Private Gmail connection · Test version</p></header>${content}</main></html>`);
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
  if (!pdf || typeof pdf === "string" || !pdf.size || pdf.size > PDF_MAX) throw new Error("Provide a text PDF of up to 4 MB or paste résumé text");
  const result = await extractPdf(new Uint8Array(await pdf.arrayBuffer()));
  return { ...result, source:"Extracted PDF text (first 30 pages)" };
}

async function form(req: IncomingMessage) {
  if (!req.headers["content-type"]?.startsWith("application/x-www-form-urlencoded")) throw new Error("Invalid form");
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > 2048) throw new Error("Form too large");
    chunks.push(bytes);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

export function createGmailHandler(config: OAuthConfig, fetcher: typeof fetch = fetch) {
  let origin = "";
  try {
    const uri = new URL(config.redirectUri);
    if (uri.protocol === "https:" && uri.pathname === "/auth/google/callback" && !uri.search && !uri.hash && !uri.username && !uri.password) origin = uri.origin;
  } catch { /* disabled until valid configuration is supplied */ }
  const enabled = Boolean(origin && config.clientId && config.clientSecret);
  const pending = new Map<string, Pending>();
  const sessions = new Map<string, Session>();
  let matchingRequests = 0;
  function sweep() {
    const now = Date.now();
    for (const [key, value] of pending) if (value.expires <= now) pending.delete(key);
    for (const [key, value] of sessions) if (value.expires <= now) sessions.delete(key);
  }
  const cleanup = setInterval(sweep, 60_000);
  cleanup.unref();

  const clearSession = (req: IncomingMessage, res: ServerResponse) => {
    sessions.delete(cookie(req, "__Host-cea_session"));
    setCookie(res, "__Host-cea_session", "", 0);
  };

  function gmail<T>(session: Session, path: string) {
    return json<T>(fetcher, "https://gmail.googleapis.com/gmail/v1/users/me/" + path, {
      headers: { Authorization: "Bearer " + session.token }
    });
  }

  const nav = (session: Session) => `<section><small>Connected as</small><p><strong>${escape(session.email)}</strong></p><div class="nav"><a class="button" href="/gmail">Inbox</a><a class="button" href="/gmail/alerts">LinkedIn job alerts</a><a class="button" href="/gmail/match">Match résumé</a></div><form method="post" action="/gmail/disconnect"><button class="secondary">Sign out of this test</button></form><small>Read-only access. This test cannot send, delete or modify messages.</small></section>`;
  const login = () => `<section><h2>Connect your Gmail</h2><p>Read your own recent emails and LinkedIn job-alert emails. No mail is sent or modified. Gmail access expires within an hour; sign in again after a restart or expiration.</p><form method="post" action="/auth/google"><button>Connect Gmail</button></form><p class="muted">This is a limited test, not a public ChatGPT app. Access is kept in memory and emails are retrieved only when requested. <a href="https://myaccount.google.com/connections" rel="noreferrer">Manage Google account permissions</a>.</p></section>`;

  async function listing(res: ServerResponse, session: Session, query: string, title: string) {
    const params = new URLSearchParams({ maxResults: "10", q: query });
    const result = await gmail<{ messages?: { id?: string }[] }>(session, "messages?" + params);
    const ids = (result.messages ?? []).map(x => x.id ?? "").filter(x => ID.test(x)).slice(0, 10);
    const messages = await Promise.all(ids.map(id => gmail<GoogleMessage>(session, "messages/" + encodeURIComponent(id) + "?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date")));
    page(res, 200, nav(session) + `<h2>${escape(title)}</h2><form method="post" action="/gmail/search"><label for="q">Search your email</label><input id="q" name="q" maxlength="200" placeholder="e.g. interview or from:linkedin.com" required> <button>Search</button></form>` +
      (messages.length ? messages.map((item, i) => `<article><a class="message-title" href="/gmail/message/${encodeURIComponent(ids[i])}">${escape(header(item,"Subject") || "(No subject)")}</a><p><small>${escape(header(item,"From"))} · ${escape(header(item,"Date"))}</small></p><p>${escape((item.snippet ?? "").slice(0, 600))}</p></article>`).join("") : "<p>No matching messages.</p>"));
  }

  const matchForm = () => `<section><h2>Match a résumé to LinkedIn job alerts</h2><p>Compare the actual résumé text against up to ten recent job-alert emails. Upload a text-based PDF (up to 4 MB, first 30 pages) or paste résumé text instead. Scanned PDFs require OCR before upload.</p><form method="post" action="/gmail/match" enctype="multipart/form-data"><label for="pdf">Résumé PDF (optional)</label><input id="pdf" name="pdf" type="file" accept="application/pdf,.pdf"><label for="resume" style="margin-top:16px">Or paste résumé text (takes priority)</label><textarea id="resume" name="resume" rows="7" maxlength="50000" placeholder="Paste actual work experience, skills, projects, and education"></textarea><p class="muted">The résumé and email content are processed on this server for this request. No external AI service receives them. Results are evidence-based previews, not hiring predictions or verified live vacancies.</p><button>Match résumé</button></form></section>`;
  const bullets = (items:string[],empty:string) => items.length ? "<ul>"+items.map(item=>"<li>"+escape(item)+"</li>").join("")+"</ul>" : "<p class='muted'>"+escape(empty)+"</p>";
  const summaryBox = (text:string, subject:string, excerpt:boolean) => {
    const summary=summarizeEmail(text,subject);
    return `<section><h2>Email summary · local NLP</h2>${excerpt?"<p class='notice'>Only a short email preview was available. The summary is incomplete.</p>":""}<h3>Key points</h3>${bullets(summary.bullets,"Not enough readable text.")}<h3>Possible actions mentioned</h3>${bullets(summary.actionLines,"No explicit action detected.")}<h3>Dates and times mentioned</h3>${bullets(summary.dateLines,"No explicit date or time detected.")}<small>${escape(summary.note)}</small></section>`;
  };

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
    if (!["/auth/google", "/auth/google/callback", "/gmail", "/gmail/search", "/gmail/disconnect", "/gmail/alerts", "/gmail/match"].includes(path) && !path.startsWith("/gmail/message/")) return false;
    sweep();
    if (!enabled) { page(res, 503, "<section><h2>Gmail configuration incomplete</h2><p>The server needs a valid Google OAuth client and HTTPS callback URL.</p></section>"); return true; }
    if (req.method === "POST" && req.headers.origin !== origin) {
      page(res, 403, "<p>Request rejected. Return to <a href='/gmail'>Gmail</a>.</p>"); return true;
    }
    try {
      if (path === "/auth/google" && req.method === "POST") {
        if (pending.size >= LIMIT || sessions.size >= LIMIT) { page(res, 503, "<p>Test capacity reached. Try again later.</p>"); return true; }
        pending.delete(cookie(req, "__Host-cea_state"));
        const key = secret(), state = secret(), verifier = secret();
        pending.set(key, { state, verifier, expires: Date.now() + STATE_TTL });
        setCookie(res, "__Host-cea_state", key, STATE_TTL / 1000);
        const params = new URLSearchParams({
          client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code",
          scope: READ_SCOPE, access_type: "online", prompt: "select_account",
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
        if (sessions.size >= LIMIT) { page(res, 503, "<p>Test capacity reached. Try again later.</p>"); return true; }
        const data = await json<GoogleToken>(fetcher, "https://oauth2.googleapis.com/token", {
          method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, grant_type: "authorization_code", code_verifier: attempt.verifier })
        });
        if (!data.access_token || data.token_type?.toLowerCase() !== "bearer" || !data.scope?.split(/\s+/).includes(READ_SCOPE) || !Number.isFinite(data.expires_in) || Number(data.expires_in) <= 0) {
          throw new Error("Missing Gmail read authorization");
        }
        const user: Session = { token: data.access_token, email: "", expires: Date.now() + Math.min(SESSION_TTL, Number(data.expires_in) * 1000), windowStart: Date.now(), requests: 0 };
        const profile = await gmail<{ emailAddress?: string }>(user, "profile");
        if (!profile.emailAddress) throw new Error("Missing Gmail account");
        user.email = profile.emailAddress;
        clearSession(req, res);
        const sessionId = secret();
        sessions.set(sessionId, user);
        setCookie(res, "__Host-cea_session", sessionId, Math.floor((user.expires - Date.now()) / 1000));
        redirect(res, "/gmail");
        return true;
      }
      if (path === "/gmail/disconnect" && req.method === "POST") {
        clearSession(req, res);
        redirect(res, "/gmail");
        return true;
      }
      const session = sessions.get(cookie(req, "__Host-cea_session"));
      if (!session) {
        page(res, path === "/gmail" && req.method === "GET" ? 200 : 401, login()); return true;
      }
      if (Date.now() - session.windowStart > 60_000) { session.windowStart = Date.now(); session.requests = 0; }
      if (++session.requests > 12) { page(res, 429, "<p>Too many requests. Wait a minute and try again.</p>"); return true; }
      if (path === "/gmail" && req.method === "GET") {
        await listing(res, session, "in:inbox", "Recent inbox messages");
      } else if (path === "/gmail/alerts" && req.method === "GET") {
        await listing(res, session, "from:linkedin.com {subject:job subject:jobs subject:alert}", "LinkedIn job-alert emails");
      } else if(path==="/gmail/match" && req.method==="GET"){
        page(res,200,nav(session)+matchForm());
      } else if(path==="/gmail/match" && req.method==="POST"){
        await matchResume(req,res,session);
      } else if (path === "/gmail/search" && req.method === "POST") {
        const query = (await form(req)).get("q")?.trim() ?? "";
        if (!query || query.length > 200) { page(res, 400, "<p>Enter a search of 1–200 characters. <a href='/gmail'>Back</a>.</p>"); return true; }
        await listing(res, session, query, "Search results");
      } else if (path.startsWith("/gmail/message/") && req.method === "GET") {
        const id = path.slice("/gmail/message/".length);
        if (!ID.test(id)) { page(res, 400, "<p>Invalid message ID.</p>"); return true; }
        const message = await gmail<GoogleMessage>(session, "messages/" + encodeURIComponent(id) + "?format=full");
        const text = plainText(message.payload) || htmlToText(htmlBody(message.payload));
        const readable = text || message.snippet || "";
        page(res, 200, nav(session) + summaryBox(readable,header(message,"Subject"),!text) + `<article><h2>${escape(header(message,"Subject") || "(No subject)")}</h2><p><small>${escape(header(message,"From"))} · ${escape(header(message,"Date"))}</small></p>${text ? "<h3>Email text (up to 24,000 characters)</h3>" : "<h3>Email preview (plain text unavailable)</h3>"}<pre>${escape(text || message.snippet || "No plain-text body available.")}</pre></article><p class="muted">Attachments and original HTML are not displayed. Local extractive summary is available; generative AI and email sending are not enabled in this test.</p>`);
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
  return { handle, clearSession, close: () => { clearInterval(cleanup); pending.clear(); sessions.clear(); } };
}
