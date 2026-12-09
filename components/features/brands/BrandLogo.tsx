'use client'

import { useState, type CSSProperties } from 'react'
import Image from 'next/image'
import type { Brand } from '@/lib/types/database.types'

function safeLogoUrl(value?: string): value is string {
  if (!value) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export function BrandLogo({ brandId, brandName, logoUrl, size = 40, className = '' }: {
  brandId: string
  brandName: string
  logoUrl?: string | null
  size?: number
  className?: string
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const imageUrl = safeLogoUrl(logoUrl ?? undefined) && failedUrl !== logoUrl ? logoUrl : null

  if (imageUrl) {
    return <Image
      unoptimized
      src={imageUrl}
      alt={`${brandName} logo`}
      width={size}
      height={size}
      onError={() => setFailedUrl(imageUrl)}
      data-brand-id={brandId}
      className={`shrink-0 rounded-lg border border-slate-200 bg-white object-contain ${className}`}
      style={{ width: size, height: size }}
    />
  }

  const initials = brandName.trim().split(/\s+/u).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toUpperCase() || '?'
  return <span
    role="img"
    aria-label={`${brandName} logo`}
    data-brand-id={brandId}
    className={`inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 font-semibold text-slate-600 ${className}`}
    style={{ width: size, height: size }}
  >{initials}</span>
}


// A brand accent is decorative, never a replacement for a status badge.
const BRAND_ACCENTS = ['#2563eb', '#0f766e', '#7c3aed', '#b45309', '#be185d', '#0369a1', '#4d7c0f', '#475569'] as const
export function brandAccent(brandId: string, brand?: Pick<Brand, 'color'>): string {
  const configured = brand?.color?.trim()
  if (configured && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(configured)) return configured
  let hash = 0
  for (const char of brandId) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0
  return brandId ? BRAND_ACCENTS[hash % BRAND_ACCENTS.length] : '#64748b'
}

export function shiftBrandStyle(brandId: string, brand?: Pick<Brand, 'color'>): CSSProperties {
  return { borderInlineStart: '3px solid ' + brandAccent(brandId, brand) }
}

export function ShiftBrandLogo({ brandId, brand, size = 24 }: { brandId: string; brand?: Brand; size?: number }) {
  return <BrandLogo brandId={brandId} brandName={brand?.name || '?'} logoUrl={brand?.logo_url} size={size} className="rounded-md text-[10px]" />
}
