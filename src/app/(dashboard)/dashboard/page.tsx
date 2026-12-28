import { and, asc, between, desc, eq, inArray, isNotNull, or } from 'drizzle-orm'
import { db, invoices as invoicesTable, projects as projectsTable, business_settings, proposals as proposalsTable } from '@/db'
import { requireUserPage } from '@/lib/session'
import { StatsCards } from '@/components/dashboard/StatsCards'
import { FinancialChart } from '@/components/dashboard/FinancialChart'
import { ProjectMap } from '@/components/dashboard/ProjectMap'
import { RecentInvoices } from '@/components/dashboard/RecentInvoices'
import { RecentProjects } from '@/components/dashboard/RecentProjects'
import { OverdueAlert } from '@/components/dashboard/OverdueAlert'
import { WorkloadCard } from '@/components/dashboard/WorkloadCard'
import { Suspense } from 'react'
import { StorageCard } from '@/components/dashboard/StorageCard'
import { StorageCardAsync } from '@/components/dashboard/StorageCardAsync'
import { effectiveInvoiceStatus } from '@/lib/invoiceCalc'
import { currentLoad, DEFAULT_MAX_WORKLOAD } from '@/lib/capacity'
import { FREE_STORAGE_BYTES } from '@/lib/uploadLimits'
import { addDaysToDate, todayInBusinessTz } from '@/lib/dates'
import { ProposalsCard } from '@/components/dashboard/ProposalsCard'
import { LaunchReady } from '@/components/LaunchReveal'

export default async function DashboardPage() {
  const user = await requireUserPage()
  const today = todayInBusinessTz()

  const [invoices, projects, recentInvoices, settings, proposalAlerts] = await Promise.all([
    db.select({
      currency: invoicesTable.currency, total: invoicesTable.total, amount_paid: invoicesTable.amount_paid,
      status: invoicesTable.status, created_at: invoicesTable.created_at, due_date: invoicesTable.due_date,
    }).from(invoicesTable).where(eq(invoicesTable.user_id, user.id)),
    db.query.projects.findMany({
      where: eq(projectsTable.user_id, user.id),
      with: { clients: { columns: { name: true } }, project_tasks: { columns: { completed: true } } },
      orderBy: desc(projectsTable.updated_at),
    }),
    db.query.invoices.findMany({
      where: eq(invoicesTable.user_id, user.id),
      with: {
        projects: { columns: { title: true }, with: { clients: { columns: { name: true } } } },
        clients: { columns: { name: true } },
      },
      orderBy: desc(invoicesTable.created_at),
      limit: 5,
    }),
    db.query.business_settings.findFirst({ columns: { max_workload: true }, where: eq(business_settings.user_id, user.id) }),
    // Open proposals expiring within a week (not yet expired), or where the client asked for changes.
    db.select({
      id: proposalsTable.id, proposal_number: proposalsTable.proposal_number, recipient_name: proposalsTable.recipient_name,
      currency: proposalsTable.currency, total: proposalsTable.total, valid_until: proposalsTable.valid_until,
      changes_requested_at: proposalsTable.changes_requested_at,
    }).from(proposalsTable).where(and(
      eq(proposalsTable.user_id, user.id),
      inArray(proposalsTable.status, ['sent', 'revised']),
      or(
        between(proposalsTable.valid_until, today, addDaysToDate(today, 7)),
        and(isNotNull(proposalsTable.changes_requested_at), between(proposalsTable.valid_until, today, '9999-12-31')),
      ),
    )).orderBy(asc(proposalsTable.valid_until)).limit(10),
  ])

  // Current workload = summed difficulty of active projects vs his ceiling.
  const load = currentLoad(projects ?? [])
  const maxWorkload = settings?.max_workload ?? DEFAULT_MAX_WORKLOAD

  // Drafts aren't real receivables — the client hasn't been billed — so they're
  // excluded from every money figure on the dashboard (cards and the chart).
  // One past its due date counts as overdue, so it is owed as well.
  const billed = (invoices ?? []).filter((i) => effectiveInvoiceStatus(i, today) !== 'draft')

  // Compute stats grouped by currency (drives the Owed card + Financial chart)
  const statsMap: Record<string, { total: number; paid: number; owing: number }> = {}
  for (const inv of billed) {
    if (!statsMap[inv.currency]) statsMap[inv.currency] = { total: 0, paid: 0, owing: 0 }
    statsMap[inv.currency].total += inv.total
    statsMap[inv.currency].paid += inv.amount_paid
    statsMap[inv.currency].owing += inv.total - inv.amount_paid
  }
  const stats = Object.entries(statsMap).map(([currency, v]) => ({ currency, ...v }))

  // Owed to you = real outstanding receivables, per currency (only where owing > 0)
  const owedByCurrency = stats
    .filter((s) => s.owing > 0)
    .map((s) => ({ currency: s.currency, owing: s.owing }))

  // Invoiced in the last 30 days = recent billing momentum, per currency
  const cutoff30 = new Date(Date.now() - 30 * 864e5).toISOString()
  const invoiced30Map: Record<string, number> = {}
  for (const inv of billed) {
    if ((inv.created_at ?? '') >= cutoff30) {
      invoiced30Map[inv.currency] = (invoiced30Map[inv.currency] ?? 0) + Number(inv.total)
    }
  }
  const invoiced30ByCurrency = Object.entries(invoiced30Map).map(([currency, total]) => ({ currency, total }))

  // Active projects = anything not yet complete (what he's actually working on)
  const activeProjects = (projects ?? []).filter((p) => p.status !== 'complete' && p.status !== 'on_hold').length

  // Overdue = past the due date with a remaining balance. Computed from due_date
  // rather than stored status so it catches invoices that lapsed without re-saving.
  const overdueInvoices = (invoices ?? []).filter(
    (i) => i.due_date && i.due_date < today && Number(i.total) - Number(i.amount_paid) > 0
  )
  const overdueOwingMap: Record<string, number> = {}
  for (const inv of overdueInvoices) {
    overdueOwingMap[inv.currency] = (overdueOwingMap[inv.currency] ?? 0) + (Number(inv.total) - Number(inv.amount_paid))
  }
  const overdueOwingByCurrency = Object.entries(overdueOwingMap).map(([currency, owing]) => ({ currency, owing }))

  return (
    <div className="space-y-6">
      <LaunchReady />
      <div>
        <h1 className="font-serif text-2xl font-bold text-[#1a1c1e]">Dashboard</h1>
        <p className="text-gray-500 text-sm mt-0.5">Overview of your projects and billing</p>
      </div>

      <OverdueAlert count={overdueInvoices.length} owingByCurrency={overdueOwingByCurrency} />

      <ProposalsCard proposals={proposalAlerts} today={today} />

      <StatsCards
        owedByCurrency={owedByCurrency}
        overdue={{ count: overdueInvoices.length, owingByCurrency: overdueOwingByCurrency }}
        invoiced30ByCurrency={invoiced30ByCurrency}
        activeProjects={activeProjects}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <WorkloadCard load={load} max={maxWorkload} compact />
        <Suspense fallback={<StorageCard usedBytes={0} limitBytes={FREE_STORAGE_BYTES} pending />}>
          <StorageCardAsync />
        </Suspense>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-[#e0e0e3] shadow-card">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-900">Financial Breakdown</h2>
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5 text-xs text-gray-500">
                <span className="inline-block w-2 h-2 rounded-full bg-[#715a3e]" />
                Owing
              </span>
              <span className="flex items-center gap-1.5 text-xs text-gray-500">
                <span className="inline-block w-2 h-2 rounded-full bg-[#e0e0e3] ring-1 ring-gray-300" />
                Paid
              </span>
            </div>
          </div>
          <div className="p-4">
            <FinancialChart stats={stats} />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-[#e0e0e3] shadow-card overflow-hidden isolate">
          <div className="px-6 py-4 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-900">Project Locations</h2>
          </div>
          <ProjectMap projects={(projects ?? []) as any} />
        </div>
      </div>

      <RecentProjects projects={(projects ?? []).slice(0, 5) as any} />
      <RecentInvoices invoices={(recentInvoices ?? []) as any} />
    </div>
  )
}
