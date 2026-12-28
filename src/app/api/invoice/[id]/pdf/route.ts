import { getUser } from '@/lib/session'
import { renderInvoicePdf } from '@/lib/invoicePdf'

export const runtime = 'nodejs'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await getUser()
  if (!user) return new Response('Unauthorized', { status: 401 })

  const url = new URL(request.url)
  const result = await renderInvoicePdf(id, user.id, { forClient: url.searchParams.get('client') === 'true' })
  if (!result) return new Response('Not found', { status: 404 })

  const isPreview = url.searchParams.get('preview') === 'true'

  return new Response(new Uint8Array(result.buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': isPreview
        ? `inline; filename="invoice-${result.invoice.invoice_number}.pdf"`
        : `attachment; filename="${result.invoice.invoice_number}.pdf"`,
    },
  })
}
