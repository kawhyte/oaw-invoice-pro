'use client'
import { useState, useTransition } from 'react'
import { CheckCircle2, Circle } from 'lucide-react'
import { rotateShareTokenAction, toggleFinancialsAction } from '@/app/(dashboard)/projects/[id]/actions'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { useToast, toErrorMessage } from '@/components/ui/Toast'
import { shareLink, whatsAppUrl } from '@/lib/share'

interface Props { projectId: string; shareToken: string; showFinancials: boolean; fileCount: number; deliverableCount: number; noteCount: number; invoiceCount: number; draftCount: number; projectTitle: string; clientName: string | null; clientPhone: string | null; origin: string }

export function ShareLinkPanel({ projectId, shareToken, showFinancials, fileCount, deliverableCount, noteCount, invoiceCount, draftCount, projectTitle, clientName, clientPhone, origin }: Props) {
  const [copied, setCopied] = useState(false)
  const [isPending, startTransition] = useTransition()
  const confirm = useConfirm()
  const toast = useToast()
  // `origin` comes from the server (request host), so server and client render the same absolute link.
  const shareUrl = `${origin}/share/${shareToken}`

  function handleCopy() {
    navigator.clipboard.writeText(shareUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const message = `Hi${clientName ? ` ${clientName}` : ''}, here is the link to your project "${projectTitle}" — drawings, documents and updates: ${shareUrl}`
  async function handleShare() {
    const r = await shareLink(shareUrl, projectTitle, message)
    if (r === 'copied') { setCopied(true); setTimeout(() => setCopied(false), 2000) }
  }

  async function handleRotate() {
    if (!(await confirm({ title: 'Rotate share link?', description: 'The old link will stop working immediately.', confirmLabel: 'Rotate link' }))) return
    startTransition(async () => {
      try {
        await rotateShareTokenAction(projectId)
      } catch (err) {
        toast.error(toErrorMessage(err))
      }
    })
  }

  function handleToggle() {
    startTransition(async () => {
      try {
        await toggleFinancialsAction(projectId, showFinancials)
      } catch (err) {
        toast.error(toErrorMessage(err))
      }
    })
  }

  return (
    <div id="client-link" className="scroll-mt-20 bg-white rounded-xl border border-[#e0e0e3] shadow-card">
      <div className="px-6 py-4 border-b border-gray-100">
        <h2 className="text-sm font-semibold text-gray-900">Client Share Link</h2>
      </div>
      <div className="p-6 space-y-4">
        <div className="rounded-lg border border-[#e0e0e3] bg-[#f8f9fa] divide-y divide-[#e0e0e3]">
          <p className="px-3 py-2 text-label font-semibold text-gray-500 uppercase tracking-wide">What your client will see</p>
          <div className="flex items-center justify-between px-3 py-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0" />
              <span className="text-sm text-gray-700">Documents</span>
            </div>
            {fileCount > 0
              ? <span className="text-sm text-gray-600">{fileCount} visible file{fileCount !== 1 ? 's' : ''}</span>
              : <span className="text-sm text-gray-500">None shared</span>}
          </div>
          <div className="flex items-start justify-between px-3 py-2">
            <div className="flex items-center gap-2">
              {deliverableCount > 0
                ? <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0" />
                : <Circle className="w-4 h-4 text-gray-300 shrink-0" />}
              <span className="text-sm text-gray-700">Drawings</span>
            </div>
            {deliverableCount > 0
              ? <span className="text-sm text-gray-600 text-right">{deliverableCount} drawing{deliverableCount !== 1 ? 's' : ''}<br /><span className="text-xs text-gray-500">Watermarked; final unlocks on payment</span></span>
              : <span className="text-sm text-gray-500">None added</span>}
          </div>
          <div className="flex items-center justify-between px-3 py-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0" />
              <span className="text-sm text-gray-700">Progress notes</span>
            </div>
            {noteCount > 0
              ? <span className="text-sm text-gray-600">{noteCount} update{noteCount !== 1 ? 's' : ''}</span>
              : <span className="text-sm text-gray-500">No updates yet</span>}
          </div>
          <div className="flex items-start justify-between px-3 py-2">
            <div className="flex items-center gap-2">
              {showFinancials
                ? <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0" />
                : <Circle className="w-4 h-4 text-gray-300 shrink-0" />}
              <span className="text-sm text-gray-700">Invoice summary</span>
            </div>
            {showFinancials
              ? <span className="text-sm text-gray-600 text-right">{invoiceCount} invoice{invoiceCount !== 1 ? 's' : ''}{draftCount > 0 && <><br /><span className="text-xs text-gray-500">{draftCount} draft{draftCount !== 1 ? 's' : ''} hidden until sent</span></>}</span>
              : <span className="text-sm text-gray-500">Off — toggle below to enable</span>}
          </div>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <input readOnly value={shareUrl}
            className="flex-1 min-w-0 px-3 py-2 border border-[#e0e0e3] rounded-lg text-sm text-[#5a5c62] bg-[#f8f9fa] focus:outline-none" />
          <div className="flex gap-2">
            <button onClick={handleCopy}
              className="px-3 py-2 text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors shrink-0">
              {copied ? '✓ Copied' : 'Copy'}
            </button>
            <button onClick={handleShare}
              className="px-3 py-2 text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors shrink-0">
              Share
            </button>
            <a href={whatsAppUrl(message, clientPhone)} target="_blank" rel="noopener noreferrer"
              className="px-3 py-2 text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors shrink-0">
              WhatsApp
            </a>
          </div>
        </div>
        <div className="flex items-center justify-between">
          <button onClick={handleRotate} disabled={isPending}
            className="tap text-sm text-red-600 hover:text-red-700 disabled:opacity-50">
            {isPending ? 'Updating...' : 'Rotate link'}
          </button>
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <span className="text-sm text-gray-600">Show financials to client</span>
            <button type="button" role="switch" aria-checked={showFinancials} onClick={handleToggle} disabled={isPending}
              className={`tap w-9 h-5 rounded-full transition-colors disabled:opacity-50 ${showFinancials ? 'bg-[#715a3e]' : 'bg-gray-300'}`}>
              <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${showFinancials ? 'translate-x-4' : ''}`} />
            </button>
          </label>
        </div>
      </div>
    </div>
  )
}
