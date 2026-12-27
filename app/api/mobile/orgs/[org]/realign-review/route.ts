// Authorized fund movement history. Financial transfers are NEVER writable
// on Android; this route does not compute net position or change period state.
import {withOrganizationContextTransaction} from '@/lib/tenant-context';
import {ApiFailure, handler, preflight} from '@/lib/mobile/http';
import {requireMobileOfficer} from '@/lib/mobile/session';
import {toCentavos} from '@/lib/mobile/serialize';
type Ctx={params:Promise<{org:string}>};
type Scope='active'|'all';
type Cursor={v:2;org:string;scope:Scope;ay:string;term:string;at:string;id:string};
export const dynamic='force-dynamic';
const stamp=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const identifier=/^[A-Za-z0-9_-]{1,120}$/;
function parseCursor(raw:string|null,org:string,scope:Scope,ay:string,term:string):Cursor|null{
  if(raw===null)return null;
  if(raw.length<8||raw.length>1200||!/^[A-Za-z0-9_-]+$/.test(raw))throw new ApiFailure(400,'invalid_cursor','Refresh this history.');
  try{
    const cursor=JSON.parse(Buffer.from(raw,'base64url').toString('utf8')) as Partial<Cursor>;
    if(Buffer.from(JSON.stringify(cursor)).toString('base64url')!==raw||cursor.v!==2||cursor.org!==org||
      cursor.scope!==scope||cursor.ay!==ay||cursor.term!==term||typeof cursor.at!=='string'||!stamp.test(cursor.at)||
      !Number.isFinite(Date.parse(cursor.at))||new Date(cursor.at).toISOString()!==cursor.at||
      typeof cursor.id!=='string'||!identifier.test(cursor.id))throw Error('Invalid cursor');
    return cursor as Cursor;
  }catch{throw new ApiFailure(400,'invalid_cursor','Refresh this history.');}
}
export const GET=handler(async(req,{params}:Ctx)=>{
  const {org:slug}=await params;
  const {org}=await requireMobileOfficer(req,slug,'tab-transfer');
  const q=new URL(req.url).searchParams;
  const scopeRaw=q.get('scope')??'active';
  if(scopeRaw!=='active'&&scopeRaw!=='all')throw new ApiFailure(400,'invalid_scope','Choose current period or all periods.');
  const scope=scopeRaw as Scope;
  const raw=q.get('limit')??'25';
  if(!/^[1-9]\d*$/.test(raw)||Number(raw)>40)throw new ApiFailure(400,'invalid','Limit must be 1–40.');
  const limit=Number(raw);
  const ay=scope==='active'?org.activeAy:'';
  const term=scope==='active'?org.activeTerm:'';
  const baseWhere={
    organizationId:org.id,
    ...(scope==='active'?{academicYear:org.activeAy,term:org.activeTerm}:{}),
  };
  const cursor=parseCursor(q.get('cursor'),org.id,scope,ay,term);
  const where=cursor?{...baseWhere,OR:[
    {timestamp:{lt:new Date(cursor.at)}},
    {timestamp:new Date(cursor.at),id:{lt:cursor.id}},
  ]}:baseWhere;
  const rows=await withOrganizationContextTransaction(org.id,tx=>tx.fundTransfer.findMany({
    where,
    select:{id:true,timestamp:true,academicYear:true,term:true,sourceFund:true,destinationFund:true,amount:true,reason:true},
    orderBy:[{timestamp:'desc'},{id:'desc'}],take:limit+1,
  }));
  const page=rows.slice(0,limit),last=page[page.length-1],hasMore=rows.length>limit;
  return {
    scope:scope==='active'?'active_period' as const:'all_periods' as const,
    ay:org.activeAy,term:org.activeTerm,hasMore,
    nextCursor:hasMore&&last?Buffer.from(JSON.stringify({
      v:2,org:org.id,scope,ay,term,at:last.timestamp.toISOString(),id:last.id,
    } satisfies Cursor)).toString('base64url'):null,
    entries:page.map(row=>{
      let amountCentavos:number;
      try{amountCentavos=toCentavos(row.amount);}
      catch{throw new ApiFailure(422,'financial_data_review','A transfer amount needs review.');}
      const reason=row.reason.split('[[CLEAR_ROLLOVER_V2:')[0].trim();
      return {id:row.id,when:row.timestamp.toISOString(),academicYear:row.academicYear,term:row.term,
        from:row.sourceFund,to:row.destinationFund,amountCentavos,reason:reason.slice(0,250)};
    }),
  };
});
export const OPTIONS=preflight;
