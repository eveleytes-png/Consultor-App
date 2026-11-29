import {createHmac,createHash} from 'node:crypto';
export const fixtureOrigin='https://fixture.test';
export const fixtureFile='fixture_spreadsheet';
export const fixtureEnv={APP_ORIGIN:fixtureOrigin,VERCEL_PROJECT_ID:'prj_fixture',INSTALLATION_VERCEL_PROJECT_ID:'prj_fixture',GOOGLE_SPREADSHEET_ID:fixtureFile,AUTH_GOOGLE_ID:'fixture-client',AUTH_SECRET:'fixture-secret-for-test-use-only-32',GOOGLE_SERVICE_ACCOUNT_EMAIL:'fixture@example.invalid',GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY:'synthetic'};
export const sheetFixture={spreadsheetId:fixtureFile,properties:{title:'Planilla de prueba'},sheets:[[101,'Base Consultor App'],[102,'Points_ConsultoresApp'],[103,'Links_ConsultoresApp']].map(([sheetId,title])=>({properties:{sheetId,title,gridProperties:{rowCount:100,columnCount:50}}}))};
export function fixtureCookie(env){
 const payload=Buffer.from(JSON.stringify({email:env.AUTH_ALLOWED_EMAILS,aud:JSON.stringify([env.APP_ORIGIN,env.GOOGLE_SPREADSHEET_ID,env.AUTH_GOOGLE_ID]),exp:Date.now()/1000+3600})).toString('base64url');
 return '__Host-consultor-session='+payload+'.'+createHmac('sha256',env.AUTH_SECRET).update(payload).digest('base64url');
}

export function supabaseFixture(name){
 const ref=name.padEnd(20,'0');
 const claims=Buffer.from(JSON.stringify({ref,role:'service_role'})).toString('base64url');
 return {SUPABASE_URL:'https://'+ref+'.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fixture.'+claims+'.signature'};
}

export function installationBinding(env){
 return {app_origin:env.APP_ORIGIN,vercel_project_id:env.INSTALLATION_VERCEL_PROJECT_ID,google_service_account_email:env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  spreadsheet_digest:createHash('sha256').update(env.GOOGLE_SPREADSHEET_ID).digest('hex')};
}
