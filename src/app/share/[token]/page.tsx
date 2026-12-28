import type { Viewport } from 'next'
import { asc, desc, eq, and, inArray } from 'drizzle-orm'
import { db, projects, project_notes, project_files, project_deliverables, business_settings, invoices as invoicesTable } from '@/db'
import { signedGetUrl } from '@/lib/storage'
import { notFound } from 'next/navigation'
import { StatusChip } from '@/components/ui/StatusChip'
import { DrawingViewer } from '@/components/share/DrawingViewer'
import { lastReviewDay, previewLinkSeconds, reviewAccess } from '@/lib/deliverables'
import { clientInvoiceStatus, isInvoiceSharedWithClient, round2 } from '@/lib/invoiceCalc'
import { formatBusinessDate } from '@/lib/dates'
import type { ProjectFile, ProjectNote, ProjectDeliverable } from '@/types'

// Re-enable pinch-zoom on the client share page only (the app shell disables it
// app-wide for a native feel). Clients need to zoom into detailed drawings.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
}

const dayLabel = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  // Public page: no session. Access is by the unguessable share token only.
  // share_token is a uuid column — reject malformed tokens before querying.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) notFound()

  const project = await db.query.projects.findFirst({
    where: eq(projects.share_token, token),
    with: { clients: true },
  })

  if (!project) notFound()

  const [notes, files, allInvoices, biz] = await Promise.all([
    db.select().from(project_notes).where(eq(project_notes.project_id, project.id)).orderBy(asc(project_notes.created_at)),
    db.select().from(project_files)
      .where(and(eq(project_files.project_id, project.id), eq(project_files.is_client_visible, true)))
      .orderBy(desc(project_files.uploaded_at)),
    db.query.invoices.findMany({
      where: eq(invoicesTable.project_id, project.id),
      with: { invoice_payments: true },
      orderBy: desc(invoicesTable.created_at),
    }),
    db.query.business_settings.findFirst({ columns: { business_name: true }, where: eq(business_settings.user_id, project.user_id) }),
  ])
  const businessName = biz?.business_name || 'OW Studio'
  const savedInvoiceIds = new Set(files.map(f => f.invoice_id))
  const invoices = allInvoices.filter(inv => isInvoiceSharedWithClient(inv, savedInvoiceIds))

  const filesWithUrls = await Promise.all(
    (files as ProjectFile[]).map(async (file) => ({ ...file, signedUrl: await signedGetUrl(file.storage_path, 86400) }))
  )

  // Drawings (payment-gated deliverables). Previews are always shown; the clean
  // original is only signed/exposed when its linked invoice is paid or it has
  // been released manually. Linked invoices are fetched by id so combined
  // invoices (project_id null) gate correctly too.
  const deliverables = await db.select().from(project_deliverables)
    .where(eq(project_deliverables.project_id, project.id))
    .orderBy(desc(project_deliverables.created_at))

  const linkedInvoiceIds = [...new Set((deliverables ?? []).map((d: ProjectDeliverable) => d.linked_invoice_id).filter(Boolean))]
  const linkedInvoices = linkedInvoiceIds.length
    ? await db.select({ id: invoicesTable.id, status: invoicesTable.status, total: invoicesTable.total, amount_paid: invoicesTable.amount_paid })
        .from(invoicesTable).where(inArray(invoicesTable.id, linkedInvoiceIds as string[]))
    : []
  const linkedInvoiceById = new Map((linkedInvoices ?? []).map((i: any) => [i.id, i]))

  const drawings = await Promise.all(
    (deliverables ?? []).map(async (d: ProjectDeliverable) => {
      const inv = d.linked_invoice_id ? linkedInvoiceById.get(d.linked_invoice_id) : null
      const access = reviewAccess(d, inv)
      const until = !access.final && d.review_expires_at ? d.review_expires_at : null
      const ttl = previewLinkSeconds(access, d.review_expires_at)
      const signUrl = (path: string) => signedGetUrl(path, ttl)
      const previews = access.open ? await Promise.all((d.preview_paths ?? []).map(signUrl)) : []
      const zooms = access.open ? await Promise.all((d.zoom_paths ?? []).map(signUrl)) : []
      const detailPages = access.detail ? d.detail_pages : []
      // Pair each preview with its high-res zoom (fall back to the preview).
      const pages = previews
        .map((preview, i) => {
          const dp = detailPages[i]
          return {
            preview, zoom: zooms[i] || preview,
            detail: dp ? { width: dp.width, height: dp.height, tile: dp.tile, src: `/share/${token}/drawing/${d.id}/tiles/${i}` } : undefined,
          }
        })
        .filter(p => p.preview)
      const unlocked = access.final
      let downloadUrl = ''
      if (unlocked) {
        // Save the file under a meaningful name (project + drawing) instead of "original.pdf".
        const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
        const downloadName = `${safe(project.title)} - ${safe(d.name)}.pdf`
        downloadUrl = await signedGetUrl(d.storage_path, 86400, downloadName)
      }
      return {
        id: d.id, name: d.name, pages, unlocked, downloadUrl, open: access.open,
        sampleUrl: access.sample ? `/share/${token}/drawing/${d.id}/sample` : '',
        until: until ? dayLabel(lastReviewDay(until)) : '',
      }
    })
  )

  const client = project.clients as any

  return (
    <div className="min-h-screen bg-[#f8f9fa]">
      <header className="bg-[#1a1c1e]">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between">
          <span className="font-semibold text-white text-sm">OW Studio</span>
          <StatusChip status={project.status} />
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#1a1c1e]">{project.title}</h1>
          {client && <p className="text-[#5a5c62] text-sm mt-1">Prepared for {client.name}</p>}
          {project.description && <p className="text-[#5a5c62] text-sm mt-3">{project.description}</p>}
        </div>

        {/* Files */}
        <div className="bg-white rounded-xl border border-[#e0e0e3] shadow-card">
          <div className="px-6 py-4 border-b border-gray-100">
            <h2 className="label-caps">Documents</h2>
          </div>
          <div className="p-6">
            {filesWithUrls.length === 0 ? (
              <p className="text-sm text-[#6b6e75]">No documents uploaded yet.</p>
            ) : (
              <div className="space-y-2">
                {filesWithUrls.map(file => (
                  <div key={file.id} className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-red-600 shrink-0">📄</span>
                      <span className="text-sm text-[#5a5c62] truncate">{file.name}</span>
                    </div>
                    <a href={file.signedUrl} target="_blank" rel="noopener noreferrer"
                      className="tap text-sm text-[#715a3e] hover:text-[#8b7355] shrink-0 ml-4 font-medium">
                      Download
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Drawings (draft preview + payment-gated final) */}
        {drawings.length > 0 && (
          <div className="space-y-3">
            <h2 className="label-caps px-1">Drawings</h2>
            {drawings.map(d => (
              <div key={d.id} className="bg-white rounded-xl border border-[#e0e0e3] shadow-card overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-gray-100">
                  <h2 className="label-caps truncate">{d.name}</h2>
                  <StatusChip status={d.unlocked ? 'unlocked' : 'locked'} />
                </div>
                <div className="p-4 sm:p-6 space-y-4">
                  {!d.open ? (
                    <div className="rounded-lg border border-[#e0e0e3] bg-[#f8f9fa] px-4 py-6 text-center">
                      <p className="text-sm font-medium text-[#1a1c1e]">This review has ended</p>
                      <p className="text-xs text-[#5a5c62] mt-1">Contact {businessName} to view it again.</p>
                    </div>
                  ) : d.pages.length === 0 ? (
                    <p className="text-sm text-[#6b6e75]">Preview is being prepared.</p>
                  ) : (
                    <DrawingViewer name={d.name} pages={d.pages} />
                  )}

                  {d.unlocked ? (
                    <a href={d.downloadUrl}
                      className="block w-full text-center btn-primary px-4 py-2.5 text-sm rounded-lg">
                      Download print-ready file
                    </a>
                  ) : d.open && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-center">
                      <p className="text-sm font-medium text-amber-800">For review only{d.until && ` · Available until ${d.until}`}</p>
                      <p className="text-xs text-amber-700 mt-0.5">The print-ready file unlocks once payment is complete.</p>
                      {d.sampleUrl && (
                        <a href={d.sampleUrl} className="inline-block mt-3 px-4 py-2.5 text-sm font-medium rounded-lg border border-amber-300 bg-white text-amber-900 hover:bg-amber-100 transition-colors">
                          Download sample PDF
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Progress Notes */}
        {(notes ?? []).length > 0 && (
          <div className="bg-white rounded-xl border border-[#e0e0e3] shadow-card">
            <div className="px-6 py-4 border-b border-gray-100">
              <h2 className="label-caps">Project Updates</h2>
            </div>
            <div className="p-6 space-y-4">
              {(notes as ProjectNote[]).map(note => (
                <div key={note.id} className="border-l-2 border-[#715a3e]/30 pl-4">
                  <p className="text-sm text-[#5a5c62] whitespace-pre-wrap">{note.content}</p>
                  <p className="text-xs text-[#6b6e75] mt-1">
                    {formatBusinessDate(note.created_at)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Payment Summary */}
        {project.show_financials_on_share && (invoices ?? []).length > 0 && (
          <div className="bg-white rounded-xl border border-[#e0e0e3] shadow-card">
            <div className="px-6 py-4 border-b border-gray-100">
              <h2 className="label-caps">Payment Summary</h2>
            </div>
            <div className="p-6 space-y-4">
              {(invoices ?? []).map((inv: any) => {
                const fmt = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: inv.currency }).format(n)
                const owing = round2(inv.total - inv.amount_paid)
                // Draft/sent are the owner's wording; to the client both simply mean unpaid.
                const STATUS: Record<string, string> = { draft: 'Unpaid', sent: 'Unpaid', partial: 'Partially Paid', paid: 'Paid', overdue: 'Overdue' }
                return (
                  <div key={inv.id} className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="font-medium text-[#5a5c62]">{inv.invoice_number}</span>
                      <span className="text-[#5a5c62]">{STATUS[clientInvoiceStatus(inv)]}</span>
                    </div>
                    {inv.due_date && owing > 0 && (
                      <p className="text-xs text-[#5a5c62]">Due {dayLabel(inv.due_date)}</p>
                    )}
                    {(inv.invoice_payments ?? []).map((p: any) => (
                      <div key={p.id} className="flex justify-between text-sm text-[#5a5c62] pl-3">
                        <span>{p.label}</span>
                        <span className={p.status === 'paid' ? 'text-[#2a5130]' : ''}>
                          {fmt(p.amount)} {p.status === 'paid' ? '✓' : ''}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between text-sm font-semibold text-[#1a1c1e] pt-1 border-t border-[#e0e0e3]">
                      <span>Total</span>
                      <span>{fmt(inv.total)}</span>
                    </div>
                    {inv.amount_paid > 0 && (
                      <div className="flex justify-between text-sm text-[#2a5130]">
                        <span>Paid</span>
                        <span>{fmt(inv.amount_paid)}</span>
                      </div>
                    )}
                    {inv.amount_paid > 0 && owing > 0 && (
                      <div className="flex justify-between text-sm font-semibold text-[#1a1c1e]">
                        <span>Balance due</span>
                        <span>{fmt(owing)}</span>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </main>

      <footer className="max-w-3xl mx-auto px-4 py-8 text-center text-xs text-[#6b6e75]">
        This is a secure project link shared by OW Studio
      </footer>
    </div>
  )
}
