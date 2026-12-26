'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import {
  useV40Query,
  useV40Shell,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40_AS_OF_MINUTES, V40_DEMO_DAY } from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon, type V40SvgName } from '@/lib/v40-frontend/icons'
import { formatDateVn, formatMinutesHm } from '@/lib/v40-frontend/view-models/shiftViewModels'
import { V40MainFrame, V40Notice } from '../common/V40Primitives'

const ADMIN_LINKS: Array<{
  href: string
  vi: string
  en: string
  descVi: string
  descEn: string
  icon: V40SvgName
}> = [
  { href: '/staff', vi: 'Nhân sự & Phân quyền', en: 'Staff & Permissions', descVi: 'Quản lý tài khoản, vai trò vận hành và phạm vi thương hiệu.', descEn: 'Manage user roles and brand scopes.', icon: 'users' },
  { href: '/brands', vi: 'Thương hiệu', en: 'Brands', descVi: 'Danh mục thương hiệu, nhận diện và trạng thái hoạt động.', descEn: 'Brand directory and status.', icon: 'tag' },
  { href: '/platforms', vi: 'Nền tảng Live', en: 'Platforms', descVi: 'Cấu hình Shopee Live, TikTok Shop và liên kết.', descEn: 'Platform configurations.', icon: 'live' },
  { href: '/campaigns', vi: 'Chiến dịch', en: 'Campaigns', descVi: 'Mục tiêu GMV, ngân sách và thời gian chạy chiến dịch.', descEn: 'Campaign targets and budgets.', icon: 'activity' },
  { href: '/rules', vi: 'Quy tắc vận hành', en: 'Operational Rules', descVi: 'Ngưỡng cảnh báo, khóa đăng ký và chính sách ca.', descEn: 'Threshold and SLA rule policies.', icon: 'shield' },
  { href: '/maintenance', vi: 'Bảo trì hệ thống', en: 'Maintenance', descVi: 'Cửa sổ bảo trì và khóa ghi khẩn cấp.', descEn: 'Maintenance windows and write locks.', icon: 'alert' },
  { href: '/audit', vi: 'Nhật ký kiểm toán', en: 'Audit Trail', descVi: 'Theo dõi mọi thay đổi phân quyền, lương và cấu hình.', descEn: 'Full system audit trail.', icon: 'file' },
  { href: '/settings', vi: 'Cài đặt hệ thống', en: 'System Settings', descVi: 'Ngôn ngữ, mật độ và tùy chọn vận hành.', descEn: 'System preferences.', icon: 'settings' },
]

export function V40AdminScreen() {
  const router = useRouter()
  const { role, t } = useV40Shell()

  const staffQuery = useV40Query(ds => ds.listStaff(), [])
  const brandsQuery = useV40Query(ds => ds.listBrands(), [])
  const platformsQuery = useV40Query(ds => ds.listPlatforms(), [])
  const campaignsQuery = useV40Query(ds => ds.listCampaigns(), [])
  const rulesQuery = useV40Query(ds => ds.listRules(), [])
  const maintQuery = useV40Query(ds => ds.listMaintenanceItems(), [])

  if (role !== 'Admin') {
    return (
      <V40MainFrame
        heading={
          <div className="heading">
            <div>
              <h1>{t('Không gian quản trị', 'Admin Workspace')}</h1>
              <p id="subtitle" className="subtitle">{role}</p>
            </div>
            <div className="row wrap inline" id="heading-actions" />
          </div>
        }
        contentAriaLabel={t('Không gian quản trị', 'Admin Workspace')}
        contentTestId="v40-admin-screen"
      >
        <div className="z long-exempt12">
          <div className="zhead">
            <h1>{t('Không gian quản trị', 'Admin Workspace')}</h1>
            <span style={{ flex: 1 }} />
            <div className="zactions">
              <button type="button" className="zb pri" onClick={() => router.push('/')}>
                {t('Về trang chủ', 'Back to Overview')}
              </button>
            </div>
          </div>
          <div className="admin-page31">
            <V40Notice tone="warning">
              {t('Chỉ tài khoản Admin mới được phép truy cập Không gian Quản trị hệ thống (403).', 'Restricted to Admin role (403).')}
            </V40Notice>
          </div>
        </div>
      </V40MainFrame>
    )
  }

  const staff = staffQuery.data ?? []
  const brands = brandsQuery.data ?? []
  const platforms = platformsQuery.data ?? []
  const campaigns = campaignsQuery.data ?? []
  const rules = rulesQuery.data ?? []
  const maintenance = maintQuery.data ?? []

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Không gian quản trị', 'Admin Workspace')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · Admin
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Không gian quản trị', 'Admin Workspace')}
      contentTestId="v40-admin-screen"
    >
      <div className="z long-exempt12">
        <div className="zhead">
          <h1>{t('Không gian quản trị', 'Admin Workspace')}</h1>
          <span style={{ flex: 1 }} />
          <div className="zactions">
            <button type="button" className="zb" onClick={() => router.push('/audit')}>
              <V40HtmlIcon name="file" /> {t('Nhật ký kiểm toán', 'Audit Log')}
            </button>
            <button type="button" className="zb pri" onClick={() => router.push('/rules')}>
              <V40HtmlIcon name="shield" /> {t('Quy tắc vận hành', 'Rules Center')}
            </button>
          </div>
        </div>

        <div className="admin-page31">
          {/* KPIs */}
          <div className="zkpis">
            <div className="zk"><span>{t('Nhân sự', 'Staff')}</span><strong>{staff.length}</strong><small>{staff.filter(s => s.status === 'active').length} {t('hoạt động', 'active')}</small></div>
            <div className="zk"><span>{t('Thương hiệu / Nền tảng', 'Brands / Platforms')}</span><strong>{brands.length} / {platforms.length}</strong><small>{campaigns.length} {t('chiến dịch', 'campaigns')}</small></div>
            <div className="zk"><span>{t('Quy tắc đang bật', 'Active Rules')}</span><strong>{rules.filter(r => r.enabled).length}/{rules.length}</strong><small>{t('Kiểm soát vận hành', 'Policy enforcement')}</small></div>
            <div className="zk"><span>{t('Khóa bảo trì', 'Maintenance Locks')}</span><strong>{maintenance.filter(m => m.active).length}</strong><small>{t('Trạng thái server', 'Server guard')}</small></div>
          </div>

          {/* Navigation Cards */}
          <div className="grid17" style={{ marginTop: 14 }}>
            {ADMIN_LINKS.map(item => (
              <article key={item.href} className="card17">
                <div className="line17">
                  <div className="pair17">
                    <V40HtmlIcon name={item.icon} />
                    <h3>{t(item.vi, item.en)}</h3>
                  </div>
                  <button type="button" className="btn small primary" onClick={() => router.push(item.href)}>
                    {t('Mở', 'Open')}
                  </button>
                </div>
                <p className="subtitle" style={{ marginTop: 6 }}>{t(item.descVi, item.descEn)}</p>
              </article>
            ))}
          </div>
        </div>
      </div>
    </V40MainFrame>
  )
}
