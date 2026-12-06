'use client'
import * as React from 'react'
import { Button } from '@/components/ui/button'
import { mapStandaloneIncidentError, standaloneIncidentService, standaloneIncidentTypes, type StandaloneIncident, type StandaloneIncidentType, type StandaloneIncidentRequest, type IncidentArrivalSources, type IncidentArrivalRequest } from '@/lib/services/standaloneIncidentService'
import type { ShiftRegistration } from '@/lib/types/database.types'

const labels:Record<StandaloneIncidentType,string>={skip:'Bỏ ca',absent:'Vắng mặt',authorized_absence:'Vắng có phép',late:'Đi trễ',early_leave:'Về sớm'}
export interface StandaloneIncidentSegmentInfo {
  id?: string
  segment_index: number
  start_time?: string
  end_time?: string
}
export function StandaloneIncidentPanel({shiftId,registrations,segments,onChanged}:{shiftId:string;registrations:ShiftRegistration[];segments?:StandaloneIncidentSegmentInfo[];onChanged:()=>void}) {
  const [items,setItems]=React.useState<StandaloneIncident[]>([])
  const [registration,setRegistration]=React.useState('')
  const [kind,setKind]=React.useState<StandaloneIncidentType>('late')
  const [observed,setObserved]=React.useState('')
  const [reason,setReason]=React.useState('')
  const [reviewReason,setReviewReason]=React.useState('')
  const [correction,setCorrection]=React.useState<StandaloneIncidentType>('late')
  const [selected,setSelected]=React.useState('')
  const [busy,setBusy]=React.useState(false)
  const [error,setError]=React.useState('')
  const [loaded,setLoaded]=React.useState(false)
  const [arrivalSources,setArrivalSources]=React.useState<IncidentArrivalSources|null>(null)
  const [arrivalSource,setArrivalSource]=React.useState<IncidentArrivalRequest['p_source']|' '>(' ')
  const [arrivalTime,setArrivalTime]=React.useState('')
  const [arrivalRef,setArrivalRef]=React.useState('')
  const [arrivalReason,setArrivalReason]=React.useState('')
  const arrivalPending=React.useRef<{payload:string;key:string}|null>(null)
  const alive=React.useRef(false)
  const readSequence=React.useRef(0)
  const pending=React.useRef<{payload:string;key:string}|null>(null)
  const segmentMap=React.useMemo(()=>{
    const map=new Map<string,StandaloneIncidentSegmentInfo>()
    for(const seg of segments??[]) if(seg.id) map.set(seg.id,seg)
    return map
  },[segments])
  const staffNameMap=React.useMemo(()=>{
    const map=new Map<string,string>()
    for(const reg of registrations) {
      if(reg.user_id&&reg.imported_name?.trim()) map.set(reg.user_id,reg.imported_name.trim())
    }
    return map
  },[registrations])
  const formatSegmentLabel=(segId:string|null|undefined)=>{
    if(!segId) return 'Cả ca'
    const seg=segmentMap.get(segId)
    if(!seg) return 'Khung ca'
    const code=`K${String(seg.segment_index).padStart(2,'0')}`
    return seg.start_time && seg.end_time ? `${code} (${seg.start_time}–${seg.end_time})` : code
  }
  const load=React.useCallback(async()=>{
    const request=++readSequence.current
    try {
      const result=await standaloneIncidentService.list(shiftId)
      if(alive.current&&readSequence.current===request){
        setItems(result);setLoaded(true);setError('')
        setSelected(prev=>(prev&&result.some(entry=>entry.incident.id===prev))?prev:'')
      }
    } catch (err) {
      if(alive.current&&readSequence.current===request){
        setItems([]);setLoaded(false);setSelected('')
        setError(mapStandaloneIncidentError(err,true))
      }
    }
  },[shiftId])
  React.useEffect(()=>{
    alive.current=true
    let active=true
    const request=++readSequence.current
    void standaloneIncidentService.list(shiftId).then(result=>{
      if(active&&readSequence.current===request){
        setItems(result);setLoaded(true);setError('')
        setSelected(prev=>(prev&&result.some(entry=>entry.incident.id===prev))?prev:'')
      }
    }).catch((err)=>{
      if(active&&readSequence.current===request){
        setItems([]);setLoaded(false);setSelected('')
        setError(mapStandaloneIncidentError(err,true))
      }
    })
    return()=>{active=false;alive.current=false}
  },[shiftId])
  const eligible=registrations.filter(r=>r.shift_id===shiftId&&['approved','manually_assigned'].includes(r.status))
  const current=items.find(item=>item.incident.id===selected&&item.incident.shift_id===shiftId)
  const sourcesCurrent=arrivalSources?.incident_id===current?.incident.id&&arrivalSources?.version===current?.incident.version?arrivalSources:null
  const loadArrival=async()=>{
    if(busy||!current)return
    const sequence=readSequence.current
    setBusy(true);setError('')
    try {
      const result=await standaloneIncidentService.arrivalSources(shiftId,current.incident.id)
      if(alive.current&&sequence===readSequence.current)setArrivalSources(result)
    } catch(err){if(alive.current&&sequence===readSequence.current)setError(mapStandaloneIncidentError(err,true))}
    finally{if(alive.current)setBusy(false)}
  }
  const verifyArrival=async()=>{
    if(busy||!current||!sourcesCurrent||arrivalSource===' '||arrivalReason.trim().length<8)return
    const timestamp=arrivalSource==='zalo_evidence'?new Date(arrivalTime+'+07:00'):null
    if(timestamp&&!Number.isFinite(timestamp.getTime())){setError('Giờ có mặt không hợp lệ.');return}
    if(arrivalSource==='ops_check_in'&&!sourcesCurrent.ops_check_in)return
    if(arrivalSource==='zalo_evidence'&&!arrivalRef.trim())return
    const body:Omit<IncidentArrivalRequest,'p_idempotency_key'>={
      p_shift_id:shiftId,p_incident_id:current.incident.id,p_expected_version:current.incident.version,p_source:arrivalSource,
      p_ops_event_id:arrivalSource==='ops_check_in'?sourcesCurrent.ops_check_in?.event_id??null:null,
      p_zalo_arrival_at:timestamp?.toISOString()??null,p_evidence_ref:arrivalSource==='zalo_evidence'?arrivalRef.trim():null,p_reason:arrivalReason.trim()
    }
    const payload=JSON.stringify(body)
    if(arrivalPending.current?.payload!==payload)arrivalPending.current={payload,key:crypto.randomUUID()}
    const sequence=readSequence.current
    setBusy(true);setError('')
    try{
      await standaloneIncidentService.verifyArrival({...body,p_idempotency_key:arrivalPending.current.key})
      arrivalPending.current=null
      if(!alive.current||sequence!==readSequence.current)return
      setArrivalSources(null);setArrivalSource(' ');setArrivalReason('');setArrivalTime('');setArrivalRef('')
      await load()
      if(alive.current)onChanged()
    }catch(err){if(alive.current&&sequence===readSequence.current)setError(mapStandaloneIncidentError(err,true))}
    finally{if(alive.current)setBusy(false)}
  }
  const send=async(action:StandaloneIncidentRequest['p_action'])=>{
    if(busy)return
    const event=action==='record'?null:current?.incident
    if(action!=='record'&&!event)return
    const assignment=action==='record'?eligible.find(r=>r.id===registration):null
    if(action==='record'&&(!assignment||!observed||!reason.trim()))return
    const timestamp=action==='record'?new Date(observed+'+07:00'):null
    if(timestamp&&!Number.isFinite(timestamp.getTime())){setError('Thời gian không hợp lệ.');return}
    const body:Omit<StandaloneIncidentRequest,'p_idempotency_key'>={
      p_action:action,p_shift_id:shiftId,p_registration_id:event?.original_registration_id??assignment?.id??'',
      p_incident_id:event?.id??null,p_expected_version:event?.version??null,
      p_incident_type:action==='record'?kind:action==='correct'?correction:null,
      p_reason:(action==='record'?reason:reviewReason).trim(),p_effective_at:timestamp?.toISOString()??null
    }
    if(!body.p_reason)return
    const payload=JSON.stringify(body)
    if(pending.current?.payload!==payload)pending.current={payload,key:crypto.randomUUID()}
    setBusy(true);setError('')
    try {
      await standaloneIncidentService.mutate({...body,p_idempotency_key:pending.current.key})
      pending.current=null
      if(!alive.current)return
      if(action==='record'){setReason('');setObserved('')}else setReviewReason('')
      await load()
      if(alive.current)onChanged()
    } catch (err) {if(alive.current)setError(mapStandaloneIncidentError(err,true))}
    finally {if(alive.current)setBusy(false)}
  }
  return <section data-testid="standalone-incident-panel" className="rounded-lg border p-3 space-y-3 text-sm">
    <div className="flex items-center justify-between"><h4 className="font-semibold">Ghi nhận sự cố nhân sự</h4><Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void load()}>Tải lại</Button></div>
    <p className="text-xs text-muted-foreground">Không thay đổi phân công hoặc lương. Sự kiện mới chờ xác minh; số phút trễ chưa được xác minh giữ nguyên chưa xác định.</p>
    {error&&<p role="alert" data-testid="standalone-incident-error" className="text-xs text-red-700">{error}</p>}
    {loaded&&<>
      <label className="block text-xs">Nhân sự / assignment<select className="block w-full rounded border p-2" value={registration} onChange={e=>setRegistration(e.target.value)} disabled={busy}>
        <option value="">Chọn phân công</option>{eligible.map(r=><option key={r.id} value={r.id}>{r.imported_name||r.user_id} | {r.operational_role} | {formatSegmentLabel(r.staffing_segment_id)}</option>)}</select></label>
      <label className="block text-xs">Loại sự kiện<select className="block w-full rounded border p-2" value={kind} onChange={e=>setKind(e.target.value as StandaloneIncidentType)} disabled={busy}>{standaloneIncidentTypes.map(t=><option key={t} value={t}>{labels[t]}</option>)}</select></label>
      <label className="block text-xs">Thời điểm quan sát (giờ Việt Nam)<input type="datetime-local" className="block w-full rounded border p-2" value={observed} onChange={e=>setObserved(e.target.value)} disabled={busy}/></label>
      <label className="block text-xs">Mô tả sự kiện<textarea className="block w-full rounded border p-2" maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label>
      <Button type="button" disabled={busy||!registration||!observed||!reason.trim()} onClick={()=>void send('record')}>Ghi nhận chờ duyệt</Button>
      <div className="border-t pt-2 space-y-2">
        {items.map(({incident:i})=>{
          const staffDisplay=staffNameMap.get(i.original_staff_id)||i.original_staff_id
          const lateDetail=i.incident_type==='late'
            ?(i.verified_late_minutes!=null?` · ${i.verified_late_minutes} phút`:' · Chưa xác minh phút trễ')
            :''
          return <button type="button" key={i.id} data-testid={`standalone-incident-item-${i.id}`} className={`block w-full border rounded p-2 text-left text-xs ${selected===i.id?'border-indigo-500 bg-indigo-50/60':''}`} disabled={busy} onClick={()=>{setSelected(i.id);setCorrection(i.incident_type);setReviewReason('');setError('');setArrivalSources(null);setArrivalSource(' ');setArrivalReason('');setArrivalTime('');setArrivalRef('')}}>{labels[i.incident_type]} · {i.operational_role} · {formatSegmentLabel(i.staffing_segment_id)} · {staffDisplay}{lateDetail} · {i.review_state} · v{i.version}</button>
        })}
        {current&&<div className="space-y-2 text-xs"><p>{current.incident.reason}</p>
          <label className="block">Lý do duyệt / hiệu chỉnh<textarea className="block w-full border rounded p-2" maxLength={1000} value={reviewReason} onChange={e=>setReviewReason(e.target.value)} disabled={busy}/></label>
          <div className="flex flex-wrap gap-2">
            {['pending','corrected'].includes(current.incident.review_state)&&<><Button type="button" size="sm" disabled={busy||!reviewReason.trim()} onClick={()=>void send('confirm')}>Xác nhận</Button><Button type="button" size="sm" variant="outline" disabled={busy||!reviewReason.trim()} onClick={()=>void send('reject')}>Từ chối</Button></>}
            <select className="rounded border p-1" value={correction} onChange={e=>setCorrection(e.target.value as StandaloneIncidentType)}>{standaloneIncidentTypes.map(t=><option key={t} value={t}>{labels[t]}</option>)}</select>
            <Button type="button" size="sm" variant="outline" disabled={busy||!reviewReason.trim()} onClick={()=>void send('correct')}>Hiệu chỉnh</Button>
          </div>{current.incident.incident_type==='late'&&current.incident.review_state==='confirmed'&&<div className="space-y-2 rounded border p-3" data-testid="incident-arrival-verification">
            <p className="font-semibold">Xác minh giờ có mặt</p>
            <p className="text-muted-foreground">Host trước khung 15 phút; Trợ và Kỹ thuật trước khung 30 phút. Chọn nguồn chính thức sau đối chiếu. Không tính theo giờ tải ảnh, không tự động trừ lương.</p>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>void loadArrival()}>Tải nguồn xác minh</Button>
            {sourcesCurrent&&<>
              {sourcesCurrent.verification&&<p>Đã xác minh: {sourcesCurrent.verification.verified_late_minutes} phút ({sourcesCurrent.verification.source==='ops_check_in'?'OPS':'Zalo'})</p>}
              <label className="block">Nguồn chính thức<select data-testid="incident-arrival-source" className="block w-full rounded border p-2" value={arrivalSource} disabled={busy} onChange={e=>setArrivalSource(e.target.value as IncidentArrivalRequest['p_source']|' ')}>
                <option value=" ">Chọn nguồn</option><option value="ops_check_in" disabled={!sourcesCurrent.ops_check_in}>OPS check-in</option><option value="zalo_evidence">Zalo / bằng chứng đã xác minh</option>
              </select></label>
              {arrivalSource==='ops_check_in'&&sourcesCurrent.ops_check_in&&<p>Giờ check-in OPS: {new Date(sourcesCurrent.ops_check_in.recorded_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}. Chỉ dùng sau khi xác minh đây là nguồn giờ có mặt chính thức.</p>}
              {arrivalSource==='zalo_evidence'&&<><label className="block">Giờ có mặt được xác minh (giờ Việt Nam)<input type="datetime-local" className="block w-full rounded border p-2" value={arrivalTime} disabled={busy} onChange={e=>setArrivalTime(e.target.value)}/></label><label className="block">Mã tham chiếu bằng chứng<input className="block w-full rounded border p-2" maxLength={200} value={arrivalRef} disabled={busy} onChange={e=>setArrivalRef(e.target.value)}/></label></>}
              <label className="block">Lý do và xác nhận nguồn<textarea className="block w-full rounded border p-2" maxLength={1000} value={arrivalReason} disabled={busy} onChange={e=>setArrivalReason(e.target.value)}/></label>
              <Button type="button" size="sm" disabled={busy||arrivalSource===' '||arrivalReason.trim().length<8||(arrivalSource==='zalo_evidence'&&(!arrivalTime||!arrivalRef.trim()))||(arrivalSource==='ops_check_in'&&!sourcesCurrent.ops_check_in)} onClick={()=>void verifyArrival()}>Xác nhận nguồn và tính phút trễ</Button>
            </>}
          </div>}</div>}
      </div>
    </>}
  </section>
}
