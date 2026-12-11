let lib; try { lib = require('./_lib'); } catch (e) {
  module.exports = (req,res)=>{res.statusCode=200;res.setHeader('content-type','application/json');res.end(JSON.stringify({errore:String(e.message)}));}; return;
}
const { json, query } = lib;
module.exports = async (req, res) => {
  try {
    const q = query(req);
    const secretEnv = process.env.ADMIN_SECRET || '';
    const provided = String(q.get('secret') || '');
    const isAdmin = !!(secretEnv && provided && provided === secretEnv);
    const out = { tabella_usata:'utenti', secret_corretto:isAdmin, tabella:null, utenti_count:null, prova_inserimento:null, consiglio:null };
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) { out.consiglio='Mancano env Supabase'; return json(res,200,out); }
    const users = await lib.supabase('utenti?select=id,email,nome,fonte,created_at&order=created_at.desc&limit=20');
    out.tabella='ok'; out.utenti_count=Array.isArray(users)?users.length:0;
    out.ultimi_utenti = isAdmin ? users : (users||[]).map(u=>({email:u.email&&u.email.slice(0,3)+'…',nome:u.nome,fonte:u.fonte}));
    if (!isAdmin) { out.prova_inserimento='bloccato'; out.consiglio='Usa ?secret=ADMIN_SECRET'; return json(res,200,out); }
    const testEmail='test-'+Date.now()+'@voidbloom.local';
    try {
      await lib.supabase('utenti?on_conflict=email',{method:'POST',prefer:'resolution=merge-duplicates,return=representation',body:{email:testEmail,nome:'Test',fonte:'diagnosi',opted_in_feedback:true}});
      out.prova_inserimento={ok:true}; 
      try{await lib.supabase('utenti?email=eq.'+encodeURIComponent(testEmail),{method:'DELETE',prefer:'return=minimal'});}catch(e){}
      out.consiglio='OK scrittura';
    } catch(e) { out.prova_inserimento={ok:false,errore:e.message,dettaglio:e.detail}; }
    return json(res,200,out);
  } catch(e) { return json(res,200,{errore:String(e.message||e)}); }
};
