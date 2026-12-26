'use client'

import * as React from 'react'
import type {
  V40StorageFile,
  V40StorageHistoryEntry,
  V40StorageUploadProgress,
} from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40_BRAND_NAMES } from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import {
  V40Dialog,
  V40Empty,
  V40MainFrame,
  V40Notice,
} from '../common/V40Primitives'

type StorageSection = 'explorer' | 'resources' | 'setup'

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

export function V40StorageScreen({
  initialSection = 'explorer',
}: {
  initialSection?: StorageSection
}) {
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const isAdmin = role === 'Admin'

  const [section, setSection] = React.useState<StorageSection>(initialSection)
  const [folderFilter, setFolderFilter] = React.useState('')
  const [search, setSearch] = React.useState('')
  const [selectedFile, setSelectedFile] = React.useState<V40StorageFile | null>(null)
  const [gridView, setGridView] = React.useState(false)

  // Upload state with AbortController + progress + retry
  const [uploadOpen, setUploadOpen] = React.useState(false)
  const [uploadFolder, setUploadFolder] = React.useState('/brands/ADA/2026-12')
  const [uploadLinkedShift, setUploadLinkedShift] = React.useState('')
  const [uploadBrand, setUploadBrand] = React.useState('ADA')
  const [uploadProgress, setUploadProgress] = React.useState<V40StorageUploadProgress | null>(null)
  const [lastUploadId, setLastUploadId] = React.useState<string | null>(null)
  const abortRef = React.useRef<AbortController | null>(null)

  // Metadata / Attach modal
  const [editModalFile, setEditModalFile] = React.useState<V40StorageFile | null>(null)
  const [renameValue, setRenameValue] = React.useState('')
  const [attachShiftId, setAttachShiftId] = React.useState('')
  const [previewInfo, setPreviewInfo] = React.useState<{ url: string; name: string } | null>(null)

  const statusQuery = useV40Query(ds => ds.storage.getProviderStatus(), [])
  const rulesQuery = useV40Query(ds => ds.storage.listRoutingRules(), [])
  const resourcesQuery = useV40Query(ds => ds.storage.listResourceRegistry(), [])
  const filesQuery = useV40Query(ds => ds.storage.listFiles(folderFilter || undefined), [folderFilter])
  const valRulesQuery = useV40Query(ds => ds.storage.getValidationRules(), [])
  const historyQuery = useV40Query(
    ds => ds.storage.listFileHistory(selectedFile?.id),
    [selectedFile?.id],
  )
  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts(), [])

  const validateMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.storage.validateFile>[0]) => ds.storage.validateFile(input),
  )
  const uploadMut = useV40Mutation(
    (
      ds,
      arg: {
        input: Parameters<typeof ds.storage.uploadFile>[0]
        signal?: AbortSignal
      },
    ) =>
      ds.storage.uploadFile(arg.input, {
        signal: arg.signal,
        onProgress: p => {
          setUploadProgress(p)
          setLastUploadId(p.uploadId)
        },
      }),
  )
  const cancelMut = useV40Mutation((ds, uploadId: string) => ds.storage.cancelUpload(uploadId))
  const retryMut = useV40Mutation((ds, uploadId: string) =>
    ds.storage.retryUpload(uploadId, { onProgress: p => setUploadProgress(p) }),
  )
  const previewMut = useV40Mutation((ds, fileId: string) => ds.storage.getPreviewReference(fileId))
  const downloadMut = useV40Mutation((ds, fileId: string) => ds.storage.getDownloadReference(fileId))
  const updateMetaMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.storage.updateFileMetadata>[0]) => ds.storage.updateFileMetadata(input),
  )
  const attachMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.storage.attachFile>[0]) => ds.storage.attachFile(input),
  )
  const deleteMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.storage.deleteFile>[0]) => ds.storage.deleteFile(input),
  )

  const providerStatus = statusQuery.data
  const routingRules = rulesQuery.data ?? []
  const resources = resourcesQuery.data ?? []
  const files = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return (filesQuery.data ?? []).filter(
      f => !q || `${f.name} ${f.folderPath} ${f.linkedBrandName ?? ''} ${f.linkedShiftId ?? ''}`.toLowerCase().includes(q),
    )
  }, [filesQuery.data, search])
  const valRules = valRulesQuery.data
  const history: V40StorageHistoryEntry[] = historyQuery.data ?? []

  const activeFile = selectedFile
    ? files.find(f => f.id === selectedFile.id) ?? selectedFile
    : files[0] ?? null

  const handleUploadPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const vRes = await validateMut.execute({
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
    })
    if (!vRes.ok || !vRes.data?.valid) {
      showToast(vRes.ok ? (vRes.data?.reason ?? t('Tệp không hợp lệ.', 'Invalid file.')) : (vRes.error?.message ?? 'Validation error'), 'warning')
      return
    }

    const controller = new AbortController()
    abortRef.current = controller
    const upRes = await uploadMut.execute({
      input: {
        folderPath: uploadFolder.trim() || '/general',
        linkedBrandId: uploadBrand || null,
        linkedShiftId: uploadLinkedShift || null,
        payload: {
          kind: 'file_blob',
          file,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
        },
      },
      signal: controller.signal,
    })

    if (!upRes.ok) {
      showToast(upRes.error?.message ?? t('Tải tệp thất bại hoặc đã hủy.', 'Upload failed or cancelled.'), 'error')
      return
    }

    showToast(t(`Đã tải lên ${upRes.data.name} (mô phỏng demo).`, `Uploaded ${upRes.data.name} (demo simulation).`), 'success')
    setSelectedFile(upRes.data)
    setUploadOpen(false)
    await Promise.all([filesQuery.retry(), resourcesQuery.retry()])
  }

  const handlePreview = async (file: V40StorageFile) => {
    const res = await previewMut.execute(file.id)
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không có quyền xem trước.', 'Preview unavailable.'), 'error')
      return
    }
    setPreviewInfo({ url: res.data.url, name: file.name })
    await historyQuery.retry()
  }

  const handleDownload = async (file: V40StorageFile) => {
    const res = await downloadMut.execute(file.id)
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không có quyền tải xuống.', 'Download denied.'), 'error')
      return
    }
    showToast(
      res.data.isSimulatedDemo
        ? t(`Đã tạo liên kết tải mô phỏng cho ${file.name}.`, `Generated simulated download ref for ${file.name}.`)
        : t(`Đã sẵn sàng tải ${file.name}.`, `Download ready: ${file.name}`),
      'success',
    )
    await historyQuery.retry()
  }

  const handleSaveMetaAndAttach = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editModalFile) return
    let current = editModalFile

    if (renameValue.trim() && renameValue.trim() !== current.name) {
      const mRes = await updateMetaMut.execute({
        fileId: current.id,
        expectedVersion: current.version,
        name: renameValue.trim(),
      })
      if (!mRes.ok) {
        showToast(mRes.error?.message ?? t('Đổi tên thất bại.', 'Rename failed.'), 'error')
        await filesQuery.retry()
        return
      }
      current = mRes.data
    }

    if (attachShiftId !== (current.linkedShiftId ?? '')) {
      const aRes = await attachMut.execute({
        fileId: current.id,
        expectedVersion: current.version,
        linkedShiftId: attachShiftId || null,
        attachmentTarget: attachShiftId ? 'report' : null,
      })
      if (!aRes.ok) {
        showToast(aRes.error?.message ?? t('Gắn liên kết thất bại.', 'Attach failed.'), 'error')
        await filesQuery.retry()
        return
      }
      current = aRes.data
    }

    showToast(t('Đã cập nhật metadata và liên kết tệp.', 'Updated file metadata & attachment.'), 'success')
    setSelectedFile(current)
    setEditModalFile(null)
    await Promise.all([filesQuery.retry(), historyQuery.retry()])
  }

  const handleDelete = async (file: V40StorageFile) => {
    const res = await deleteMut.execute({ fileId: file.id, expectedVersion: file.version })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể xóa tệp.', 'Delete denied.'), 'error')
      await filesQuery.retry()
      return
    }
    showToast(t(`Đã xóa tệp ${file.name}.`, `Deleted ${file.name}.`), 'default')
    setSelectedFile(null)
    await Promise.all([filesQuery.retry(), resourcesQuery.retry()])
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Kho file', 'Storage')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{providerStatus?.provider ?? 'demo_local'}</span> · {role}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Kho file vận hành', 'Operations file storage')}
      contentTestId="v40-storage-screen"
    >
      <div className="z long-exempt12">
        <div id="s29-root" className="s29">
          <header className="s29header">
            <div>
              <h1>{t('Kho file', 'Storage')}</h1>
              <p className="subtitle">
                <span>{providerStatus?.provider ?? 'demo_local'}</span> · {role}
              </p>
            </div>
            <div className="zactions">
              <button type="button" className="zb" onClick={() => setGridView(g => !g)}>
                {gridView ? t('Xem bảng', 'Table view') : t('Xem thẻ', 'Grid view')}
              </button>
              <button
                type="button"
                className="zb pri"
                disabled={!providerStatus?.canUpload}
                onClick={() => {
                  setUploadProgress(null)
                  setUploadOpen(true)
                }}
              >
                <V40HtmlIcon name="upload" /> {t('Tải lên', 'Upload')}
              </button>
            </div>
          </header>

          {providerStatus?.isSimulatedDemo && (
            <V40Notice tone="info">
              {t(
                `Chế độ Demo mô phỏng (${providerStatus.provider}): Không kết nối Google Drive, OneDrive hoặc Supabase Storage thật. ${providerStatus.notice}`,
                `Simulated Demo Storage (${providerStatus.provider}): No real Google Drive, OneDrive, or Supabase Storage calls.`,
              )}
            </V40Notice>
          )}

          {/* Tabs matching V40 HTML .s29tabs */}
          <nav className="s29tabs" role="tablist">
            {([
              ['explorer', 'Tệp vận hành', 'Files Explorer'],
              ['resources', 'Tài nguyên', 'Resource Registry'],
              ...(isAdmin ? [['setup', 'Thiết lập', 'Provider Setup']] as const : []),
            ] as const).map(([key, vi, en]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={section === key}
                className={`zb${section === key ? ' on' : ''}`}
                onClick={() => setSection(key)}
              >
                {t(vi, en)}
              </button>
            ))}
          </nav>

      {/* SECTION: RESOURCES REGISTRY */}
      {section === 'resources' && (
        <section className="zp">
          <div className="line17">
            <h3>{t('Danh mục tài nguyên & thư mục nghiệp vụ', 'Storage Resource Registry')}</h3>
          </div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table>
              <thead>
                <tr>
                  <th>{t('Đối tượng', 'Resource')}</th>
                  <th>{t('Loại', 'Type')}</th>
                  <th>{t('Đường dẫn thư mục', 'Folder Path')}</th>
                  <th>{t('Số tệp', 'Files')}</th>
                  <th>{t('Nhà cung cấp', 'Provider')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {resources.map(res => (
                  <tr key={res.id}>
                    <td><strong>{res.resourceLabel}</strong></td>
                    <td><span className="tag">{res.resourceType}</span></td>
                    <td><code>{res.folderPath}</code></td>
                    <td>{res.fileCount}</td>
                    <td>{res.provider}</td>
                    <td>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => {
                          setFolderFilter(res.folderPath)
                          setSection('explorer')
                        }}
                      >
                        {t('Mở thư mục', 'Open')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SECTION: SETUP */}
      {section === 'setup' && (
        <section className="zp">
          <div className="line17">
            <h3>{t('Cấu hình nhà cung cấp & tuyến lưu trữ', 'Provider Status & Routing Rules')}</h3>
          </div>
          <div className="zkpis" style={{ marginTop: 10 }}>
            <div className="zk"><span>Provider</span><strong>{providerStatus?.provider ?? 'demo_local'}</strong><small>{providerStatus?.configured ? t('Đã cấu hình mẫu', 'Demo configured') : t('Chưa cấu hình', 'Unconfigured')}</small></div>
            <div className="zk"><span>{t('Quyền đọc gốc', 'Root Readable')}</span><strong>{providerStatus?.rootReadable ? 'OK' : 'NO'}</strong><small>{providerStatus?.publicAccess ? 'Public' : 'Private ACL'}</small></div>
            <div className="zk"><span>{t('Giới hạn tệp', 'Max File Size')}</span><strong>{valRules ? formatBytes(valRules.maxSizeBytes) : '—'}</strong><small>{valRules?.allowedExtensions.join(', ')}</small></div>
          </div>

          <h4 style={{ marginTop: 16 }}>{t('Quy tắc phân tuyến thư mục', 'Storage Routing Rules')}</h4>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table>
              <thead>
                <tr>
                  <th>{t('Nhóm', 'Category')}</th>
                  <th>{t('Mẫu đường dẫn', 'Folder Template')}</th>
                  <th>{t('Đích', 'Target')}</th>
                  <th>ACL</th>
                  <th>{t('Trạng thái', 'Enabled')}</th>
                </tr>
              </thead>
              <tbody>
                {routingRules.map(rule => (
                  <tr key={rule.id}>
                    <td><strong>{rule.category}</strong></td>
                    <td><code>{rule.folderTemplate}</code></td>
                    <td>{rule.targetProvider}</td>
                    <td><span className="tag blue">{rule.accessPolicy}</span></td>
                    <td><span className={`tag ${rule.enabled ? 'green' : ''}`}>{rule.enabled ? 'Active' : 'Disabled'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SECTION: EXPLORER */}
      {section === 'explorer' && (
        <>
          <div className="zslicers">
            <input
              type="search"
              className="control"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t('Tìm tên tệp, mã ca, thư mục…', 'Search file, shift, folder…')}
            />
            <input
              type="text"
              className="control"
              value={folderFilter}
              onChange={e => setFolderFilter(e.target.value)}
              placeholder={t('Lọc tiền tố thư mục (/brands/...)', 'Filter folder prefix…')}
            />
            {folderFilter && (
              <button type="button" className="btn small" onClick={() => setFolderFilter('')}>
                {t('Toàn kho', 'All Folders')}
              </button>
            )}
          </div>

          <div className="zsplit zfs show" style={{ marginTop: 12 }}>
            <div className="zfiles">
              {files.length === 0 ? (
                <V40Empty title={t('Không có tệp phù hợp', 'No matching files')} hint={t('Thử tải lên tệp mẫu hoặc xóa bộ lọc thư mục.', 'Upload a demo file or clear filter.')} />
              ) : gridView ? (
                <div className="ztiles">
                  {files.map(f => (
                    <button
                      key={f.id}
                      type="button"
                      className="zthumb"
                      style={{ textAlign: 'left', padding: 10 }}
                      onClick={() => setSelectedFile(f)}
                    >
                      <V40HtmlIcon name="file" />
                      <div><strong>{f.name}</strong></div>
                      <small>{formatBytes(f.sizeBytes)} · {f.linkedBrandName || 'General'}</small>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('Tên tệp', 'File Name')}</th>
                        <th>{t('Thư mục', 'Folder')}</th>
                        <th>{t('Dung lượng', 'Size')}</th>
                        <th>{t('Người tải', 'Uploader')}</th>
                        <th>{t('Liên kết', 'Linked')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {files.map(f => (
                        <tr
                          key={f.id}
                          style={{ background: activeFile?.id === f.id ? 'var(--bg-subtle, #f1f5f9)' : undefined, cursor: 'pointer' }}
                          onClick={() => setSelectedFile(f)}
                        >
                          <td><strong>{f.name}</strong></td>
                          <td><code>{f.folderPath}</code></td>
                          <td>{formatBytes(f.sizeBytes)}</td>
                          <td>{f.uploaderName}</td>
                          <td>{f.linkedShiftId ?? f.linkedBrandName ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <aside className="zdetail">
              {activeFile ? (
                <div className="stack" style={{ padding: 12 }}>
                  <h3>{activeFile.name}</h3>
                  <div className="row wrap inline">
                    <span className="tag blue">{activeFile.provider}</span>
                    <span className="tag">{formatBytes(activeFile.sizeBytes)}</span>
                    <span className="tag">v{activeFile.version}</span>
                  </div>
                  <small>{activeFile.mimeType} · SHA256 {activeFile.sha256.slice(0, 12)}…</small>
                  <small>{t('Thư mục:', 'Folder:')} {activeFile.folderPath}</small>

                  <div className="row wrap inline">
                    {activeFile.accessCapabilities.canPreview && (
                      <button type="button" className="btn small primary" disabled={previewMut.pending} onClick={() => void handlePreview(activeFile)}>
                        {t('Xem trước', 'Preview')}
                      </button>
                    )}
                    {activeFile.accessCapabilities.canDownload && (
                      <button type="button" className="btn small" disabled={downloadMut.pending} onClick={() => void handleDownload(activeFile)}>
                        {t('Tải xuống', 'Download')}
                      </button>
                    )}
                    {activeFile.accessCapabilities.canAttach && (
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => {
                          setEditModalFile(activeFile)
                          setRenameValue(activeFile.name)
                          setAttachShiftId(activeFile.linkedShiftId ?? '')
                        }}
                      >
                        {t('Sửa / Gắn ca', 'Edit / Attach')}
                      </button>
                    )}
                    {activeFile.accessCapabilities.canDelete && (
                      <button type="button" className="btn small" disabled={deleteMut.pending} onClick={() => void handleDelete(activeFile)}>
                        {t('Xóa', 'Delete')}
                      </button>
                    )}
                  </div>

                  <h4>{t('Lịch sử thao tác tệp', 'File Audit History')}</h4>
                  {history.length === 0 ? (
                    <small>{t('Chưa có lịch sử thao tác.', 'No history yet.')}</small>
                  ) : (
                    <div className="stack">
                      {history.slice(0, 8).map(h => (
                        <small key={h.id}>
                          <strong>{h.action}</strong> · {h.actorName} · {h.summary}
                        </small>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p style={{ padding: 12 }}>{t('Chọn một tệp để xem chi tiết.', 'Select a file to inspect.')}</p>
              )}
            </aside>
          </div>
        </>
      )}

      {/* UPLOAD MODAL */}
      <V40Dialog
        open={uploadOpen}
        title={t('Tải tệp lên (Mô phỏng)', 'Upload File (Simulated)')}
        subtitle={t('Hỗ trợ progress, hủy giữa chừng và thử lại.', 'Supports progress tracking, abort, and retry.')}
        onClose={() => setUploadOpen(false)}
        footer={<button type="button" className="btn" onClick={() => setUploadOpen(false)}>{t('Đóng', 'Close')}</button>}
      >
        <div className="stack">
          <div className="form-grid">
            <label className="field">
              <span>{t('Thư mục đích', 'Target Folder')}</span>
              <input type="text" className="control" value={uploadFolder} onChange={e => setUploadFolder(e.target.value)} />
            </label>
            <label className="field">
              <span>{t('Thương hiệu', 'Brand')}</span>
              <select className="control" value={uploadBrand} onChange={e => setUploadBrand(e.target.value)}>
                <option value="">{t('Dùng chung', 'Shared')}</option>
                {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
            <label className="field full">
              <span>{t('Gắn vào ca (tùy chọn)', 'Link Shift (optional)')}</span>
              <select className="control" value={uploadLinkedShift} onChange={e => setUploadLinkedShift(e.target.value)}>
                <option value="">{t('Không gắn ca', 'None')}</option>
                {(shiftsQuery.data ?? []).slice(0, 20).map(s => (
                  <option key={s.id} value={s.id}>{s.code} · {s.brandName} ({s.date})</option>
                ))}
              </select>
            </label>
            <label className="field full">
              <span>{t('Chọn tệp từ thiết bị', 'Choose File')}</span>
              <input type="file" className="control" onChange={e => void handleUploadPick(e)} />
            </label>
          </div>

          {uploadProgress && (
            <div className="stack">
              <div className="line17">
                <strong>{uploadProgress.phase}</strong>
                <span>{uploadProgress.percent}%</span>
              </div>
              <progress max={100} value={uploadProgress.percent} style={{ width: '100%' }} />
              <div className="row wrap inline">
                {uploadMut.pending && lastUploadId && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      abortRef.current?.abort()
                      void cancelMut.execute(lastUploadId)
                    }}
                  >
                    {t('Hủy tải', 'Cancel Upload')}
                  </button>
                )}
                {uploadProgress.phase === 'failed' && lastUploadId && (
                  <button type="button" className="btn small primary" onClick={() => void retryMut.execute(lastUploadId)}>
                    {t('Thử lại', 'Retry')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </V40Dialog>

      {/* EDIT METADATA / ATTACH MODAL */}
      <V40Dialog
        open={Boolean(editModalFile)}
        title={t('Cập nhật metadata & gắn ca', 'Edit Metadata & Attach Shift')}
        subtitle={editModalFile ? `v${editModalFile.version}` : ''}
        onClose={() => setEditModalFile(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setEditModalFile(null)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-storage-meta-form" className="btn primary" disabled={updateMetaMut.pending || attachMut.pending}>
              {t('Lưu thay đổi', 'Save')}
            </button>
          </>
        }
      >
        <form id="v40-storage-meta-form" className="stack" onSubmit={e => void handleSaveMetaAndAttach(e)}>
          <label className="field">
            <span>{t('Tên tệp', 'File Name')}</span>
            <input type="text" className="control" required value={renameValue} onChange={e => setRenameValue(e.target.value)} />
          </label>
          <label className="field">
            <span>{t('Gắn với ca livestream', 'Linked Shift')}</span>
            <select className="control" value={attachShiftId} onChange={e => setAttachShiftId(e.target.value)}>
              <option value="">{t('Không gắn ca', 'Unlinked')}</option>
              {(shiftsQuery.data ?? []).slice(0, 25).map(s => (
                <option key={s.id} value={s.id}>{s.code} · {s.brandName} ({s.date})</option>
              ))}
            </select>
          </label>
        </form>
      </V40Dialog>

      {/* PREVIEW MODAL */}
      <V40Dialog
        open={Boolean(previewInfo)}
        title={previewInfo?.name ?? ''}
        subtitle={t('Tham chiếu xem trước từ Storage DataSource', 'Preview reference from Storage DataSource')}
        onClose={() => setPreviewInfo(null)}
        footer={<button type="button" className="btn" onClick={() => setPreviewInfo(null)}>{t('Đóng', 'Close')}</button>}
      >
        {previewInfo && (
          <div className="stack">
            <V40Notice tone="info">
              {t(`URL xem trước mô phỏng: ${previewInfo.url}`, `Simulated preview reference: ${previewInfo.url}`)}
            </V40Notice>
          </div>
        )}
      </V40Dialog>
        </div>
      </div>
    </V40MainFrame>
  )
}
