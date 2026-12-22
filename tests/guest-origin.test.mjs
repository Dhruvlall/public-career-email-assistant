import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {spawn,spawnSync} from "node:child_process";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";

const resume="Sample data analyst with Python, SQL and data visualization skills.";
function makePdf(){
  const stream="BT /F1 12 Tf 72 700 Td ("+resume+") Tj ET";
  const objects=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length "+Buffer.byteLength(stream)+" >>\nstream\n"+stream+"\nendstream"
  ];
  let pdf="%PDF-1.4\n";
  const offsets=[];
  for(const [index,obj] of objects.entries()){
    offsets.push(Buffer.byteLength(pdf));
    pdf+=(index+1)+" 0 obj\n"+obj+"\nendobj\n";
  }
  const start=Buffer.byteLength(pdf);
  pdf+="xref\n0 6\n0000000000 65535 f \n"+offsets.map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n";
  return Buffer.from(pdf);
}

function makeDocx(){
  const result=spawnSync("python3",["-I","-c",[
    "import sys,io,zipfile",
    "out=io.BytesIO()",
    "with zipfile.ZipFile(out, 'w') as archive:",
    "    archive.writestr('word/document.xml', '<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>'+sys.argv[1]+'</w:t></w:r></w:p></w:body></w:document>')",
    "sys.stdout.buffer.write(out.getvalue())"
  ].join("\n"),resume]);
  assert.equal(result.status,0,result.stderr?.toString());
  return result.stdout;
}

async function withServer(publicOrigin,googleRedirect,run){
  const probe=createServer();
  probe.listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port=probe.address().port;
  await new Promise((resolve,reject)=>probe.close(err=>err?reject(err):resolve()));
  // Deliberately provide no real OAuth, database or model credentials.
  const env={PATH:process.env.PATH,NODE_ENV:"test",PORT:String(port),MCP_BEARER_TOKEN:"x".repeat(32),GOOGLE_REDIRECT_URI:googleRedirect};
  if(publicOrigin!==undefined)env.PUBLIC_ORIGIN=publicOrigin;
  const child=spawn(process.execPath,["dist/index.js"],{env,stdio:["ignore","pipe","pipe"]});
  let output="";
  child.stdout.on("data",b=>{output+=b;});
  child.stderr.on("data",b=>{output+=b;});
  const exited=once(child,"exit");
  const base="http://127.0.0.1:"+port;
  try{
    let ready=false;
    for(let i=0;i<100;i++){
      if(child.exitCode!==null)break;
      try{if((await fetch(base+"/health",{signal:AbortSignal.timeout(500)})).status===200){ready=true;break;}}catch{}
      await delay(50);
    }
    assert.ok(ready,"Server failed to start: "+output);
    await run(base);
  }finally{
    child.kill();
    await exited;
  }
}

const website="https://guest.example.test";
const pdfType="application/pdf";
const docxType="application/vnd.openxmlformats-officedocument.wordprocessingml.document";
function upload(base,type,bytes,origin){
  return fetch(base+"/api/resume-text",{method:"POST",headers:{"Content-Type":type,...(origin===undefined?{}:{Origin:origin})},body:bytes});
}

for(const googleRedirect of ["","https://different.example.test/auth/google/callback"]){
  test("guest PDF and DOCX uploads are independent of OAuth ("+(googleRedirect?"different domain":"disabled")+")",async()=>{
    await withServer(website+"/",googleRedirect,async base=>{
      for(const [type,bytes] of [[pdfType,makePdf()],[docxType,makeDocx()]]){
        const response=await upload(base,type,bytes,website);
        const parsed=await response.json();
        assert.equal(response.status,200,JSON.stringify(parsed));
        assert.equal(parsed.text,resume);
        assert.equal(response.headers.get("cache-control"),"no-store");
        assert.equal(response.headers.get("set-cookie"),null);
        assert.equal((await upload(base,type,bytes,"https://different.example.test")).status,403);
        assert.equal((await upload(base,type,bytes,undefined)).status,403);
      }
    });
  });
}

test("missing or invalid PUBLIC_ORIGIN fails closed without using the OAuth redirect",async()=>{
  for(const invalid of [undefined,"*","https://guest.example.test/auth/google/callback","http://guest.example.test"]){
    await withServer(invalid,website+"/auth/google/callback",async base=>{
      assert.equal((await fetch(base+"/")).status,200);
      const response=await upload(base,pdfType,makePdf(),website);
      assert.equal(response.status,503);
      assert.match((await response.json()).error,/not configured/);
    });
  }
});
