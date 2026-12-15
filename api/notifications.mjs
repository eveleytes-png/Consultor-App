import {markSheetsChanged} from '../lib/notification-store.mjs';
import {requireConsultant,singleConsultant,readSession,serverConfig} from './sheets.mjs';
import {sharedArchiveTitle} from '../lib/portfolio-workflow.mjs';
import {NotificationService,safeEqual} from '../lib/notification-service.mjs';
export function createNotificationHandler({env=process.env,service=new NotificationService({env})}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
  try{
   const b=typeof req.body==='string'?JSON.parse(req.body):req.body;
   if(b&&JSON.stringify(b).length>100000)throw Object.assign(Error('Solicitud demasiado grande.'),{status:413});
   if(req.query?.hook==='telegram')return res.status(410).json({error:'Las notificaciones por Telegram están desactivadas.'});
   if(req.query?.run==='daily'){
    if(req.method!=='POST'||!safeEqual(req.headers.authorization,'Bearer '+(env.NOTIFICATION_CRON_SECRET||''))||!env.NOTIFICATION_CRON_SECRET)return res.status(403).json({error:'Acceso denegado.'});
    if(env.CONSULTOR_SHEET_SOURCE)return res.status(200).json({skipped:true});
    singleConsultant(env);
    try{return res.status(200).json(await service.run(b?.scheduleVersion));}
    catch(e){await service.store.update(singleConsultant(env),s=>{s.lastError='No se pudo generar el resumen. Revisá la fuente, agenda y configuración del servidor.';});throw e;}
   }
   const owner=requireConsultant(req,env);
   const privateSession=readSession(req.headers.cookie,serverConfig(env))?.email===owner;
   if(env.CONSULTOR_SHEET_SOURCE){
    if(!privateSession)return res.status(401).json({error:'Ingresá con tu cuenta de Google.'});
    const key=owner+'#portfolio#'+serverConfig(env).source.fileId;
    let results,sheetRevision;
    if(req.method==='POST'&&b?.operation==='review')await service.reviewChanges(key);
    else if(req.method==='POST'&&b?.operation==='applyPortfolioChanges'&&b.kind==='remove'){
     results=await service.workflow.apply(key,b.kind,b.ids,b.confirmedAt);
     if(results.some(result=>result.applied))sheetRevision=await markSheetsChanged(env,owner,serverConfig(env).source.fileId);
    }else if(req.method!=='GET')return res.status(409).json({error:'El registro de altas y los correos siguen pausados.'});
    const result=await service.status(key,true);
    return res.status(200).json({...result,registrationEnabled:service.workflow.enabled,writesEnabled:service.workflow.enabled,
     removalOnly:true,archiveTitle:sharedArchiveTitle,...(results&&{results,sheetRevision})});
   }
   if(req.method==='GET')return res.status(200).json(await service.status(owner,privateSession));
   if(req.method!=='POST')return res.status(405).json({error:'Método no permitido.'});
   switch(b?.operation){
    case 'configure':await service.configure(owner,b);break;
    case 'emailCode':await service.sendCode(owner);break;
    case 'verifyEmail':await service.verifyCode(owner,b.code);break;
    case 'telegramLink':case 'confirmTelegram':return res.status(410).json({error:'Solo se permiten notificaciones por email.'});
    case 'unlinkTelegram':await service.store.update(owner,s=>{delete s.telegramChat;delete s.pendingChat;if(s.challenges)delete s.challenges.telegram;for(const job of Object.values(s.jobs||{}))if(job.channel==='telegram'&&['pending','retry'].includes(job.status))job.status='skipped';});break;
    case 'review':
     if(!privateSession)return res.status(401).json({error:'Ingresá con tu cuenta de Google para revisar cambios.'});
     await service.reviewChanges(owner);break;
    case 'applyPortfolioChanges': {
     if(!privateSession)return res.status(401).json({error:'Ingresá con tu cuenta de Google para confirmar cambios.'});
     const results=await service.workflow.apply(owner,b.kind,b.ids,b.confirmedAt);
     return res.status(200).json({...await service.status(owner,privateSession),results});
    }
    case 'sendTest':return res.status(200).json(await service.sendTest(owner,b.requestId));
    case 'preview':return res.status(200).json({text:await service.preview(owner)});
    default:return res.status(400).json({error:'Operación no permitida.'});
   }
   return res.status(200).json(await service.status(owner,privateSession));
  }catch(e){return res.status(e.status||503).json({error:e.status?e.message:'No se pudo completar la operación. Revisá la configuración del servidor.',...(e.importValidation?{importValidation:true}:{})});}
 };
}
export default createNotificationHandler();
