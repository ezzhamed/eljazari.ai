'use client'

import dynamic from 'next/dynamic'
import { Loader2 } from 'lucide-react'

const CadExplorer = dynamic(() => import('@/components/drone-viewer/CadExplorer'), {
  ssr: false,
  loading: () => (
    <div className="cad-stage flex h-full items-center justify-center gap-2 text-sm text-white/45"><Loader2 size={14} className="animate-spin" />Loading the model</div>
  ),
})

export default function ViewerPage() {
  return <CadExplorer />
}
