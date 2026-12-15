// Read-only fund movement and prior-period carry-over history.
import {useFocusEffect} from 'expo-router';
import {useCallback,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,StyleSheet,View} from 'react-native';
import {api,type RealignmentRecord,type RealignmentPage} from '@/api';
import {Banner,Button,Card,Screen,Text} from '@/components/ui';
import {openDepartmentModule} from '@/lib/links';
import {formatPeso,fromCentavos} from '@/lib/money';
import {useOfficerSession,useSession} from '@/lib/session';
import {useAsync} from '@/lib/use-async';
import {TAB_BAR_SPACE} from '@/lib/tab-bar';
import {spacing,useTheme} from '@/theme';

type Scope='active'|'all';
type Extra={key:string;records:RealignmentRecord[];cursor:string|null;hasMore:boolean};

export default function RealignReview(){
 const session=useOfficerSession(),{can}=useSession(),{c}=useTheme();
 const authorized=can('tab-transfer');
 const [scope,setScope]=useState<Scope>('active');
 const [revision,setRevision]=useState(0),[extra,setExtra]=useState<Extra|null>(null);
 const [paging,setPaging]=useState(false),[error,setError]=useState('');
 const busy=useRef(false);
 const key=session.token+':'+session.org.subdomain+':transfer:'+scope+':'+authorized+':'+revision;
 const expectedScope=scope==='all'?'all_periods':'active_period';
 const result=useAsync(
  ()=>authorized?api.getRealignmentReview(session,undefined,scope):Promise.resolve(null),
  key,
 );
 useFocusEffect(useCallback(()=>{
  setRevision(v=>v+1);setExtra(null);setError('');
 },[]));
 const data:RealignmentPage|null=!result.loading&&result.data?.scope===expectedScope?result.data:null;
 const more=extra?.key===key?extra:null;
 const records=data?[...data.entries,...(more?.records??[])]:[];
 const cursor=more?more.cursor:data?.nextCursor;
 const hasMore=more?more.hasMore:data?.hasMore;

 async function loadMore(){
  if(!authorized||!data||!cursor||!hasMore||busy.current)return;
  busy.current=true;setPaging(true);setError('');
  try{
   const next=await api.getRealignmentReview(session,cursor,scope);
   if(next.scope!==data.scope||(scope==='active'&&(next.ay!==data.ay||next.term!==data.term))){
    throw new Error('The accounting period or query scope changed. Refresh this history.');
   }
   setExtra(old=>{
    const rows=old?.key===key?old.records:[];
    const ids=new Set([...data.entries,...rows].map(r=>r.id));
    return {key,records:[...rows,...next.entries.filter(r=>!ids.has(r.id))],
     cursor:next.nextCursor,hasMore:next.hasMore};
   });
  }catch(err){setError(err instanceof Error?err.message:'Unable to load older transfer records.');}
  finally{busy.current=false;setPaging(false);}
 }

 const changeScope=(next:Scope)=>{
  if(next===scope)return;
  setScope(next);setExtra(null);setError('');
 };

 return <Screen edges={['top']} bottomInset={TAB_BAR_SPACE}
  contentStyle={{gap:spacing[3],paddingTop:spacing[3]}}>
  <Text variant="title" accessibilityRole="header">Fund movement history</Text>
  <Text variant="bodySm" color="inkMuted">
   Review transfers and prior-period carry-over entries. All figures are read-only.
  </Text>
  <View style={styles.scopeSwitch}>
   <Pressable accessibilityRole="tab" accessibilityState={{selected:scope==='active'}}
    onPress={()=>changeScope('active')} style={[styles.scopeTab,{backgroundColor:scope==='active'?c.inkBlock:c.soft}]}>
    <Text variant="bodySm" color={scope==='active'?'onAccent':'ink'}>Current period</Text>
   </Pressable>
   <Pressable accessibilityRole="tab" accessibilityState={{selected:scope==='all'}}
    onPress={()=>changeScope('all')} style={[styles.scopeTab,{backgroundColor:scope==='all'?c.inkBlock:c.soft}]}>
    <Text variant="bodySm" color={scope==='all'?'onAccent':'ink'}>All periods</Text>
   </Pressable>
  </View>
  <Banner tone="info" title={scope==='all'?'Tenant-wide history · read only':'Current-period history · read only'}>
   {scope==='all'
    ?'Browse paginated fund movements from every academic year and term in your assigned tenant. Each record shows the period recorded by the accounting system.'
    :'Browse fund movements recorded in the active academic year and term. Switch to All periods to inspect earlier carry-over records.'}
   {' '}Moving funds, activating terms, closing periods and reversing carry-overs remain on secure web.
  </Banner>
  {!authorized?<Banner tone="warning" title="Restricted">Fund transfer permission is required.</Banner>:<>
   {result.loading?<ActivityIndicator color={c.cobalt}/>:null}
   {result.error?<Banner tone="danger" title="History unavailable">{result.error.message}</Banner>:null}
   {data?<>
    <View style={styles.summary}>
     <Text variant="bodyStrong">{scope==='all'?'All academic periods':data.term+' · '+data.ay}</Text>
     <Text variant="caption" color="inkMuted">{records.length} loaded{hasMore?' · More records available':''}</Text>
    </View>
    {records.length===0?<Banner tone="info" title="No transfer records">
     {scope==='all'?'No fund movement records were found for this tenant.':'No fund movement records were found for the active period.'}
    </Banner>:records.map(item=><TransferCard key={item.id} item={item}/>)}
    {error?<Banner tone="danger" title="Could not load more">{error}</Banner>:null}
    {hasMore?<Button block variant="secondary" disabled={paging} onPress={()=>void loadMore()}>
     {paging?'Loading…':'Load more transfer records'}
    </Button>:null}
    <Button block variant="secondary" onPress={()=>{setRevision(x=>x+1);setExtra(null);setError('');}}>
     Refresh history
    </Button>
   </>:null}
   <Button block onPress={()=>void openDepartmentModule(session.org.subdomain,'/realign')}>
    Open complete realignment and close-out on secure web
   </Button>
  </>}
 </Screen>;
}

function TransferCard({item}:{item:RealignmentRecord}){
 return <Card style={styles.card}>
  <Text variant="caption" color="inkMuted">{item.term} · {item.academicYear}</Text>
  <View style={styles.recordRow}>
   <View style={styles.recordMain}>
    <Text variant="bodyStrong">{item.from} → {item.to}</Text>
    <Text variant="caption" color="inkMuted">{item.when.slice(0,10)}</Text>
   </View>
   <Text variant="headline">{formatPeso(fromCentavos(item.amountCentavos))}</Text>
  </View>
  <Text variant="bodySm" color="inkMuted">{item.reason||'No public note'}</Text>
 </Card>;
}

const styles=StyleSheet.create({
 scopeSwitch:{flexDirection:'row',gap:spacing[2]},
 scopeTab:{flex:1,minHeight:48,justifyContent:'center',alignItems:'center',borderRadius:999,paddingHorizontal:12},
 summary:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:spacing[2],flexWrap:'wrap'},
 card:{padding:14,gap:spacing[2]},
 recordRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'flex-start',gap:spacing[2]},
 recordMain:{flex:1,gap:spacing[1]},
});
