
'use strict';
const http=require('node:http'),fs=require('node:fs'),p=require('node:path');
const [filename,assetsFolder,entryURL,timeArg,mode]=process.argv.slice(2);
const port=Number(process.env.OFFLINE_REPLAY_PORT||48179);
if(!filename||!assetsFolder||!entryURL||!Number.isInteger(port)||port<1024||port>65535|| (timeArg&&!/^(?:-|[0-9]{14})$/.test(timeArg))|| (mode&&mode!=='--offline-age-dialog')) {
  console.error('Usage: node offline-replay.cjs <archive.wacz> <player-assets-directory> <captured-url> [timestamp or -] [--offline-age-dialog]');
  process.exit(2);
}
const qa=p.resolve(assetsFolder),archive=p.resolve(filename);
const stat=fs.statSync(archive);
if(!stat.isFile()||stat.size<22||p.extname(archive).toLowerCase()!=='.wacz')throw Error('Specify a local WACZ archive file.');
const url=new URL(entryURL);
if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw Error('Use an HTTP(S) captured URL with no username or password.');
const attr=x=>String(x).replace(/[&"<>\x00-\x1f]/g,c=>c==='&'?'&amp;':c==='"'?'&quot;':c==='<'?'&lt;':c==='>'?'&gt;':'');
const replayURL=attr(url.href),timeAttr=timeArg&&timeArg!=='-'?' ts="'+timeArg+'"':'',enableDialog=mode==='--offline-age-dialog';
// The translation adapter changes local display state for this compatible capture only.
// It never sends or persists a platform/account verification.
function patchReplayJS(raw){
  const begin='9640011,e=>{"use strict";',end='},3904337,e=>{';
  const l=raw.indexOf(begin),r=raw.indexOf(end,l);
  if(l<0||r<0)return null;
  const localModule='9640011,e=>{"use strict";const a=e.i(7843476),i=e.i(5271645),event="native-replay-local-adult-choice",read=()=>document.documentElement.getAttribute("data-native-replay-local-adult")==="confirmed";e.s(["f",0,function(e){return function(u){const [local,setLocal]=(0,i.useState)(()=>typeof document!=="undefined"&&read());(0,i.useEffect)(()=>{const sync=()=>setLocal(read());document.addEventListener(event,sync);sync();return()=>document.removeEventListener(event,sync)},[]);const set=(value)=>{document.documentElement.setAttribute("data-native-replay-local-adult",value?"confirmed":"declined");setLocal(value);document.dispatchEvent(new Event(event))};return(0,a.jsx)(e,{...u,canSeeNsfw:local,handleAgeConfirm:async()=>set(true),handleNoNsfwCreatorVisibility:async()=>set(false),isYesButtonLoading:false,isNoButtonLoading:false})}}],9640011)';
  let v=raw.slice(0,l)+localModule+raw.slice(r);
  const decline='b=async()=>{await s();let e=document.referrer?new URL(document.referrer):void 0;e&&(0,l.f)(e)?window.history.back():h(n.H)}';
  const yes='"data-tag":"age-verification-button-yes",onClick:()=>d(),isLoading:f,label:v';
  const no='"data-tag":"no-nsfw-visibility-button",onClick:()=>u(),isLoading:g,label:_';
  if(![decline,yes,no].every(x=>v.includes(x)))return null;
  return v.replace(decline,'b=async()=>{await s();_(!0)}')
          .replace(yes,yes.replace('label:v','label:"是，我已成年（仅本机）"'))
          .replace(no,no.replace('label:_','label:"否，继续遮挡"'));
}
const sw0=fs.readFileSync(p.join(qa,'sw.js'),'utf8');
const fit='async handleFetch(e){const t=e.request,n=t.url;';
const u0="default-src 'unsafe-eval' 'unsafe-inline' 'self' data: blob: mediastream: ws: wss: ; form-action 'self' ; object-src 'none'";
const u1="default-src 'unsafe-eval' 'unsafe-inline' 'self' data: blob: mediastream: ; connect-src 'self' ; form-action 'none' ; object-src 'none' ; base-uri 'self'";
if(!sw0.includes(fit)||!sw0.includes(u0))throw Error('Stock player version is not supported');
const sw=sw0.replace(u0,u1).replace(fit,()=>fit+`
const localURL=new URL(n);
if(localURL.origin!==self.location.origin|| !["GET","HEAD"].includes(t.method))return new Response("Offline playback: request blocked",{status:405});
if(${enableDialog}&&n.startsWith(this.replayPrefix)&&/\\.js$/i.test(localURL.pathname)){
 const archiveResponse=await this.getResponseFor(t,e);
 if(!archiveResponse.ok||t.method==="HEAD"||!/javascript|ecmascript/i.test(archiveResponse.headers.get("content-type")||""))return archiveResponse;
 try{
  const js=(${patchReplayJS.toString()})(await archiveResponse.clone().text());
  if(js===null)return archiveResponse;
  const hh=new Headers(archiveResponse.headers); hh.delete("content-length"); hh.delete("content-encoding");
  hh.set("X-Local-Replay-Adapter","adult-dialog"); hh.set("Cache-Control","no-store");
  return new Response(js,{status:archiveResponse.status,headers:hh});
 }catch(_){return archiveResponse;}
}`);
const ui0=fs.readFileSync(p.join(qa,'ui.js'),'utf8');
const tag='name="___wb_replay_top_frame"';
if(!ui0.includes(tag))throw Error('Stock iframe marker missing');
const ui=ui0.replace(tag,tag+'\n                  sandbox="allow-same-origin allow-scripts"\n                  referrerpolicy="no-referrer"');
const page='<!doctype html><html lang=zh-CN><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta name=referrer content=no-referrer><title>Local Archive Replay</title><style>body{margin:0;background:#1c1c1c;color:#dedede;font:14px system-ui,sans-serif}header{padding:.55rem 1rem;display:flex;justify-content:space-between;gap:1em;background:#212121;border-bottom:1px solid #363636}header span{color:#bdbdbd}replay-web-page{display:block;height:calc(100vh - 39px)}@media(max-width:630px){header{display:block}replay-web-page{height:calc(100vh - 61px)}}</style><script src=/ui.js></script><header><strong>本机离线回放</strong><span>确认仅影响本机展示，不发送账号验证</span></header><replay-web-page source="/archive.wacz" url="'+replayURL+'"'+timeAttr+'></replay-web-page></html>';
const base='http://127.0.0.1:'+port;
function out(r,n,type,body){r.writeHead(n,{'Content-Type':type});r.end(body);}
const server=http.createServer((req,res)=>{
  for(const[k,v]of Object.entries({'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'}))res.setHeader(k,v);
  if(req.headers.host!=='127.0.0.1:'+port)return out(res,403,'text/plain','Local only.');
  if(req.method!=='GET'&&req.method!=='HEAD')return out(res,405,'text/plain','Local viewer is read only.');
  const u=new URL(req.url,base);
  if(u.origin!==base)return out(res,403,'text/plain','Local only.');
  if(u.pathname==='/'){
   res.setHeader('Content-Security-Policy',"default-src 'self' blob: data:; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src 'self' blob: data:; object-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'self'");
   return out(res,200,'text/html; charset=utf-8',page);
  }
  if(u.pathname==='/ui.js')return out(res,200,'application/javascript; charset=utf-8',ui);
  if(u.pathname==='/replay/sw.js')return out(res,200,'application/javascript; charset=utf-8',sw);
  if(u.pathname!=='/archive.wacz')return out(res,404,'text/plain','Not captured.');
  const size=fs.statSync(archive).size;
  const match=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
  const start=match?Number(match[1]):0,end=match?.[2]?Math.min(size-1,Number(match[2])):size-1;
  if(start>end||start>=size){res.setHeader('Content-Range','bytes */'+size);return out(res,416,'text/plain','');}
  if(match){res.statusCode=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size);}
  res.setHeader('Content-Type','application/octet-stream');res.setHeader('Content-Length',end-start+1);res.setHeader('Accept-Ranges','bytes');
  return req.method==='HEAD'?res.end():fs.createReadStream(archive,{start,end}).pipe(res);
});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Viewer port is already in use.':'Could not start viewer: '+e.code);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>console.log('Native-format Local Replay: '+base+'/'));

