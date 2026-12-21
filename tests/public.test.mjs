import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {handlePublic,verifiedHomepage} from "../dist/public-page.js";
import {matchJob,summarizeEmail} from "../dist/analysis.js";

test("guest workspace is public and assets are explicit, without data-submission routes",async()=>{
  const server=createServer((req,res)=>{
    if(!handlePublic(req,res,new URL(req.url,"http://localhost").pathname)){res.statusCode=404;res.end();}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port;
  try {
    const response=await fetch(base+"/");
    assert.equal(response.status,200);
    assert.match(response.headers.get("content-security-policy"),/connect-src 'none'/);
    assert.match(response.headers.get("content-security-policy"),/form-action 'none'/);
    assert.equal(response.headers.get("set-cookie"),null);
    const page=await response.text();
    for(const id of ["match-form","summary-form","draft-form"])assert.match(page,new RegExp('id="'+id+'"'));
    assert.match(page,/href="\/gmail"/);
    assert.match(page,/href="\/privacy"/);
    assert.match(page,/href="\/terms"/);
    const privacy=await fetch(base+"/privacy");
    assert.equal(privacy.status,200);
    assert.equal(privacy.headers.get("set-cookie"),null);
    const notice=await privacy.text();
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
    assert.doesNotMatch(code,/\b(fetch|localStorage|sessionStorage|XMLHttpRequest)\b/);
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
