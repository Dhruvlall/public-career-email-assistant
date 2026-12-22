import type {IncomingMessage,ServerResponse} from "node:http";
import {extractPdf,extractDocx,PDF_MAX} from "./career.js";
function json(res:ServerResponse,status:number,data:unknown,extra:Record<string,string>={}){
  if(res.destroyed||res.headersSent)return;
  res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'",...extra});
  res.end(JSON.stringify(data));
}
// Only trust an explicitly configured website origin, never request headers
// or the Google OAuth callback. HTTP is supported only for local development.
function normalizePublicOrigin(value:string):string{
  try{
    const url=new URL(value.trim());
    const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname);
    if(url.protocol!=="https:"&&!(url.protocol==="http:"&&local))return "";
    if(url.username||url.password||url.pathname!=="/"||url.search||url.hash)return "";
    return url.origin;
  }catch{return "";}
}
export function createGuestApi(publicOrigin:string,extractor:typeof extractPdf=extractPdf){
  const origin=normalizePublicOrigin(publicOrigin);
  let active=0,windowStart=0,requests=0;
  return async(req:IncomingMessage,res:ServerResponse,path:string)=>{
    if(path!=="/api/resume-text")return false;
    if(req.method!=="POST"){json(res,405,{error:"Method not allowed"});return true;}
    if(!origin){json(res,503,{error:"Document upload is not configured. Paste your résumé text or use TXT instead."});return true;}
    if(req.headers.origin!==origin){json(res,403,{error:"Upload must originate from the assistant website."});return true;}
    const mime=req.headers["content-type"]; const docx=mime==="application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if(mime!=="application/pdf"&&!docx){json(res,415,{error:"Choose a text-based PDF, DOCX or TXT file."});return true;}
    const length=Number(req.headers["content-length"]??0);
    if(!Number.isFinite(length)||length<0||length>PDF_MAX){json(res,413,{error:"Document must be 4 MB or smaller."});return true;}
    const now=Date.now();if(now-windowStart>=60_000){windowStart=now;requests=0;}
    if(active>=2||requests>=15){json(res,429,{error:"Document extraction is busy. Try again shortly or paste the text."},{"Retry-After":"60"});return true;}
    active++;requests++;
    const timer=setTimeout(()=>req.destroy(),15000);timer.unref();
    try{
      const chunks:Buffer[]=[];let bytes=0;
      for await(const chunk of req){const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);bytes+=b.length;if(bytes>PDF_MAX)throw new Error("Document must be 4 MB or smaller.");chunks.push(b);}
      clearTimeout(timer);
      const out=await (docx?extractDocx:extractor)(Buffer.concat(chunks));json(res,200,out);
    }catch(error){json(res,400,{error:error instanceof Error&&/^(Expected PDF|No readable PDF|Could not extract PDF|PDF extraction |PDF text |PDF must|Expected DOCX|DOCX extraction |Could not extract DOCX|No readable DOCX|DOCX exceeds|Document must)/.test(error.message)?error.message:"Could not read the document. Paste text or try a text-based PDF or DOCX."});}
    finally{clearTimeout(timer);active--;}
    return true;
  };
}
