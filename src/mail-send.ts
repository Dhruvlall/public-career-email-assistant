// Only single, manually composed plain-text messages are supported.
export type MailDraft={to:string;subject:string;body:string};
export function isAddress(address:string):boolean {
  if(address.length>254||/[\r\n\s]/.test(address))return false;
  const [local,domain,...extra]=address.split("@");
  return !!local&&local.length<=64&&!local.startsWith(".")&&!local.endsWith(".")&&!local.includes("..")&&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)&&!!domain&&!extra.length&&
    domain.split(".").length>=2&&domain.split(".").every(label=>/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label));
}
export function validateDraft(form:URLSearchParams):MailDraft|null {
  if(["to","subject","body"].some(k=>form.getAll(k).length!==1))return null;
  const to=form.get("to")!.trim(), subject=form.get("subject")!,body=form.get("body")!.replace(/\r\n?/g,"\n");
  if(!isAddress(to)||!subject.trim()||subject.length>200||/[\x00-\x1f\x7f]/.test(subject)||!body.trim()||body.length>6000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body))return null;
  return {to,subject,body};
}
function mimeSubject(subject:string) {
  // Encode each complete Unicode segment as a folded RFC 2047 encoded word.
  const words:string[]=[];let part="";
  for(const cp of subject) {
    if(Buffer.byteLength(part+cp)>36){words.push(part);part="";}
    part+=cp;
  }
  if(part)words.push(part);
  return words.map(v=>"=?UTF-8?B?"+Buffer.from(v,"utf8").toString("base64")+"?=").join("\r\n ");
}
export function buildRawMessage(from:string,draft:MailDraft):string {
  if(!isAddress(from)||!validateDraft(new URLSearchParams(draft)))throw new Error("Invalid message");
  const body=Buffer.from(draft.body.replace(/\r?\n/g,"\r\n"),"utf8").toString("base64");
  const lines=[
    "From: "+from,
    "To: "+draft.to,
    "Subject: "+mimeSubject(draft.subject),
    "Date: "+new Date().toUTCString(),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    ...(body.match(/.{1,76}/g)??[])
  ];
  return Buffer.from(lines.join("\r\n")+"\r\n","utf8").toString("base64url");
}
