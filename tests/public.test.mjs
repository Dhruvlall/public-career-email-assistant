import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {createGuestApi} from "../dist/guest-api.js";
import {handlePublic,verifiedHomepage,jobResultsPage,validJobSearchEngineId} from "../dist/public-page.js";
import {matchJob,summarizeEmail,buildLinkedInJobSearch,JOB_EXPERIENCE_FILTERS} from "../dist/analysis.js";

test("guest workspace is public with explicit assets and authorized Gmail chat",async()=>{
  const server=createServer((req,res)=>{
    if(!handlePublic(req,res,new URL(req.url,"http://localhost").pathname)){res.statusCode=404;res.end();}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port;
  try {
    const response=await fetch(base+"/");
    assert.equal(response.status,200);
    assert.match(response.headers.get("content-security-policy"),/connect-src 'self'/);
    assert.match(response.headers.get("content-security-policy"),/form-action 'self' https:\/\/accounts\.google\.com;/);
    assert.equal(response.headers.get("set-cookie"),null);
    const page=await response.text();
    for(const id of ["match-form","summary-form","draft-form","resume-file","load-resume","preferred-role","job-location","job-experience","find-jobs"])assert.match(page,new RegExp('id="'+id+'"'));
    assert.match(page,/Find jobs that match your résumé/);
    assert.match(page,/<title>MOT AI · Career &amp; Email Assistant<\/title>/);
    assert.match(page,/aria-label="MOT AI home"/);
    assert.match(page,/<link rel="icon" type="image\/png" href="\/assets\/mot-ai-logo.png"/);
    assert.match(response.headers.get("content-security-policy"),/img-src 'self'/);
    const logo=await fetch(base+"/assets/mot-ai-logo.png");
    assert.equal(logo.status,200);
    assert.equal(logo.headers.get("content-type"),"image/png");
    assert.equal(logo.headers.get("set-cookie"),null);
    const png=Buffer.from(await logo.arrayBuffer());
    assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
    assert.equal(png.readUInt32BE(16),160);
    assert.equal(png.readUInt32BE(20),160);
    const favicon=await fetch(base+"/favicon.ico");
    assert.deepEqual(Buffer.from(await favicon.arrayBuffer()),png);
    assert.equal((await fetch(base+"/assets/mot-ai-logo.png",{method:"POST"})).status,405);
    assert.match(page,/Find LinkedIn jobs/);
    assert.match(page,/Compare a specific job description \(optional\)/);
    assert.doesNotMatch(page,/<textarea id="jobs"[^>]*\brequired\b/);
    assert.match(page,/href="\/gmail"/);
    assert.match(page,/href="\/privacy"/);
    assert.match(page,/href="\/terms"/);
    const privacy=await fetch(base+"/privacy");
    assert.equal(privacy.status,200);
    assert.equal(privacy.headers.get("set-cookie"),null);
    const notice=await privacy.text();
    assert.match(notice,/<title>Privacy notice · MOT AI<\/title>/);
    assert.match(notice,/aria-label="MOT AI home"/);
    assert.match(notice,/Google user data use and sharing/);
    assert.match(notice,/Limited Use requirements/);
    assert.match(notice,/not yet been configured/);
    assert.match(notice,/href="\/account"/);
    assert.match(notice,/myaccount.google.com\/connections/);
    const terms=await fetch(base+"/terms");
    assert.equal(terms.status,200);
    assert.match(await terms.text(),/Beta terms of use/);
    assert.equal((await fetch(base+"/privacy",{method:"POST",body:"private text"})).status,405);
    assert.equal((await fetch(base+"/",{method:"POST",body:"private text"})).status,405);
    const script=await fetch(base+"/assets/public-ui.js");
    assert.equal(script.status,200);
    assert.match(script.headers.get("content-type"),/javascript/);
    const code=await script.text();
    assert.match(code,/\.textContent/);
    assert.doesNotMatch(code,/\b(localStorage|sessionStorage|XMLHttpRequest)\b/);
    assert.match(code,/fetch\("\/api\/resume-text"/);
    assert.match(code,/recommendLinkedInRoles/);
    assert.match(code,/linkedinJobSearchUrl/);
    assert.match(code,/buildLinkedInJobSearch/);
    for(const id of ["result-role-filter","result-location-filter","result-experience-filter"])assert.match(code,new RegExp(id));
    assert.match(code,/Apply filters/);
    assert.match(code,/Reset filters/);
    assert.match(page,/option value="3-5">3–5 years/);
    assert.match(code,/job-search-results/);
    assert.match(code,/sandbox\.add\(\s*"allow-scripts",\s*"allow-popups",\s*"allow-popups-to-escape-sandbox"\s*\)/);
    assert.doesNotMatch(code,/allow-same-origin/);
    assert.match(response.headers.get("content-security-policy"),/frame-src 'self'/);
    assert.equal((code.match(/\bfetch\(/g)||[]).length,1);
    assert.match(page,/id="chat-thread"/);
    assert.match(page,/id="chat-input"/);
    assert.doesNotMatch(page,/id="email"/);
    const chat=await fetch(base+"/assets/inline-email-chat.js");
    assert.equal(chat.status,200);
    assert.match(await chat.text(),/\/gmail\/chat-start/);
    const module=await (await fetch(base+"/assets/analysis.js")).text();
    assert.doesNotMatch(module,/node:child_process/);
    assert.equal((await fetch(base+"/assets/gmail.js")).status,404);
  } finally {await new Promise(resolve=>server.close(resolve));}
});
test("guest engine uses actual supplied evidence, not a fixed candidate",()=>{
  const job={sourceId:"1",title:"Cloud Engineer",context:"Requires 10 years of experience. Python, AWS, SQL.",sourceDate:"",sourceKind:"job",url:null};
  const senior=matchJob("Senior cloud engineer with 25 years of IT experience. Python, AWS, SQL.",job);
  const junior=matchJob("Junior designer with 1 year of experience. Figma and graphic design.",job);
  assert.ok(senior.score>junior.score);
  assert.equal(senior.skillOverlap,100);
  assert.equal(junior.classification,"Experience requirement needs review");
  assert.match(summarizeEmail("Please confirm interview by December 22. Your interview is at 10:00 am.").actionLines.join(" "),/confirm/);
});

test("Google Search Console ownership tag is inserted only for a valid public token",()=>{
  const token="example_token-0123456789abcdef";
  const result=verifiedHomepage(token);
  assert.match(result,/meta name="google-site-verification" content="example_token-0123456789abcdef"/);
  assert.ok(result.indexOf("google-site-verification")<result.indexOf("<body>"));
  assert.doesNotMatch(verifiedHomepage('invalid"><script>alert(1)</script>'),/google-site-verification/);
  assert.doesNotMatch(verifiedHomepage(""),/google-site-verification/);
});

function makePdf(text) {
  // A synthetic, text-only PDF with valid cross-reference offsets.
  const stream="BT /F1 12 Tf 72 700 Td ("+text.replace(/[\\()]/g,"\\$&")+") Tj ET";
  const objects=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length "+Buffer.byteLength(stream)+" >>\nstream\n"+stream+"\nendstream"
  ];
  let pdf="%PDF-1.4\n";const offsets=[0];
  for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+" 0 obj\n"+objects[i]+"\nendobj\n";}
  const start=Buffer.byteLength(pdf);
  pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n";
  return Buffer.from(pdf);
}
test("guest PDF extraction accepts actual PDF bytes with same-origin POST only", async()=>{
  const origin="https://example.test";
  const handler=createGuestApi(origin);
  const server=createServer(async(req,res)=>{
    if(!await handler(req,res,new URL(req.url,origin).pathname)){res.statusCode=404;res.end();}
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const route="http://127.0.0.1:"+server.address().port+"/api/resume-text";
  const doc=makePdf("Senior analyst with 25 years of experience in Python SQL and Azure.");
  try{
    assert.equal((await fetch(route)).status,405);
    assert.equal((await fetch(route,{method:"POST",headers:{"Content-Type":"application/pdf",origin:"https://other.test"},body:doc})).status,403);
    assert.equal((await fetch(route,{method:"POST",headers:{origin,"Content-Type":"text/plain"},body:"not a pdf"})).status,415);
    const response=await fetch(route,{method:"POST",headers:{origin,"Content-Type":"application/pdf"},body:doc});
    assert.equal(response.status,200);
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.equal(response.headers.get("set-cookie"),null);
    const parsed=await response.json();assert.match(parsed.text,/25 years of experience in Python SQL and Azure/);
    assert.equal(parsed.limited,false);
    assert.equal((await fetch(route,{method:"POST",headers:{origin,"Content-Type":"application/pdf"},body:"invalid PDF"})).status,400);
  }finally{await new Promise(r=>server.close(r));}
});

test("embedded job search is opt-in, validated and explicitly disabled until configured",async()=>{
  const previous=process.env.LINKEDIN_SEARCH_ENGINE_ID;
  const server=createServer((req,res)=>{
    if(!handlePublic(req,res,new URL(req.url,"http://localhost").pathname)){res.statusCode=404;res.end();}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port;
  try{
    delete process.env.LINKEDIN_SEARCH_ENGINE_ID;
    assert.match(verifiedHomepage("",""),/name="job-search-enabled" content="false"/);
    assert.equal((await fetch(base+"/job-search-results?q=python")).status,503);
    assert.equal(jobResultsPage('bad"><script>alert(1)</script>'),null);
    const id="example_engine:123456789";
    assert.ok(validJobSearchEngineId(id));
    process.env.LINKEDIN_SEARCH_ENGINE_ID=id;
    assert.match(await (await fetch(base+"/")).text(),/name="job-search-enabled" content="true"/);
    const response=await fetch(base+"/job-search-results?q="+encodeURIComponent("<script>alert(1)</script>"));
    assert.equal(response.status,200);
    assert.equal(response.headers.get("x-frame-options"),"SAMEORIGIN");
    assert.equal(response.headers.get("referrer-policy"),"no-referrer");
    assert.equal(response.headers.get("set-cookie"),null);
    const csp=response.headers.get("content-security-policy");
    assert.match(csp,/sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox/);
    assert.doesNotMatch(csp,/allow-same-origin/);
    assert.match(csp,/frame-ancestors 'self'/);
    assert.match(csp,/form-action 'none'/);
    const html=await response.text();
    assert.match(html,/https:\/\/cse\.google\.com\/cse\.js\?cx=example_engine%3A123456789/);
    assert.match(html,/class="gcse-searchresults-only"/);
    assert.match(html,/data-safeSearch="active"/);
    assert.match(html,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
    assert.match(html,/job-view-link/);
    assert.match(html,/job-results-height/);
    const script=html.match(/<script>([\s\S]+?)<\/script>/)?.[1];
    assert.ok(script);
    assert.ok(csp.includes("'sha256-"+createHash("sha256").update(script).digest("base64")+"'"));
    assert.doesNotMatch(csp,/script-src[^;]*'unsafe-inline'/);
    assert.doesNotMatch(html,/alert\(1\)/);
    assert.equal((await fetch(base+"/job-search-results",{method:"POST",body:"private data"})).status,405);
  }finally{
    if(previous===undefined)delete process.env.LINKEDIN_SEARCH_ENGINE_ID;else process.env.LINKEDIN_SEARCH_ENGINE_ID=previous;
    await new Promise(resolve=>server.close(resolve));
  }
});

test("job search filters use validated role, location and selected experience wording",()=>{
  const any=buildLinkedInJobSearch("ServiceNow Developer","India","any");
  assert.equal(any.query,"ServiceNow Developer India");
  const filtered=buildLinkedInJobSearch("Data Scientist","Gurugram","3-5");
  assert.equal(filtered.role,"Data Scientist");
  assert.equal(filtered.location,"Gurugram");
  assert.equal(filtered.experienceLabel,"3–5 years");
  assert.match(filtered.query,/^Data Scientist Gurugram /);
  assert.match(filtered.query,/"3 years" OR "4 years" OR "5 years"/);
  assert.equal(new URL(filtered.url).searchParams.get("location"),"Gurugram");
  assert.notEqual(buildLinkedInJobSearch("Data Scientist","Gurugram","0-2").query,filtered.query);
  assert.equal(buildLinkedInJobSearch("","Gurugram","3-5"),null);
  assert.equal(buildLinkedInJobSearch("user@example.com","India","any"),null);
  assert.equal(buildLinkedInJobSearch("Analyst","https://example.com","any"),null);
  assert.equal(buildLinkedInJobSearch("Analyst","India","unknown"),null);
  for(const filter of JOB_EXPERIENCE_FILTERS)assert.ok(buildLinkedInJobSearch("Software Engineer","",filter.id));
});
