'use client'
import * as React from 'react'
import { Button } from '@/components/ui/button'
import { mapStandaloneIncidentError, standaloneIncidentService, standaloneIncidentTypes, type StandaloneIncident, type StandaloneIncidentType, type StandaloneIncidentRequest } from '@/lib/services/standaloneIncidentService'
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
  const current=items.find(item=>item.incident.id===selected)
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
          return <button type="button" key={i.id} data-testid={`standalone-incident-item-${i.id}`} className={`block w-full border rounded p-2 text-left text-xs ${selected===i.id?'border-indigo-500 bg-indigo-50/60':''}`} disabled={busy} onClick={()=>{setSelected(i.id);setCorrection(i.incident_type);setReviewReason('');setError('')}}>{labels[i.incident_type]} · {i.operational_role} · {formatSegmentLabel(i.staffing_segment_id)} · {staffDisplay}{lateDetail} · {i.review_state} · v{i.version}</button>
        })}
        {current&&<div className="space-y-2 text-xs"><p>{current.incident.reason}</p>
          <label className="block">Lý do duyệt / hiệu chỉnh<textarea className="block w-full border rounded p-2" maxLength={1000} value={reviewReason} onChange={e=>setReviewReason(e.target.value)} disabled={busy}/></label>
          <div className="flex flex-wrap gap-2">
            {['pending','corrected'].includes(current.incident.review_state)&&<><Button type="button" size="sm" disabled={busy||!reviewReason.trim()} onClick={()=>void send('confirm')}>Xác nhận</Button><Button type="button" size="sm" variant="outline" disabled={busy||!reviewReason.trim()} onClick={()=>void send('reject')}>Từ chối</Button></>}
            <select className="rounded border p-1" value={correction} onChange={e=>setCorrection(e.target.value as StandaloneIncidentType)}>{standaloneIncidentTypes.map(t=><option key={t} value={t}>{labels[t]}</option>)}</select>
            <Button type="button" size="sm" variant="outline" disabled={busy||!reviewReason.trim()} onClick={()=>void send('correct')}>Hiệu chỉnh</Button>
          </div></div>}
      </div>
    </>}
  </section>
}
