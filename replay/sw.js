/* Anonymous replay compatibility only. The downloaded archive stays byte-for-byte intact. */
const addListener = self.addEventListener.bind(self);
const anonymousSession={
  csrf_signature:"",hashed_session_id:"",request_uuid:"",impersonation_status:null,is_admin:false,actor:null,user_id:null,acting_as_user_id:null,
  locale:"zh-CN",color_scheme_selection:null,default_user_currency:null,enterprise_user_type:null,
  show_moderation_hub_creator:false,show_moderation_hub_member:false,moderation_hub_tabs:[],
  is_merged_via_onboarding:false,show_message_unified_inbox:false,show_nav_m1:false
};
const needle = String.raw`\"session\":{}`;
const replacement = JSON.stringify({session:anonymousSession}).slice(1,-1).replace(/"/g,'\\"');
const target = /mp_\/https:\/\/www\.patreon\.com\/cw\/TararaTarako\/posts(?:[?#]|$)/;
async function patchAnonymousSession(response) {
  if(!response || !response.ok || !(response.headers.get("content-type")||"").includes("text/html")) return response;
  const html = await response.clone().text();
  if(!html.includes(needle)) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length"); headers.delete("content-encoding");
  return new Response(html.replace(needle,replacement),{status:response.status,statusText:response.statusText,headers});
}
self.addEventListener=(type,listener,options)=>{
  if(type!=="fetch" || typeof listener!=="function") return addListener(type,listener,options);
  return addListener(type,function(e){
    if(e.request.mode==="navigate" && target.test(e.request.url)){
      const respond=e.respondWith.bind(e);
      Object.defineProperty(e,"respondWith",{value:result=>respond(Promise.resolve(result).then(patchAnonymousSession))});
    }
    return listener.call(this,e);
  },options);
};
importScripts("https://cdn.jsdelivr.net/npm/replaywebpage@2.5.8/sw.js");