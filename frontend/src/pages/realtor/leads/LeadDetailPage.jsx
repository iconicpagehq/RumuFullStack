import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  ArrowLeftIcon,
  EnvelopeIcon,
  PencilSquareIcon,
  PhoneIcon,
  ClockIcon,
} from '@heroicons/react/24/outline'
import { realtorApi } from '@/api/realtor'
import { PageLoader } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/shared/ErrorState'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  LeadAbout,
  LeadActionTiles,
  LeadNoteComposer,
  LeadStageRail,
  LeadTimeline,
} from '@/components/leads/LeadDetailUI'
import { LEAD_STATUSES } from '@/utils/constants'
import { formatPhone, titleCase } from '@/utils/formatters'
import { getErrorMessage } from '@/utils/errors'
import { cn } from '@/utils/cn'

export const LeadDetailPage = () => {
  const { id: campaignId, leadId } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState('activity')
  const [note, setNote] = useState('')
  const [internalNote, setInternalNote] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(true)

  const { data: lead, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['realtor', 'lead', leadId],
    queryFn: async () => {
      const response = await realtorApi.leads.get(leadId)
      return response.data?.data
    },
  })

  const invalidateLead = () => {
    queryClient.invalidateQueries({ queryKey: ['realtor', 'lead', leadId] })
    queryClient.invalidateQueries({ queryKey: ['realtor', 'campaign', campaignId] })
    queryClient.invalidateQueries({ queryKey: ['realtor', 'customers'] })
    queryClient.invalidateQueries({ queryKey: ['realtor', 'dashboard'] })
  }

  const statusMutation = useMutation({
    mutationFn: (status) => realtorApi.leads.updateStatus(leadId, status),
    onSuccess: () => {
      toast.success('Pipeline stage updated')
      invalidateLead()
    },
    onError: (err) => toast.error(getErrorMessage(err, 'Could not update the stage.')),
  })

  const noteMutation = useMutation({
    mutationFn: () => {
      const text = internalNote ? `[Internal Note] ${note.trim()}` : note.trim()
      return realtorApi.leads.addNote(leadId, text)
    },
    onSuccess: () => {
      setNote('')
      setInternalNote(false)
      toast.success('Note posted')
      invalidateLead()
    },
    onError: (err) => toast.error(getErrorMessage(err, 'Could not add the note.')),
  })

  if (isLoading) return <PageLoader />
  if (isError) return <ErrorState error={error} onRetry={refetch} />
  if (!lead) return <ErrorState error={{ message: 'Lead not found.' }} onRetry={refetch} />

  const aboutItems = [
    { label: 'Company', value: lead.company || 'Individual buyer' },
    { label: 'Source', value: lead.source || 'Manual' },
    { label: 'Lead Date', value: lead.lead_date || (lead.created_at ? lead.created_at.slice(0, 10) : '—') },
    { label: 'Campaign', value: lead.campaign?.name || '—' },
    { label: 'WhatsApp', value: lead.whatsapp_number || lead.custom_fields?.whatsapp_number || '—' },
    { label: 'Alt Phone', value: lead.alternate_phone || lead.custom_fields?.alternate_phone || '—' },
  ]

  const timelineItems = (lead.notes || []).map((n) => ({
    id: `note-${n.id}`,
    icon: ClockIcon,
    title: 'Note added',
    description: n.note,
    time: n.created_at,
    user: n.user?.name || 'Admin',
  }))

  const pipelineSteps = [
    { value: 'new', label: 'New' },
    { value: 'contacted', label: 'Contacted' },
    { value: 'follow_up', label: 'Follow up' },
    { value: 'qualified', label: 'Qualified' },
    { value: 'converted', label: 'Converted' },
    { value: 'won', label: 'Won' },
    { value: 'lost', label: 'Lost' },
  ]

  const currentStage =
    lead.enterprise_stage ||
    (lead.status === 'won'
      ? 'converted'
      : lead.status === 'followup'
      ? 'follow_up'
      : lead.status)

  const isCustomer = lead.status === 'won' || lead.is_customer

  return (
    <div className="space-y-4">
      {/* Top Breadcrumb Nav */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1.5 text-sm text-slate-500">
          <Link to="/realtor/campaigns" className="transition hover:text-slate-900">
            Campaigns
          </Link>
          <span aria-hidden="true">/</span>
          {lead.campaign && (
            <>
              <Link to={`/realtor/campaigns/${campaignId}`} className="transition hover:text-slate-900">
                {lead.campaign.name}
              </Link>
              <span aria-hidden="true">/</span>
            </>
          )}
          <span className="font-medium text-slate-900">{lead.name}</span>
        </nav>
        <div className="flex items-center gap-2">
          <Link to={`/realtor/campaigns/${campaignId}/leads/${leadId}/edit`}>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 transition"
            >
              <PencilSquareIcon className="h-3.5 w-3.5" />
              Edit Lead
            </button>
          </Link>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* Left Card matching Pic 1 */}
        <aside className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {/* Top Stage Pill */}
            <div className="flex items-center justify-between">
              <span className="rounded bg-[#fef9c3] px-2.5 py-0.5 text-xs font-semibold text-[#854d0e] border border-[#fef08a] capitalize">
                {currentStage === 'follow_up' ? 'follow up' : currentStage}
              </span>
              {isCustomer && (
                <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
                  Customer
                </span>
              )}
            </div>

            {/* Lead Name & Subtitle */}
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900">{lead.name}</h1>
            <p className="mt-0.5 text-sm font-normal text-slate-500">{lead.company || '—'}</p>

            {/* Contact Details */}
            <div className="mt-3 space-y-1.5 text-sm text-slate-600">
              {lead.email ? (
                <a
                  href={`mailto:${lead.email}`}
                  className="flex items-center gap-2 hover:text-blue-600 transition truncate"
                >
                  <EnvelopeIcon className="h-4 w-4 text-slate-400 shrink-0" />
                  <span className="truncate">{lead.email}</span>
                </a>
              ) : null}
              {lead.phone ? (
                <a
                  href={`tel:${lead.phone}`}
                  className="flex items-center gap-2 hover:text-blue-600 transition"
                >
                  <PhoneIcon className="h-4 w-4 text-slate-400 shrink-0" />
                  <span>{formatPhone(lead.phone)}</span>
                </a>
              ) : null}
            </div>

            {/* Assigned Salesperson Box */}
            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Assigned Salesperson
                </p>
              </div>
              <div className="mt-2 flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
                  {(lead.campaign?.name || 'AD')
                    .slice(0, 2)
                    .toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {lead.assignee?.name || 'Admin'}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    {lead.assignee?.email || 'admin@iconicpages.com'}
                  </p>
                </div>
              </div>
            </div>

            {/* 4 Action Tiles: Call, WhatsApp, Note, Activity */}
            <div className="mt-4">
              <LeadActionTiles
                phone={lead.phone || lead.whatsapp_number || lead.custom_fields?.whatsapp_number}
                leadName={lead.name}
                leadId={lead.id}
                onNote={() => {
                  setTab('activity')
                  document.getElementById('realtor-note-input')?.focus()
                }}
                onActivity={() => setTab('activity')}
                onCall={() => {
                  if (lead.phone) window.location.href = `tel:${lead.phone}`
                }}
              />
            </div>

            {/* About Lead Section */}
            <div className="mt-4">
              <LeadAbout
                items={aboutItems}
                open={aboutOpen}
                onToggle={() => setAboutOpen((v) => !v)}
                onEdit={() => navigate(`/realtor/campaigns/${campaignId}/leads/${leadId}/edit`)}
              />
            </div>

            {/* Bottom Actions */}
            <div className="mt-4 flex items-center justify-between gap-3">
              <button
                type="button"
                className={cn(
                  'rounded-lg bg-[#16a34a] hover:bg-[#15803d] text-white font-medium text-sm px-4 py-2.5 shadow-sm transition cursor-pointer',
                  isCustomer && 'opacity-70 cursor-default',
                )}
                onClick={() => statusMutation.mutate('converted')}
                disabled={isCustomer}
              >
                {isCustomer ? 'Converted to Customer' : 'Convert to Customer'}
              </button>
            </div>
          </div>
        </aside>

        {/* Right Section matching Pic 1 */}
        <section className="min-w-0 space-y-4">
          {/* Segmented Pipeline Ribbon */}
          <LeadStageRail
            steps={pipelineSteps}
            value={currentStage}
            onSelect={(stage) => {
              statusMutation.mutate(stage)
            }}
          />

          {/* Underline Tabs matching Pic 1 */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex items-center gap-6 border-b border-slate-200 px-4 pt-3 overflow-x-auto scrollbar-thin">
              <button
                type="button"
                onClick={() => setTab('activity')}
                className={cn(
                  'relative pb-3 text-sm font-medium transition cursor-pointer whitespace-nowrap',
                  tab === 'activity' ? 'text-blue-600 font-semibold' : 'text-slate-500 hover:text-slate-800',
                )}
              >
                Activity Timeline
                {tab === 'activity' && (
                  <span className="absolute inset-x-0 -bottom-px h-0.5 bg-blue-600 rounded-full" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setTab('notes')}
                className={cn(
                  'relative pb-3 text-sm font-medium transition cursor-pointer whitespace-nowrap',
                  tab === 'notes' ? 'text-blue-600 font-semibold' : 'text-slate-500 hover:text-slate-800',
                )}
              >
                Notes ({timelineItems.length})
                {tab === 'notes' && (
                  <span className="absolute inset-x-0 -bottom-px h-0.5 bg-blue-600 rounded-full" />
                )}
              </button>
            </div>

            {/* Note Composer & Alternating Timeline */}
            <div className="p-4 space-y-4">
              <LeadNoteComposer
                id="realtor-note-input"
                value={note}
                onChange={setNote}
                onSubmit={() => noteMutation.mutate()}
                pending={noteMutation.isPending}
                placeholder="Write a note..."
                isInternal={internalNote}
                onInternalChange={setInternalNote}
              />
              <LeadTimeline
                items={timelineItems}
                empty={
                  <EmptyState
                    icon={ClockIcon}
                    title="No activity yet"
                    description="Notes and stage updates will appear here."
                  />
                }
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
