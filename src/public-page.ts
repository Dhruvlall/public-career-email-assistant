import type { IncomingMessage, ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { policyPages } from "./policy-pages.js";

export const homepage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="job-search-enabled" content="false"><meta name="referrer" content="same-origin"><title>Career & Email Assistant</title>
<style>
:root{color-scheme:light;--ink:#152d31;--muted:#526866;--accent:#176b59;--line:#d9e3dd;--paper:#fff;--bg:#f3f7f3}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif}header{border-bottom:1px solid var(--line);background:white}.shell{max-width:1040px;margin:auto;padding:0 24px}.top{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:76px}.brand{font-weight:800;letter-spacing:-.04em;font-size:1.18rem;color:var(--ink);text-decoration:none}main{padding-top:44px!important;padding-bottom:54px!important}h1{font-size:clamp(2rem,4vw,3.3rem);line-height:1.12;letter-spacing:-.055em;max-width:680px;margin:0 0 16px}h2{font-size:1.4rem;letter-spacing:-.035em;margin:0 0 8px}h3{font-size:1.03rem;margin:16px 0 4px}p{margin:0 0 12px}.lead{max-width:660px;color:var(--muted);font-size:1.06rem}.tabs{display:flex;gap:6px;flex-wrap:wrap;padding:8px;background:#e2ebe5;border-radius:12px;margin:28px 0 20px}button,a.button{font:inherit;font-weight:650;padding:11px 16px;border:none;border-radius:8px;cursor:pointer;background:var(--accent);color:white;text-decoration:none;display:inline-block}button.tab{background:transparent;color:var(--ink);flex:1;white-space:nowrap}button.tab[aria-selected="true"]{background:white;box-shadow:0 1px 5px #263f3020}button.secondary{border:1px solid var(--line);color:var(--accent);background:white}.panel{padding:26px;background:var(--paper);border:1px solid var(--line);border-radius:16px;box-shadow:0 6px 24px #14281c09}.fields{display:grid;grid-template-columns:1fr 1fr;gap:18px}.fields>div{min-width:0}label{font-weight:650;display:block;margin:12px 0 5px}textarea,input{font:inherit;color:var(--ink);border:1px solid #b6c9bf;background:#fbfdfb;border-radius:8px;padding:12px;width:100%}textarea{resize:vertical;min-height:90px}textarea:focus,input:focus,button:focus-visible,a:focus-visible{outline:3px solid #90cabb;outline-offset:2px}.controls{display:flex;align-items:center;gap:10px;margin-top:18px;flex-wrap:wrap}.subtle{color:var(--muted);font-size:.92rem}.result{margin-top:22px;border-top:1px solid var(--line);padding-top:18px;overflow-wrap:anywhere}.result article{padding:16px;border:1px solid var(--line);border-radius:10px;margin-top:12px;background:#f9fbfa}.result ul{padding-left:24px}.result pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}.note{margin-top:22px;color:var(--muted);font-size:.9rem;padding:16px 0;border-top:1px solid var(--line)}.footer a{color:var(--accent);font-weight:650}.footer .shell{display:flex;gap:18px;flex-wrap:wrap}.footer{border-top:1px solid var(--line);color:var(--muted);font-size:.9rem;padding:22px 0}.beta{margin:20px 0 0;padding:20px;border:1px solid var(--line);border-radius:12px;display:flex;gap:20px;align-items:center;justify-content:space-between}.beta p{margin:4px 0}.beta a{color:var(--accent);white-space:nowrap;font-weight:650}.error{color:#aa3226;font-weight:650}[hidden]{display:none!important}@media(max-width:620px){.shell{padding-left:16px;padding-right:16px}.fields{grid-template-columns:1fr}.panel{padding:18px}.top{min-height:68px;align-items:center}.brand{font-size:1rem}.tabs{gap:2px}button.tab{font-size:.9rem;padding:10px 6px}.beta{align-items:flex-start;flex-direction:column}.top .button{font-size:.85rem;padding:9px}main{padding-top:30px!important}}
 .chat-head{display:flex;align-items:center;gap:12px;padding-bottom:16px;border-bottom:1px solid var(--line);flex-wrap:wrap}.chat-avatar,.chat-icon{background:#176b59;color:white;display:grid;place-items:center;flex:none;border-radius:12px;width:42px;height:42px;font-size:24px}.chat-icon{width:30px;height:30px;font-size:16px;border-radius:9px}.chat-title{flex:1;min-width:120px}.chat-title h2,.chat-title p{margin:0}.chat-thread{min-height:340px;max-height:560px;overflow:auto;padding:24px 4px;display:flex;flex-direction:column;gap:18px;overflow-wrap:anywhere}.chat-row{display:flex;gap:10px;align-items:flex-start}.chat-row.user{justify-content:flex-end}.chat-bubble{max-width:88%;padding:14px 16px;border-radius:14px;background:#f2f6f3;border:1px solid var(--line);white-space:pre-wrap}.chat-bubble p{margin:6px 0 0}.chat-row.user .chat-bubble{background:#176b59;color:white;border:0;border-bottom-right-radius:4px}.chat-row.assistant .chat-bubble{border-top-left-radius:4px;white-space:normal}.chat-suggestions{display:flex;gap:8px;flex-wrap:wrap;padding-left:40px}.chat-suggestions button{font-size:.85rem;padding:8px 12px}.chat-composer{border-top:1px solid var(--line);padding-top:14px}.chat-input-row{display:flex;gap:10px;align-items:flex-end}.chat-input-row textarea{min-height:66px;flex:1;resize:vertical}.chat-input-row button{flex:none}.chat-consent{font-size:.85rem;font-weight:400;color:var(--muted);display:flex;gap:8px;align-items:flex-start}.chat-consent input{width:auto;margin-top:5px}.chat-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;color:var(--muted)}.chat-bubble details{background:white;border:1px solid var(--line);border-radius:9px;margin:10px 0;padding:10px}.chat-bubble summary{cursor:pointer;font-weight:650}.chat-bubble ul{padding-left:20px}.chat-bubble a,.chat-foot a{color:var(--accent)}button:disabled{opacity:.5;cursor:not-allowed}.visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}@media(max-width:620px){.chat-thread{min-height:300px}.chat-bubble{max-width:92%}.chat-suggestions{padding-left:0}.chat-head button{font-size:.85rem}.chat-input-row button{padding:10px}.chat-avatar{width:34px;height:34px}}
 .job-upload{border:1px solid var(--line);background:#f8fbf9;border-radius:12px;padding:16px;margin-top:20px}.job-upload label{margin-top:0}.job-review{margin-top:16px;border:1px solid var(--line);border-radius:10px;padding:12px 14px}.job-review summary{font-weight:650;cursor:pointer}.job-review textarea{margin-top:10px}.job-review button{margin-top:10px}.job-privacy{margin-top:12px}.job-results-head{display:flex;justify-content:space-between;gap:10px;align-items:start;flex-wrap:wrap}.job-profile{padding:14px 16px;border:1px solid var(--line);background:#f3f8f4;border-radius:10px;margin:12px 0}.job-role-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}.job-role-grid article{display:flex;flex-direction:column;gap:6px;padding:16px;margin:0}.job-role-grid article:first-child{border-color:#85beae;background:#f4fbf8}.job-role-grid h3{margin:0;font-size:1.08rem}.job-role-grid p{margin:0}.job-role-grid a{align-self:flex-start;margin-top:auto;white-space:normal}.job-role-grid .basis{font-size:.8rem;font-weight:700;color:var(--accent)}.job-skills{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.job-skill{border-radius:5px;background:#e5eee9;color:#254b44;padding:3px 7px;font-size:.83rem}.job-role-grid .button,.job-role-grid button{font-size:.9rem;padding:9px 12px;align-self:flex-start;margin-top:auto}.job-search-panel{margin:18px 0;border:1px solid var(--line);border-radius:12px;padding:14px;background:white}.job-search-panel h3{margin-top:0}.job-search-frame{display:block;width:100%;height:720px;border:1px solid var(--line);border-radius:8px;background:white;margin-top:12px}.job-search-panel .subtle{margin-top:8px}.job-search-panel a{color:var(--accent);font-weight:650}@media(max-width:620px){.job-role-grid{grid-template-columns:1fr}.job-upload{padding:12px}}
</style>
</head><body>
<header><div class="shell top"><a class="brand" href="/">Career &amp; Email Assistant</a><a class="button" href="/account">My account</a></div></header>
<main class="shell">
<h1>Find the right role. Make email easier.</h1>
<p class="lead">Upload a résumé to discover relevant roles on LinkedIn. Summarize emails and prepare recruiter messages in one workspace.</p>
<div class="tabs" role="tablist" aria-label="Assistant tools">
<button type="button" class="tab" id="tab-match" role="tab" aria-controls="match" aria-selected="true">LinkedIn jobs</button>
<button type="button" class="tab" id="tab-summary" role="tab" aria-controls="summary" aria-selected="false" tabindex="-1">Email summary</button>
<button type="button" class="tab" id="tab-draft" role="tab" aria-controls="draft" aria-selected="false" tabindex="-1">Email draft</button>
</div>
<section class="panel" id="match" role="tabpanel" aria-labelledby="tab-match">
<h2>Find jobs that match your résumé</h2><p class="subtle">Upload your résumé to find relevant LinkedIn job postings based on your experience and skills. No job descriptions or LinkedIn API required.</p>
<form id="match-form" autocomplete="off">
<div class="job-upload"><label for="resume-file">Upload résumé</label><input id="resume-file" type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"><div class="controls"><button id="load-resume" type="button" class="secondary">Extract résumé text</button><span id="upload-status" class="subtle" role="status">PDF, DOCX or TXT · Up to 4 MB</span></div></div>
<div class="fields"><div><label for="preferred-role">Preferred role <span class="subtle">(optional)</span></label><input id="preferred-role" maxlength="100" placeholder="e.g. Data Scientist"></div><div><label for="job-location">Location <span class="subtle">(optional)</span></label><input id="job-location" maxlength="100" placeholder="e.g. Chandigarh, India"></div></div>
<details class="job-review"><summary>Review or paste résumé text</summary><label for="resume" class="visually-hidden">Résumé text</label><textarea id="resume" rows="7" maxlength="50000" placeholder="Paste your skills, employment history, education and projects here."></textarea><p class="subtle">TXT is processed here in your browser. PDF and DOCX are temporarily extracted on our server; no résumé is intentionally retained.</p></details>
<div class="controls"><button type="submit" id="find-jobs">Find LinkedIn jobs</button><button type="reset" class="secondary">Clear</button></div>
<p class="subtle job-privacy">When you select Find LinkedIn jobs, only the selected role and optional location are sent to Google’s embedded search. Opening a posting or live search takes you to LinkedIn. Your full résumé is not shared. Search results are indexed by Google and may include ads or expired postings.</p>
<details class="job-review"><summary>Compare a specific job description (optional)</summary><label for="jobs">Job descriptions</label><textarea id="jobs" rows="5" maxlength="50000" placeholder="Paste a job title and requirements here, or separate multiple postings with ---"></textarea><button type="button" id="compare-jobs" class="secondary">Compare supplied jobs</button></details>
</form><div class="result" id="match-result" aria-live="polite" hidden></div></section>
<section class="panel" id="summary" role="tabpanel" aria-labelledby="tab-summary" hidden>
<div class="chat-head"><div class="chat-avatar" aria-hidden="true">✦</div><div class="chat-title"><h2>AI Email Agent</h2><p id="chat-connection" class="subtle" role="status">Checking Gmail connection…</p></div><form id="chat-connect" action="/auth/google" method="post" hidden><input type="hidden" name="return" value="summary"><button>Connect Gmail</button></form><button type="button" class="secondary" id="chat-clear">New chat</button></div>
<div id="chat-thread" class="chat-thread" role="log" aria-live="polite" aria-label="Conversation"><div class="chat-row assistant"><span class="chat-icon" aria-hidden="true">✦</span><div class="chat-bubble"><strong>What would you like to know about your emails?</strong><p>Ask for a quick inbox summary, or ask Qwen a detailed email question. Standard summaries do not download an AI model.</p></div></div>
<div class="chat-suggestions" id="chat-suggestions"><button type="button" class="secondary" data-prompt="Summarize every email">Summarize every email</button><button type="button" class="secondary" data-prompt="Summarize my unread emails">Unread emails</button><button type="button" class="secondary" data-prompt="Find emails that need a reply">Needs a reply</button></div></div>
<form id="summary-form" autocomplete="off" class="chat-composer"><label for="chat-input" class="visually-hidden">Message the AI Email Agent</label><div class="chat-input-row"><textarea id="chat-input" maxlength="200" rows="2" placeholder="Ask about your emails…" required></textarea><button type="submit" id="chat-send" disabled>Send ↑</button></div><label class="chat-consent"><input id="chat-consent" type="checkbox" required> Allow the requested email text and prompt to be processed by <span id="chat-consent-provider">the configured AI model</span> for this request.</label><div class="chat-foot"><small>Read-only · Up to <span id="chat-limit">500</span> matching emails per request · <a id="chat-local-fallback" href="/gmail" hidden>Inbox summary</a> · <a href="/privacy">Privacy notice</a></small><button id="chat-stop" type="button" class="secondary" hidden>Stop after this batch</button></div></form>
</section>
<section class="panel" id="draft" role="tabpanel" aria-labelledby="tab-draft" hidden>
<h2>Draft a recruiter email</h2><p class="subtle">Provide the real role and your relevant experience. Review and copy the draft into your email app; nothing is sent automatically.</p>
<form id="draft-form" autocomplete="off"><div class="fields"><div><label for="role">Role</label><input id="role" maxlength="150" required></div><div><label for="company">Company</label><input id="company" maxlength="150" required></div></div><label for="name">Recipient name (optional)</label><input id="name" maxlength="120"><label for="experience">Relevant experience</label><textarea id="experience" rows="6" minlength="10" maxlength="3000" required></textarea><div class="controls"><button type="submit">Create draft</button><button type="reset" class="secondary">Clear</button></div></form><div class="result" id="draft-result" aria-live="polite" hidden></div></section>
<section class="beta"><div><h2>Use your own inbox</h2><p class="subtle">The Gmail beta supports reading, summaries and résumé document matching from existing job-alert emails for authorized Google test accounts. Sending is available in the beta after separate permission and explicit message approval.</p></div><a href="/gmail">Open Gmail beta →</a></section>
<p class="note">Résumé-based role suggestions and pasted-job comparisons run in your browser. PDF and DOCX extraction happens on the server when you select a document. Embedded search shows public LinkedIn job pages indexed by Google, when configured. Search results may be out of date; check the original posting for location, pay and availability. AI email chat requires a connected Gmail account and explicit consent.</p>
<noscript><p class="error">Enable JavaScript to use the local guest tools.</p></noscript>
</main><footer class="footer"><div class="shell"><span>Career &amp; Email Assistant · Public guest preview</span><a href="/privacy">Privacy notice</a><a href="/terms">Beta terms</a></div></footer>
<script type="module" src="/assets/public-ui.js?v=jobs-v2"></script><script type="module" src="/assets/inline-email-chat.js?v=3"></script></body></html>`;

// Google Search Console's site-owner tag is intentionally public. Allow only
// its expected token alphabet; never interpolate arbitrary environment values.
export function validJobSearchEngineId(id:string) {
  return /^[A-Za-z0-9_:-]{8,120}$/.test(id);
}
export function verifiedHomepage(token=process.env.GOOGLE_SITE_VERIFICATION??"",engineId=process.env.LINKEDIN_SEARCH_ENGINE_ID??"") {
  let page=homepage;
  if(validJobSearchEngineId(engineId))page=page.replace('name="job-search-enabled" content="false"','name="job-search-enabled" content="true"');
  if(/^[A-Za-z0-9_-]{16,128}$/.test(token))page=page.replace("<head>", '<head>\n<meta name="google-site-verification" content="'+token+'">');
  return page;
}

// Google's third-party JavaScript must never run in the application's origin.
// Both the frame attribute and this response's CSP enforce an opaque sandbox.
export function jobResultsPage(engineId:string) {
  if(!validJobSearchEngineId(engineId))return null;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Indexed LinkedIn job postings</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:12px;color:#152d31}a{color:#176b59}</style></head><body><p>Job postings indexed by Google. Check the original listing for availability.</p><script async src="https://cse.google.com/cse.js?cx=${encodeURIComponent(engineId)}"></script><div class="gcse-searchresults-only" data-queryParameterName="q" data-autoSearchOnLoad="true" data-linkTarget="_blank" data-resultSetSize="10" data-safeSearch="active"></div><noscript>JavaScript is required to show Google search results.</noscript></body></html>`;
}
const googleHosts="https://*.google.com https://*.gstatic.com https://*.googleapis.com https://*.googleusercontent.com https://*.googleadservices.com https://*.doubleclick.net https://*.googlesyndication.com";
function handleJobResults(req:IncomingMessage,res:ServerResponse) {
  if(req.method!=="GET"&&req.method!=="HEAD"){res.writeHead(405,{Allow:"GET, HEAD"});res.end();return true;}
  const page=jobResultsPage(process.env.LINKEDIN_SEARCH_ENGINE_ID??"");
  res.writeHead(page?200:503,{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"SAMEORIGIN","Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; default-src 'none'; script-src "+googleHosts+"; style-src 'unsafe-inline' "+googleHosts+"; connect-src "+googleHosts+"; img-src data: "+googleHosts+"; font-src data: "+googleHosts+"; frame-src "+googleHosts+"; frame-ancestors 'self'; form-action 'none'; base-uri 'none'; object-src 'none'",
    "Permissions-Policy":"camera=(), microphone=(), geolocation=()"
  });
  res.end(req.method==="HEAD"?undefined:page??"<!doctype html><html lang='en'><title>Search unavailable</title><p>Embedded job search has not been configured.</p></html>");
  return true;
}

const assets: Record<string,string> = {
  "/assets/public-ui.js": "public-ui.js",
  "/assets/analysis.js": "analysis.js",
  "/assets/gmail-summary.js": "gmail-summary.js",
  "/assets/inline-email-chat.js": "inline-email-chat.js",
  "/assets/browser-qwen.js": "browser-qwen.js",
  "/assets/qwen-worker.js": "qwen-worker.js"
};
export function handlePublic(req: IncomingMessage,res: ServerResponse,pathname:string) {
  if(pathname==="/job-search-results")return handleJobResults(req,res);
  if (pathname !== "/" && !Object.hasOwn(assets,pathname) && !Object.hasOwn(policyPages,pathname)) return false;
  if (req.method !== "GET" && req.method !== "HEAD") {res.writeHead(405,{Allow:"GET, HEAD"});res.end();return true;}
  const html = pathname === "/" || Object.hasOwn(policyPages,pathname);
  const content = pathname === "/" ? verifiedHomepage() : Object.hasOwn(policyPages,pathname)?policyPages[pathname]:readFileSync(new URL(assets[pathname],import.meta.url),"utf8");
  res.writeHead(200, {
    "Content-Type":html?"text/html; charset=utf-8":"text/javascript; charset=utf-8",
    "Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff",
    "X-Frame-Options":"DENY",
    "Referrer-Policy":pathname==="/"?"same-origin":"no-referrer",
    "Content-Security-Policy":pathname==="/assets/qwen-worker.js"?"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src https://huggingface.co https://*.huggingface.co https://*.hf.co https://raw.githubusercontent.com; object-src 'none'":"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-src 'self'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    "Permissions-Policy":"camera=(), microphone=(), geolocation=()"
  });
  res.end(req.method==="HEAD"?undefined:content);
  return true;
}

