import { NextRequest, NextResponse } from 'next/server'

import { API_BASE_URL as API_BASE } from '@/lib/config'

export async function POST(req: NextRequest) {
  const body = await req.json()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const auth = req.headers.get('authorization')
  if (auth) {
    headers['Authorization'] = auth
  }

  const response = await fetch(`${API_BASE}/api/agents/run`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })

  const raw = await response.text()
  try {
    const data = raw ? JSON.parse(raw) : {}
    return NextResponse.json(data, { status: response.status })
  } catch {
    return NextResponse.json(
      { detail: raw || response.statusText || 'Upstream error' },
      { status: response.status },
    )
  }
}
