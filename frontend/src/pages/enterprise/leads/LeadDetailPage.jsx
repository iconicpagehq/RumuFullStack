import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  ArrowPathIcon,
  CalendarDaysIcon,
  ChatBubbleLeftIcon,
  CheckCircleIcon,
  ClockIcon,
  EnvelopeIcon,
  PencilSquareIcon,
  PhoneIcon,
  PlusIcon,
  SparklesIcon,
  TrashIcon,
  UserPlusIcon,
} from '@heroicons/react/24/outline'
import { enterpriseCallsApi } from '@/api/calls'
import { enterpriseApi } from '@/api/enterprise'
import { LeadCallsPanel } from '@/components/calls/LeadCallsPanel'
import { LeadAbout, LeadActionTiles, LeadNoteComposer, LeadStageRail, LeadTimeline } from '@/components/leads/LeadDetailUI'
import { StageBadge, PriorityBadge } from '@/components/enterprise/StageBadge'
import { LeadFormModal } from '@/components/enterprise/LeadFormModal'
import { StageUpdateModal } from '@/components/enterprise/StageUpdateModal'
import { AssignLeadModal } from '@/components/enterprise/AssignLeadModal'
import { TaskFormModal } from '@/components/enterprise/TaskFormModal'
import { VisitFormModal } from '@/components/enterprise/VisitFormModal'
import { VisitCloseModal } from '@/components/enterprise/VisitCloseModal'
import { Alert } from '@/components/ui/Alert'
import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageLoader } from '@/components/ui/Spinner'
import { ErrorState } from '@/components/shared/ErrorState'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Tabs } from '@/components/ui/Tabs'
import { useEnterprise } from '@/hooks/useEnterprise'
import { useAuthStore } from '@/stores/authStore'
import { cn } from '@/utils/cn'
import { ENTERPRISE_STAGES, STAGE_TRANSITIONS, stageLabel } from '@/utils/enterprise'
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPhone,
  timeAgo,
  titleCase,
} from '@/utils/formatters'
import { getErrorMessage } from '@/utils/errors'

const activityMeta = {
  created: { icon: SparklesIcon, tone: 'success' },
  updated: { icon: PencilSquareIcon, tone: 'neutral' },
  assigned: { icon: UserPlusIcon, tone: 'info' },
  reassigned: { icon: UserPlusIcon, tone: 'info' },
  status_changed: { icon: ArrowPathIcon, tone: 'warning' },
  note: { icon: ChatBubbleLeftIcon, tone: 'primary' },
  note_added: { icon: ChatBubbleLeftIcon, tone: 'primary' },
  site_visit_scheduled: { icon: CalendarDaysIcon, tone: 'purple' },
  site_visit_completed: { icon: CalendarDaysIcon, tone: 'success' },
  site_visit_cancelled: { icon: CalendarDaysIcon, tone: 'danger' },
}

const taskIsOpen = (task) => !['completed', 'cancelled'].includes(task.status)

const isStatusActivity = (activity) => activity.type === 'status_changed'

const isNoteActivity = (activity) => ['note', 'note_added'].includes(activity.type)

export const LeadDetailPage = () => {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { isEmployee, isAdmin, isManager, canAssignLeads } = useEnterprise()
  const currentUser = useAuthStore((state) => state.user)

  const [tab, setTab] = useState('activity')
  const [note, setNote] = useState('')
  const [internalNote, setInternalNote] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(true)
  const [editOpen, setEditOpen] = useState(false)
  const [stageOpen, setStageOpen] = useState(false)
  const [stageInitial, setStageInitial] = useState('')
  const [assignOpen, setAssignOpen] = useState(false)
  const [taskOpen, setTaskOpen] = useState(false)
  const [editingTask, setEditingTask] = useState(null)
  const [visitOpen, setVisitOpen] = useState(false)
  const [editingVisit, setEditingVisit] = useState(null)
  const [closingVisit, setClosingVisit] = useState(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [leadCallCount, setLeadCallCount] = useState(null)

  const { data: lead, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['enterprise', 'lead', Number(id)],
    queryFn: async () => {
      const response = await enterpriseApi.leads.get(id)
      return response.data?.data
    },
    enabled: Boolean(id),
  })

  const noteMutation = useMutation({
    mutationFn: () => {
      const text = internalNote ? `[Internal Note] ${note.trim()}` : note.trim()
      return enterpriseApi.leads.addNote(lead.id, text)
    },
    onSuccess: () => {
      toast.success('Note posted')
      setNote('')
      setInternalNote(false)
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'lead', lead.id] })
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'dashboard'] })
    },
    onError: (err) => toast.error(getErrorMessage(err, 'Could not add the note.')),
  })

  const taskStatusMutation = useMutation({
    mutationFn: (task) => enterpriseApi.tasks.updateStatus(task.id, { status: 'completed' }),
    onSuccess: () => {
      toast.success('Follow-up completed')
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'lead', Number(id)] })
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'tasks'] })
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'dashboard'] })
    },
    onError: (err) => toast.error(getErrorMessage(err, 'Could not update this task.')),
  })

  const canDeleteCall = (call) =>
    isAdmin || (currentUser?.id != null && Number(call?.agent?.id) === Number(currentUser.id))

  const deleteMutation = useMutation({
    mutationFn: () => enterpriseApi.leads.remove(id),
    onSuccess: () => {
      toast.success('Lead deleted')
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'leads'] })
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['enterprise', 'customers'] })
      navigate('/enterprise/leads')
    },
    onError: (err) => toast.error(getErrorMessage(err, 'Could not delete this lead.')),
  })

  if (isLoading) return <PageLoader />
  if (isError) return <ErrorState error={error} onRetry={refetch} />
  if (!lead) return <ErrorState error={{ message: 'Lead not found.' }} onRetry={refetch} />

  const activities = lead.activities || []
  const notes = activities.filter(isNoteActivity)
  const statusActivities = activities.filter(isStatusActivity)
  const tasks = lead.tasks || []
  const visits = lead.site_visits || []
  const openTasks = tasks.filter(taskIsOpen)
  const terminal = ['won', 'lost'].includes(lead.stage)
  const allowedStages = STAGE_TRANSITIONS[lead.stage] || []
  const canConvert = allowedStages.includes('won')
  const isCustomer = lead.stage === 'won'

  const openStageModal = (stage = '') => {
    setStageInitial(stage)
    setStageOpen(true)
  }

  const tabs = [
    { key: 'activity', label: 'Activity Timeline', count: activities.length },
    { key: 'notes', label: 'Notes', count: notes.length },
    { key: 'followups', label: 'Follow Ups', count: openTasks.length },
    { key: 'calls', label: 'Calls', count: leadCallCount },
    { key: 'audit', label: 'Status Audit Trail', count: statusActivities.length },
    { key: 'visits', label: 'Site Visits', count: visits.length },
  ]

  const buildItem = (activity) => {
    const meta = activityMeta[activity.type] || { icon: ClockIcon, tone: 'neutral' }
    const from = activity.meta?.from
    const to = activity.meta?.to

    return {
      id: `activity-${activity.id}`,
      icon: meta.icon,
      tone: meta.tone,
      title: activity.title,
      description: activity.description,
      user: activity.user?.name || 'System',
      time: activity.created_at,
      transition:
        isStatusActivity(activity) && from && to
          ? { fromLabel: stageLabel(from), toLabel: stageLabel(to) }
          : null,
    }
  }

  const activityItems = activities.map(buildItem)
  const noteItems = notes.map((activity) => ({
    id: `note-${activity.id}`,
    icon: ChatBubbleLeftIcon,
    tone: 'primary',
    title: 'Note added',
    description: activity.description,
    user: activity.user?.name || 'Team',
    time: activity.created_at,
  }))
  const auditItems = statusActivities.map((activity) => {
    const item = buildItem(activity)
    return { ...item, id: `audit-${activity.id}`, title: 'Stage changed' }
  })

  const budget =
    lead.budget_min || lead.budget_max
      ? `${lead.budget_min ? formatCurrency(lead.budget_min) : 'Any'} – ${
          lead.budget_max ? formatCurrency(lead.budget_max) : 'Any'
        }`
      : null

  const aboutItems = [
    { label: 'Company', value: lead.company || 'Individual buyer' },
    { label: 'Source', value: titleCase(lead.source || '') },
    { label: 'Budget', value: budget },
    { label: 'Configuration', value: lead.preferred_configuration },
    { label: 'Location', value: lead.preferred_location },
    { label: 'Project', value: lead.project?.name },
    { label: 'Interested unit', value: lead.unit?.full_path || lead.unit?.unit_number },
    { label: 'Campaign', value: lead.campaign?.name },
    { label: 'Created', value: formatDateTime(lead.created_at) },
    {
      label: 'Last contacted',
      value: lead.last_contacted_at ? formatDateTime(lead.last_contacted_at) : null,
    },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <Link to="/enterprise/leads" className="transition hover:text-foreground">
            {isEmployee ? 'My leads' : 'Leads'}
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-medium text-foreground">{lead.name}</span>
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            <PencilSquareIcon className="h-4 w-4" />
            Edit
          </Button>
          {canAssignLeads && (
            <Button variant="outline" size="sm" onClick={() => setAssignOpen(true)}>
              <UserPlusIcon className="h-4 w-4" />
              Assign
            </Button>
          )}
          {!terminal && (
            <Button size="sm" onClick={() => openStageModal()}>
              <ArrowPathIcon className="h-4 w-4" />
              Move stage
            </Button>
          )}
        </div>
      </div>

      {terminal && (
        <Alert variant={lead.stage === 'won' ? 'success' : 'danger'}>
          {lead.stage === 'won'
            ? `Won${lead.deal_value ? ` · ${formatCurrency(lead.deal_value)}` : ''}${
                lead.won_at ? ` on ${formatDate(lead.won_at)}` : ''
              }. This lead is closed.`
            : `Lost${lead.lost_reason ? ` · ${lead.lost_reason}` : ''}. This lead is closed.`}
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {/* Top Stage Pill */}
            <div className="flex items-center justify-between">
              <span className="rounded bg-[#fef9c3] px-2.5 py-0.5 text-xs font-semibold text-[#854d0e] border border-[#fef08a] capitalize">
                {stageLabel(lead.stage || 'new').toLowerCase()}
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

            {/* Assigned Salesperson Card */}
            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Assigned Salesperson
                </p>
                {canAssignLeads && (
                  <button
                    type="button"
                    onClick={() => setAssignOpen(true)}
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    Reassign
                  </button>
                )}
              </div>
              {lead.assignee ? (
                <div className="mt-2 flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
                    {(lead.assignee.name || 'U')
                      .split(' ')
                      .map((n) => n[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {lead.assignee.name}
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      {lead.assignee.email || lead.team?.name || 'admin@iconicpages.com'}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="mt-1.5 text-xs italic text-slate-400">No sales employee assigned yet.</p>
              )}
            </div>

            {/* 4 Action Tiles: Call, WhatsApp, Note, Activity */}
            <div className="mt-4">
              <LeadActionTiles
                phone={lead.phone || lead.whatsapp_number || lead.custom_fields?.whatsapp_number}
                leadName={lead.name}
                leadId={lead.id}
                onNote={() => {
                  setTab('activity')
                  document.getElementById('lead-note-input')?.focus()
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
                onEdit={() => setEditOpen(true)}
              />
            </div>

            {/* Convert to Customer & Delete Lead Buttons */}
            <div className="mt-4 flex items-center justify-between gap-3">
              <button
                type="button"
                className={cn(
                  'rounded-lg bg-[#16a34a] hover:bg-[#15803d] text-white font-medium text-sm px-4 py-2.5 shadow-sm transition cursor-pointer',
                  !canConvert && 'opacity-60 cursor-not-allowed',
                )}
                onClick={() => openStageModal('won')}
                disabled={!canConvert}
              >
                {isCustomer ? 'Converted to Customer' : 'Convert to Customer'}
              </button>
              {(isAdmin || isManager) && (
                <button
                  type="button"
                  className="rounded-lg px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 hover:text-red-700 transition cursor-pointer"
                  onClick={() => setDeleteOpen(true)}
                >
                  Delete Lead
                </button>
              )}
            </div>
          </div>
        </aside>

        <section className="min-w-0 space-y-4">
          <LeadStageRail
            steps={[
              { value: 'new', label: 'New' },
              { value: 'contacted', label: 'Contacted' },
              { value: 'follow_up', label: 'Follow up' },
              { value: 'qualified', label: 'Qualified' },
              ...(lead.stage === 'site_visit_scheduled' ? [{ value: 'site_visit_scheduled', label: 'Site visit scheduled' }] : []),
              ...(lead.stage === 'site_visit_completed' ? [{ value: 'site_visit_completed', label: 'Site visit completed' }] : []),
              ...(lead.stage === 'negotiation' ? [{ value: 'negotiation', label: 'Negotiation' }] : []),
              { value: 'converted', label: 'Converted' },
              { value: 'won', label: 'Won' },
              { value: 'lost', label: 'Lost' },
            ]}
            value={lead.stage === 'followup' ? 'follow_up' : (lead.stage === 'won' ? 'converted' : lead.stage)}
            onSelect={(stage) => openStageModal(stage === 'converted' ? 'won' : (stage === 'follow_up' ? 'contacted' : stage))}
            canSelect={(stage) => allowedStages.includes(stage === 'converted' ? 'won' : (stage === 'follow_up' ? 'contacted' : stage))}
            pending={stageOpen}
          />

          <Card className="overflow-hidden border border-slate-200 shadow-sm">
            {/* Underline Tabs matching Pic 1 */}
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
                Notes
                {tab === 'notes' && (
                  <span className="absolute inset-x-0 -bottom-px h-0.5 bg-blue-600 rounded-full" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setTab('followups')}
                className={cn(
                  'relative pb-3 text-sm font-medium transition cursor-pointer whitespace-nowrap',
                  tab === 'followups' ? 'text-blue-600 font-semibold' : 'text-slate-500 hover:text-slate-800',
                )}
              >
                Follow Ups
                {tab === 'followups' && (
                  <span className="absolute inset-x-0 -bottom-px h-0.5 bg-blue-600 rounded-full" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setTab('audit')}
                className={cn(
                  'relative pb-3 text-sm font-medium transition cursor-pointer whitespace-nowrap',
                  tab === 'audit' ? 'text-blue-600 font-semibold' : 'text-slate-500 hover:text-slate-800',
                )}
              >
                Status Audit Trail ({statusActivities.length})
                {tab === 'audit' && (
                  <span className="absolute inset-x-0 -bottom-px h-0.5 bg-blue-600 rounded-full" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setTab('calls')}
                className={cn(
                  'relative pb-3 text-sm font-medium transition cursor-pointer whitespace-nowrap',
                  tab === 'calls' ? 'text-blue-600 font-semibold' : 'text-slate-500 hover:text-slate-800',
                )}
              >
                Calls {leadCallCount ? `(${leadCallCount})` : ''}
                {tab === 'calls' && (
                  <span className="absolute inset-x-0 -bottom-px h-0.5 bg-blue-600 rounded-full" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setTab('visits')}
                className={cn(
                  'relative pb-3 text-sm font-medium transition cursor-pointer whitespace-nowrap',
                  tab === 'visits' ? 'text-blue-600 font-semibold' : 'text-slate-500 hover:text-slate-800',
                )}
              >
                Site Visits ({visits.length})
                {tab === 'visits' && (
                  <span className="absolute inset-x-0 -bottom-px h-0.5 bg-blue-600 rounded-full" />
                )}
              </button>
            </div>

            {tab === 'activity' && (
              <div className="space-y-4 px-4 py-4">
                <LeadNoteComposer
                  id="lead-note-input"
                  value={note}
                  onChange={setNote}
                  onSubmit={() => noteMutation.mutate()}
                  pending={noteMutation.isPending}
                  placeholder="Write a note..."
                  isInternal={internalNote}
                  onInternalChange={setInternalNote}
                />
                <LeadTimeline
                  items={activityItems}
                  empty={
                    <EmptyState
                      icon={ClockIcon}
                      title="No activity yet"
                      description="Notes, stage changes and assignments will appear here."
                    />
                  }
                />
              </div>
            )}

            {tab === 'notes' && (
              <div className="space-y-4 px-4 py-4">
                <LeadNoteComposer
                  value={note}
                  onChange={setNote}
                  onSubmit={() => noteMutation.mutate()}
                  pending={noteMutation.isPending}
                  placeholder="Write a note..."
                  isInternal={internalNote}
                  onInternalChange={setInternalNote}
                />
                <LeadTimeline
                  items={noteItems}
                  empty={
                    <EmptyState
                      icon={ChatBubbleLeftIcon}
                      title="No notes yet"
                      description="Add a note so the team has the latest context."
                    />
                  }
                />
              </div>
            )}

            {tab === 'followups' && (
              <div className="space-y-4 px-4 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Follow ups</p>
                    <p className="text-xs text-muted-foreground">
                      {formatNumber(openTasks.length)} open of {formatNumber(tasks.length)} follow-up
                      {tasks.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingTask(null)
                      setTaskOpen(true)
                    }}
                  >
                    <PlusIcon className="h-4 w-4" />
                    Add follow-up
                  </Button>
                </div>

                {lead.next_follow_up_at && (
                  <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/30 p-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-highlight">
                      <ClockIcon className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Next follow-up
                      </p>
                      <p className="text-sm font-medium text-foreground">
                        {formatDateTime(lead.next_follow_up_at)}
                      </p>
                    </div>
                  </div>
                )}

                {tasks.length === 0 ? (
                  <EmptyState
                    icon={ClockIcon}
                    title="No follow-ups for this lead"
                    description="Create a follow-up so the next touchpoint does not slip."
                    action={
                      <Button size="sm" onClick={() => setTaskOpen(true)}>
                        <PlusIcon className="h-4 w-4" />
                        Add follow-up
                      </Button>
                    }
                  />
                ) : (
                  <div className="space-y-2">
                    {tasks.map((task) => (
                      <div key={task.id} className="rounded-xl border border-border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p
                              className={cn(
                                'text-sm font-medium',
                                task.status === 'completed'
                                  ? 'text-muted-foreground line-through'
                                  : 'text-foreground',
                              )}
                            >
                              {task.title}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <StatusBadge status={task.status} />
                              <PriorityBadge priority={task.priority} />
                              {task.due_at && (
                                <span
                                  className={cn(
                                    'text-[11px]',
                                    task.is_overdue && taskIsOpen(task)
                                      ? 'font-medium text-red-600 dark:text-red-400'
                                      : 'text-muted-foreground',
                                  )}
                                >
                                  {task.is_overdue && taskIsOpen(task) ? 'Overdue · ' : 'Due '}
                                  {formatDateTime(task.due_at)}
                                </span>
                              )}
                              <span className="text-[11px] text-muted-foreground">
                                {task.assignee?.name || 'Unassigned'}
                              </span>
                            </div>
                            {task.description && (
                              <p className="mt-1.5 text-xs text-muted-foreground">{task.description}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            {taskIsOpen(task) && (
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                title="Mark complete"
                                aria-label={`Complete ${task.title}`}
                                loading={
                                  taskStatusMutation.isPending &&
                                  taskStatusMutation.variables?.id === task.id
                                }
                                onClick={() => taskStatusMutation.mutate(task)}
                              >
                                <CheckCircleIcon className="h-4 w-4" />
                              </Button>
                            )}
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              title="Edit follow-up"
                              aria-label={`Edit ${task.title}`}
                              onClick={() => {
                                setEditingTask(task)
                                setTaskOpen(true)
                              }}
                            >
                              <PencilSquareIcon className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'calls' && (
              <LeadCallsPanel
                edition="enterprise"
                api={enterpriseCallsApi}
                lead={lead}
                canDeleteCall={canDeleteCall}
                onCount={setLeadCallCount}
              />
            )}

            {tab === 'audit' && (
              <div className="px-4 py-4">
                <LeadTimeline
                  items={auditItems}
                  empty={
                    <EmptyState
                      icon={ArrowPathIcon}
                      title="No stage changes yet"
                      description="Every pipeline stage change is recorded here with who made it and when."
                    />
                  }
                />
              </div>
            )}

            {tab === 'visits' && (
              <div className="space-y-4 px-4 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    {formatNumber(visits.filter((visit) => visit.status === 'scheduled').length)} scheduled
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingVisit(null)
                      setVisitOpen(true)
                    }}
                  >
                    <PlusIcon className="h-4 w-4" />
                    Schedule visit
                  </Button>
                </div>

                {visits.length === 0 ? (
                  <EmptyState
                    icon={CalendarDaysIcon}
                    title="No site visits yet"
                    description="Schedule a visit when the customer is ready to see a project."
                    action={
                      <Button size="sm" onClick={() => setVisitOpen(true)}>
                        <PlusIcon className="h-4 w-4" />
                        Schedule visit
                      </Button>
                    }
                  />
                ) : (
                  <div className="space-y-2">
                    {visits.map((visit) => (
                      <div key={visit.id} className="rounded-xl border border-border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-medium text-foreground">
                                {formatDateTime(visit.scheduled_at)}
                              </p>
                              <StatusBadge status={visit.status} />
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {visit.project?.name || 'No project'}
                              {visit.unit ? ` · ${visit.unit.full_path || visit.unit.unit_number}` : ''}
                              {visit.assignee?.name ? ` · ${visit.assignee.name}` : ''}
                            </p>
                            {visit.outcome && (
                              <p className="mt-1 text-xs text-muted-foreground">Outcome: {visit.outcome}</p>
                            )}
                            {visit.cancellation_reason && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                Reason: {visit.cancellation_reason}
                              </p>
                            )}
                          </div>
                          {visit.status === 'scheduled' && (
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setEditingVisit(visit)
                                  setVisitOpen(true)
                                }}
                              >
                                Reschedule
                              </Button>
                              <Button size="sm" onClick={() => setClosingVisit(visit)}>
                                Close visit
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        </section>
      </div>

      <LeadFormModal open={editOpen} onClose={() => setEditOpen(false)} lead={lead} />
      <StageUpdateModal
        open={stageOpen}
        onClose={() => setStageOpen(false)}
        lead={lead}
        initialStage={stageInitial}
      />
      {canAssignLeads && (
        <AssignLeadModal open={assignOpen} onClose={() => setAssignOpen(false)} lead={lead} />
      )}
      <TaskFormModal
        open={taskOpen}
        onClose={() => {
          setTaskOpen(false)
          setEditingTask(null)
        }}
        task={editingTask}
        defaultLead={lead}
      />
      <VisitFormModal
        open={visitOpen}
        onClose={() => {
          setVisitOpen(false)
          setEditingVisit(null)
        }}
        visit={editingVisit}
        defaultLead={editingVisit ? null : lead}
      />
      <VisitCloseModal
        open={Boolean(closingVisit)}
        onClose={() => setClosingVisit(null)}
        visit={closingVisit}
      />

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
        title="Delete this lead?"
        description={`${lead.name} will be removed from the workspace for everyone. Reports and customer lists will stop including this lead.`}
        confirmLabel="Delete lead"
      />
    </div>
  )
}
