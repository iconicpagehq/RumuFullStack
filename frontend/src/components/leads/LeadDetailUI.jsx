import {
  ChatBubbleLeftRightIcon,
  ChevronDownIcon,
  ClockIcon,
  PencilSquareIcon,
  PhoneIcon,
  EnvelopeIcon,
} from '@heroicons/react/24/outline'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/utils/cn'

const whatsappNumber = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '')
  if (digits.length === 10) return `91${digits}`
  return digits
}

const formatTimelineDate = (dateString) => {
  if (!dateString) return ''
  const d = new Date(dateString)
  if (isNaN(d.getTime())) return ''
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const month = months[d.getMonth()]
  const day = d.getDate()
  const hours = String(d.getHours()).padStart(2, '0')
  const minutes = String(d.getMinutes()).padStart(2, '0')
  const ampm = d.getHours() >= 12 ? 'PM' : 'AM'
  return `${month} ${day}, ${hours}:${minutes} ${ampm}`
}

export const LeadStageRail = ({
  steps = [],
  value,
  onSelect,
  canSelect = () => true,
  pending = false,
  className,
}) => {
  const STAGE_CONFIG = {
    new: { bg: 'bg-[#3730a3]', border: 'border-[#3730a3]', arrow: 'border-t-[#3730a3]' },
    contacted: { bg: 'bg-[#06b6d4]', border: 'border-[#06b6d4]', arrow: 'border-t-[#06b6d4]' },
    follow_up: { bg: 'bg-[#f59e0b]', border: 'border-[#f59e0b]', arrow: 'border-t-[#f59e0b]' },
    followup: { bg: 'bg-[#f59e0b]', border: 'border-[#f59e0b]', arrow: 'border-t-[#f59e0b]' },
    qualified: { bg: 'bg-[#a855f7]', border: 'border-[#a855f7]', arrow: 'border-t-[#a855f7]' },
    site_visit_scheduled: { bg: 'bg-[#8b5cf6]', border: 'border-[#8b5cf6]', arrow: 'border-t-[#8b5cf6]' },
    site_visit_completed: { bg: 'bg-[#7c3aed]', border: 'border-[#7c3aed]', arrow: 'border-t-[#7c3aed]' },
    negotiation: { bg: 'bg-[#ec4899]', border: 'border-[#ec4899]', arrow: 'border-t-[#ec4899]' },
    converted: { bg: 'bg-[#10b981]', border: 'border-[#10b981]', arrow: 'border-t-[#10b981]' },
    won: { bg: 'bg-[#16a34a]', border: 'border-[#16a34a]', arrow: 'border-t-[#16a34a]' },
    lost: { bg: 'bg-[#ef4444]', border: 'border-[#ef4444]', arrow: 'border-t-[#ef4444]' },
    on_hold: { bg: 'bg-[#64748b]', border: 'border-[#64748b]', arrow: 'border-t-[#64748b]' },
  }

  // Find index of current stage in steps to determine which stages are past / reached
  const activeIndex = steps.findIndex((s) => s.value === value)

  return (
    <div
      role="group"
      aria-label="Lead pipeline"
      className={cn(
        'relative flex w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-50/80 p-1 shadow-2xs scrollbar-thin',
        className,
      )}
    >
      {steps.map((step, idx) => {
        const active = step.value === value
        const isPastOrActive = activeIndex >= 0 && idx <= activeIndex
        const color = STAGE_CONFIG[step.value] || STAGE_CONFIG.new
        const enabled = !pending && canSelect(step.value)

        return (
          <button
            key={step.value}
            type="button"
            onClick={() => enabled && onSelect(step.value)}
            disabled={!enabled && !active}
            aria-current={active ? 'step' : undefined}
            className={cn(
              'relative min-w-[95px] flex-1 whitespace-nowrap px-3.5 py-2 text-xs font-semibold transition',
              idx === 0 && 'rounded-l-lg',
              idx === steps.length - 1 && 'rounded-r-lg',
              active
                ? cn(color.bg, 'text-white shadow-sm z-10')
                : isPastOrActive
                  ? cn(color.bg, 'text-white opacity-90 hover:opacity-100')
                  : enabled
                    ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    : 'text-slate-400 cursor-not-allowed',
            )}
          >
            {step.label}
            {active && (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute -bottom-1 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[5px] border-r-[5px] border-t-[5px] border-l-transparent border-r-transparent',
                  color.arrow,
                )}
              />
            )}
          </button>
        )
      })}
    </div>
  )
}

export const LeadActionTiles = ({ phone, leadName, leadId, onNote, onActivity, onCall }) => {
  const navigate = useNavigate()
  const wa = whatsappNumber(phone)

  const handleWhatsApp = () => {
    const isRealtor = window.location.pathname.startsWith('/realtor')
    const base = isRealtor
      ? `/realtor/social/inbox`
      : `/enterprise/social/inbox`
    const params = new URLSearchParams({
      platform: 'whatsapp',
      phone: wa || phone || '',
    })
    if (leadName) params.set('name', leadName)
    if (leadId) params.set('leadId', leadId)
    navigate(`${base}?${params.toString()}`)
  }

  const handleCall = () => {
    if (onCall) {
      onCall()
    } else if (phone) {
      window.location.href = `tel:${phone}`
    }
  }

  const actions = [
    {
      key: 'call',
      label: 'Call',
      icon: PhoneIcon,
      tileClass: 'border-blue-100 bg-blue-50/80 hover:bg-blue-100/90 text-blue-600',
      iconClass: 'bg-blue-100 text-blue-600',
      onClick: phone ? handleCall : null,
      disabled: !phone,
    },
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      icon: ChatBubbleLeftRightIcon,
      tileClass: 'border-emerald-100 bg-emerald-50/80 hover:bg-emerald-100/90 text-emerald-600',
      iconClass: 'bg-emerald-100 text-emerald-600',
      onClick: wa ? handleWhatsApp : null,
      disabled: !wa,
    },
    {
      key: 'note',
      label: 'Note',
      icon: PencilSquareIcon,
      tileClass: 'border-orange-100 bg-orange-50/80 hover:bg-orange-100/90 text-orange-600',
      iconClass: 'bg-orange-100 text-orange-600',
      onClick: onNote,
    },
    {
      key: 'activity',
      label: 'Activity',
      icon: ClockIcon,
      tileClass: 'border-sky-100 bg-sky-50/80 hover:bg-sky-100/90 text-sky-600',
      iconClass: 'bg-sky-100 text-sky-600',
      onClick: onActivity,
    },
  ]

  return (
    <div className="grid grid-cols-4 gap-2">
      {actions.map((action) => {
        const ActionIcon = action.icon
        return (
          <button
            key={action.key}
            type="button"
            onClick={action.onClick}
            disabled={action.disabled || !action.onClick}
            className={cn(
              'flex flex-col items-center justify-center gap-1.5 rounded-xl border p-2.5 text-center transition shadow-2xs',
              action.tileClass,
              action.disabled && 'cursor-not-allowed opacity-50',
            )}
          >
            <span className={cn('flex h-8 w-8 items-center justify-center rounded-full', action.iconClass)}>
              <ActionIcon className="h-4 w-4" />
            </span>
            <span className="text-[11px] font-semibold">{action.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export const TransitionPill = ({ fromLabel, toLabel }) => (
  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
    <span className="rounded bg-red-50 px-2 py-0.5 text-red-600 border border-red-100">
      {fromLabel}
    </span>
    <span aria-hidden="true" className="text-slate-400">
      →
    </span>
    <span className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-600 border border-emerald-100">
      {toLabel}
    </span>
  </div>
)

export const LeadTimeline = ({ items = [], empty = null }) => {
  if (!items.length) return empty

  return (
    <div className="relative py-4">
      {/* Center vertical line on desktop */}
      <div
        aria-hidden="true"
        className="absolute bottom-4 left-1/2 top-4 w-px -translate-x-1/2 bg-slate-200 hidden md:block"
      />
      {/* Single vertical line on mobile */}
      <div
        aria-hidden="true"
        className="absolute bottom-4 left-4 top-4 w-px -translate-x-1/2 bg-slate-200 md:hidden"
      />

      <div className="space-y-6">
        {items.map((item, index) => {
          // In Pic 1: index 0 is on the RIGHT, index 1 on the LEFT, index 2 on the RIGHT, etc.
          const isRight = index % 2 === 0
          const Icon = item.icon || ClockIcon

          const cardContent = (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:shadow-md transition">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                {item.time && (
                  <time
                    dateTime={item.time}
                    className="whitespace-nowrap text-xs font-medium text-blue-600"
                  >
                    {formatTimelineDate(item.time)}
                  </time>
                )}
              </div>
              {item.transition && (
                <TransitionPill
                  fromLabel={item.transition.fromLabel}
                  toLabel={item.transition.toLabel}
                />
              )}
              {item.description && (
                <p className="mt-1.5 whitespace-pre-line text-sm text-slate-600">
                  {item.description}
                </p>
              )}
              {item.user && (
                <p className="mt-2 text-xs text-slate-400">By {item.user}</p>
              )}
            </div>
          )

          return (
            <div key={item.id} className="relative">
              {/* Desktop layout: alternating 2 columns */}
              <div className="hidden md:grid md:grid-cols-2 md:gap-8 items-center relative">
                {/* Center node icon */}
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-white border border-slate-300 text-slate-400 shadow-2xs">
                  <Icon className="h-3.5 w-3.5 stroke-[1.75]" />
                </div>

                {/* Left column */}
                <div className={cn(!isRight ? 'pr-4' : '')}>
                  {!isRight && cardContent}
                </div>

                {/* Right column */}
                <div className={cn(isRight ? 'pl-4' : '')}>
                  {isRight && cardContent}
                </div>
              </div>

              {/* Mobile layout: single column */}
              <div className="flex md:hidden items-start gap-3 pl-1">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white border border-slate-300 text-slate-400 shadow-2xs z-10 mt-1">
                  <Icon className="h-3.5 w-3.5 stroke-[1.75]" />
                </div>
                <div className="flex-1 min-w-0">
                  {cardContent}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export const LeadAbout = ({ items = [], open, onToggle, onEdit }) => (
  <div className="rounded-xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
    <div className="flex w-full items-center justify-between px-3.5 py-3">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex items-center gap-2 text-left hover:opacity-85 transition"
      >
        <span className="flex h-5 w-5 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-[11px] font-bold text-blue-600">
          i
        </span>
        <span className="text-sm font-semibold text-slate-800">About Lead</span>
      </button>
      <div className="flex items-center gap-1.5">
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="text-slate-400 hover:text-slate-600 transition p-1"
            title="Edit Lead"
          >
            <PencilSquareIcon className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggle}
          className="text-slate-400 hover:text-slate-600 transition p-1"
        >
          <ChevronDownIcon
            className={cn('h-4 w-4 text-slate-400 transition-transform duration-200', open ? '' : '-rotate-90')}
          />
        </button>
      </div>
    </div>
    {open && (
      <dl className="grid grid-cols-2 gap-x-3 gap-y-3 border-t border-slate-100 bg-slate-50/50 px-3.5 py-3">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {item.label}
            </dt>
            <dd className="mt-0.5 break-words text-xs font-medium text-slate-800">{item.value || '—'}</dd>
          </div>
        ))}
      </dl>
    )}
  </div>
)

export const LeadNoteComposer = ({
  id,
  value,
  onChange,
  onSubmit,
  pending = false,
  placeholder,
  isInternal = false,
  onInternalChange,
}) => (
  <form
    onSubmit={(event) => {
      event.preventDefault()
      if (!value.trim()) return
      onSubmit()
    }}
    className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
  >
    <textarea
      id={id}
      rows={3}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder || 'Write a note...'}
      aria-label="Write a note"
      className="w-full resize-y border-0 bg-transparent p-0 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0 min-h-[75px]"
    />
    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
      <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-600 font-medium hover:text-slate-900">
        <input
          type="checkbox"
          checked={isInternal}
          onChange={(e) => onInternalChange && onInternalChange(e.target.checked)}
          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
        />
        <span>Internal Note</span>
      </label>
      <button
        type="submit"
        disabled={!value.trim() || pending}
        className={cn(
          'rounded-lg bg-[#4f46e5] px-6 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#4338ca] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50',
          pending && 'animate-pulse',
        )}
      >
        {pending ? 'Posting...' : 'Post Note'}
      </button>
    </div>
  </form>
)
